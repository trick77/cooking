package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/trick77/cooking/internal/recipes"
)

// theNow is the fixed clock the recipe tests run on (noon local: "today" is this date wherever the machine is).
var theNow = time.Date(2026, 12, 19, 12, 0, 0, 0, time.Local)

func TestRecipesCRUD(t *testing.T) {
	f := newFixture(t, theNow)
	create := f.do(http.MethodPost, "/api/v1/recipes", `{
		"title": "Älplermagronen", "description": "Mit Käse.", "servings": 2,
		"prep_min": 10, "cook_min": 20, "total_min": 30,
		"seasons": ["winter"], "tags": ["Käse"],
		"ingredients": [{"amount": 500, "unit": "g", "name": "Magronen"}],
		"steps": [{"text": "Kochen", "timer_min": 10}]
	}`, true, nil)
	if create.Code != http.StatusCreated {
		t.Fatalf("POST /recipes = %d %s, want 201", create.Code, create.Body.String())
	}
	var rec recipes.Recipe
	decodeBody(t, create, &rec)
	if rec.ID == 0 || rec.Title != "Älplermagronen" || len(rec.Ingredients) != 1 || len(rec.Steps) != 1 {
		t.Fatalf("created = %+v, want the recipe with its lines", rec)
	}

	got := f.do(http.MethodGet, "/api/v1/recipes/"+itoa(rec.ID), "", true, nil)
	if got.Code != http.StatusOK {
		t.Fatalf("GET /recipes/%d = %d, want 200", rec.ID, got.Code)
	}
	var read recipes.Recipe
	decodeBody(t, got, &read)
	if read.Title != "Älplermagronen" || read.Servings != 2 || len(read.Tags) != 1 {
		t.Errorf("read = %+v, want the created recipe", read)
	}

	upd := f.do(http.MethodPut, "/api/v1/recipes/"+itoa(rec.ID), `{"title":"Raclette","servings":4}`, true, nil)
	if upd.Code != http.StatusOK {
		t.Fatalf("PUT /recipes/%d = %d, want 200", rec.ID, upd.Code)
	}
	var updated recipes.Recipe
	decodeBody(t, upd, &updated)
	if updated.Title != "Raclette" || updated.Servings != 4 || len(updated.Ingredients) != 0 {
		t.Errorf("updated = %+v, want the new content", updated)
	}

	del := f.do(http.MethodDelete, "/api/v1/recipes/"+itoa(rec.ID), "", true, nil)
	if del.Code != http.StatusNoContent {
		t.Fatalf("DELETE /recipes/%d = %d, want 204", rec.ID, del.Code)
	}
	missing := f.do(http.MethodGet, "/api/v1/recipes/"+itoa(rec.ID), "", true, nil)
	if missing.Code != http.StatusNotFound || !strings.Contains(missing.Body.String(), "Rezept nicht gefunden.") {
		t.Errorf("GET after delete = %d %s, want 404 and the German message", missing.Code, missing.Body.String())
	}
}

func TestRecipes_badIDs(t *testing.T) {
	f := newFixture(t, theNow)
	for _, path := range []string{"/api/v1/recipes/abc", "/api/v1/recipes/0", "/api/v1/recipes/-1", "/api/v1/recipes/"} {
		rec := f.do(http.MethodGet, path, "", false, nil)
		if rec.Code != http.StatusNotFound {
			t.Errorf("GET %s = %d, want 404", path, rec.Code)
		}
	}
}

func TestRecipes_similarAndForce(t *testing.T) {
	f := newFixture(t, theNow)
	first := f.do(http.MethodPost, "/api/v1/recipes", `{"title":"Älplermagronen!"}`, true, nil)
	if first.Code != http.StatusCreated {
		t.Fatalf("POST = %d, want 201", first.Code)
	}

	dup := f.do(http.MethodPost, "/api/v1/recipes", `{"title":"alplermagronen"}`, true, nil)
	if dup.Code != http.StatusConflict {
		t.Fatalf("POST similar = %d %s, want 409", dup.Code, dup.Body.String())
	}
	var similar struct {
		Similar []recipes.Ref `json:"similar"`
	}
	decodeBody(t, dup, &similar)
	if len(similar.Similar) != 1 || similar.Similar[0].Title != "Älplermagronen!" {
		t.Errorf("409 body = %s, want the look-alike", dup.Body.String())
	}

	forced := f.do(http.MethodPost, "/api/v1/recipes?force=1", `{"title":"alplermagronen"}`, true, nil)
	if forced.Code != http.StatusCreated {
		t.Errorf("POST force = %d %s, want 201", forced.Code, forced.Body.String())
	}
}

func TestRecipes_duplicateOf(t *testing.T) {
	f := newFixture(t, theNow)
	body := `{"title":"Erste","source_url":"https://example.com/rezept?id=7&utm_source=nl"}`
	first := f.do(http.MethodPost, "/api/v1/recipes", body, true, nil)
	if first.Code != http.StatusCreated {
		t.Fatalf("POST = %d, want 201", first.Code)
	}
	var a recipes.Recipe
	decodeBody(t, first, &a)

	// The same recipe under a dressed-up URL is the same source.
	dup := f.do(http.MethodPost, "/api/v1/recipes",
		`{"title":"Zweite","source_url":"https://www.example.com/rezept?id=7"}`, true, nil)
	if dup.Code != http.StatusConflict {
		t.Fatalf("POST duplicate = %d %s, want 409", dup.Code, dup.Body.String())
	}
	var body409 struct {
		DuplicateOf recipes.Ref `json:"duplicate_of"`
	}
	decodeBody(t, dup, &body409)
	if body409.DuplicateOf.ID != a.ID || body409.DuplicateOf.Title != "Erste" {
		t.Errorf("409 body = %s, want the recipe holding the source", dup.Body.String())
	}

	// Updating onto somebody else's source is refused, keeping one's own is fine.
	other := f.do(http.MethodPost, "/api/v1/recipes", `{"title":"Dritte"}`, true, nil)
	var c recipes.Recipe
	decodeBody(t, other, &c)
	if got := f.do(http.MethodPut, "/api/v1/recipes/"+itoa(c.ID),
		`{"title":"Dritte","source_url":"https://example.com/rezept?id=7"}`, true, nil); got.Code != http.StatusConflict {
		t.Errorf("PUT duplicate = %d, want 409", got.Code)
	}
	if got := f.do(http.MethodPut, "/api/v1/recipes/"+itoa(a.ID),
		`{"title":"Erste","source_url":"https://example.com/rezept?id=7"}`, true, nil); got.Code != http.StatusOK {
		t.Errorf("PUT keeping its own source = %d, want 200", got.Code)
	}
}

func TestRecipes_imageURLs(t *testing.T) {
	f := newFixture(t, theNow)
	good := photoJPEG(t)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/good.jpg" {
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write(good)
			return
		}
		http.NotFound(w, r)
	}))
	t.Cleanup(srv.Close)

	create := f.do(http.MethodPost, "/api/v1/recipes",
		`{"title":"Mit Bild","image_urls":["`+srv.URL+`/good.jpg","`+srv.URL+`/missing.jpg","`+srv.URL+`/missing2.jpg"]}`, true, nil)
	if create.Code != http.StatusCreated {
		t.Fatalf("POST = %d %s, want 201", create.Code, create.Body.String())
	}
	var rec recipes.Recipe
	decodeBody(t, create, &rec)
	if len(rec.Photos) != 1 {
		t.Fatalf("photos = %+v, want one (the failing URL is skipped, never fatal)", rec.Photos)
	}
	// The failures are counted in the response so the user hears about them.
	var body struct {
		PhotoFailures *int `json:"photo_failures"`
	}
	decodeBody(t, create, &body)
	if body.PhotoFailures == nil || *body.PhotoFailures != 2 {
		t.Errorf("photo_failures = %v, want 2 (the key is omitted when none fail)", body.PhotoFailures)
	}
	photo := f.do(http.MethodGet, "/api/v1/photos/"+itoa(rec.Photos[0].ID)+"/large", "", false, nil)
	if photo.Code != http.StatusOK || photo.Header().Get("Content-Type") != "image/jpeg" {
		t.Errorf("photo = %d %s, want 200 image/jpeg", photo.Code, photo.Header().Get("Content-Type"))
	}
	// A save where every photo arrives carries no photo_failures key at all.
	all := f.do(http.MethodPost, "/api/v1/recipes",
		`{"title":"Mit gutem Bild","image_urls":["`+srv.URL+`/good.jpg"]}`, true, nil)
	if strings.Contains(all.Body.String(), "photo_failures") {
		t.Errorf("body = %s, want no photo_failures when nothing failed", all.Body.String())
	}
}

func TestListFilters(t *testing.T) {
	f := newFixture(t, theNow)
	winter := f.newRecipe(recipes.RecipeInput{Title: "Wintergemüse", Cuisine: "schweizerisch",
		Seasons: []string{"winter"}, TotalMin: 60, Tags: []string{"herzhaft"}})
	quick := f.newRecipe(recipes.RecipeInput{Title: "Salat", Cuisine: "schweizerisch", TotalMin: 20})
	summer := f.newRecipe(recipes.RecipeInput{Title: "Gazpacho", Seasons: []string{"summer"}, TotalMin: 10})
	if err := f.recipes.SetRating(t.Context(), winter.ID, intp(5)); err != nil {
		t.Fatalf("SetRating: %v", err)
	}

	list := func(query string) []int64 {
		t.Helper()
		rec := f.do(http.MethodGet, "/api/v1/recipes"+query, "", false, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /recipes%s = %d %s", query, rec.Code, rec.Body.String())
		}
		var body struct {
			Recipes []recipes.RecipeCard `json:"recipes"`
		}
		decodeBody(t, rec, &body)
		ids := make([]int64, len(body.Recipes))
		for i, c := range body.Recipes {
			ids[i] = c.ID
		}
		return ids
	}
	for _, tc := range []struct {
		query string
		want  []int64
	}{
		{"", []int64{summer.ID, quick.ID, winter.ID}}, // created order reversed: newest first
		{"?cuisine=schweizerisch", []int64{quick.ID, winter.ID}},
		{"?tag=herzhaft", []int64{winter.ID}},
		{"?season=winter", []int64{quick.ID, winter.ID}},
		{"?max_minutes=30", []int64{summer.ID, quick.ID}},
		{"?min_rating=4", []int64{winter.ID}},
		{"?q=Wintergemüse", []int64{winter.ID}},
		{"?sort=title", []int64{summer.ID, quick.ID, winter.ID}},
	} {
		got := list(tc.query)
		if !sameIDs(got, tc.want) {
			t.Errorf("GET /recipes%s = %v, want %v", tc.query, got, tc.want)
		}
	}
	for _, query := range []string{"?max_minutes=abc", "?max_minutes=-1", "?min_rating=9", "?collection=x"} {
		rec := f.do(http.MethodGet, "/api/v1/recipes"+query, "", false, nil)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("GET /recipes%s = %d, want 400", query, rec.Code)
		}
	}
}

// sameIDs compares ids as sets: the default sort decides the order.
func sameIDs(got, want []int64) bool {
	if len(got) != len(want) {
		return false
	}
	set := map[int64]bool{}
	for _, id := range got {
		set[id] = true
	}
	for _, id := range want {
		if !set[id] {
			return false
		}
	}
	return true
}

func TestRating(t *testing.T) {
	f := newFixture(t, theNow)
	rec := f.newRecipe(recipes.RecipeInput{Title: "Suppe"})
	path := "/api/v1/recipes/" + itoa(rec.ID) + "/rating"
	if got := f.do(http.MethodPut, path, `{"rating":4}`, true, nil); got.Code != http.StatusNoContent {
		t.Fatalf("PUT rating = %d, want 204", got.Code)
	}
	body := f.do(http.MethodGet, "/api/v1/recipes/"+itoa(rec.ID), "", false, nil)
	var rated recipes.Recipe
	decodeBody(t, body, &rated)
	if rated.Rating == nil || *rated.Rating != 4 {
		t.Errorf("rating = %v, want 4", rated.Rating)
	}
	if got := f.do(http.MethodPut, path, `{"rating":null}`, true, nil); got.Code != http.StatusNoContent {
		t.Errorf("PUT rating null = %d, want 204", got.Code)
	}
	if got := f.do(http.MethodPut, path, `{"rating":9}`, true, nil); got.Code != http.StatusBadRequest {
		t.Errorf("PUT rating 9 = %d, want 400", got.Code)
	}
}

func TestCooked(t *testing.T) {
	f := newFixture(t, theNow)
	rec := f.newRecipe(recipes.RecipeInput{Title: "Suppe"})
	base := "/api/v1/recipes/" + itoa(rec.ID) + "/cooked"

	// No cooked_on: today from the injected clock.
	def := f.do(http.MethodPost, base, `{"note":"lecker"}`, true, nil)
	if def.Code != http.StatusCreated {
		t.Fatalf("POST cooked = %d %s, want 201", def.Code, def.Body.String())
	}
	var entry recipes.CookEntry
	decodeBody(t, def, &entry)
	if entry.CookedOn != "2026-12-19" || entry.Note != "lecker" {
		t.Errorf("entry = %+v, want 2026-12-19 lecker", entry)
	}

	// A date in the future is refused, one in the past is kept.
	if future := f.do(http.MethodPost, base, `{"cooked_on":"2027-01-01"}`, true, nil); future.Code != http.StatusBadRequest {
		t.Errorf("POST cooked future = %d, want 400", future.Code)
	}
	past := f.do(http.MethodPost, base, `{"cooked_on":"2026-11-03"}`, true, nil)
	if past.Code != http.StatusCreated {
		t.Fatalf("POST cooked past = %d, want 201", past.Code)
	}
	var second recipes.CookEntry
	decodeBody(t, past, &second)

	del := f.do(http.MethodDelete, base+"/"+itoa(second.ID), "", true, nil)
	if del.Code != http.StatusNoContent {
		t.Errorf("DELETE cooked = %d, want 204", del.Code)
	}
}

func TestFacets(t *testing.T) {
	f := newFixture(t, theNow)
	f.newRecipe(recipes.RecipeInput{Title: "Suppe", Cuisine: "italienisch", Tags: []string{"süss", "schnell"}})

	tags := f.do(http.MethodGet, "/api/v1/tags", "", false, nil)
	if tags.Code != http.StatusOK {
		t.Fatalf("GET /tags = %d, want 200", tags.Code)
	}
	var tagBody struct {
		Tags []string `json:"tags"`
	}
	decodeBody(t, tags, &tagBody)
	if len(tagBody.Tags) != 2 || tagBody.Tags[0] != "schnell" {
		t.Errorf("tags = %v, want the two sorted", tagBody.Tags)
	}

	cuisines := f.do(http.MethodGet, "/api/v1/cuisines", "", false, nil)
	var cuiBody struct {
		Cuisines []string `json:"cuisines"`
	}
	decodeBody(t, cuisines, &cuiBody)
	if len(cuiBody.Cuisines) != 1 || cuiBody.Cuisines[0] != "italienisch" {
		t.Errorf("cuisines = %v, want italienisch", cuiBody.Cuisines)
	}
}

func TestBadRequests(t *testing.T) {
	f := newFixture(t, theNow)
	// A sort or season the API does not know is a 400 with the German message.
	for _, query := range []string{"?sort=chaos", "?season=monsoon"} {
		rec := f.do(http.MethodGet, "/api/v1/recipes"+query, "", false, nil)
		if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), `"error"`) {
			t.Errorf("GET /recipes%s = %d %s, want 400 and the error shape", query, rec.Code, rec.Body.String())
		}
	}
	// A body that is no JSON is a 400, an unknown recipe a 404.
	rec := f.do(http.MethodPost, "/api/v1/recipes", `{"title":`, true, nil)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "Das ist kein lesbares JSON.") {
		t.Errorf("POST junk = %d %s, want 400 and the German message", rec.Code, rec.Body.String())
	}
	rec = f.do(http.MethodGet, "/api/v1/recipes/404", "", false, nil)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "Rezept nicht gefunden.") {
		t.Errorf("GET unknown = %d %s, want 404 and the German message", rec.Code, rec.Body.String())
	}
	// The validation errors of the services surface as 400 with their message.
	rec = f.do(http.MethodPost, "/api/v1/recipes", `{"title":"  "}`, true, nil)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "Bitte gib dem Rezept einen Titel.") {
		t.Errorf("POST no title = %d %s, want 400 and the German message", rec.Code, rec.Body.String())
	}
}

func TestCookLogVisibility(t *testing.T) {
	f := newFixture(t, theNow)
	rec := f.newRecipe(recipes.RecipeInput{Title: "Suppe"})
	base := "/api/v1/recipes/" + itoa(rec.ID) + "/cooked"
	if got := f.do(http.MethodPost, base, `{}`, true, nil); got.Code != http.StatusCreated {
		t.Fatalf("POST cooked = %d, want 201", got.Code)
	}

	// A guest sees the counts but never the entries.
	guest := f.do(http.MethodGet, "/api/v1/recipes/"+itoa(rec.ID), "", false, nil)
	if !strings.Contains(guest.Body.String(), `"cooked_count":1`) ||
		!strings.Contains(guest.Body.String(), `"last_cooked":"2026-12-19"`) {
		t.Errorf("guest recipe = %s, want rating and cooking counts", guest.Body.String())
	}
	if strings.Contains(guest.Body.String(), "cook_log") {
		t.Errorf("guest recipe = %s, want no cook_log", guest.Body.String())
	}
	// The owner sees the log.
	owner := f.do(http.MethodGet, "/api/v1/recipes/"+itoa(rec.ID), "", true, nil)
	if !strings.Contains(owner.Body.String(), `"cook_log":[`) {
		t.Errorf("owner recipe = %s, want the cook_log", owner.Body.String())
	}
}
