package photos

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSize(t *testing.T) {
	var photo bytes.Buffer
	if err := png.Encode(&photo, image.NewRGBA(image.Rect(0, 0, 40, 30))); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		if r.URL.Path == "/junk" {
			_, _ = w.Write([]byte("no image"))
			return
		}
		_, _ = w.Write(photo.Bytes())
	}))
	defer srv.Close()
	f := NewFetcher(srv.Client())

	w, h, err := f.Size(context.Background(), srv.URL+"/photo")
	if err != nil || w != 40 || h != 30 {
		t.Errorf("Size = %d, %d, %v, want 40, 30", w, h, err)
	}
	if _, _, err := f.Size(context.Background(), srv.URL+"/junk"); !errors.Is(err, ErrUnsupported) {
		t.Errorf("Size(junk) = %v, want ErrUnsupported", err)
	}
	if _, _, err := f.Size(context.Background(), "nonsense"); !errors.Is(err, ErrUnsupported) {
		t.Errorf("Size(no url) = %v, want ErrUnsupported", err)
	}
}
