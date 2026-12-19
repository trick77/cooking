package httpapi

import (
	"net/http"

	"github.com/trick77/ship/kit/httpx"

	"github.com/trick77/cooking/internal/recipes"
)

// home answers GET /api/v1/home: the current season's suggestion rows and the cooking history.
func (a *api) home(w http.ResponseWriter, r *http.Request) {
	home, err := a.d.Recipes.Home(r.Context(), a.now())
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, home)
}

// surprise answers GET /api/v1/home/surprise: one random recipe in season ({"recipe": null} when there is none).
func (a *api) surprise(w http.ResponseWriter, r *http.Request) {
	card, err := a.d.Recipes.Surprise(r.Context(), a.now(), nil)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]*recipes.RecipeCard{"recipe": card})
}
