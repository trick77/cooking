package httpapi

import (
	"net/http"
	"testing"

	"github.com/trick77/cooking/internal/recipes"
)

func TestCollections(t *testing.T) {
	f := newFixture(t, theNow)
	rec := f.newRecipe(recipeInput("Suppe"))

	create := f.do(http.MethodPost, "/api/v1/collections", `{"name":"  Sonntage  "}`, true, nil)
	if create.Code != http.StatusCreated {
		t.Fatalf("POST /collections = %d %s, want 201", create.Code, create.Body.String())
	}
	var col recipes.Collection
	decodeBody(t, create, &col)
	if col.Name != "Sonntage" || col.Count != 0 {
		t.Errorf("collection = %+v, want Sonntage with 0 recipes", col)
	}
	base := "/api/v1/collections/" + itoa(col.ID)

	if got := f.do(http.MethodPut, base, `{"name":"Feiertage"}`, true, nil); got.Code != http.StatusOK {
		t.Fatalf("PUT /collections/%d = %d, want 200", col.ID, got.Code)
	} else {
		var renamed recipes.Collection
		decodeBody(t, got, &renamed)
		if renamed.Name != "Feiertage" {
			t.Errorf("renamed = %+v, want Feiertage", renamed)
		}
	}
	if got := f.do(http.MethodPut, base+"/recipes/"+itoa(rec.ID), "", true, nil); got.Code != http.StatusNoContent {
		t.Fatalf("PUT membership = %d, want 204", got.Code)
	}

	list := f.do(http.MethodGet, "/api/v1/collections", "", false, nil)
	var cols struct {
		Collections []recipes.Collection `json:"collections"`
	}
	decodeBody(t, list, &cols)
	if len(cols.Collections) != 1 || cols.Collections[0].Count != 1 {
		t.Errorf("collections = %+v, want one with 1 recipe", cols.Collections)
	}

	if got := f.do(http.MethodDelete, base+"/recipes/"+itoa(rec.ID), "", true, nil); got.Code != http.StatusNoContent {
		t.Errorf("DELETE membership = %d, want 204", got.Code)
	}
	if got := f.do(http.MethodDelete, base, "", true, nil); got.Code != http.StatusNoContent {
		t.Errorf("DELETE /collections/%d = %d, want 204", col.ID, got.Code)
	}

	// A blank name and an unknown collection are refusals.
	if got := f.do(http.MethodPost, "/api/v1/collections", `{"name":"  "}`, true, nil); got.Code != http.StatusBadRequest {
		t.Errorf("POST blank = %d, want 400", got.Code)
	}
	if got := f.do(http.MethodPut, "/api/v1/collections/404", `{"name":"X"}`, true, nil); got.Code != http.StatusNotFound {
		t.Errorf("PUT unknown = %d, want 404", got.Code)
	}
}
