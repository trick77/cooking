package httpapi

import (
	"bytes"
	"net/http"
	"time"

	"github.com/trick77/ship/kit/httpx"
	"github.com/trick77/ship/kit/logging"

	"github.com/trick77/cooking/internal/recipes"
)

// maxImages is how many image_urls one save downloads (in order); the rest are ignored.
const maxImages = 8

// tags answers GET /api/v1/tags: every tag in use.
func (a *api) tags(w http.ResponseWriter, r *http.Request) {
	tags, err := a.d.Recipes.Tags(r.Context())
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string][]string{"tags": tags})
}

// cuisines answers GET /api/v1/cuisines: every cuisine in use.
func (a *api) cuisines(w http.ResponseWriter, r *http.Request) {
	cuisines, err := a.d.Recipes.Cuisines(r.Context())
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string][]string{"cuisines": cuisines})
}

// listRecipes answers GET /api/v1/recipes: the cards matching the filters (q, max_minutes, cuisine, tag, season,
// min_rating, collection, sort). A filter value that means nothing here is a 400.
func (a *api) listRecipes(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := recipes.Filter{
		Query:   q.Get("q"),
		Cuisine: q.Get("cuisine"),
		Tag:     q.Get("tag"),
		Season:  q.Get("season"),
		Sort:    q.Get("sort"),
	}
	var ok bool
	if f.MaxMinutes, ok = a.intQuery(w, q, "max_minutes", 0, 0); !ok {
		return
	}
	if f.MinRating, ok = a.intQuery(w, q, "min_rating", 0, 5); !ok {
		return
	}
	var collection int
	if collection, ok = a.intQuery(w, q, "collection", 0, 0); !ok {
		return
	}
	f.Collection = int64(collection)
	cards, err := a.d.Recipes.List(r.Context(), f)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string][]recipes.RecipeCard{"recipes": cards})
}

// getRecipe answers GET /api/v1/recipes/{id}. The cook log is the owner's history: a guest gets the recipe with its
// rating and cooking counts but never the entries.
func (a *api) getRecipe(w http.ResponseWriter, r *http.Request) {
	id, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	_, session := a.d.Auth.Check(r)
	rec, err := a.d.Recipes.Get(r.Context(), id, session)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, rec)
}

// createRecipe answers POST /api/v1/recipes: 201 with the new recipe. A source URL already stored is 409 with the
// recipe holding it; a similar title is 409 with the look-alikes unless force=1. image_urls are downloaded after the
// save; one that fails is logged and skipped.
func (a *api) createRecipe(w http.ResponseWriter, r *http.Request) {
	var in recipes.RecipeInput
	if !a.decode(w, r, &in) {
		return
	}
	if ref, err := a.d.Recipes.FindBySource(r.Context(), in.SourceURL); err != nil {
		a.fail(w, r, err)
		return
	} else if ref != nil {
		a.duplicateOf(w, *ref)
		return
	}
	if r.URL.Query().Get("force") != "1" {
		refs, err := a.d.Recipes.Similar(r.Context(), in.Title, 0)
		if err != nil {
			a.fail(w, r, err)
			return
		}
		if len(refs) > 0 {
			a.similar(w, refs)
			return
		}
	}
	rec, err := a.d.Recipes.Create(r.Context(), in)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	failures := a.addImages(r, rec.ID, in.ImageURLs)
	if rec, err = a.d.Recipes.Get(r.Context(), rec.ID, false); err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, recipeResponse{Recipe: rec, PhotoFailures: failures})
}

// updateRecipe answers PUT /api/v1/recipes/{id}: the recipe as it now reads. A source URL another recipe carries is
// 409 with that recipe; image_urls are appended like on create (no similar check here).
func (a *api) updateRecipe(w http.ResponseWriter, r *http.Request) {
	id, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	var in recipes.RecipeInput
	if !a.decode(w, r, &in) {
		return
	}
	if ref, err := a.d.Recipes.FindBySource(r.Context(), in.SourceURL); err != nil {
		a.fail(w, r, err)
		return
	} else if ref != nil && ref.ID != id {
		a.duplicateOf(w, *ref)
		return
	}
	if _, err := a.d.Recipes.Update(r.Context(), id, in); err != nil {
		a.fail(w, r, err)
		return
	}
	failures := a.addImages(r, id, in.ImageURLs)
	rec, err := a.d.Recipes.Get(r.Context(), id, false)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, recipeResponse{Recipe: rec, PhotoFailures: failures})
}

// deleteRecipe answers DELETE /api/v1/recipes/{id} (204) and takes the photo files with it.
func (a *api) deleteRecipe(w http.ResponseWriter, r *http.Request) {
	id, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	rec, err := a.d.Recipes.Get(r.Context(), id, false)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	if err := a.d.Recipes.Delete(r.Context(), id); err != nil {
		a.fail(w, r, err)
		return
	}
	a.dropPhotos(r, rec.Photos)
	w.WriteHeader(http.StatusNoContent)
}

// setRating answers PUT /api/v1/recipes/{id}/rating {"rating": 1..5|null} (204): null clears the rating.
func (a *api) setRating(w http.ResponseWriter, r *http.Request) {
	id, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	var in struct {
		Rating *int `json:"rating"`
	}
	if !a.decode(w, r, &in) {
		return
	}
	if err := a.d.Recipes.SetRating(r.Context(), id, in.Rating); err != nil {
		a.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// addCooked answers POST /api/v1/recipes/{id}/cooked (201 with the entry): today when no cooked_on is given, a
// future date refused.
func (a *api) addCooked(w http.ResponseWriter, r *http.Request) {
	id, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	var in struct {
		CookedOn string `json:"cooked_on"`
		Note     string `json:"note"`
	}
	if !httpx.DecodeJSONWith(w, r, &in, jsonLimit, httpx.DecodeOptions{BadRequest: badJSONMsg, AllowEmpty: true}) {
		return
	}
	today := a.now().In(time.Local)
	when := today
	if in.CookedOn != "" {
		parsed, err := time.ParseInLocation("2006-01-02", in.CookedOn, time.Local)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "Das Datum passt nicht (Format YYYY-MM-DD).")
			return
		}
		if in.CookedOn > today.Format("2006-01-02") {
			httpx.WriteError(w, http.StatusBadRequest, "Das Datum darf nicht in der Zukunft liegen.")
			return
		}
		when = parsed
	}
	entry, err := a.d.Recipes.AddCooked(r.Context(), id, when, in.Note)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, entry)
}

// deleteCooked answers DELETE /api/v1/recipes/{id}/cooked/{cid} (204).
func (a *api) deleteCooked(w http.ResponseWriter, r *http.Request) {
	id, ok := a.pathID(w, r, "id")
	if !ok {
		return
	}
	entryID, ok := a.pathID(w, r, "cid")
	if !ok {
		return
	}
	if err := a.d.Recipes.DeleteCooked(r.Context(), id, entryID); err != nil {
		a.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// recipeResponse is a saved recipe plus what did not fit in it: how many of the image_urls failed to arrive (the
// key is omitted when none did, so the plain recipe shape stays as it was).
type recipeResponse struct {
	recipes.Recipe
	PhotoFailures int `json:"photo_failures,omitempty"`
}

// addImages downloads image_urls into photo rows: at most maxImages, in order, a failing one logged and skipped (it
// never fails the save), a file that does not store rolls its row back. It answers how many did not arrive, so the
// caller can tell the user instead of losing the photos silently.
func (a *api) addImages(r *http.Request, recipeID int64, urls []string) int {
	failures := 0
	for i, raw := range urls {
		if i == maxImages {
			break
		}
		data, err := a.d.Fetch.Fetch(r.Context(), raw)
		if err != nil {
			failures++
			a.d.Log.WarnContext(r.Context(), "image fetch skipped", "url", raw, logging.Err(err))
			continue
		}
		photoID, err := a.d.Recipes.AddPhoto(r.Context(), recipeID)
		if err != nil {
			failures++
			a.d.Log.WarnContext(r.Context(), "image row skipped", "url", raw, logging.Err(err))
			continue
		}
		if err := a.d.Photos.Save(photoID, bytes.NewReader(data)); err != nil {
			failures++
			if delErr := a.d.Recipes.DeletePhoto(r.Context(), recipeID, photoID); delErr != nil {
				a.d.Log.WarnContext(r.Context(), "image row rollback failed", "photo", photoID, logging.Err(delErr))
			}
			a.d.Log.WarnContext(r.Context(), "image save skipped", "url", raw, logging.Err(err))
		}
	}
	return failures
}

// dropPhotos removes photo files whose rows are gone.
func (a *api) dropPhotos(r *http.Request, list []recipes.Photo) {
	for _, p := range list {
		if err := a.d.Photos.Delete(p.ID); err != nil {
			a.d.Log.WarnContext(r.Context(), "photo file delete failed", "photo", p.ID, logging.Err(err))
		}
	}
}
