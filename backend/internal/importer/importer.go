// Package importer turns a recipe page's address into a German, metric draft: the page is fetched, its schema.org
// recipe (or its readable text) goes to the language model once, and the draft comes back. Nothing is saved here —
// the caller decides what to do with the draft.
package importer

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/url"
	"strings"

	"golang.org/x/net/html/charset"

	"github.com/trick77/toolkit/webfetch"

	"github.com/trick77/cooking/internal/llm"
	"github.com/trick77/cooking/internal/recipes"
)

// PageFetcher fetches a recipe page: its bytes and the declared content type (which carries the charset).
// webfetch's default cannot reach loopback, so tests inject their own.
type PageFetcher func(ctx context.Context, url string) (body []byte, contentType string, err error)

// Result is what one import yields: the draft, or the recipe already holding the address, and the recipes that look
// like the draft.
type Result struct {
	Draft       *recipes.RecipeInput `json:"draft,omitempty"`
	DuplicateOf *recipes.Ref         `json:"duplicate_of,omitempty"`
	Similar     []recipes.Ref        `json:"similar,omitempty"`
}

// The errors of one import. Their messages are the user-facing sentences (German, Swiss spelling, "du"); the HTTP
// layer maps each to its status.
var (
	// ErrInvalidURL is an address that is no absolute http(s) URL.
	ErrInvalidURL = errors.New("das ist keine gültige Adresse")
	// ErrLoad is a page that could not be fetched or is no HTML.
	ErrLoad = errors.New("die Seite liess sich nicht laden")
	// ErrNoRecipe is a page the model found no recipe on, or one that yields no title or ingredients.
	ErrNoRecipe = errors.New("auf dieser Seite habe ich kein Rezept gefunden")
	// ErrRead is a page the model could not read: a failing call or an answer that is no draft.
	ErrRead = errors.New("das Rezept liess sich nicht lesen. Bitte versuch es noch einmal")
)

// Service imports recipe pages.
type Service struct {
	recipes *recipes.Service
	llm     *llm.Client
	fetch   PageFetcher
	size    PhotoSizer
	log     *slog.Logger
}

// New returns an importer over the recipe service, one model client, a page fetcher (nil: NewPageFetcher()) and the
// photo sizer that tells photos from thumbnails (nil: the page's images are taken as they are).
func New(recipeSvc *recipes.Service, client *llm.Client, fetch PageFetcher, size PhotoSizer, log *slog.Logger) *Service {
	if fetch == nil {
		fetch = NewPageFetcher()
	}
	return &Service{recipes: recipeSvc, llm: client, fetch: fetch, size: size, log: log}
}

// NewPageFetcher is the default page fetcher: webfetch with its SSRF guard, raw HTML, at most maxPageBytes, and HTML
// content only. The content type travels with the bytes: the charset decides how they read.
func NewPageFetcher() PageFetcher {
	return func(ctx context.Context, rawURL string) ([]byte, string, error) {
		res, err := webfetch.FetchResult(ctx, rawURL, webfetch.Options{Raw: true, MaxBodyBytes: maxPageBytes})
		if err != nil {
			return nil, "", err
		}
		ct := strings.ToLower(strings.TrimSpace(strings.SplitN(res.ContentType, ";", 2)[0]))
		if ct != "text/html" && ct != "application/xhtml+xml" {
			return nil, "", fmt.Errorf("page content type %q is no html", ct)
		}
		return res.Body, res.ContentType, nil
	}
}

// Import turns the page at rawURL into a draft, or reports the recipe already holding that address (no page fetch
// and no model call then). The draft's image_urls come from the page itself; its similar list is the collection's
// recipes under the same normalised title. Nothing is written to the database. progress (may be nil) is called on
// this goroutine as the import moves on; a bad or known address reports none.
func (s *Service) Import(ctx context.Context, rawURL string, progress func(Progress)) (Result, error) {
	if progress == nil {
		progress = func(Progress) {}
	}
	rawURL = strings.TrimSpace(rawURL)
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return Result{}, ErrInvalidURL
	}
	ref, err := s.recipes.FindBySource(ctx, rawURL)
	if err != nil {
		return Result{}, err
	}
	if ref != nil {
		return Result{DuplicateOf: ref}, nil
	}
	progress(Progress{Stage: StageFetch})
	doc, contentType, err := s.fetch(ctx, rawURL)
	if err != nil {
		return Result{}, fmt.Errorf("%w: %w", ErrLoad, err)
	}
	p := extract(u, decodeHTML(doc, contentType))
	progress(Progress{Stage: StageRead, Title: p.title})
	// The photos are measured while the model works; a failed import cancels that.
	photoCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	images := make(chan []string, 1)
	go func() { images <- s.pickPhotos(photoCtx, p) }()
	var d draft
	if err := s.llm.JSON(ctx, systemPrompt, userPrompt(p), draftName, draftSchema, &d,
		writeProgress(p.title, progress)); err != nil {
		return Result{}, fmt.Errorf("%w: %w", ErrRead, err)
	}
	in := d.input(rawURL, nil)
	if !d.IsRecipe || in.Title == "" || len(in.Ingredients) == 0 {
		return Result{}, ErrNoRecipe
	}
	in.ImageURLs = <-images
	refs, err := s.recipes.Similar(ctx, in.Title, 0)
	if err != nil {
		return Result{}, err
	}
	return Result{Draft: &in, Similar: refs}, nil
}

// decodeHTML reads a page in its own charset (declared in the content type, sniffed from the markup when it is
// not), so an ISO-8859-1 page keeps its umlauts. Bytes that cannot be decoded this way go through unchanged.
func decodeHTML(body []byte, contentType string) []byte {
	r, err := charset.NewReader(bytes.NewReader(body), contentType)
	if err != nil {
		return body
	}
	out, err := io.ReadAll(r)
	if err != nil {
		return body
	}
	return out
}
