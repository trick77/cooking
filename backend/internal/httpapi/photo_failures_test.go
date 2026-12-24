package httpapi

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/trick77/ship/kit/logging"

	"github.com/trick77/cooking/internal/photos"
	"github.com/trick77/cooking/internal/recipes"
	"github.com/trick77/cooking/internal/store"
)

// photoFixture is a fixture whose database and photo directory a test can break, and whose log it can read.
type photoFixture struct {
	*fixture
	db   *sql.DB
	dir  string
	logs *bytes.Buffer
}

func newPhotoFixture(t *testing.T) *photoFixture {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "cooking.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	dir := filepath.Join(t.TempDir(), "photos")
	photoStore, err := photos.New(dir)
	if err != nil {
		t.Fatalf("photos.New: %v", err)
	}
	var logs bytes.Buffer
	d := newDeps(t, theNow, built)
	d.Recipes, d.Photos = recipes.New(db), photoStore
	d.Log = slog.New(logging.NewECSHandler(&logs, slog.LevelInfo, "cooking", "test", nil))
	return &photoFixture{
		fixture: &fixture{t: t, handler: New(d), recipes: d.Recipes, now: theNow},
		db:      db, dir: dir, logs: &logs,
	}
}

// refuse makes every INSERT or DELETE (op) on photos fail with "refused by test".
func (f *photoFixture) refuse(op string) {
	f.t.Helper()
	if _, err := f.db.ExecContext(f.t.Context(), `CREATE TRIGGER refuse BEFORE `+op+` ON photos
		BEGIN SELECT RAISE(ABORT, 'refused by test'); END`); err != nil {
		f.t.Fatalf("create trigger: %v", err)
	}
}

// loseDir removes the photo directory, so no photo can be stored.
func (f *photoFixture) loseDir() {
	f.t.Helper()
	if err := os.RemoveAll(f.dir); err != nil {
		f.t.Fatalf("remove photo dir: %v", err)
	}
}

// wantLogged checks that a line with message was logged, naming its cause and the label key.
func (f *photoFixture) wantLogged(message, key string) {
	f.t.Helper()
	for line := range bytes.Lines(f.logs.Bytes()) {
		var got struct {
			Message string         `json:"message"`
			Cause   string         `json:"error.message"`
			Labels  map[string]any `json:"labels"`
		}
		if err := json.Unmarshal(line, &got); err != nil {
			f.t.Fatalf("log line %q: %v", line, err)
		}
		if got.Message != message {
			continue
		}
		if got.Cause == "" || got.Labels[key] == nil {
			f.t.Errorf("line = %s, want a cause and %s", line, key)
		}
		return
	}
	f.t.Errorf("log = %s, want %q", f.logs.String(), message)
}

// createWithImage saves a recipe with one image that downloads fine and checks that it counts as failed.
func (f *photoFixture) createWithImage() {
	f.t.Helper()
	jpg := photoJPEG(f.t)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(jpg) }))
	f.t.Cleanup(srv.Close)
	rec := f.do(http.MethodPost, "/api/v1/recipes", `{"title":"Mit Bild","image_urls":["`+srv.URL+`/a.jpg"]}`, true, nil)
	if rec.Code != http.StatusCreated {
		f.t.Fatalf("POST = %d %s, want 201", rec.Code, rec.Body.String())
	}
	var body recipeResponse
	decodeBody(f.t, rec, &body)
	if body.PhotoFailures != 1 {
		f.t.Errorf("photo_failures = %d, want 1", body.PhotoFailures)
	}
}

func TestImageURLs_rowRefused(t *testing.T) {
	f := newPhotoFixture(t)
	f.refuse("INSERT")
	f.createWithImage()
	f.wantLogged("image row skipped", "url")
}

func TestImageURLs_unstorable(t *testing.T) {
	f := newPhotoFixture(t)
	f.refuse("DELETE")
	f.loseDir()
	f.createWithImage()
	f.wantLogged("image save skipped", "url")
	f.wantLogged("image row rollback failed", "photo")
}

func TestPhotoUpload_unstorable(t *testing.T) {
	f := newPhotoFixture(t)
	rec := f.newRecipe(recipeInput("Suppe"))
	f.refuse("DELETE")
	f.loseDir()
	body, contentType := multipartBody(t, photoJPEG(t))
	got := f.doBody(http.MethodPost, "/api/v1/recipes/"+itoa(rec.ID)+"/photos", body, true,
		map[string]string{"Content-Type": contentType})
	if got.Code != http.StatusInternalServerError {
		t.Errorf("POST photo = %d %s, want 500", got.Code, got.Body.String())
	}
	f.wantLogged("photo row rollback failed", "photo")
}

func TestDeleteRecipe_photoFileStays(t *testing.T) {
	f := newPhotoFixture(t)
	rec := f.newRecipe(recipeInput("Suppe"))
	id, err := f.recipes.AddPhoto(t.Context(), rec.ID)
	if err != nil {
		t.Fatalf("AddPhoto: %v", err)
	}
	// A directory that is not empty in the file's place cannot be removed.
	if err := os.MkdirAll(filepath.Join(f.dir, itoa(id)+"-large.jpg", "x"), 0o750); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if got := f.do(http.MethodDelete, "/api/v1/recipes/"+itoa(rec.ID), "", true, nil); got.Code != http.StatusNoContent {
		t.Errorf("DELETE = %d %s, want 204", got.Code, got.Body.String())
	}
	f.wantLogged("photo file delete failed", "photo")
}
