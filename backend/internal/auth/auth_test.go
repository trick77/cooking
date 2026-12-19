package auth

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	kitauth "github.com/trick77/ship/kit/auth"
	"golang.org/x/oauth2"

	"github.com/trick77/cooking/internal/config"
)

func quiet() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// devService is a dev-mode auth service on a throwaway key.
func devService(t *testing.T) *Service {
	t.Helper()
	s, err := newService(quiet(), config.Config{AuthMode: config.AuthDev, SessionTTL: time.Hour})
	if err != nil {
		t.Fatalf("newService: %v", err)
	}
	return s
}

// login runs one Login and returns the response.
func login(s *Service, rawQuery string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	s.Login(rec, httptest.NewRequest(http.MethodGet, "/api/v1/auth/login?"+rawQuery, nil))
	return rec
}

// cookieValue is the named cookie a response set, "" when none.
func cookieValue(rec *httptest.ResponseRecorder, name string) string {
	for _, c := range rec.Result().Cookies() { //nolint:bodyclose // a recorder's result, nothing to close
		if c.Name == name {
			return c.Value
		}
	}
	return ""
}

func TestSafeReturnTo(t *testing.T) {
	for _, tc := range []struct{ in, want string }{
		{"", "/"},
		{"/rezepte/5", "/rezepte/5"},
		{"/einkauf", "/einkauf"},
		{"//evil.example", "/"},
		{"https://evil.example", "/"},
		{"http://evil.example/x", "/"},
		{"/\\evil.example", "/"},
		{"rezepte/5", "/"},
		// Control characters: the browser strips them before parsing, so a
		// tab/newline could hide an absolute address ("//evil.example").
		{"/\t/evil.example", "/"},
		{"/\n/evil.example", "/"},
		{"/\r/evil.example", "/"},
		{"/rezepte\t/5", "/"},
		{" /rezepte/5", "/"},
		{"/rezepte/5?weiter=/weiter", "/rezepte/5?weiter=/weiter"},
	} {
		if got := safeReturnTo(tc.in); got != tc.want {
			t.Errorf("safeReturnTo(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestDevLogin(t *testing.T) {
	s := devService(t)
	rec := login(s, "return_to=/rezepte/5")
	if rec.Code != http.StatusFound {
		t.Fatalf("login = %d, want 302", rec.Code)
	}
	if loc := rec.Header().Get("Location"); loc != "/rezepte/5" {
		t.Errorf("Location = %q, want /rezepte/5", loc)
	}
	session := cookieValue(rec, sessionCookie)
	if session == "" {
		t.Fatal("no session cookie issued")
	}
	// The cookie the browser gets: HttpOnly, Lax, not Secure in dev.
	var set string
	for _, c := range rec.Result().Cookies() { //nolint:bodyclose // a recorder's result
		if c.Name == sessionCookie {
			set = c.String()
		}
	}
	if !strings.Contains(set, "HttpOnly") || !strings.Contains(set, "SameSite=Lax") || strings.Contains(set, "Secure") {
		t.Errorf("session cookie = %q, want HttpOnly, SameSite=Lax, no Secure", set)
	}

	// The cookie reads back as the dev identity.
	req := httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
	claims, ok := s.Read(req)
	if !ok || claims.Name != "Dev" {
		t.Errorf("Read = %+v, %v, want the dev identity", claims, ok)
	}

	// Logout clears it with matching attributes.
	out := httptest.NewRecorder()
	s.Logout(out, httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil))
	if out.Code != http.StatusNoContent {
		t.Errorf("logout = %d, want 204", out.Code)
	}
	var cleared bool
	for _, c := range out.Result().Cookies() { //nolint:bodyclose // a recorder's result
		if c.Name == sessionCookie && c.MaxAge < 0 {
			cleared = true
		}
	}
	if !cleared {
		t.Error("logout did not expire the session cookie")
	}
}

func TestDevLogin_refusesExternalReturnTo(t *testing.T) {
	s := devService(t)
	for query, want := range map[string]string{
		"return_to=%2F%2Fevil.example":         "/",
		"return_to=https%3A%2F%2Fevil.example": "/",
		"return_to=":                           "/",
	} {
		rec := login(s, query)
		if loc := rec.Header().Get("Location"); loc != want {
			t.Errorf("Location(%s) = %q, want %q", query, loc, want)
		}
	}
}

func TestCheck(t *testing.T) {
	// Without a configured group every session counts.
	s := devService(t)
	req := httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookieValue(login(s, "return_to=/"), sessionCookie)})
	if _, ok := s.Check(req); !ok {
		t.Error("Check(session) = false, want true without a group")
	}
	if _, ok := s.Check(httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)); ok {
		t.Error("Check(guest) = true, want false")
	}

	// With one, a session outside the group is a guest here (while Read still sees it).
	grouped, err := newService(quiet(), config.Config{
		AuthMode: config.AuthDev, SessionTTL: time.Hour, OIDCGroup: "kitchen",
	})
	if err != nil {
		t.Fatalf("newService: %v", err)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookieValue(login(grouped, "return_to=/"), sessionCookie)})
	if _, ok := grouped.Check(req); ok {
		t.Error("Check(session without the group) = true, want false")
	}
	if _, ok := grouped.Read(req); !ok {
		t.Error("Read = false, want the session itself to read back")
	}
	in := httptest.NewRecorder()
	if err := grouped.sessions.Issue(in, kitauth.Claims{Subject: "u", Groups: []string{"kitchen"}}); err != nil {
		t.Fatalf("Issue: %v", err)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	req.AddCookie(in.Result().Cookies()[0]) //nolint:bodyclose // a recorder's result
	if _, ok := grouped.Check(req); !ok {
		t.Error("Check(session in the group) = false, want true")
	}
}

func TestRequire(t *testing.T) {
	s := devService(t)
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := s.Read(r); !ok {
			t.Error("next ran without claims on the context")
		}
		w.WriteHeader(http.StatusNoContent)
	})
	h := s.Require(next)

	// No session: 401 with the German sentence, never the handler.
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/recipes", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("no session = %d, want 401", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "Bitte melde dich an.") {
		t.Errorf("401 body = %q, want the German message", rec.Body.String())
	}

	// A session: through.
	session := cookieValue(login(s, "return_to=/"), sessionCookie)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/recipes", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Errorf("with session = %d, want 204", rec.Code)
	}
}

func TestRequire_group(t *testing.T) {
	s, err := newService(quiet(), config.Config{AuthMode: config.AuthDev, SessionTTL: time.Hour, OIDCGroup: "kitchen"})
	if err != nil {
		t.Fatalf("newService: %v", err)
	}
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	h := s.Require(next)

	// The dev identity is in no group: 403, not 401.
	req := httptest.NewRequest(http.MethodPost, "/api/v1/recipes", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookieValue(login(s, "return_to=/"), sessionCookie)})
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("outside the group = %d, want 403", rec.Code)
	}

	// A session carrying the group passes.
	out := httptest.NewRecorder()
	if err := s.sessions.Issue(out, kitauth.Claims{Subject: "u", Groups: []string{"Kitchen"}}); err != nil {
		t.Fatalf("Issue: %v", err)
	}
	req = httptest.NewRequest(http.MethodPost, "/api/v1/recipes", nil)
	req.AddCookie(out.Result().Cookies()[0]) //nolint:bodyclose // a recorder's result
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Errorf("in the group = %d, want 204", rec.Code)
	}
}

// fakeBackend is kit/auth's network seam: no provider, a fixed identity.
type fakeBackend struct {
	claims kitauth.Claims
	nonce  string
}

func (f *fakeBackend) AuthCodeURL(state string, _ ...oauth2.AuthCodeOption) string {
	return "https://idp.example.com/authorize?state=" + state
}

func (f *fakeBackend) Exchange(context.Context, string, ...oauth2.AuthCodeOption) (*oauth2.Token, error) {
	return &oauth2.Token{AccessToken: "access"}, nil
}

func (f *fakeBackend) Verify(context.Context, *oauth2.Token) (kitauth.Claims, string, error) {
	return f.claims, f.nonce, nil
}

// oidcService is an oidc-mode service around the fake provider.
func oidcService(t *testing.T, redirectURL string) (*Service, *fakeBackend) {
	t.Helper()
	cfg := config.Config{
		AuthMode: config.AuthOIDC, SessionSecret: "s3cret", SessionTTL: time.Hour,
		OIDCIssuer: "https://idp.example.com", OIDCClientID: "cooking", OIDCClientSecret: "oidc-s3cret",
		OIDCRedirectURL: redirectURL,
	}
	s, err := newService(quiet(), cfg)
	if err != nil {
		t.Fatalf("newService: %v", err)
	}
	backend := &fakeBackend{claims: kitauth.Claims{Subject: "u1", Name: "Lena"}}
	s.oidc = kitauth.NewOIDCWithBackend(backend, oidcConfig(cfg, s.secure))
	return s, backend
}

func TestOIDC_flow(t *testing.T) {
	s, backend := oidcService(t, "https://cooking.example.com/api/v1/auth/callback")
	if !s.secure {
		t.Error("https redirect URL should mark the cookies Secure")
	}

	// Login parks the return_to and hands the browser to the provider, with the transient cookies.
	rec := login(s, "return_to=/einkauf")
	if rec.Code != http.StatusFound {
		t.Fatalf("login = %d, want 302", rec.Code)
	}
	if loc := rec.Header().Get("Location"); !strings.HasPrefix(loc, "https://idp.example.com/authorize?state=") {
		t.Fatalf("Location = %q, want the provider", loc)
	}
	state := strings.TrimPrefix(rec.Header().Get("Location"), "https://idp.example.com/authorize?state=")
	backend.nonce = cookieValue(rec, cookiePrefix+"oidc_nonce")
	for _, name := range []string{cookiePrefix + "oidc_state", cookiePrefix + "oidc_nonce", cookiePrefix + "oidc_pkce", returnCookie} {
		if cookieValue(rec, name) == "" {
			t.Errorf("login set no %s cookie", name)
		}
	}

	// The callback becomes a session and lands on the remembered path.
	req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/callback?state="+state+"&code=abc", nil)
	for _, c := range rec.Result().Cookies() { //nolint:bodyclose // a recorder's result
		req.AddCookie(c)
	}
	out := httptest.NewRecorder()
	s.Callback(out, req)
	if out.Code != http.StatusFound {
		t.Fatalf("callback = %d, want 302", out.Code)
	}
	if loc := out.Header().Get("Location"); loc != "/einkauf" {
		t.Errorf("Location = %q, want /einkauf", loc)
	}
	if cookieValue(out, sessionCookie) == "" {
		t.Error("callback issued no session")
	}

	// A replayed callback (no transient cookies left) fails softly.
	req = httptest.NewRequest(http.MethodGet, "/api/v1/auth/callback?state="+state+"&code=abc", nil)
	out = httptest.NewRecorder()
	s.Callback(out, req)
	if loc := out.Header().Get("Location"); loc != "/?auth_error=1" {
		t.Errorf("replay Location = %q, want /?auth_error=1", loc)
	}
}

func TestOIDC_httpCookiesAreNotSecure(t *testing.T) {
	s, _ := oidcService(t, "http://localhost:8080/api/v1/auth/callback")
	if s.secure {
		t.Error("http redirect URL must not mark the cookies Secure")
	}
	rec := login(s, "return_to=/")
	for _, c := range rec.Result().Cookies() { //nolint:bodyclose // a recorder's result
		if c.Secure {
			t.Errorf("cookie %s is Secure on plain http", c.Name)
		}
	}
}

func TestNew(t *testing.T) {
	// Dev mode builds without any provider.
	if _, err := New(context.Background(), quiet(), config.Config{AuthMode: config.AuthDev, SessionTTL: time.Hour}); err != nil {
		t.Errorf("New(dev) = %v, want no error", err)
	}

	// Oidc mode discovers the provider: one served here is found, an unreachable one fails the start.
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/.well-known/openid-configuration" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{"issuer":%q,"authorization_endpoint":%q,"token_endpoint":%q,"jwks_uri":%q,`+
			`"response_types_supported":["code"],"subject_types_supported":["public"],`+
			`"id_token_signing_alg_values_supported":["RS256"]}`,
			srv.URL, srv.URL+"/auth", srv.URL+"/token", srv.URL+"/jwks")
	}))
	t.Cleanup(srv.Close)

	oidcCfg := config.Config{
		AuthMode: config.AuthOIDC, SessionSecret: "s3cret", SessionTTL: time.Hour,
		OIDCIssuer: srv.URL, OIDCClientID: "cooking", OIDCClientSecret: "oidc-s3cret",
		OIDCRedirectURL: "https://cooking.example.com/api/v1/auth/callback",
	}
	if _, err := New(context.Background(), quiet(), oidcCfg); err != nil {
		t.Errorf("New(oidc) = %v, want no error", err)
	}
	oidcCfg.OIDCIssuer = "http://127.0.0.1:1"
	if _, err := New(context.Background(), quiet(), oidcCfg); err == nil {
		t.Error("New(oidc) with an unreachable provider = nil, want an error")
	}
}
