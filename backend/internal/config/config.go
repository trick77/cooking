// Package config reads the server's configuration from BACKEND_* environment variables.
package config

import (
	"net"
	"strings"
	"time"

	"github.com/trick77/ship/kit/env"
)

// Auth modes: AuthOIDC authenticates through an OpenID Connect provider, AuthDev skips authentication and is only
// allowed on a loopback listen address.
const (
	AuthOIDC = "oidc"
	AuthDev  = "dev"
)

// Config holds the server's runtime settings.
type Config struct {
	// Addr is the HTTP listen address, host:port (":8080" for every interface).
	Addr string

	// DBPath is the SQLite database file (BACKEND_DB_PATH, default /data/cooking.db).
	DBPath string

	// DataDir holds uploaded files such as recipe photos (BACKEND_DATA_DIR, default /data).
	DataDir string

	// AuthMode is "oidc" or "dev" (BACKEND_AUTH_MODE, required).
	AuthMode string

	// SessionSecret signs the session cookie; required in mode oidc, optional in mode dev (BACKEND_SESSION_SECRET).
	SessionSecret string

	// SessionTTL is the session lifetime (BACKEND_SESSION_TTL, default 30 days).
	SessionTTL time.Duration

	// OIDCIssuer is the OpenID Connect issuer URL (BACKEND_OIDC_ISSUER, required in mode oidc).
	OIDCIssuer string

	// OIDCClientID is the OpenID Connect client id (BACKEND_OIDC_CLIENT_ID, required in mode oidc).
	OIDCClientID string

	// OIDCClientSecret is the OpenID Connect client secret (BACKEND_OIDC_CLIENT_SECRET, required in mode oidc).
	OIDCClientSecret string

	// OIDCRedirectURL is the redirect URL registered with the provider (BACKEND_OIDC_REDIRECT_URL, required in mode
	// oidc).
	OIDCRedirectURL string

	// OIDCGroup limits sign-in to members of that group; empty lets everyone in (BACKEND_OIDC_GROUP).
	OIDCGroup string

	// ChatModel is the language model id that reads recipe pages for the URL import (BACKEND_CHAT_MODEL); empty
	// turns the import off.
	ChatModel string
}

// Load reads the configuration through lookup (os.Getenv in production, a map in tests) and reports every fault at
// once. Cross-field rules: mode oidc needs the OIDC settings and a session secret, mode dev only runs on loopback.
func Load(lookup func(string) string) (Config, error) {
	r := env.New(lookup)
	cfg := Config{
		Addr:             r.String("BACKEND_ADDR", ":8080"),
		DBPath:           r.String("BACKEND_DB_PATH", "/data/cooking.db"),
		DataDir:          r.String("BACKEND_DATA_DIR", "/data"),
		AuthMode:         r.String("BACKEND_AUTH_MODE", ""),
		SessionTTL:       r.Duration("BACKEND_SESSION_TTL", 30*24*time.Hour),
		OIDCGroup:        r.String("BACKEND_OIDC_GROUP", ""),
		ChatModel:        r.String("BACKEND_CHAT_MODEL", ""),
		SessionSecret:    r.String("BACKEND_SESSION_SECRET", ""),
		OIDCIssuer:       r.String("BACKEND_OIDC_ISSUER", ""),
		OIDCClientID:     r.String("BACKEND_OIDC_CLIENT_ID", ""),
		OIDCClientSecret: r.String("BACKEND_OIDC_CLIENT_SECRET", ""),
		OIDCRedirectURL:  r.String("BACKEND_OIDC_REDIRECT_URL", ""),
	}
	switch cfg.AuthMode {
	case AuthOIDC:
		cfg.SessionSecret = r.Required("BACKEND_SESSION_SECRET")
		cfg.OIDCIssuer = r.Required("BACKEND_OIDC_ISSUER")
		cfg.OIDCClientID = r.Required("BACKEND_OIDC_CLIENT_ID")
		cfg.OIDCClientSecret = r.Required("BACKEND_OIDC_CLIENT_SECRET")
		cfg.OIDCRedirectURL = r.Required("BACKEND_OIDC_REDIRECT_URL")
	case AuthDev:
		// Dev mode has no authentication: it may only listen where nobody but the machine's own user reaches it.
		if !isLoopbackAddr(cfg.Addr) {
			r.Fail("BACKEND_AUTH_MODE=dev needs BACKEND_ADDR on loopback (127.0.0.1, ::1, localhost), got %q", cfg.Addr)
		}
	case "":
		r.Fail("BACKEND_AUTH_MODE is required, want one of %s, %s", AuthOIDC, AuthDev)
	default:
		r.Fail("BACKEND_AUTH_MODE: %q, want one of %s, %s", cfg.AuthMode, AuthOIDC, AuthDev)
	}
	return cfg, r.Err()
}

// isLoopbackAddr reports whether addr binds a loopback host: 127.0.0.1, ::1 or localhost. An empty host (":8080") is
// every interface and counts as public.
func isLoopbackAddr(addr string) bool {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		// No port: the whole value is the host (SplitHostPort rejects "[::1]" and bare names).
		host = addr
	}
	switch strings.ToLower(strings.Trim(host, "[]")) {
	case "127.0.0.1", "::1", "localhost":
		return true
	}
	return false
}
