// Package httpapi is the server's HTTP surface: the JSON API under /api/v1, kit's probes, and the embedded UI on
// every other path. Errors are German sentences ("du", Swiss spelling), one shape: {"error": "…"}.
package httpapi

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/trick77/ship/kit/httpx"
	"github.com/trick77/ship/kit/version"

	"github.com/trick77/cooking/internal/auth"
	"github.com/trick77/cooking/internal/importer"
	"github.com/trick77/cooking/internal/photos"
	"github.com/trick77/cooking/internal/recipes"
	"github.com/trick77/cooking/internal/shopping"
	"github.com/trick77/cooking/web"
)

// Deps is everything the handlers run on.
type Deps struct {
	// Log receives the lines the handlers write.
	Log *slog.Logger
	// Dist is the built UI, served as the SPA.
	Dist fs.FS
	// Recipes and Shopping are the domain services over the same database.
	Recipes  *recipes.Service
	Shopping *shopping.Service
	// Auth signs users in and guards the writing routes.
	Auth *auth.Service
	// Photos stores the photo files; Fetch downloads photo candidates for the URL import.
	Photos *photos.Store
	Fetch  *photos.Fetcher
	// Importer turns a recipe page's address into a draft; nil turns POST /api/v1/import/url off.
	Importer *importer.Service
	// Now is the clock ("today" for the cook log); nil means time.Now.
	Now func() time.Time
	// ImportEnabled is what /me reports; New derives it from Importer (non-nil).
	ImportEnabled bool
}

// api is the handlers over one Deps.
type api struct{ d Deps }

const (
	// jsonLimit is the biggest JSON body the API reads: 1 MiB.
	jsonLimit = 1 << 20

	// The user-facing texts (German, Swiss spelling, "du"), one sentence each.
	notFoundMsg = "Nicht gefunden."
	serverMsg   = "Etwas ist schiefgelaufen. Bitte versuch es noch einmal."
	badJSONMsg  = "Das ist kein lesbares JSON."
)

// csp is DefaultCSP with the images this app shows: data: previews, blob: the upload preview, https: the import
// control step's remote photos.
const csp = "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; " +
	"frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

// New returns the server's root handler: the API under /api/v1, kit's probes, and the embedded UI on every other
// path. The access log is outermost, so a panic's line and its 500 carry the request id; the security headers sit
// outside Recover, so a 500 keeps them too. CrossOrigin refuses cross-origin browser mutations: the session cookie
// alone is no CSRF defence.
func New(d Deps) http.Handler {
	if d.Now == nil {
		d.Now = time.Now
	}
	d.ImportEnabled = d.Importer != nil
	a := &api{d: d}
	mux := http.NewServeMux()
	httpx.Health(mux, d.Log)
	mux.HandleFunc("GET /api/v1/version", a.version)
	a.routes(mux)
	mux.Handle("/", web.Handler(d.Dist, a.ogRecipe))
	return httpx.Chain(mux,
		httpx.AccessLog(d.Log, httpx.AccessLogOptions{RoutineLevel: slog.LevelInfo}),
		httpx.SecurityHeaders(csp),
		httpx.CrossOrigin,
		httpx.Recover(d.Log),
	)
}

// routes registers the API: open reads, then the writing routes behind the auth gate.
func (a *api) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/me", a.me)
	mux.HandleFunc("GET /api/v1/home", a.home)
	mux.HandleFunc("GET /api/v1/home/surprise", a.surprise)
	mux.HandleFunc("GET /api/v1/recipes", a.listRecipes)
	mux.HandleFunc("GET /api/v1/recipes/{id}", a.getRecipe)
	mux.HandleFunc("GET /api/v1/tags", a.tags)
	mux.HandleFunc("GET /api/v1/cuisines", a.cuisines)
	mux.HandleFunc("GET /api/v1/collections", a.listCollections)
	mux.HandleFunc("GET /api/v1/photos/{id}/{size}", a.getPhoto)
	mux.HandleFunc("GET /api/v1/auth/login", a.d.Auth.Login)
	mux.HandleFunc("GET /api/v1/auth/callback", a.d.Auth.Callback)

	mux.Handle("POST /api/v1/recipes", a.gated(http.HandlerFunc(a.createRecipe)))
	mux.Handle("PUT /api/v1/recipes/{id}", a.gated(http.HandlerFunc(a.updateRecipe)))
	mux.Handle("DELETE /api/v1/recipes/{id}", a.gated(http.HandlerFunc(a.deleteRecipe)))
	mux.Handle("POST /api/v1/recipes/{id}/photos", a.gated(http.HandlerFunc(a.uploadPhoto)))
	mux.Handle("DELETE /api/v1/recipes/{id}/photos/{pid}", a.gated(http.HandlerFunc(a.deletePhoto)))
	mux.Handle("PUT /api/v1/recipes/{id}/rating", a.gated(http.HandlerFunc(a.setRating)))
	mux.Handle("POST /api/v1/recipes/{id}/cooked", a.gated(http.HandlerFunc(a.addCooked)))
	mux.Handle("DELETE /api/v1/recipes/{id}/cooked/{cid}", a.gated(http.HandlerFunc(a.deleteCooked)))
	mux.Handle("POST /api/v1/collections", a.gated(http.HandlerFunc(a.createCollection)))
	mux.Handle("PUT /api/v1/collections/{id}", a.gated(http.HandlerFunc(a.renameCollection)))
	mux.Handle("DELETE /api/v1/collections/{id}", a.gated(http.HandlerFunc(a.deleteCollection)))
	mux.Handle("PUT /api/v1/collections/{id}/recipes/{rid}", a.gated(http.HandlerFunc(a.addToCollection)))
	mux.Handle("DELETE /api/v1/collections/{id}/recipes/{rid}", a.gated(http.HandlerFunc(a.removeFromCollection)))
	mux.Handle("GET /api/v1/shopping", a.gated(http.HandlerFunc(a.getShopping)))
	mux.Handle("PUT /api/v1/shopping/recipes/{rid}", a.gated(http.HandlerFunc(a.setShoppingRecipe)))
	mux.Handle("DELETE /api/v1/shopping/recipes/{rid}", a.gated(http.HandlerFunc(a.removeShoppingRecipe)))
	mux.Handle("POST /api/v1/shopping/items", a.gated(http.HandlerFunc(a.addShoppingItem)))
	mux.Handle("DELETE /api/v1/shopping/items/{iid}", a.gated(http.HandlerFunc(a.deleteShoppingItem)))
	mux.Handle("PUT /api/v1/shopping/checked", a.gated(http.HandlerFunc(a.setChecked)))
	mux.Handle("DELETE /api/v1/shopping", a.gated(http.HandlerFunc(a.clearShopping)))
	mux.Handle("POST /api/v1/import/url", a.gated(http.HandlerFunc(a.importURL)))
	// Logout is NOT behind the group gate: a session that no longer has the group must still be clearable. The
	// cross-origin middleware still stands in front of it.
	mux.HandleFunc("POST /api/v1/auth/logout", a.d.Auth.Logout)
}

// gated puts the auth gate (401/403, JSON) in front of a writing handler. Unit B3 wraps its import route the same
// way.
func (a *api) gated(next http.Handler) http.Handler { return a.d.Auth.Require(next) }

// version answers the version route (GET /api/v1/version).
func (a *api) version(w http.ResponseWriter, _ *http.Request) {
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"version": version.String()})
}

// ogRecipe is the shell's og: lookup for /rezepte/{id}: title, description and first photo.
func (a *api) ogRecipe(ctx context.Context, id int64) (web.Recipe, bool) {
	rec, err := a.d.Recipes.Get(ctx, id, false)
	if err != nil {
		return web.Recipe{}, false
	}
	out := web.Recipe{Title: rec.Title, Description: rec.Description}
	if len(rec.Photos) > 0 {
		id := rec.Photos[0].ID
		out.PhotoID = &id
	}
	return out, true
}

// now is the injected clock.
func (a *api) now() time.Time { return a.d.Now() }

// fail maps a service error to its response: a ValidationError 400, a duplicate source 409, ErrNotFound 404, else a
// logged 500 with a fixed phrase.
func (a *api) fail(w http.ResponseWriter, r *http.Request, err error) {
	var vr *recipes.ValidationError
	if errors.As(err, &vr) {
		httpx.WriteError(w, http.StatusBadRequest, german(vr.Message))
		return
	}
	var vs *shopping.ValidationError
	if errors.As(err, &vs) {
		httpx.WriteError(w, http.StatusBadRequest, german(vs.Message))
		return
	}
	var dup *recipes.DuplicateSourceError
	if errors.As(err, &dup) {
		a.duplicateOf(w, dup.Ref)
		return
	}
	if errors.Is(err, recipes.ErrNotFound) || errors.Is(err, shopping.ErrNotFound) {
		httpx.WriteError(w, http.StatusNotFound, german(err.Error()))
		return
	}
	httpx.ServerError(w, r, err, serverMsg)
}

// duplicateOf answers 409 naming the recipe already carrying the source URL.
func (a *api) duplicateOf(w http.ResponseWriter, ref recipes.Ref) {
	httpx.WriteJSON(w, http.StatusConflict, map[string]recipes.Ref{"duplicate_of": ref})
}

// similar answers 409 listing the recipes that look like the one being saved.
func (a *api) similar(w http.ResponseWriter, refs []recipes.Ref) {
	httpx.WriteJSON(w, http.StatusConflict, map[string][]recipes.Ref{"similar": refs})
}

// notFound answers the 404 of a route whose id or size means nothing here.
func (a *api) notFound(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusNotFound, notFoundMsg)
}

// german is a service error message as one of the API's sentences: capitalised, with its full stop.
func german(msg string) string {
	msg = strings.TrimSpace(msg)
	if msg == "" {
		return serverMsg
	}
	r := []rune(msg)
	r[0] = unicode.ToUpper(r[0])
	out := string(r)
	if !strings.HasSuffix(out, ".") {
		out += "."
	}
	return out
}

// pathID reads the path value name as a positive integer; anything else is answered with a 404 and false.
func (a *api) pathID(w http.ResponseWriter, r *http.Request, name string) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue(name), 10, 64)
	if err != nil || id < 1 {
		a.notFound(w)
		return 0, false
	}
	return id, true
}

// intQuery parses q's optional name as an integer in [min, max] (max 0: no ceiling). A value that is neither absent
// nor a fitting number is answered with a 400 and false.
func (a *api) intQuery(w http.ResponseWriter, q url.Values, name string, min, max int) (int, bool) {
	v := strings.TrimSpace(q.Get(name))
	if v == "" {
		return 0, true
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < min || (max > 0 && n > max) {
		httpx.WriteError(w, http.StatusBadRequest, german("Der Wert von "+name+" ist keine passende Zahl"))
		return 0, false
	}
	return n, true
}

// decode reads the request's JSON body (1 MiB) and answers 400 or 413 itself when it does not parse.
func (a *api) decode(w http.ResponseWriter, r *http.Request, dst any) bool {
	return httpx.DecodeJSONWith(w, r, dst, jsonLimit, httpx.DecodeOptions{BadRequest: badJSONMsg})
}
