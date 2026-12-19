package httpapi

import (
	"net/http"
	"strings"
	"testing"

	"github.com/trick77/cooking/internal/shopping"
)

func TestShopping(t *testing.T) {
	f := newFixture(t, theNow)
	rec := f.newRecipe(recipeInput("Suppe"))

	// A recipe on the list scales its ingredients.
	put := f.do(http.MethodPut, "/api/v1/shopping/recipes/"+itoa(rec.ID), `{"servings":2}`, true, nil)
	if put.Code != http.StatusOK {
		t.Fatalf("PUT shopping recipe = %d %s, want 200", put.Code, put.Body.String())
	}
	var list shopping.Shopping
	decodeBody(t, put, &list)
	if len(list.Recipes) != 1 || list.Recipes[0].ID != rec.ID || list.Recipes[0].Servings != 2 {
		t.Errorf("shopping = %+v, want the recipe with 2 servings", list)
	}

	// An own entry, ticked off and gone again.
	item := f.do(http.MethodPost, "/api/v1/shopping/items", `{"name":"Apfelsaft"}`, true, nil)
	if item.Code != http.StatusOK {
		t.Fatalf("POST shopping item = %d %s, want 200", item.Code, item.Body.String())
	}
	decodeBody(t, item, &list)
	if len(list.Sections) != 1 || list.Sections[0].Name != "Eigene Einträge" {
		t.Fatalf("shopping = %+v, want the own section", list.Sections)
	}
	key := list.Sections[0].Items[0].Key
	if !strings.HasPrefix(key, "c:") {
		t.Fatalf("item key = %q, want a c: key", key)
	}
	check := f.do(http.MethodPut, "/api/v1/shopping/checked", `{"key":"`+key+`","checked":true}`, true, nil)
	if check.Code != http.StatusOK {
		t.Fatalf("PUT checked = %d, want 200", check.Code)
	}
	decodeBody(t, check, &list)
	if !list.Sections[0].Items[0].Checked {
		t.Error("the item is not checked")
	}

	// A bad servings value is a 400, an unknown recipe a 404.
	if got := f.do(http.MethodPut, "/api/v1/shopping/recipes/"+itoa(rec.ID), `{"servings":0}`, true, nil); got.Code != http.StatusBadRequest {
		t.Errorf("PUT servings 0 = %d, want 400", got.Code)
	}
	if got := f.do(http.MethodPut, "/api/v1/shopping/recipes/404", `{"servings":2}`, true, nil); got.Code != http.StatusNotFound {
		t.Errorf("PUT unknown recipe = %d, want 404", got.Code)
	}

	// Clear empties everything and answers with the empty list.
	clear := f.do(http.MethodDelete, "/api/v1/shopping", "", true, nil)
	if clear.Code != http.StatusOK {
		t.Fatalf("DELETE shopping = %d, want 200", clear.Code)
	}
	decodeBody(t, clear, &list)
	if len(list.Recipes) != 0 || len(list.Sections) != 0 {
		t.Errorf("shopping = %+v, want it empty", list)
	}

	// The route is behind the gate.
	if got := f.do(http.MethodGet, "/api/v1/shopping", "", false, nil); got.Code != http.StatusUnauthorized {
		t.Errorf("guest GET shopping = %d, want 401", got.Code)
	}
}
