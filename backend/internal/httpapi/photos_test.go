package httpapi

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"net/http"
	"strings"
	"testing"

	"github.com/trick77/cooking/internal/photos"
)

// photoJPEG is a test photo of w x h pixels.
func photoJPEG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 800, 600))
	for y := 0; y < 600; y += 8 {
		for x := 0; x < 800; x += 8 {
			img.SetRGBA(x, y, color.RGBA{R: 200, G: 100, B: 50, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	return buf.Bytes()
}

func TestPhotoUploadServeDelete(t *testing.T) {
	f := newFixture(t, theNow)
	rec := f.newRecipe(recipeInput("Suppe"))
	base := "/api/v1/recipes/" + itoa(rec.ID)

	body, contentType := multipartBody(t, photoJPEG(t))
	up := f.doBody(http.MethodPost, base+"/photos", body, true, map[string]string{"Content-Type": contentType})
	if up.Code != http.StatusCreated {
		t.Fatalf("POST photo = %d %s, want 201", up.Code, up.Body.String())
	}
	var created struct {
		ID int64 `json:"id"`
	}
	decodeBody(t, up, &created)

	for _, size := range []string{photos.SizeLarge, photos.SizeSmall} {
		got := f.do(http.MethodGet, "/api/v1/photos/"+itoa(created.ID)+"/"+size, "", false, nil)
		if got.Code != http.StatusOK {
			t.Fatalf("GET photo %s = %d, want 200", size, got.Code)
		}
		if ct := got.Header().Get("Content-Type"); ct != "image/jpeg" {
			t.Errorf("photo %s Content-Type = %q, want image/jpeg", size, ct)
		}
		if cc := got.Header().Get("Cache-Control"); cc != "public, max-age=31536000, immutable" {
			t.Errorf("photo %s Cache-Control = %q, want immutable", size, cc)
		}
	}

	// An unknown size or photo is 404.
	if got := f.do(http.MethodGet, "/api/v1/photos/"+itoa(created.ID)+"/huge", "", false, nil); got.Code != http.StatusNotFound {
		t.Errorf("GET bad size = %d, want 404", got.Code)
	}

	del := f.do(http.MethodDelete, base+"/photos/"+itoa(created.ID), "", true, nil)
	if del.Code != http.StatusNoContent {
		t.Fatalf("DELETE photo = %d, want 204", del.Code)
	}
	if got := f.do(http.MethodGet, "/api/v1/photos/"+itoa(created.ID)+"/large", "", false, nil); got.Code != http.StatusNotFound {
		t.Errorf("GET after delete = %d, want 404", got.Code)
	}
}

func TestPhotoUpload_refusals(t *testing.T) {
	f := newFixture(t, theNow)
	rec := f.newRecipe(recipeInput("Suppe"))
	base := "/api/v1/recipes/" + itoa(rec.ID) + "/photos"

	// A file that is no image: 415 with the German message.
	body, contentType := multipartBody(t, []byte("<!doctype html><p>kein bild"))
	got := f.doBody(http.MethodPost, base, body, true, map[string]string{"Content-Type": contentType})
	if got.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("POST text = %d %s, want 415", got.Code, got.Body.String())
	}
	if !strings.Contains(got.Body.String(), "Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.") {
		t.Errorf("415 body = %s, want the German message", got.Body.String())
	}

	// More than 10 MiB: 413 with the German message.
	body, contentType = multipartBody(t, make([]byte, photos.MaxBytes+1))
	got = f.doBody(http.MethodPost, base, body, true, map[string]string{"Content-Type": contentType})
	if got.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("POST huge = %d %s, want 413", got.Code, got.Body.String())
	}
	if !strings.Contains(got.Body.String(), "Das Foto ist zu gross (höchstens 10 MB).") {
		t.Errorf("413 body = %s, want the German message", got.Body.String())
	}
}
