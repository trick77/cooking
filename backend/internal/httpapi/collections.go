package httpapi

import (
	"net/http"

	"github.com/trick77/ship/kit/httpx"

	"github.com/trick77/cooking/internal/recipes"
)

// nameBody is the JSON of the collection write routes.
type nameBody struct {
	Name string `json:"name"`
}

// listCollections answers GET /api/v1/collections.
func (a *api) listCollections(w http.ResponseWriter, r *http.Request) {
	cols, err := a.d.Recipes.Collections(r.Context())
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string][]recipes.Collection{"collections": cols})
}

// createCollection answers POST /api/v1/collections (201 with the new collection).
func (a *api) createCollection(w http.ResponseWriter, r *http.Request) {
	var in nameBody
	if !a.decode(w, r, &in) {
		return
	}
	col, err := a.d.Recipes.CreateCollection(r.Context(), in.Name)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, col)
}

// renameCollection answers PUT /api/v1/collections/{id} (200 with the collection).
func (a *api) renameCollection(w http.ResponseWriter, r *http.Request) {
	id, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	var in nameBody
	if !a.decode(w, r, &in) {
		return
	}
	if err := a.d.Recipes.RenameCollection(r.Context(), id, in.Name); err != nil {
		a.fail(w, r, err)
		return
	}
	col, err := a.d.Recipes.GetCollection(r.Context(), id)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, col)
}

// deleteCollection answers DELETE /api/v1/collections/{id} (204). The recipes stay.
func (a *api) deleteCollection(w http.ResponseWriter, r *http.Request) {
	id, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	if err := a.d.Recipes.DeleteCollection(r.Context(), id); err != nil {
		a.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// addToCollection answers PUT /api/v1/collections/{id}/recipes/{rid} (204).
func (a *api) addToCollection(w http.ResponseWriter, r *http.Request) {
	cid, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	rid, ok := a.pathID(w, r, "rid")
	if !ok {
		return
	}
	if err := a.d.Recipes.AddToCollection(r.Context(), cid, rid); err != nil {
		a.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// removeFromCollection answers DELETE /api/v1/collections/{id}/recipes/{rid} (204).
func (a *api) removeFromCollection(w http.ResponseWriter, r *http.Request) {
	cid, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	rid, ok := a.pathID(w, r, "rid")
	if !ok {
		return
	}
	if err := a.d.Recipes.RemoveFromCollection(r.Context(), cid, rid); err != nil {
		a.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
