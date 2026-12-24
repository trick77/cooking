package httpapi

import (
	"errors"
	"net/http"

	"github.com/trick77/ship/kit/httpx"
	"github.com/trick77/ship/kit/logging"

	"github.com/trick77/cooking/internal/photos"
	"github.com/trick77/cooking/internal/recipes"
)

// photoRequestLimit caps the upload request: 10 MiB of image plus a little multipart overhead.
const photoRequestLimit = photos.MaxBytes + 128<<10

// The photo upload's two refusals, word for word.
const (
	tooLargeMsg  = "Das Foto ist zu gross (höchstens 10 MB)."
	badFormatMsg = "Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP."
)

// getPhoto answers GET /api/v1/photos/{id}/{size}: the stored JPEG, cached forever. An unknown photo or size is 404.
func (a *api) getPhoto(w http.ResponseWriter, r *http.Request) {
	id, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	size := r.PathValue("size")
	if size != photos.SizeLarge && size != photos.SizeSmall {
		a.notFound(w)
		return
	}
	f, mod, err := a.d.Photos.Open(id, size)
	if err != nil {
		if errors.Is(err, photos.ErrNotFound) {
			a.notFound(w)
			return
		}
		a.fail(w, r, err)
		return
	}
	defer func() { _ = f.Close() }()
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeContent(w, r, "photo.jpg", mod, f)
}

// uploadPhoto answers POST /api/v1/recipes/{id}/photos (multipart field "photo"): 201 with the photo id, 413 for a
// photo too large, 415 for a format that is no JPEG, PNG or WebP.
func (a *api) uploadPhoto(w http.ResponseWriter, r *http.Request) {
	recipeID, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, photoRequestLimit)
	if err := r.ParseMultipartForm(8 << 20); err != nil { //nolint:gosec // the body is capped by MaxBytesReader above

		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			httpx.WriteError(w, http.StatusRequestEntityTooLarge, tooLargeMsg)
			return
		}
		httpx.WriteError(w, http.StatusBadRequest, "Das Formular ist nicht lesbar.")
		return
	}
	file, _, err := r.FormFile("photo")
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "Es fehlt ein Foto.")
		return
	}
	defer func() { _ = file.Close() }()
	photoID, err := a.d.Recipes.AddPhoto(r.Context(), recipeID)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	if err := a.d.Photos.Save(photoID, file); err != nil {
		if delErr := a.d.Recipes.DeletePhoto(r.Context(), recipeID, photoID); delErr != nil {
			a.d.Log.WarnContext(r.Context(), "photo row rollback failed", "photo", photoID, logging.Err(delErr))
		}
		switch {
		case errors.Is(err, photos.ErrTooLarge):
			httpx.WriteError(w, http.StatusRequestEntityTooLarge, tooLargeMsg)
		case errors.Is(err, photos.ErrUnsupported):
			httpx.WriteError(w, http.StatusUnsupportedMediaType, badFormatMsg)
		default:
			a.fail(w, r, err)
		}
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]int64{"id": photoID})
}

// deletePhoto answers DELETE /api/v1/recipes/{id}/photos/{pid} (204) and takes the files with it.
func (a *api) deletePhoto(w http.ResponseWriter, r *http.Request) {
	recipeID, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	photoID, ok := a.pathID(w, r, "pid")
	if !ok {
		return
	}
	if err := a.d.Recipes.DeletePhoto(r.Context(), recipeID, photoID); err != nil {
		a.fail(w, r, err)
		return
	}
	a.dropPhotos(r, []recipes.Photo{{ID: photoID}})
	w.WriteHeader(http.StatusNoContent)
}
