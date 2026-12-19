package importer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/trick77/toolkit/llmwire/llmwiretest"

	"github.com/trick77/cooking/internal/llm"
	"github.com/trick77/cooking/internal/recipes"
	"github.com/trick77/cooking/internal/store"
)

// germanDraft is what the fake model answers: the German, metric draft the page's English US-units recipe becomes.
const germanDraft = `{
	"is_recipe": true,
	"title": "Schokoladenkuchen",
	"description": "Saftig und schokoladig.",
	"cuisine": "amerikanisch",
	"servings": 8,
	"prep_min": 20,
	"cook_min": 40,
	"total_min": 60,
	"seasons": [],
	"tags": ["kuchen", "süss"],
	"ingredients": [
		{"amount": 250, "unit": "g", "name": "Mehl", "note": "", "section": "Brot & Backwaren"},
		{"amount": null, "unit": "", "name": "Prise Salz", "note": "", "section": "Vorrat"}
	],
	"steps": [{"text": "Teig rühren", "timer_min": 5}],
	"translated": true
}`

// fixture is one import setup: a recipe service on a temp database, a fake model and a fake recipe page.
type fixture struct {
	svc     *Service
	recipes *recipes.Service
	llmSrv  *llmwiretest.Server
	pageSrv *httptest.Server
	hits    atomic.Int64
}

// newFixture serves page at a local URL and wires the importer to the fake model and a plain fetcher (the default
// one refuses loopback by design).
func newFixture(t *testing.T, page string) *fixture {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "cooking.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	recipeSvc := recipes.New(db)

	f := &fixture{recipes: recipeSvc, llmSrv: llmwiretest.NewServer(t)}
	f.pageSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.hits.Add(1)
		if r.URL.Path == "/missing" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html")
		_, _ = io.WriteString(w, page)
	}))
	t.Cleanup(f.pageSrv.Close)

	client, err := llm.NewWithClient(f.llmSrv.Client(), llmwiretest.ChatModel)
	if err != nil {
		t.Fatalf("llm.NewWithClient: %v", err)
	}
	f.svc = New(recipeSvc, client, localFetcher())
	return f
}

// localFetcher reads a page the plain HTTP way: webfetch's SSRF guard refuses the loopback test server.
func localFetcher() PageFetcher {
	return func(ctx context.Context, rawURL string) ([]byte, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
		if err != nil {
			return nil, err
		}
		resp, err := http.DefaultClient.Do(req) //nolint:gosec // the test's own loopback URL
		if err != nil {
			return nil, err
		}
		defer func() { _ = resp.Body.Close() }()
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("status %d", resp.StatusCode)
		}
		return io.ReadAll(resp.Body)
	}
}

// import runs one import against the fixture's page root.
func (f *fixture) importPage(t *testing.T, path string) (Result, error) {
	t.Helper()
	return f.svc.Import(context.Background(), f.pageSrv.URL+path)
}

// requestText is everything the fake model received, for "did the page reach it" assertions.
func (f *fixture) requestText(t *testing.T) string {
	t.Helper()
	raw, err := json.Marshal(f.llmSrv.Last().Body)
	if err != nil {
		t.Fatalf("marshal request: %v", err)
	}
	return string(raw)
}

const jsonLDPage = `<!doctype html><html><head>
<title>Chocolate Cake</title>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Recipe","name":"Chocolate Cake",
 "recipeIngredient":["2 cups flour","1 cup sugar"],
 "image":["https://cdn.example.com/cake.jpg", {"url":"/rel.jpg"}, "https://cdn.example.com/cake.jpg"],
 "recipeInstructions":[{"text":"Bake at 350 F"}]}
</script>
<meta property="og:image" content="https://cdn.example.com/og-cake.jpg">
</head><body><h1>Chocolate Cake</h1><p>An American classic.</p></body></html>`

func TestImport_jsonLD(t *testing.T) {
	f := newFixture(t, jsonLDPage)
	f.llmSrv.SetReply(germanDraft)

	res, err := f.importPage(t, "/cake")
	if err != nil {
		t.Fatalf("Import: %v", err)
	}
	if res.DuplicateOf != nil {
		t.Errorf("DuplicateOf = %+v, want none", res.DuplicateOf)
	}
	draft := res.Draft
	if draft == nil {
		t.Fatalf("Result = %+v, want a draft", res)
	}
	// The draft is what the model said, in German and metric ...
	if draft.Title != "Schokoladenkuchen" || draft.Servings != 8 || len(draft.Ingredients) != 2 ||
		draft.Ingredients[0].Unit != "g" || *draft.Ingredients[0].Amount != 250 || draft.Ingredients[0].Section != "Brot & Backwaren" {
		t.Errorf("draft = %+v, want the model's German metric answer", draft)
	}
	if len(draft.Steps) != 1 || draft.Steps[0].TimerMin == nil || *draft.Steps[0].TimerMin != 5 {
		t.Errorf("steps = %+v, want the model's step with its timer", draft.Steps)
	}
	// ... with the given address and the page's own photos, absolute and de-duplicated.
	if draft.SourceURL != f.pageSrv.URL+"/cake" {
		t.Errorf("source_url = %q, want the given address", draft.SourceURL)
	}
	wantImages := []string{
		"https://cdn.example.com/cake.jpg",
		f.pageSrv.URL + "/rel.jpg",
		"https://cdn.example.com/og-cake.jpg",
	}
	if strings.Join(draft.ImageURLs, ",") != strings.Join(wantImages, ",") {
		t.Errorf("image_urls = %v, want %v", draft.ImageURLs, wantImages)
	}

	// The model saw the JSON-LD and was asked for a JSON schema.
	req := f.requestText(t)
	for _, want := range []string{"Chocolate Cake", "@type", "json_schema", "2 cups flour"} {
		if !strings.Contains(req, want) {
			t.Errorf("request = %s, want it to carry %s", req, want)
		}
	}
}

func TestImport_graphAndArray(t *testing.T) {
	for _, tc := range []struct{ name, page string }{
		{"graph", `{"@context":"https://schema.org","@graph":[
			{"@type":"WebPage","name":"Page"},
			{"@type":["Recipe"],"name":"Graphensuppe","recipeIngredient":["1 TL Salz"]}]}`},
		{"array", `[
			{"@type":"WebSite","name":"Site"},
			{"@type":"Recipe","name":"Arraysuppe","recipeIngredient":["1 TL Salz"],"mainEntity":{"@type":"Recipe","name":"Nested","recipeIngredient":["x"]}}]`},
		{"mainEntity", `{"@type":"WebPage","mainEntity":{"@type":"Recipe","name":"NestedSuppe","recipeIngredient":["1 TL Salz"]}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t, "<html><head><script type=\"application/ld+json\">"+tc.page+"</script></head><body>x</body></html>")
			f.llmSrv.SetReply(germanDraft)
			if _, err := f.importPage(t, "/"); err != nil {
				t.Fatalf("Import: %v", err)
			}
			if req := f.requestText(t); !strings.Contains(req, "recipeIngredient") {
				t.Errorf("request = %s, want the JSON-LD recipe", req)
			}
		})
	}
}

func TestImport_pageTextWithoutJSONLD(t *testing.T) {
	f := newFixture(t, `<html><head><script>var x = 1;</script><style>body{}</style></head>
		<body><nav>Home | About</nav><h1>Tomatensuppe mit Fenchel</h1>
		<p>Fenchel schneiden und dünsten. Tomaten dazu.</p><footer>Copyright</footer></body></html>`)
	f.llmSrv.SetReply(germanDraft)

	if _, err := f.importPage(t, "/"); err != nil {
		t.Fatalf("Import: %v", err)
	}
	req := f.requestText(t)
	for _, want := range []string{"Tomatensuppe mit Fenchel", "Fenchel schneiden"} {
		if !strings.Contains(req, want) {
			t.Errorf("request = %s, want it to carry the page text %q", req, want)
		}
	}
	for _, unwanted := range []string{"var x", "Home | About", "Copyright", "@type"} {
		if strings.Contains(req, unwanted) {
			t.Errorf("request = %s, want no %q (scripts, chrome and markup stay out)", req, unwanted)
		}
	}
}

func TestImport_duplicate(t *testing.T) {
	f := newFixture(t, jsonLDPage)
	f.llmSrv.SetReply(germanDraft)

	first, err := f.importPage(t, "/cake")
	if err != nil {
		t.Fatalf("Import: %v", err)
	}
	if first.Draft == nil {
		t.Fatalf("first Import = %+v, want a draft", first)
	}
	// Save the draft the way the API would.
	if _, err := f.recipes.Create(context.Background(), *first.Draft); err != nil {
		t.Fatalf("Create: %v", err)
	}
	pageHits, llmCalls := f.hits.Load(), int64(len(f.llmSrv.Requests()))

	// The same address again: the recipe that holds it, no page, no model.
	for _, path := range []string{"/cake", "/cake/?utm_source=newsletter&fbclid=abc"} {
		res, err := f.importPage(t, path)
		if err != nil {
			t.Fatalf("Import(%s): %v", path, err)
		}
		if res.Draft != nil || res.DuplicateOf == nil {
			t.Errorf("Import(%s) = %+v, want DuplicateOf and no draft", path, res)
		}
		if res.DuplicateOf.Title != "Schokoladenkuchen" {
			t.Errorf("DuplicateOf = %+v, want the saved recipe", res.DuplicateOf)
		}
	}
	if got := f.hits.Load(); got != pageHits {
		t.Errorf("page requests = %d, want no further one (%d)", got, pageHits)
	}
	if got := int64(len(f.llmSrv.Requests())); got != llmCalls {
		t.Errorf("model calls = %d, want no further one (%d)", got, llmCalls)
	}
}

func TestImport_similar(t *testing.T) {
	f := newFixture(t, jsonLDPage)
	f.llmSrv.SetReply(germanDraft)
	same := f.recipes
	if _, err := same.Create(context.Background(), recipes.RecipeInput{Title: "Schokoladenkuchen"}); err != nil {
		t.Fatalf("Create: %v", err)
	}

	res, err := f.importPage(t, "/cake")
	if err != nil {
		t.Fatalf("Import: %v", err)
	}
	if res.Draft == nil {
		t.Fatal("Import = no draft, want one beside the similar list")
	}
	if len(res.Similar) != 1 || res.Similar[0].Title != "Schokoladenkuchen" {
		t.Errorf("Similar = %+v, want the same-titled recipe", res.Similar)
	}
}

func TestImport_savesNothing(t *testing.T) {
	f := newFixture(t, jsonLDPage)
	f.llmSrv.SetReply(germanDraft)
	if _, err := f.importPage(t, "/cake"); err != nil {
		t.Fatalf("Import: %v", err)
	}
	list, err := f.recipes.List(context.Background(), recipes.Filter{})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(list) != 0 {
		t.Errorf("List = %+v, want the collection still empty", list)
	}
}

func TestImport_noRecipe(t *testing.T) {
	f := newFixture(t, jsonLDPage)
	for _, reply := range []string{
		`{"is_recipe": false, "title": "", "ingredients": []}`,
		`{"is_recipe": true, "title": "  ", "ingredients": [{"name": "x"}]}`,
		`{"is_recipe": true, "title": "Suppe", "ingredients": []}`,
	} {
		f.llmSrv.SetReply(reply)
		if _, err := f.importPage(t, "/cake"); !errors.Is(err, ErrNoRecipe) {
			t.Errorf("Import(%s) = %v, want ErrNoRecipe", reply, err)
		}
	}
}

func TestImport_modelFailures(t *testing.T) {
	f := newFixture(t, jsonLDPage)
	f.llmSrv.SetReply("i am no json")
	if _, err := f.importPage(t, "/cake"); !errors.Is(err, ErrRead) {
		t.Errorf("Import(junk) = %v, want ErrRead", err)
	}
	f.llmSrv.SetReply(germanDraft)
	f.llmSrv.SetError(500, "boom")
	if _, err := f.importPage(t, "/cake"); !errors.Is(err, ErrRead) {
		t.Errorf("Import(failing model) = %v, want ErrRead", err)
	}
}

func TestImport_loadFailures(t *testing.T) {
	f := newFixture(t, jsonLDPage)
	f.llmSrv.SetReply(germanDraft)
	if _, err := f.importPage(t, "/missing"); !errors.Is(err, ErrLoad) {
		t.Errorf("Import(404) = %v, want ErrLoad", err)
	}
	for _, raw := range []string{"", "nonsense", "ftp://example.com/x", "https://"} {
		if _, err := f.svc.Import(context.Background(), raw); !errors.Is(err, ErrInvalidURL) {
			t.Errorf("Import(%q) = %v, want ErrInvalidURL", raw, err)
		}
	}
}

func TestNewPageFetcher(t *testing.T) {
	fetch := NewPageFetcher()
	if _, err := fetch(context.Background(), ""); err == nil {
		t.Error("fetch(empty) = nil, want an error")
	}
	if _, err := fetch(context.Background(), "not a url"); err == nil {
		t.Error("fetch(not a url) = nil, want an error")
	}
}
