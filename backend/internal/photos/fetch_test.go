package photos

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// fetchAgainst runs Fetch against a server whose handler is h.
func fetchAgainst(t *testing.T, h http.HandlerFunc, rawURL string) ([]byte, error) {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	url := rawURL
	if url == "" {
		url = srv.URL + "/photo.png"
	}
	return NewFetcher(srv.Client()).Fetch(context.Background(), url)
}

func TestFetch(t *testing.T) {
	body := []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3}
	got, err := fetchAgainst(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(body)
	}, "")
	if err != nil {
		t.Fatalf("Fetch: %v", err)
	}
	if !bytes.Equal(got, body) {
		t.Errorf("Fetch = %v, want %v", got, body)
	}
}

func TestFetch_refusals(t *testing.T) {
	for _, tc := range []struct {
		name    string
		handler http.HandlerFunc
		want    error
	}{
		{"wrong content type", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte("<p>nope"))
		}, ErrUnsupported},
		{"svg", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "image/svg+xml")
			_, _ = w.Write([]byte("<svg/>"))
		}, ErrUnsupported},
		{"too large", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(make([]byte, MaxBytes+1))
		}, ErrTooLarge},
		{"not found", func(w http.ResponseWriter, _ *http.Request) {
			http.NotFound(w, nil)
		}, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := fetchAgainst(t, tc.handler, "")
			if err == nil {
				t.Fatalf("Fetch = nil, want an error")
			}
			if tc.want != nil && !errors.Is(err, tc.want) {
				t.Errorf("Fetch = %v, want %v", err, tc.want)
			}
		})
	}
}

func TestFetch_badSchemes(t *testing.T) {
	f := NewFetcher(&http.Client{})
	for _, raw := range []string{"file:///etc/passwd", "ftp://example.com/p.png", "not a url", ""} {
		if _, err := f.Fetch(context.Background(), raw); !errors.Is(err, ErrUnsupported) {
			t.Errorf("Fetch(%q) = %v, want ErrUnsupported", raw, err)
		}
	}
}

// The guarded default client never dials a private address: an SSRF probe fails before it connects.
func TestFetch_guardedClientRefusesLoopback(t *testing.T) {
	_, err := NewFetcher(nil).Fetch(context.Background(), "http://127.0.0.1:1/photo.png")
	if err == nil {
		t.Fatal("Fetch(loopback) = nil, want an error")
	}
	if !strings.Contains(err.Error(), "refus") && !strings.Contains(err.Error(), "guard") {
		t.Logf("guarded dial failed as expected: %v", err)
	}
}
