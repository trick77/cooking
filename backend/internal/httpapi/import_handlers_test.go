package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/trick77/toolkit/llmwire/llmwiretest"

	"github.com/trick77/cooking/internal/importer"
	"github.com/trick77/cooking/internal/llm"
	"github.com/trick77/cooking/internal/recipes"
)

// importPage is what the injected fetcher answers: a page with a schema.org recipe.
const importPage = `<html><head>
<script type="application/ld+json">{"@type":"Recipe","name":"Chocolate Cake","image":"https://cdn.example.com/cake.jpg"}</script>
</head><body>Chocolate Cake</body></html>`

// importDraft is what the fake model answers.
const importDraft = `{"is_recipe": true, "title": "Schokoladenkuchen", "description": "", "cuisine": "",
	"servings": 8, "prep_min": 0, "cook_min": 0, "total_min": 0, "seasons": [], "tags": [],
	"ingredients": [{"amount": 250, "unit": "g", "name": "Mehl", "note": "", "section": "Vorrat"}],
	"steps": [], "translated": true}`

// newImportFixtureWith is the API with the import on, backed by the fake model and the given page fetcher.
func newImportFixtureWith(t *testing.T, fetch importer.PageFetcher) (*fixture, *llmwiretest.Server) {
	t.Helper()
	srv := llmwiretest.NewServer(t)
	d := newDeps(t, theNow, built)
	client, err := llm.NewWithClient(srv.Client(), llmwiretest.ChatModel)
	if err != nil {
		t.Fatalf("llm.NewWithClient: %v", err)
	}
	d.Importer = importer.New(d.Recipes, client, fetch, nil, d.Log)
	return &fixture{t: t, handler: New(d), recipes: d.Recipes, now: theNow}, srv
}

// newImportFixture is newImportFixtureWith over a page that always answers importPage.
func newImportFixture(t *testing.T) (*fixture, *llmwiretest.Server) {
	t.Helper()
	return newImportFixtureWith(t, func(context.Context, string) ([]byte, string, error) {
		return []byte(importPage), "text/html; charset=utf-8", nil
	})
}

func TestImportRoute_requiresSession(t *testing.T) {
	f, srv := newImportFixture(t)
	srv.SetReply(importDraft)
	rec := f.do(http.MethodPost, "/api/v1/import/url", `{"url":"https://example.com/kuchen"}`, false, nil)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("guest POST /import/url = %d, want 401", rec.Code)
	}
}

func TestImportRoute_off(t *testing.T) {
	f := newFixture(t, theNow) // no importer
	rec := f.do(http.MethodPost, "/api/v1/import/url", `{"url":"https://example.com/kuchen"}`, true, nil)
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), "Der Import ist nicht eingerichtet.") {
		t.Errorf("off POST /import/url = %d %s, want 503 and the German message", rec.Code, rec.Body.String())
	}
	me := f.do(http.MethodGet, "/api/v1/me", "", true, nil)
	if !strings.Contains(me.Body.String(), `"import":false`) {
		t.Errorf("/me = %s, want import:false", me.Body.String())
	}
}

func TestImportRoute_draft(t *testing.T) {
	f, srv := newImportFixture(t)
	srv.SetReply(importDraft)

	me := f.do(http.MethodGet, "/api/v1/me", "", true, nil)
	if !strings.Contains(me.Body.String(), `"import":true`) {
		t.Errorf("/me = %s, want import:true", me.Body.String())
	}

	rec := f.do(http.MethodPost, "/api/v1/import/url", `{"url":"https://example.com/kuchen"}`, true, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /import/url = %d %s, want 200", rec.Code, rec.Body.String())
	}
	for _, want := range []string{`"draft"`, "Schokoladenkuchen", "https://cdn.example.com/cake.jpg"} {
		if !strings.Contains(rec.Body.String(), want) {
			t.Errorf("body = %s, want it to carry %s", rec.Body.String(), want)
		}
	}
	// The import saved nothing: the draft is the caller's to create.
	if list, err := f.recipes.List(context.Background(), recipes.Filter{}); err != nil || len(list) != 0 {
		t.Errorf("List = %v, %v, want the collection empty", list, err)
	}
}

func TestImportRoute_duplicate(t *testing.T) {
	f, srv := newImportFixture(t)
	srv.SetReply(importDraft)
	if _, err := f.recipes.Create(context.Background(),
		recipes.RecipeInput{Title: "Schokoladenkuchen", SourceURL: "https://example.com/kuchen"}); err != nil {
		t.Fatalf("Create: %v", err)
	}

	rec := f.do(http.MethodPost, "/api/v1/import/url",
		`{"url":"https://example.com/kuchen/?utm_source=nl"}`, true, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /import/url = %d %s, want 200", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"duplicate_of"`) ||
		!strings.Contains(rec.Body.String(), "Schokoladenkuchen") ||
		strings.Contains(rec.Body.String(), `"draft"`) {
		t.Errorf("body = %s, want duplicate_of and no draft", rec.Body.String())
	}
}

func TestImportRoute_errorMapping(t *testing.T) {
	// A bad address is the caller's fault.
	f, srv := newImportFixture(t)
	srv.SetReply(importDraft)
	rec := f.do(http.MethodPost, "/api/v1/import/url", `{"url":"nonsense"}`, true, nil)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "Das ist keine gültige Adresse.") {
		t.Errorf("bad url = %d %s, want 400 and the German message", rec.Code, rec.Body.String())
	}

	// A page that will not load.
	f, srv = newImportFixtureWith(t, func(context.Context, string) ([]byte, string, error) {
		return nil, "", errors.New("nope")
	})
	srv.SetReply(importDraft)
	rec = f.do(http.MethodPost, "/api/v1/import/url", `{"url":"https://example.com/kuchen"}`, true, nil)
	if rec.Code != http.StatusBadGateway || !strings.Contains(rec.Body.String(), "Die Seite liess sich nicht laden.") {
		t.Errorf("load failure = %d %s, want 502 and the German message", rec.Code, rec.Body.String())
	}

	// A model that answers nothing useful.
	f, srv = newImportFixture(t)
	for _, tc := range []struct {
		reply string
		code  int
		msg   string
	}{
		{"i am no json", http.StatusBadGateway, "Das Rezept liess sich nicht lesen. Bitte versuch es noch einmal."},
		{`{"is_recipe": false, "title": "", "ingredients": []}`, http.StatusUnprocessableEntity,
			"Auf dieser Seite habe ich kein Rezept gefunden."},
	} {
		srv.SetReply(tc.reply)
		rec = f.do(http.MethodPost, "/api/v1/import/url", `{"url":"https://example.com/kuchen"}`, true, nil)
		if rec.Code != tc.code || !strings.Contains(rec.Body.String(), tc.msg) {
			t.Errorf("reply %q = %d %s, want %d and %q", tc.reply, rec.Code, rec.Body.String(), tc.code, tc.msg)
		}
	}

	// A body that is no JSON.
	rec = f.do(http.MethodPost, "/api/v1/import/url", `{"url":`, true, nil)
	if rec.Code != http.StatusBadRequest {
		t.Errorf("junk body = %d, want 400", rec.Code)
	}
}
