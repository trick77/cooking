package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/trick77/ship/kit/httpx"
	"github.com/trick77/ship/kit/logging"

	"github.com/trick77/cooking/internal/importer"
)

// importTimeout bounds one import: a page fetch and one model call, both of which take their time. The server has
// no write timeout (kit's httpx.NewServer), so the answer cannot be cut off mid-import.
const importTimeout = 120 * time.Second

// importOffMsg is the 503 of a deployment without a model.
const importOffMsg = "Der Import ist nicht eingerichtet."

// ndjsonType is the import's streamed answer: one JSON object per line.
const ndjsonType = "application/x-ndjson"

// importEvent is one line of the streamed answer. Progress lines come first, then exactly one with a result or an
// error; Status is what the error would have been as a plain answer (the stream's own 200 is long sent).
type importEvent struct {
	Progress *importer.Progress `json:"progress,omitempty"`
	Result   *importer.Result   `json:"result,omitempty"`
	Error    string             `json:"error,omitempty"`
	Status   int                `json:"status,omitempty"`
}

// importURL answers POST /api/v1/import/url {"url": "…"}: the German, metric draft for the recipe page at that
// address, or the recipe already holding it. Nothing is saved: the draft is the caller's to create. A caller that
// accepts ndjsonType gets the import's progress too, as importEvent lines; what is settled before any work starts
// (a bad or known address) stays a plain answer for it as well.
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

	streaming := false
	send := func(ev importEvent) {
		if !streaming {
			streaming = true
			w.Header().Set("Content-Type", ndjsonType)
			w.Header().Set("Cache-Control", "no-store")
		}
		// A caller that is gone ends the import through its context, not through this write.
		_ = json.NewEncoder(w).Encode(ev)
		_ = http.NewResponseController(w).Flush()
	}
	var progress func(importer.Progress)
	if strings.Contains(r.Header.Get("Accept"), ndjsonType) {
		progress = func(p importer.Progress) { send(importEvent{Progress: &p}) }
	}

	res, err := a.d.Importer.Import(ctx, in.URL, progress)
	if err != nil {
		status, msg := importError(err)
		// Our own failures name their cause in the log only; a caller who cancelled is none.
		if status >= http.StatusInternalServerError && r.Context().Err() == nil {
			a.d.Log.ErrorContext(r.Context(), "import failed", "url", in.URL, logging.Err(err))
		}
		if streaming {
			send(importEvent{Error: msg, Status: status})
			return
		}
		httpx.WriteError(w, status, msg)
		return
	}
	if streaming {
		send(importEvent{Result: &res})
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

// importError maps one import's errors to their status and sentence: a bad address 400, a page that will not load
// and a model that will not answer 502 (each naming what failed), a page without a recipe 422, anything else 500.
func importError(err error) (int, string) {
	switch {
	case errors.Is(err, importer.ErrInvalidURL):
		return http.StatusBadRequest, german(importer.ErrInvalidURL.Error())
	case errors.Is(err, importer.ErrLoad):
		return http.StatusBadGateway, german(importer.ErrLoad.Error())
	case errors.Is(err, importer.ErrNoRecipe):
		return http.StatusUnprocessableEntity, german(importer.ErrNoRecipe.Error())
	case errors.Is(err, importer.ErrRead):
		return http.StatusBadGateway, german(importer.ErrRead.Error())
	default:
		return http.StatusInternalServerError, serverMsg
	}
}
