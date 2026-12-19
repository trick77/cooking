package httpapi

import (
	"net/http"

	"github.com/trick77/ship/kit/httpx"
)

// getShopping answers GET /api/v1/shopping: the whole list.
func (a *api) getShopping(w http.ResponseWriter, r *http.Request) {
	a.writeShopping(w, r)
}

// setShoppingRecipe answers PUT /api/v1/shopping/recipes/{rid} {"servings": n} (200 with the list).
func (a *api) setShoppingRecipe(w http.ResponseWriter, r *http.Request) {
	rid, ok := a.pathID(w, r, "rid")
	if !ok {
		return
	}
	var in struct {
		Servings int `json:"servings"`
	}
	if !a.decode(w, r, &in) {
		return
	}
	if err := a.d.Shopping.SetRecipe(r.Context(), rid, in.Servings); err != nil {
		a.fail(w, r, err)
		return
	}
	a.writeShopping(w, r)
}

// removeShoppingRecipe answers DELETE /api/v1/shopping/recipes/{rid} (200 with the list).
func (a *api) removeShoppingRecipe(w http.ResponseWriter, r *http.Request) {
	rid, ok := a.pathID(w, r, "rid")
	if !ok {
		return
	}
	if err := a.d.Shopping.RemoveRecipe(r.Context(), rid); err != nil {
		a.fail(w, r, err)
		return
	}
	a.writeShopping(w, r)
}

// addShoppingItem answers POST /api/v1/shopping/items {"name"} (200 with the list).
func (a *api) addShoppingItem(w http.ResponseWriter, r *http.Request) {
	var in nameBody
	if !a.decode(w, r, &in) {
		return
	}
	if _, err := a.d.Shopping.AddItem(r.Context(), in.Name); err != nil {
		a.fail(w, r, err)
		return
	}
	a.writeShopping(w, r)
}

// deleteShoppingItem answers DELETE /api/v1/shopping/items/{iid} (200 with the list).
func (a *api) deleteShoppingItem(w http.ResponseWriter, r *http.Request) {
	iid, ok := a.pathID(w, r, "iid")
	if !ok {
		return
	}
	if err := a.d.Shopping.DeleteItem(r.Context(), iid); err != nil {
		a.fail(w, r, err)
		return
	}
	a.writeShopping(w, r)
}

// setChecked answers PUT /api/v1/shopping/checked {"key","checked"} (200 with the list).
func (a *api) setChecked(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Key     string `json:"key"`
		Checked bool   `json:"checked"`
	}
	if !a.decode(w, r, &in) {
		return
	}
	if err := a.d.Shopping.SetChecked(r.Context(), in.Key, in.Checked); err != nil {
		a.fail(w, r, err)
		return
	}
	a.writeShopping(w, r)
}

// clearShopping answers DELETE /api/v1/shopping (200 with the empty list).
func (a *api) clearShopping(w http.ResponseWriter, r *http.Request) {
	if err := a.d.Shopping.Clear(r.Context()); err != nil {
		a.fail(w, r, err)
		return
	}
	a.writeShopping(w, r)
}

// writeShopping answers with the list as it now reads (200).
func (a *api) writeShopping(w http.ResponseWriter, r *http.Request) {
	list, err := a.d.Shopping.Get(r.Context())
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, list)
}
