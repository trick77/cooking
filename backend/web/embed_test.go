package web

import (
	"context"
	"html"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/trick77/ship/kit/spa"
)

const shellDoc = `<!doctype html>
<html lang="de-CH">
  <head>
    <meta charset="UTF-8" />
    <title>Cooking</title>
  </head>
  <body><div id="root"></div></body>
</html>`

var built = fstest.MapFS{"index.html": {Data: []byte(shellDoc)}}

func serve(h http.Handler, path string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec
}

// A file at the dist root must come back as itself with its own type, never as the shell.
func TestHandler_rootFileIsServedAsItself(t *testing.T) {
	h := Handler(fstest.MapFS{"index.html": {Data: []byte("INDEX")}, "icon.svg": {Data: []byte("<svg/>")}}, nil)
	rec := serve(h, "/icon.svg")
	if rec.Code != http.StatusOK || rec.Body.String() != "<svg/>" {
		t.Fatalf("/icon.svg = %d %q, want 200 and the file", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "image/svg+xml" {
		t.Errorf("/icon.svg Content-Type = %q, want image/svg+xml", ct)
	}
}

// The embedded dist is either a real build or only .gitkeep: both must serve /, one way or the other.
func TestDist_servesEitherState(t *testing.T) {
	rec := serve(Handler(Dist(), nil), "/")
	want := http.StatusServiceUnavailable
	if spa.Built(Dist()) {
		want = http.StatusOK
	}
	if rec.Code != want {
		t.Errorf("/ = %d, want %d (built: %v)", rec.Code, want, spa.Built(Dist()))
	}
}

func TestShellRoute(t *testing.T) {
	for _, tc := range []struct {
		path string
		want bool
	}{
		{"/", true},
		{"/rezepte", true},
		{"/rezepte/5", true},
		{"/rezepte/5/kochen", true},
		{"/rezepte/5/bearbeiten", true},
		{"/neu", true},
		{"/sammlungen/3", true},
		{"/einkauf", true},
		{"/rezepte/abc", false},
		{"/rezepte/5/kochen/heiss", false},
		{"/rezepte/5/xyz", false},
		{"/sammlungen/3/extra", false},
		{"/sammlungen/abc", false},
		{"/foo", false},
		{"/einkauf/", false},
		{"/api/v1/recipes", false},
	} {
		if got := shellRoute(tc.path); got != tc.want {
			t.Errorf("shellRoute(%q) = %v, want %v", tc.path, got, tc.want)
		}
	}
}

// lookupFor answers one recipe (id 5), the way httpapi wires the service.
func lookupFor(recipe Recipe, exists bool) func(context.Context, int64) (Recipe, bool) {
	return func(_ context.Context, id int64) (Recipe, bool) {
		return recipe, id == 5 && exists
	}
}

func TestOG_injects(t *testing.T) {
	photo := int64(9)
	title := `Tomatensuppe "<>&`
	lookup := lookupFor(Recipe{Title: title, Description: "Feine Suppe.", PhotoID: &photo}, true)
	h := Handler(built, lookup)
	rec := serve(h, "/rezepte/5")
	if rec.Code != http.StatusOK {
		t.Fatalf("/rezepte/5 = %d, want 200", rec.Code)
	}
	body := rec.Body.String()
	esc := html.EscapeString(title) // the only safe way to spell it: the harness eats raw entities
	for _, want := range []string{
		`<meta property="og:title" content="` + esc + `">`,
		`<meta property="og:type" content="article">`,
		`<meta property="og:site_name" content="Cooking">`,
		`<meta property="og:url" content="http://example.com/rezepte/5">`,
		`<meta property="og:description" content="Feine Suppe.">`,
		`<meta property="og:image" content="http://example.com/api/v1/photos/9/large">`,
		`<title>` + esc + titleSuffix + `</title>`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("shell =\n%s\nwant it to contain %s", body, want)
		}
	}
	if strings.Contains(body, title) {
		t.Error("the title reached the shell unescaped")
	}
}

func TestOG_noPhoto(t *testing.T) {
	h := Handler(built, lookupFor(Recipe{Title: "Suppe"}, true))
	body := serve(h, "/rezepte/5").Body.String()
	if strings.Contains(body, "og:image") {
		t.Error("a recipe without photo must have no og:image")
	}
	if !strings.Contains(body, `og:title" content="Suppe">`) {
		t.Error("og:title missing")
	}
}

func TestOG_unknownRecipeIsPlainShell(t *testing.T) {
	h := Handler(built, lookupFor(Recipe{}, false))
	body := serve(h, "/rezepte/5").Body.String()
	if strings.Contains(body, "og:") || !strings.Contains(body, "<title>Cooking</title>") {
		t.Errorf("shell =\n%s\nwant the plain shell", body)
	}
}

func TestOG_onlyTheRecipePage(t *testing.T) {
	h := Handler(built, lookupFor(Recipe{Title: "Suppe"}, true))
	for _, path := range []string{"/", "/einkauf", "/rezepte/5/kochen", "/rezepte"} {
		body := serve(h, path).Body.String()
		if strings.Contains(body, "og:title") {
			t.Errorf("%s got og: tags, want the plain shell", path)
		}
	}
}

func TestOG_forwardedProto(t *testing.T) {
	h := Handler(built, lookupFor(Recipe{Title: "Suppe"}, true))
	req := httptest.NewRequest(http.MethodGet, "/rezepte/5", nil)
	req.Header.Set("X-Forwarded-Proto", "https")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if !strings.Contains(rec.Body.String(), `og:url" content="https://example.com/rezepte/5">`) {
		t.Errorf("shell =\n%s\nwant an https og:url", rec.Body.String())
	}
}

func TestOG_descriptionShortened(t *testing.T) {
	long := strings.Repeat("Suppe ", 100) // way past ogDescriptionMax
	h := Handler(built, lookupFor(Recipe{Title: "Suppe", Description: long}, true))
	body := serve(h, "/rezepte/5").Body.String()
	m := regexp.MustCompile(`og:description" content="([^"]*)"`).FindStringSubmatch(body)
	if m == nil {
		t.Fatalf("no og:description in\n%s", body)
	}
	if len([]rune(m[1])) > ogDescriptionMax+1 {
		t.Errorf("og:description = %d runes, want at most %d", len([]rune(m[1])), ogDescriptionMax+1)
	}
	if !strings.HasSuffix(m[1], "…") {
		t.Errorf("og:description = %q, want an ellipsis", m[1])
	}
}

func TestOG_titleWithDollars(t *testing.T) {
	// A title with regexp replacement markers must reach the shell as itself: "$1" is a recipe's name, not a group.
	title := `Suppe $1 $& $name`
	h := Handler(built, lookupFor(Recipe{Title: title}, true))
	body := serve(h, "/rezepte/5").Body.String()
	if !strings.Contains(body, "<title>"+html.EscapeString(title)+titleSuffix+"</title>") {
		t.Errorf("shell =\n%s\nwant the title untouched (escaped only)", body)
	}
	// The replacement must not have eaten the regexp groups.
	if strings.Contains(body, "<title>Suppe  – Cooking") || strings.Contains(body, "<title>Suppe  ") {
		t.Errorf("shell =\n%s\nwant no expanded replacement markers", body)
	}
}

// TestHandler_cookQuery: the shell routes match on the path only — the cook
// route's servings query (?p=8) must still get the shell.
func TestHandler_cookQuery(t *testing.T) {
	h := Handler(built, lookupFor(Recipe{}, true))
	rec := serve(h, "/rezepte/5/kochen?p=8")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "<title>Cooking</title>") {
		t.Errorf("/rezepte/5/kochen?p=8 = %d, want the shell", rec.Code)
	}
}

func TestHandler_unknownRouteIs404(t *testing.T) {
	h := Handler(built, lookupFor(Recipe{}, true))
	if rec := serve(h, "/foo"); rec.Code != http.StatusNotFound {
		t.Errorf("/foo = %d, want 404", rec.Code)
	}
	if rec := serve(h, "/einkauf"); rec.Code != http.StatusOK {
		t.Errorf("/einkauf = %d, want the shell", rec.Code)
	}
}
