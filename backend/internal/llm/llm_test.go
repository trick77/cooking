package llm

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/trick77/toolkit/llmwire"
	"github.com/trick77/toolkit/llmwire/llmwiretest"
)

// testSchema is the schema the round-trip asks for.
var testSchema = map[string]any{
	"type":       "object",
	"properties": map[string]any{"title": map[string]any{"type": "string"}},
	"required":   []any{"title"},
}

func TestNew_bootCheck(t *testing.T) {
	srv := llmwiretest.NewServer(t)
	cfg := llmwire.Config{Registry: llmwiretest.Registry(), Lookup: srv.Lookup}

	// A model that answers JSON schemas passes the boot check ...
	if _, err := New(llmwiretest.ChatModel, cfg); err != nil {
		t.Fatalf("New: %v, want no error", err)
	}
	// ... one that does not fails it at boot, and so does an unknown one.
	if _, err := New(llmwiretest.BudgetModel, cfg); err == nil {
		t.Error("New(model without json_schema) = nil, want a boot error")
	}
	if _, err := New("no-such-model", cfg); err == nil {
		t.Error("New(unknown model) = nil, want an error")
	}
	if _, err := NewWithClient(srv.Client(), llmwiretest.BudgetModel); err == nil {
		t.Error("NewWithClient(model without json_schema) = nil, want a boot error")
	}
}

func TestJSON(t *testing.T) {
	srv := llmwiretest.NewServer(t)
	c, err := NewWithClient(srv.Client(), llmwiretest.ChatModel)
	if err != nil {
		t.Fatalf("NewWithClient: %v", err)
	}
	srv.SetReply(`{"title":"Suppe"}`)

	var out struct {
		Title string `json:"title"`
	}
	var written strings.Builder
	if err := c.JSON(context.Background(), "system text", "user text", "draft", testSchema, &out,
		func(delta string) { written.WriteString(delta) }); err != nil {
		t.Fatalf("JSON: %v", err)
	}
	if out.Title != "Suppe" {
		t.Errorf("answer = %+v, want the model's JSON", out)
	}
	if written.String() != `{"title":"Suppe"}` {
		t.Errorf("deltas = %q, want the whole answer", written.String())
	}

	// The call carried the schema, the messages and a low temperature, and capped the answer (never max_tokens
	// beside it: llmwire refuses both).
	req := srv.Last()
	if req.Model() != llmwiretest.ChatModel {
		t.Errorf("model = %q, want the configured one", req.Model())
	}
	raw, _ := json.Marshal(req.Body)
	for _, want := range []string{"json_schema", "system text", "user text"} {
		if !strings.Contains(string(raw), want) {
			t.Errorf("request = %s, want it to carry %s", raw, want)
		}
	}
	if temp, ok := req.Body["temperature"].(float64); !ok || temp != lowTemperature {
		t.Errorf("temperature = %v, want %v", req.Body["temperature"], lowTemperature)
	}
	// The thinking level is always sent: without one the provider picks its own, possibly the slowest.
	if req.Body["reasoning_effort"] != "none" {
		t.Errorf("reasoning_effort = %v, want the fake model's lowest level", req.Body["reasoning_effort"])
	}
	if cap, ok := req.MaxTokens(); !ok || cap < maxAnswerTokens {
		t.Errorf("answer cap = %d (present %v), want at least %d", cap, ok, maxAnswerTokens)
	}
}

func TestJSON_badAnswers(t *testing.T) {
	srv := llmwiretest.NewServer(t)
	c, err := NewWithClient(srv.Client(), llmwiretest.ChatModel)
	if err != nil {
		t.Fatalf("NewWithClient: %v", err)
	}
	for _, reply := range []string{"", "nope", `{"title":`} {
		srv.SetReply(reply)
		var out map[string]any
		if err := c.JSON(context.Background(), "s", "u", "draft", testSchema, &out, nil); err == nil {
			t.Errorf("JSON(%q) = nil, want an error", reply)
		}
	}
	srv.SetError(500, "boom")
	var out map[string]any
	if err := c.JSON(context.Background(), "s", "u", "draft", testSchema, &out, nil); err == nil {
		t.Error("JSON(failing endpoint) = nil, want an error")
	}
}
