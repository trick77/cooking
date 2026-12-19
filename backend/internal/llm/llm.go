// Package llm is Cooking's door to the language model: one structured-output chat call that answers JSON matching a
// schema. The model id comes from configuration; no model name is spelled in this codebase.
package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/trick77/toolkit/llmwire"
)

const (
	// maxAnswerTokens is the answer cap: generous, a draft carries ingredients and steps. It caps the visible answer
	// (the model's reasoning on top of it stays the model's own), and it is never paired with MaxTokens: the two
	// together are refused.
	maxAnswerTokens = 8192

	// lowTemperature keeps extraction honest: the model transcribes the page, it does not compose.
	lowTemperature = 0.2
)

// Client asks one model for JSON that matches a schema.
type Client struct {
	client *llmwire.Client
	model  string
	// profile is the model's resolved profile (the sampling knobs it allows).
	profile *llmwire.Profile
}

// New builds the client for model through llmwire.FromEnv (endpoint and key from the environment) and checks at once
// that the model answers JSON schemas: a deployment whose model cannot must fail at boot, not at the first import.
func New(model string, cfg llmwire.Config) (*Client, error) {
	client, err := llmwire.FromEnv(model, cfg)
	if err != nil {
		return nil, err
	}
	return NewWithClient(client, model)
}

// NewWithClient is New around a ready client (tests pass llmwiretest's). It runs the same boot check.
func NewWithClient(client *llmwire.Client, model string) (*Client, error) {
	profile, err := client.Registry().Require(model, llmwire.Needs{JSONSchema: true})
	if err != nil {
		return nil, err
	}
	return &Client{client: client, model: model, profile: profile}, nil
}

// JSON runs one non-streaming chat call that must answer JSON matching schema and unmarshals the answer into out.
// system and user are the two messages, name identifies the schema to the model. An empty answer or one that is no
// JSON is an error, never a silent zero value.
func (c *Client) JSON(ctx context.Context, system, user, name string, schema map[string]any, out any) error {
	req := llmwire.ChatRequest{
		Model:           c.model,
		Messages:        []llmwire.Message{llmwire.System(system), llmwire.User(user)},
		MaxAnswerTokens: ptr(maxAnswerTokens),
		ResponseFormat:  llmwire.ResponseFormat{Kind: llmwire.FormatJSONSchema, Name: name, Schema: schema, Strict: true},
	}
	if t, ok := c.temperature(); ok {
		req.Temperature = &t
	}
	resp, _, err := c.client.Chat(ctx, req)
	if err != nil {
		return err
	}
	content := strings.TrimSpace(resp.Content)
	if content == "" {
		return errors.New("llm: the model answered nothing")
	}
	if err := json.Unmarshal([]byte(content), out); err != nil {
		return fmt.Errorf("llm: the answer is no JSON: %w", err)
	}
	return nil
}

// temperature is the low value to ask for, false when the profile takes no temperature of its own (one profile
// dictates the only accepted value: sending anything else is refused).
func (c *Client) temperature() (float64, bool) {
	t := c.profile.Temperature
	switch {
	case t.ForcedValue != nil:
		return *t.ForcedValue, true
	case !t.Supported:
		return 0, false
	default:
		return lowTemperature, true
	}
}

// ptr is a pointer to v, for the request's optional numbers.
func ptr[T any](v T) *T { return &v }
