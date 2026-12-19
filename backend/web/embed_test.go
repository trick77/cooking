package web

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/trick77/ship/kit/spa"
)

func serve(h http.Handler, path string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec
}

// A file at the dist root must come back as itself with its own type, never as the shell.
func TestHandler_rootFileIsServedAsItself(t *testing.T) {
	h := Handler(fstest.MapFS{"index.html": {Data: []byte("INDEX")}, "icon.svg": {Data: []byte("<svg/>")}})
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
	rec := serve(Handler(Dist()), "/")
	want := http.StatusServiceUnavailable
	if spa.Built(Dist()) {
		want = http.StatusOK
	}
	if rec.Code != want {
		t.Errorf("/ = %d, want %d (built: %v)", rec.Code, want, spa.Built(Dist()))
	}
}
