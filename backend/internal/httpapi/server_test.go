package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"io/fs"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/trick77/ship/kit/version"

	"github.com/trick77/cooking/internal/auth"
	"github.com/trick77/cooking/internal/config"
	"github.com/trick77/cooking/internal/photos"
	"github.com/trick77/cooking/internal/recipes"
	"github.com/trick77/cooking/internal/shopping"
	"github.com/trick77/cooking/internal/store"
)

const shellDoc = `<!doctype html><html lang="de-CH"><head><title>Cooking</title></head><body><div id="root"></div></body></html>`

var built = fstest.MapFS{"index.html": {Data: []byte(shellDoc)}}

func quiet() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// fixture is the whole API over a temp database, a temp photo store and a fixed clock.
type fixture struct {
	t        *testing.T
	handler  http.Handler
	recipes  *recipes.Service
	now      time.Time
	sessionC *http.Cookie
}

// newDeps builds the API's dependencies over a temp database, photo store and the fixed clock at now.
func newDeps(t *testing.T, now time.Time, dist fs.FS) Deps {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "cooking.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	photoStore, err := photos.New(filepath.Join(t.TempDir(), "photos"))
	if err != nil {
		t.Fatalf("photos.New: %v", err)
	}
	signIn, err := auth.New(context.Background(), quiet(), config.Config{AuthMode: config.AuthDev, SessionTTL: 24 * time.Hour})
	if err != nil {
		t.Fatalf("auth.New: %v", err)
	}
	return Deps{
		Log: quiet(), Dist: dist,
		Recipes: recipes.New(db), Shopping: shopping.New(db),
		Auth: signIn, Photos: photoStore,
		Fetch: photos.NewFetcher(&http.Client{}), // the test upstreams are loopback, the guard would refuse them
		Now:   func() time.Time { return now },
	}
}

// newFixture builds the API in dev mode with its clock at now.
func newFixture(t *testing.T, now time.Time) *fixture {
	t.Helper()
	d := newDeps(t, now, built)
	return &fixture{t: t, handler: New(d), recipes: d.Recipes, now: now}
}

// session is the dev identity's session cookie (logged in once per fixture).
func (f *fixture) session() *http.Cookie {
	f.t.Helper()
	if f.sessionC != nil {
		return f.sessionC
	}
	rec := f.do(http.MethodGet, "/api/v1/auth/login?return_to=/", "", false, nil)
	if rec.Code != http.StatusFound {
		f.t.Fatalf("dev login = %d, want 302", rec.Code)
	}
	for _, c := range rec.Result().Cookies() { //nolint:bodyclose // a recorder's result
		if c.Name == "cooking_session" {
			f.sessionC = c
			return c
		}
	}
	f.t.Fatal("dev login set no session cookie")
	return nil
}

// do runs one request; session attaches the dev session, headers are extra request headers.
func (f *fixture) do(method, path, body string, session bool, headers map[string]string) *httptest.ResponseRecorder {
	return f.doBody(method, path, strings.NewReader(body), session, headers)
}

// doBody is do with a binary body (a multipart upload).
func (f *fixture) doBody(method, path string, body io.Reader, session bool, headers map[string]string) *httptest.ResponseRecorder {
	f.t.Helper()
	req := httptest.NewRequest(method, path, body)
	req.RemoteAddr = "127.0.0.1:40000"
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	if session {
		req.AddCookie(f.session())
	}
	rec := httptest.NewRecorder()
	f.handler.ServeHTTP(rec, req)
	return rec
}

// decodeBody reads a response's JSON.
func decodeBody(t *testing.T, rec *httptest.ResponseRecorder, dst any) {
	t.Helper()
	if err := json.Unmarshal(rec.Body.Bytes(), dst); err != nil {
		t.Fatalf("decode %q: %v", rec.Body.String(), err)
	}
}

// itoa formats an id for the test paths, intp is a *int literal.
func itoa(id int64) string { return strconv.FormatInt(id, 10) }

func intp(v int) *int { return &v }

// recipeInput is a minimal RecipeInput for the tests.
func recipeInput(title string) recipes.RecipeInput { return recipes.RecipeInput{Title: title} }

// newRecipe stores one recipe as the signed-in user would.
func (f *fixture) newRecipe(in recipes.RecipeInput) recipes.Recipe {
	f.t.Helper()
	rec, err := f.recipes.Create(context.Background(), in)
	if err != nil {
		f.t.Fatalf("Create(%q): %v", in.Title, err)
	}
	return rec
}

// multipartBody builds one multipart/form-data body with a photo field.
func multipartBody(t *testing.T, data []byte) (io.Reader, string) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, err := mw.CreateFormFile("photo", "photo.jpg")
	if err != nil {
		t.Fatalf("create form file: %v", err)
	}
	if _, err := fw.Write(data); err != nil {
		t.Fatalf("write form file: %v", err)
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("close multipart: %v", err)
	}
	return &buf, mw.FormDataContentType()
}

func TestVersion(t *testing.T) {
	f := newFixture(t, time.Now())
	rec := f.do(http.MethodGet, "/api/v1/version", "", false, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("/api/v1/version = %d, want 200", rec.Code)
	}
	var body map[string]string
	decodeBody(t, rec, &body)
	if body["version"] != version.String() {
		t.Errorf("version = %q, want %q", body["version"], version.String())
	}
}

func TestHealthz(t *testing.T) {
	f := newFixture(t, time.Now())
	rec := f.do(http.MethodGet, "/healthz", "", false, nil)
	if rec.Code != http.StatusOK || rec.Body.String() != "ok\n" {
		t.Errorf("/healthz = %d %q, want 200 ok", rec.Code, rec.Body.String())
	}
}

func TestMe(t *testing.T) {
	f := newFixture(t, time.Now())
	rec := f.do(http.MethodGet, "/api/v1/me", "", false, nil)
	var guest struct {
		Authenticated bool `json:"authenticated"`
		Import        bool `json:"import"`
	}
	decodeBody(t, rec, &guest)
	if guest.Authenticated || guest.Import {
		t.Errorf("guest me = %+v, want unauthenticated, no import", guest)
	}
	if strings.Contains(rec.Body.String(), `"name"`) {
		t.Errorf("guest me = %s, want no name", rec.Body.String())
	}

	rec = f.do(http.MethodGet, "/api/v1/me", "", true, nil)
	var user struct {
		Authenticated bool   `json:"authenticated"`
		Name          string `json:"name"`
		Import        bool   `json:"import"`
	}
	decodeBody(t, rec, &user)
	if !user.Authenticated || user.Name != "Dev" || user.Import {
		t.Errorf("signed-in me = %+v, want Dev without import", user)
	}
}

// gatedRoutes are the routes behind Require, every one of them.
var gatedRoutes = []struct{ method, path string }{
	{http.MethodPost, "/api/v1/recipes"},
	{http.MethodPut, "/api/v1/recipes/1"},
	{http.MethodDelete, "/api/v1/recipes/1"},
	{http.MethodPost, "/api/v1/recipes/1/photos"},
	{http.MethodDelete, "/api/v1/recipes/1/photos/1"},
	{http.MethodPut, "/api/v1/recipes/1/rating"},
	{http.MethodPost, "/api/v1/recipes/1/cooked"},
	{http.MethodDelete, "/api/v1/recipes/1/cooked/1"},
	{http.MethodPost, "/api/v1/collections"},
	{http.MethodPut, "/api/v1/collections/1"},
	{http.MethodDelete, "/api/v1/collections/1"},
	{http.MethodPut, "/api/v1/collections/1/recipes/1"},
	{http.MethodDelete, "/api/v1/collections/1/recipes/1"},
	{http.MethodGet, "/api/v1/shopping"},
	{http.MethodPut, "/api/v1/shopping/recipes/1"},
	{http.MethodDelete, "/api/v1/shopping/recipes/1"},
	{http.MethodPost, "/api/v1/shopping/items"},
	{http.MethodDelete, "/api/v1/shopping/items/1"},
	{http.MethodPut, "/api/v1/shopping/checked"},
	{http.MethodDelete, "/api/v1/shopping"},
}

func TestGatedRoutes(t *testing.T) {
	f := newFixture(t, time.Now())
	for _, route := range gatedRoutes {
		t.Run("guest "+route.method+" "+route.path, func(t *testing.T) {
			rec := f.do(route.method, route.path, "", false, nil)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("%s %s = %d, want 401", route.method, route.path, rec.Code)
			}
			if !strings.Contains(rec.Body.String(), "Bitte melde dich an.") {
				t.Errorf("401 body = %q, want the German message", rec.Body.String())
			}
		})
		t.Run("session "+route.method+" "+route.path, func(t *testing.T) {
			rec := f.do(route.method, route.path, "", true, nil)
			if rec.Code == http.StatusUnauthorized {
				t.Errorf("%s %s = 401 with a session", route.method, route.path)
			}
		})
	}
}

// TestLogoutIsUngated: logout is not behind the group gate (a session that lost its group must still be clearable),
// but it is still a POST behind the cross-origin check.
func TestLogoutIsUngated(t *testing.T) {
	f := newFixture(t, time.Now())
	rec := f.do(http.MethodPost, "/api/v1/auth/logout", "", false, nil)
	if rec.Code != http.StatusNoContent {
		t.Errorf("guest POST /auth/logout = %d, want 204 (no gate)", rec.Code)
	}
	rec = f.do(http.MethodPost, "/api/v1/auth/logout", "", true, map[string]string{"Sec-Fetch-Site": "cross-site"})
	if rec.Code != http.StatusForbidden {
		t.Errorf("cross-site POST /auth/logout = %d, want 403 (still a mutation)", rec.Code)
	}
}

// TestGroupSessionIsAGuest: a session outside the configured group reads nothing the owner reads — the cook log
// stays out and /me answers as to a guest — while its logout still works.
func TestGroupSessionIsAGuest(t *testing.T) {
	d := newDeps(t, theNow, built)
	signIn, err := auth.New(context.Background(), quiet(), config.Config{
		AuthMode: config.AuthDev, SessionTTL: 24 * time.Hour, OIDCGroup: "kitchen",
	})
	if err != nil {
		t.Fatalf("auth.New: %v", err)
	}
	d.Auth = signIn
	f := &fixture{t: t, handler: New(d), recipes: d.Recipes, now: theNow}

	rec := f.newRecipe(recipeInput("Suppe"))
	if _, err := f.recipes.AddCooked(context.Background(), rec.ID, theNow, "lecker"); err != nil {
		t.Fatalf("AddCooked: %v", err)
	}
	got := f.do(http.MethodGet, "/api/v1/recipes/"+itoa(rec.ID), "", true, nil)
	if strings.Contains(got.Body.String(), "cook_log") {
		t.Errorf("group-less session sees the cook_log: %s", got.Body.String())
	}
	me := f.do(http.MethodGet, "/api/v1/me", "", true, nil)
	if !strings.Contains(me.Body.String(), `"authenticated":false`) {
		t.Errorf("/me = %s, want a guest answer", me.Body.String())
	}
	if out := f.do(http.MethodPost, "/api/v1/auth/logout", "", true, nil); out.Code != http.StatusNoContent {
		t.Errorf("group-less logout = %d, want 204", out.Code)
	}
}

func TestCrossOrigin(t *testing.T) {
	f := newFixture(t, time.Now())
	rec := f.do(http.MethodPost, "/api/v1/recipes", `{"title":"Suppe"}`, true,
		map[string]string{"Sec-Fetch-Site": "cross-site"})
	if rec.Code != http.StatusForbidden {
		t.Errorf("cross-site POST = %d, want 403", rec.Code)
	}
	rec = f.do(http.MethodPost, "/api/v1/recipes", `{"title":"Suppe"}`, true, nil)
	if rec.Code == http.StatusForbidden {
		t.Errorf("same-origin POST = 403, want it through")
	}
}

func TestSecurityHeaders(t *testing.T) {
	f := newFixture(t, time.Now())
	rec := f.do(http.MethodGet, "/", "", false, nil)
	if csp := rec.Header().Get("Content-Security-Policy"); !strings.Contains(csp, "img-src 'self' data: blob: https:") {
		t.Errorf("Content-Security-Policy = %q, want the image sources", csp)
	}
	if rec.Header().Get("X-Request-Id") == "" {
		t.Error("X-Request-Id missing: access log not wired")
	}
}

func TestSPA(t *testing.T) {
	f := newFixture(t, time.Now())
	if rec := f.do(http.MethodGet, "/foo", "", false, nil); rec.Code != http.StatusNotFound {
		t.Errorf("/foo = %d, want 404", rec.Code)
	}
	if rec := f.do(http.MethodGet, "/einkauf", "", false, nil); rec.Code != http.StatusOK ||
		!strings.Contains(rec.Body.String(), "<title>Cooking</title>") {
		t.Errorf("/einkauf = %d, want the shell", rec.Code)
	}
	if rec := f.do(http.MethodGet, "/api/v1/nope", "", false, nil); rec.Code != http.StatusNotFound {
		t.Errorf("/api/v1/nope = %d, want 404", rec.Code)
	}
}

func TestUnbuiltServesPlaceholder(t *testing.T) {
	// A Go-only build says so with a 503 on the app's routes.
	h := New(newDeps(t, time.Now(), fstest.MapFS{".gitkeep": {}}))
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = "127.0.0.1:40000"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), "built without its UI") {
		t.Errorf("unbuilt / = %d %q, want 503 and the placeholder", rec.Code, rec.Body.String())
	}
}
