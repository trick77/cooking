package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/trick77/ship/kit/httpx"

	"github.com/trick77/cooking/internal/importer"
)

// importTimeout bounds one import: a page fetch and one model call, both of which take their time. The server has
// no write timeout (kit's httpx.NewServer), so the answer cannot be cut off mid-import.
const importTimeout = 120 * time.Second

// importOffMsg is the 503 of a deployment without a model.
const importOffMsg = "Der Import ist nicht eingerichtet."

// importURL answers POST /api/v1/import/url {"url": "…"}: the German, metric draft for the recipe page at that
// address, or the recipe already holding it. Nothing is saved: the draft is the caller's to create.
func (a *api) importURL(w http.ResponseWriter, r *http.Request) {
	if a.d.Importer == nil {
		httpx.WriteError(w, http.StatusServiceUnavailable, importOffMsg)
		return
	}
	var in struct {
		URL string `json:"url"`
	}
	if !a.decode(w, r, &in) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), importTimeout)
	defer cancel()
	res, err := a.d.Importer.Import(ctx, in.URL)
	if err != nil {
		a.importError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

// importError maps one import's errors to their status and sentence: a bad address 400, a page that will not load
// and a model that will not answer 502 (each naming what failed), a page without a recipe 422.
func (a *api) importError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, importer.ErrInvalidURL):
		httpx.WriteError(w, http.StatusBadRequest, german(importer.ErrInvalidURL.Error()))
	case errors.Is(err, importer.ErrLoad):
		httpx.WriteError(w, http.StatusBadGateway, german(importer.ErrLoad.Error()))
	case errors.Is(err, importer.ErrNoRecipe):
		httpx.WriteError(w, http.StatusUnprocessableEntity, german(importer.ErrNoRecipe.Error()))
	case errors.Is(err, importer.ErrRead):
		httpx.WriteError(w, http.StatusBadGateway, german(importer.ErrRead.Error()))
	default:
		a.fail(w, r, err)
	}
}
