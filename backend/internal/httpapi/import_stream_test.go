package httpapi

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/trick77/toolkit/llmwire/llmwiretest"

	"github.com/trick77/cooking/internal/importer"
	"github.com/trick77/cooking/internal/llm"
	"github.com/trick77/cooking/internal/recipes"
)

// acceptStream is the header of a caller that wants the progress lines.
var acceptStream = map[string]string{"Accept": ndjsonType}

const importBody = `{"url":"https://example.com/kuchen"}`

// events parses a streamed answer, one JSON object per line.
func events(t *testing.T, body string) []importEvent {
	t.Helper()
	var out []importEvent
	for line := range strings.Lines(body) {
		var ev importEvent
		if err := json.Unmarshal([]byte(line), &ev); err != nil {
			t.Fatalf("line %q: %v", line, err)
		}
		out = append(out, ev)
	}
	return out
}

func TestImportStream_draft(t *testing.T) {
	f, srv := newImportFixture(t)
	srv.SetReply(importDraft)
	rec := f.do(http.MethodPost, "/api/v1/import/url", importBody, true, acceptStream)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != ndjsonType {
		t.Fatalf("streamed import = %d %q, want 200 %s", rec.Code, rec.Header().Get("Content-Type"), ndjsonType)
	}
	got := events(t, rec.Body.String())
	if len(got) != 4 {
		t.Fatalf("events = %s, want three progress lines and the result", rec.Body.String())
	}
	for i, want := range []importer.Progress{
		{Stage: importer.StageFetch},
		{Stage: importer.StageRead, Title: "Chocolate Cake"},
		{Stage: importer.StageWrite, Title: "Chocolate Cake", Ingredients: 1},
	} {
		if got[i].Progress == nil || *got[i].Progress != want {
			t.Errorf("event %d = %+v, want progress %+v", i, got[i].Progress, want)
		}
	}
	if last := got[3]; last.Result == nil || last.Result.Draft == nil || last.Result.Draft.Title != "Schokoladenkuchen" {
		t.Errorf("last event = %+v, want the draft", last)
	}
}

// The progress is out while the model is still at work, not buffered up to the end.
func TestImportStream_isFlushed(t *testing.T) {
	f, srv := newImportFixture(t)
	srv.SetReply(importDraft)
	_, release := srv.Hold()
	defer release()
	app := httptest.NewServer(f.handler)
	defer app.Close()

	req, err := http.NewRequestWithContext(context.Background(), http.MethodPost, app.URL+"/api/v1/import/url",
		strings.NewReader(importBody))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Accept", ndjsonType)
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(f.session())
	resp, err := app.Client().Do(req) //nolint:gosec // the test's own loopback URL
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()

	lines := bufio.NewScanner(resp.Body)
	for _, stage := range []string{importer.StageFetch, importer.StageRead} {
		if !lines.Scan() || !strings.Contains(lines.Text(), stage) {
			t.Fatalf("line = %q (%v), want stage %s while the model is held", lines.Text(), lines.Err(), stage)
		}
	}
	release()
	last := ""
	for lines.Scan() {
		last = lines.Text()
	}
	if !strings.Contains(last, `"result"`) {
		t.Errorf("last line = %q, want the result", last)
	}
}

// What is settled before any work starts is a plain answer for a streaming caller too.
func TestImportStream_plainAnswers(t *testing.T) {
	f, srv := newImportFixture(t)
	srv.SetReply(importDraft)
	rec := f.do(http.MethodPost, "/api/v1/import/url", `{"url":"nonsense"}`, true, acceptStream)
	if rec.Code != http.StatusBadRequest {
		t.Errorf("bad url = %d, want 400", rec.Code)
	}
	if _, err := f.recipes.Create(context.Background(),
		recipes.RecipeInput{Title: "Kuchen", SourceURL: "https://example.com/kuchen"}); err != nil {
		t.Fatalf("Create: %v", err)
	}
	rec = f.do(http.MethodPost, "/api/v1/import/url", importBody, true, acceptStream)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") == ndjsonType ||
		!strings.Contains(rec.Body.String(), `"duplicate_of"`) {
		t.Errorf("duplicate = %d %s, want a plain duplicate_of", rec.Code, rec.Body.String())
	}
}

// A failure after the first line is the last line, and its cause is logged.
func TestImportStream_errorIsLogged(t *testing.T) {
	var logs bytes.Buffer
	srv := llmwiretest.NewServer(t)
	client, err := llm.NewWithClient(srv.Client(), llmwiretest.ChatModel)
	if err != nil {
		t.Fatalf("llm.NewWithClient: %v", err)
	}
	d := newDeps(t, theNow, built)
	d.Log = slog.New(slog.NewTextHandler(&logs, nil))
	d.Importer = importer.New(d.Recipes, client, func(context.Context, string) ([]byte, string, error) {
		return nil, "", errors.New("connection refused by test")
	}, nil, d.Log)
	f := &fixture{t: t, handler: New(d), recipes: d.Recipes, now: theNow}

	rec := f.do(http.MethodPost, "/api/v1/import/url", importBody, true, acceptStream)
	got := events(t, rec.Body.String())
	last := got[len(got)-1]
	if last.Status != http.StatusBadGateway || last.Error != "Die Seite liess sich nicht laden." {
		t.Errorf("last event = %+v, want the 502 and its German message", last)
	}
	if !strings.Contains(logs.String(), "connection refused by test") {
		t.Errorf("log = %s, want the cause", logs.String())
	}
}
