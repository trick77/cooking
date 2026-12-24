// Package auth is Cooking's sign-in: OIDC through kit/auth in production, a fixed dev identity in dev mode. It owns
// the session cookie, the login and callback routes and the gate the writing API stands behind.
package auth

import (
	"context"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	kitauth "github.com/trick77/ship/kit/auth"
	"github.com/trick77/ship/kit/httpx"
	"github.com/trick77/ship/kit/logging"

	"github.com/trick77/cooking/internal/config"
)

// Claims is the signed-in identity a session carries (kit/auth's).
type Claims = kitauth.Claims

const (
	// sessionCookie names the session cookie, app-prefixed so another app on the same parent domain cannot
	// overwrite it.
	sessionCookie = "cooking_session"
	// returnCookie holds where the browser wanted to go before the login started.
	returnCookie = "cooking_return_to"
	// returnTTL bounds a half-finished login's return address.
	returnTTL = 10 * time.Minute
	// cookiePrefix names kit/auth's transient login cookies.
	cookiePrefix = "cooking_"

	// unauthenticatedMsg and forbiddenMsg are the gate's two refusals.
	unauthenticatedMsg = "Bitte melde dich an."
	forbiddenMsg       = "Du hast keinen Zugang."
)

// Service is Cooking's sign-in for one mode: an OIDC provider, or dev (a fixed identity, only ever configured on
// loopback).
type Service struct {
	sessions *kitauth.Sessions
	oidc     *kitauth.OIDC // nil in dev mode
	dev      bool
	secure   bool
	group    string
	log      *slog.Logger
}

// New builds the auth service for cfg's mode. Mode oidc discovers the provider under ctx (one network call at
// start); mode dev has no provider and issues the dev identity on login.
func New(ctx context.Context, log *slog.Logger, cfg config.Config) (*Service, error) {
	s, err := newService(log, cfg)
	if err != nil {
		return nil, err
	}
	if s.dev {
		return s, nil
	}
	oidc, err := kitauth.NewOIDC(ctx, oidcConfig(cfg, s.secure))
	if err != nil {
		return nil, err
	}
	s.oidc = oidc
	return s, nil
}

// newService is New without the network: the mode, the session cookie and the cookie flags.
func newService(log *slog.Logger, cfg config.Config) (*Service, error) {
	s := &Service{
		dev:    cfg.AuthMode == config.AuthDev,
		secure: cfg.AuthMode == config.AuthOIDC && strings.HasPrefix(cfg.OIDCRedirectURL, "https://"),
		group:  cfg.OIDCGroup,
		log:    log,
	}
	key := kitauth.DeriveKey(cfg.SessionSecret, "cooking-session")
	if s.dev && cfg.SessionSecret == "" {
		key = kitauth.RandomKey() // dev with no secret: every session ends with this process
	}
	sessions, err := kitauth.NewSessions(kitauth.SessionConfig{
		Name: sessionCookie, Key: key, TTL: cfg.SessionTTL, Path: "/", Secure: s.secure, KeepGroup: cfg.OIDCGroup,
	})
	if err != nil {
		return nil, err
	}
	s.sessions = sessions
	return s, nil
}

// oidcConfig is cfg as kit/auth's flow config; secure marks the cookies for a TLS deployment.
func oidcConfig(cfg config.Config, secure bool) kitauth.OIDCConfig {
	return kitauth.OIDCConfig{
		Issuer: cfg.OIDCIssuer, ClientID: cfg.OIDCClientID, ClientSecret: cfg.OIDCClientSecret,
		RedirectURL: cfg.OIDCRedirectURL, Group: cfg.OIDCGroup,
		CookiePrefix: cookiePrefix, CookiePath: "/", Secure: secure,
	}
}

// Login starts the sign-in (GET /api/v1/auth/login?return_to=): it remembers a local return_to in a short-lived
// cookie and hands the browser to the provider. Dev mode issues the dev identity and redirects at once. A return_to
// that is no local path is ignored.
func (s *Service) Login(w http.ResponseWriter, r *http.Request) {
	dest := safeReturnTo(r.URL.Query().Get("return_to"))
	if s.dev {
		if err := s.sessions.Issue(w, devClaims()); err != nil {
			httpx.ServerError(w, r, err, "Das hat nicht geklappt.")
			return
		}
		http.Redirect(w, r, dest, http.StatusFound) //nolint:gosec // dest is safeReturnTo's: a local path or "/"
		return
	}
	http.SetCookie(w, s.returnCookie(dest))
	s.oidc.Start(w, r)
}

// Callback finishes the sign-in (GET /api/v1/auth/callback): the provider's answer becomes a session and the
// browser lands on the remembered path. A failed sign-in is logged and lands on /?auth_error=1, never on a stack
// trace.
func (s *Service) Callback(w http.ResponseWriter, r *http.Request) {
	claims, err := s.oidc.Callback(w, r)
	dest := s.takeReturnTo(w, r)
	if err != nil {
		s.log.ErrorContext(r.Context(), "sign-in failed", logging.Err(err))
		http.Redirect(w, r, "/?auth_error=1", http.StatusFound)
		return
	}
	if err := s.sessions.Issue(w, claims); err != nil {
		s.log.ErrorContext(r.Context(), "session issue failed", logging.Err(err))
		http.Redirect(w, r, "/?auth_error=1", http.StatusFound)
		return
	}
	http.Redirect(w, r, dest, http.StatusFound) //nolint:gosec // dest is safeReturnTo's: a local path or "/"
}

// Logout clears the session (POST /api/v1/auth/logout).
func (s *Service) Logout(w http.ResponseWriter, _ *http.Request) {
	s.sessions.Clear(w)
	w.WriteHeader(http.StatusNoContent)
}

// Require guards a writing route: 401 {"error":"Bitte melde dich an."} without a session, 403 when the session's
// group is not the configured one. The identity ends up on the request context (Read).
func (s *Service) Require(next http.Handler) http.Handler {
	return s.sessions.Guard(s.group,
		http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			httpx.WriteError(w, http.StatusUnauthorized, unauthenticatedMsg)
		}),
		http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			httpx.WriteError(w, http.StatusForbidden, forbiddenMsg)
		}),
	)(next)
}

// Read is the request's identity, false for a guest.
func (s *Service) Read(r *http.Request) (Claims, bool) {
	return s.sessions.Read(r)
}

// Check is the request's identity when its session is valid AND in the configured group ("" = every session). A
// session without the group counts as a guest here: it may read nothing the owner reads.
func (s *Service) Check(r *http.Request) (Claims, bool) {
	claims, status := s.sessions.Authorize(r, s.group)
	return claims, status == http.StatusOK
}

// devClaims is the identity dev mode signs in: no provider, no user, a name the UI can show.
func devClaims() Claims {
	return Claims{Subject: "dev", Name: "Dev"}
}

// safeReturnTo keeps only a local path for the login to return to; anything else is "/" so the login can never
// bounce the browser off the site: a local path has no scheme, no host, no backslash and no control character
// (which the browser would strip before parsing, " /evil.example" style).
func safeReturnTo(v string) string {
	if v == "" || !strings.HasPrefix(v, "/") || strings.HasPrefix(v, "//") {
		return "/"
	}
	for _, r := range v {
		if r < 0x20 || r == 0x7f || r == '\\' {
			return "/"
		}
	}
	u, err := url.Parse(v)
	if err != nil || u.Scheme != "" || u.Host != "" {
		return "/"
	}
	return v
}

// returnCookie is the cookie remembering where to go after the login.
func (s *Service) returnCookie(dest string) *http.Cookie {
	return s.cookie(returnCookie, dest, time.Now().Add(returnTTL))
}

// takeReturnTo is the remembered path (safeReturnTo again: the cookie is client-held) and clears the cookie.
func (s *Service) takeReturnTo(w http.ResponseWriter, r *http.Request) string {
	dest := "/"
	if c, err := r.Cookie(returnCookie); err == nil {
		dest = safeReturnTo(c.Value)
	}
	http.SetCookie(w, s.cookie(returnCookie, "", time.Unix(0, 0)))
	return dest
}

// cookie is one of the app's own cookies, the same attributes on both directions so a clear reliably deletes.
func (s *Service) cookie(name, value string, exp time.Time) *http.Cookie {
	c := &http.Cookie{ //nolint:gosec // HttpOnly and SameSite are set; Secure is config-driven so local http works
		Name: name, Value: value, Path: "/", Expires: exp,
		HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteLaxMode,
	}
	if value == "" {
		c.MaxAge = -1
	}
	return c
}
