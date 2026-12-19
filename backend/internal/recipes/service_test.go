package recipes

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/trick77/cooking/internal/store"
)

// newService migrates a fresh database and returns a service over it.
func newService(t *testing.T) *Service {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "cooking.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return New(db)
}

// create stores in and fails the test when it does not.
func create(t *testing.T, s *Service, in RecipeInput) Recipe {
	t.Helper()
	r, err := s.Create(context.Background(), in)
	if err != nil {
		t.Fatalf("Create(%q): %v", in.Title, err)
	}
	return r
}

// floatp is a *float64 literal for the test tables.
func floatp(v float64) *float64 { return &v }

// intp is a *int literal for the test tables.
func intp(v int) *int { return &v }

// date is noon UTC on that day, a fixed clock for everything "today".
func date(y int, m time.Month, d int) time.Time { return time.Date(y, m, d, 12, 0, 0, 0, time.UTC) }

func TestCRUDRoundTrip(t *testing.T) {
	s := newService(t)
	in := RecipeInput{
		Title:       "  Älplermagronen  ",
		Description: "  Kartoffeln, Käse, Magronen.  ",
		SourceURL:   "https://www.example.com/a/",
		Cuisine:     "schweizerisch",
		Translated:  true,
		Servings:    2,
		PrepMin:     10,
		CookMin:     20,
		TotalMin:    30,
		Seasons:     []string{"autumn", "winter", "autumn"},
		Tags:        []string{"Käse", " winterhaltig ", "käse"},
		Ingredients: []Ingredient{
			{Amount: floatp(500), Unit: "g", Name: "Älplermagronen", Note: "gute Sorte", Section: "Teigwaren"},
			{Amount: nil, Unit: "", Name: "  Salz  ", Note: "", Section: ""},
		},
		Steps: []Step{
			{Text: "Wasser aufsetzen", TimerMin: nil},
			{Text: "Käse schmelzen", TimerMin: intp(5)},
		},
	}
	created := create(t, s, in)
	if created.ID == 0 {
		t.Fatal("Create: id is 0")
	}

	got, err := s.Get(context.Background(), created.ID, true)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	want := Recipe{
		ID:          created.ID,
		Title:       "Älplermagronen",
		Description: "Kartoffeln, Käse, Magronen.",
		SourceURL:   "https://www.example.com/a/",
		Cuisine:     "schweizerisch",
		Translated:  true,
		Servings:    2,
		PrepMin:     10,
		CookMin:     20,
		TotalMin:    30,
		Seasons:     []string{"autumn", "winter"},
		Tags:        []string{"Käse", "winterhaltig"},
		Ingredients: []Ingredient{
			{Amount: floatp(500), Unit: "g", Name: "Älplermagronen", Note: "gute Sorte", Section: "Teigwaren"},
			{Amount: nil, Unit: "", Name: "Salz", Note: "", Section: ""},
		},
		Steps:       []Step{{Text: "Wasser aufsetzen", TimerMin: nil}, {Text: "Käse schmelzen", TimerMin: intp(5)}},
		Photos:      []Photo{},
		Collections: []CollectionRef{},
	}
	assertRecipe(t, got, want)

	// Update replaces the content wholesale.
	updated, err := s.Update(context.Background(), created.ID, RecipeInput{
		Title:       "Raclette",
		Servings:    4,
		Tags:        []string{"Käse"},
		Ingredients: []Ingredient{{Amount: floatp(1), Unit: "kg", Name: "Raclettekäse"}},
		Steps:       []Step{{Text: "Schmelzen"}},
	})
	if err != nil {
		t.Fatalf("Update: %v", err)
	}
	if updated.Title != "Raclette" || updated.Servings != 4 || len(updated.Ingredients) != 1 || len(updated.Steps) != 1 {
		t.Errorf("Update = %+v, want the new content", updated)
	}
	if updated.Description != "" || updated.Cuisine != "" || len(updated.Tags) != 1 {
		t.Errorf("Update = %+v, want the old content gone", updated)
	}

	if err := s.Delete(context.Background(), created.ID); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if _, err := s.Get(context.Background(), created.ID, false); !errors.Is(err, ErrNotFound) {
		t.Errorf("Get after Delete = %v, want ErrNotFound", err)
	}
	if err := s.Delete(context.Background(), created.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("Delete again = %v, want ErrNotFound", err)
	}
}

func assertRecipe(t *testing.T, got, want Recipe) {
	t.Helper()
	if got.Title != want.Title || got.Description != want.Description || got.SourceURL != want.SourceURL ||
		got.Cuisine != want.Cuisine || got.Translated != want.Translated || got.Servings != want.Servings ||
		got.PrepMin != want.PrepMin || got.CookMin != want.CookMin || got.TotalMin != want.TotalMin {
		t.Errorf("recipe = %+v, want %+v", got, want)
	}
	if strings.Join(got.Seasons, ",") != strings.Join(want.Seasons, ",") {
		t.Errorf("seasons = %v, want %v", got.Seasons, want.Seasons)
	}
	if strings.Join(got.Tags, ",") != strings.Join(want.Tags, ",") {
		t.Errorf("tags = %v, want %v", got.Tags, want.Tags)
	}
	if len(got.Ingredients) != len(want.Ingredients) {
		t.Fatalf("ingredients = %+v, want %+v", got.Ingredients, want.Ingredients)
	}
	for i := range want.Ingredients {
		g, w := got.Ingredients[i], want.Ingredients[i]
		if (g.Amount == nil) != (w.Amount == nil) || (g.Amount != nil && *g.Amount != *w.Amount) ||
			g.Unit != w.Unit || g.Name != w.Name || g.Note != w.Note || g.Section != w.Section {
			t.Errorf("ingredient %d = %+v, want %+v", i, g, w)
		}
	}
	if len(got.Steps) != len(want.Steps) {
		t.Fatalf("steps = %+v, want %+v", got.Steps, want.Steps)
	}
	for i := range want.Steps {
		g, w := got.Steps[i], want.Steps[i]
		if (g.TimerMin == nil) != (w.TimerMin == nil) || (g.TimerMin != nil && *g.TimerMin != *w.TimerMin) || g.Text != w.Text {
			t.Errorf("step %d = %+v, want %+v", i, g, w)
		}
	}
}

func TestValidation(t *testing.T) {
	s := newService(t)
	for _, tc := range []struct {
		name string
		in   RecipeInput
	}{
		{"no title", RecipeInput{}},
		{"blank title", RecipeInput{Title: "   "}},
		{"servings below one", RecipeInput{Title: "Suppe", Servings: -1}},
		{"unknown season", RecipeInput{Title: "Suppe", Seasons: []string{"monsoon"}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := s.Create(context.Background(), tc.in)
			var verr *ValidationError
			if !errors.As(err, &verr) {
				t.Fatalf("Create = %v, want a *ValidationError", err)
			}
			if verr.Message == "" {
				t.Error("ValidationError.Message is empty")
			}
		})
	}
	// 0 servings means "not entered": four portions.
	r := create(t, s, RecipeInput{Title: "Suppe"})
	if r.Servings != 4 {
		t.Errorf("servings = %d, want 4", r.Servings)
	}
}

func TestDuplicateSource(t *testing.T) {
	s := newService(t)
	first := create(t, s, RecipeInput{Title: "Basis", SourceURL: "https://example.com/rezept?utm_source=newsletter&id=7"})

	// The same recipe under a dressed-up URL is still the same source.
	_, err := s.Create(context.Background(), RecipeInput{Title: "Kopie", SourceURL: "https://www.example.com/rezept?id=7&fbclid=abc#top"})
	var dup *DuplicateSourceError
	if !errors.As(err, &dup) {
		t.Fatalf("Create duplicate = %v, want a *DuplicateSourceError", err)
	}
	if !errors.Is(err, ErrDuplicateSource) {
		t.Errorf("Create duplicate = %v, want it to wrap ErrDuplicateSource", err)
	}
	if dup.Ref.ID != first.ID || dup.Ref.Title != "Basis" {
		t.Errorf("duplicate Ref = %+v, want %+v", dup.Ref, Ref{ID: first.ID, Title: "Basis"})
	}

	// Updating onto somebody else's source is refused; keeping one's own is fine.
	other := create(t, s, RecipeInput{Title: "Anderes"})
	if _, err := s.Update(context.Background(), other.ID, RecipeInput{Title: "Anderes", SourceURL: "https://example.com/rezept?id=7"}); !errors.Is(err, ErrDuplicateSource) {
		t.Errorf("Update duplicate = %v, want ErrDuplicateSource", err)
	}
	if _, err := s.Update(context.Background(), first.ID, RecipeInput{Title: "Basis", SourceURL: "https://example.com/rezept?id=7&"}); err != nil {
		t.Errorf("Update keeping its own source: %v", err)
	}
	// No source at all is no duplicate.
	create(t, s, RecipeInput{Title: "Ohne Quelle"})
	create(t, s, RecipeInput{Title: "Auch ohne Quelle"})
}

func TestFindBySource(t *testing.T) {
	s := newService(t)
	r := create(t, s, RecipeInput{Title: "Rösti", SourceURL: "https://www.example.com/roesti/"})
	ref, err := s.FindBySource(context.Background(), "HTTPS://Example.com/roesti?utm_campaign=x")
	if err != nil {
		t.Fatalf("FindBySource: %v", err)
	}
	if ref == nil || ref.ID != r.ID || ref.Title != "Rösti" {
		t.Errorf("FindBySource = %+v, want id %d", ref, r.ID)
	}
	none, err := s.FindBySource(context.Background(), "https://example.com/nothing")
	if err != nil || none != nil {
		t.Errorf("FindBySource(missing) = %v, %v, want nil, nil", none, err)
	}
}

func TestSimilar(t *testing.T) {
	s := newService(t)
	r := create(t, s, RecipeInput{Title: "Älplermagronen!"})
	create(t, s, RecipeInput{Title: "Rösti"})

	refs, err := s.Similar(context.Background(), "alplermagronen", 0)
	if err != nil {
		t.Fatalf("Similar: %v", err)
	}
	if len(refs) != 1 || refs[0].ID != r.ID || refs[0].Title != "Älplermagronen!" {
		t.Errorf("Similar = %+v, want one hit %d", refs, r.ID)
	}
	refs, err = s.Similar(context.Background(), "Älplermagronen!", r.ID)
	if err != nil {
		t.Fatalf("Similar: %v", err)
	}
	if len(refs) != 0 {
		t.Errorf("Similar with the recipe excluded = %+v, want none", refs)
	}
}

func TestSetRating(t *testing.T) {
	s := newService(t)
	r := create(t, s, RecipeInput{Title: "Suppe"})
	if err := s.SetRating(context.Background(), r.ID, intp(5)); err != nil {
		t.Fatalf("SetRating: %v", err)
	}
	got, err := s.Get(context.Background(), r.ID, false)
	if err != nil || got.Rating == nil || *got.Rating != 5 {
		t.Errorf("rating = %v, %v, want 5", got.Rating, err)
	}
	if err := s.SetRating(context.Background(), r.ID, nil); err != nil {
		t.Fatalf("SetRating(nil): %v", err)
	}
	if got, _ := s.Get(context.Background(), r.ID, false); got.Rating != nil {
		t.Errorf("rating = %v, want it cleared", *got.Rating)
	}
	if err := s.SetRating(context.Background(), r.ID, intp(6)); err == nil {
		t.Error("SetRating(6) = nil, want a ValidationError")
	}
	if err := s.SetRating(context.Background(), 404, intp(3)); !errors.Is(err, ErrNotFound) {
		t.Errorf("SetRating(missing) = %v, want ErrNotFound", err)
	}
}

func TestCookLog(t *testing.T) {
	s := newService(t)
	r := create(t, s, RecipeInput{Title: "Suppe"})

	day := func(y int, m time.Month, d int) time.Time { return time.Date(y, m, d, 12, 0, 0, 0, time.UTC) }
	first, err := s.AddCooked(context.Background(), r.ID, day(2026, time.November, 1), "mit Brot")
	if err != nil {
		t.Fatalf("AddCooked: %v", err)
	}
	if first.CookedOn != "2026-11-01" || first.Note != "mit Brot" {
		t.Errorf("AddCooked = %+v, want 2026-11-01", first)
	}
	if _, err := s.AddCooked(context.Background(), r.ID, day(2026, time.December, 2), ""); err != nil {
		t.Fatalf("AddCooked: %v", err)
	}

	got, err := s.Get(context.Background(), r.ID, true)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if got.CookedCount != 2 || got.LastCooked == nil || *got.LastCooked != "2026-12-02" {
		t.Errorf("cooked_count = %d, last_cooked = %v, want 2 and 2026-12-02", got.CookedCount, got.LastCooked)
	}

	if err := s.DeleteCooked(context.Background(), r.ID, first.ID); err != nil {
		t.Fatalf("DeleteCooked: %v", err)
	}
	got, _ = s.Get(context.Background(), r.ID, true)
	if got.CookedCount != 1 || got.LastCooked == nil || *got.LastCooked != "2026-12-02" {
		t.Errorf("after delete: cooked_count = %d, last_cooked = %v, want 1 and 2026-12-02", got.CookedCount, got.LastCooked)
	}
	if got.CookLog == nil || len(*got.CookLog) != 1 {
		t.Errorf("cook_log = %+v, want one entry", got.CookLog)
	}
	// The remaining entry's delete takes the recipe back to "never cooked".
	if err := s.DeleteCooked(context.Background(), r.ID, (*got.CookLog)[0].ID); err != nil {
		t.Fatalf("DeleteCooked: %v", err)
	}
	got, _ = s.Get(context.Background(), r.ID, true)
	if got.CookedCount != 0 || got.LastCooked != nil {
		t.Errorf("after deleting all: cooked_count = %d, last_cooked = %v, want 0 and nil", got.CookedCount, got.LastCooked)
	}
	if err := s.DeleteCooked(context.Background(), r.ID, 4242); !errors.Is(err, ErrNotFound) {
		t.Errorf("DeleteCooked(missing) = %v, want ErrNotFound", err)
	}
	if _, err := s.AddCooked(context.Background(), 404, day(2026, 1, 1), ""); !errors.Is(err, ErrNotFound) {
		t.Errorf("AddCooked(missing recipe) = %v, want ErrNotFound", err)
	}
}

func TestCookLogJSON(t *testing.T) {
	s := newService(t)
	r := create(t, s, RecipeInput{Title: "Suppe"})
	if _, err := s.AddCooked(context.Background(), r.ID, time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC), "lecker"); err != nil {
		t.Fatalf("AddCooked: %v", err)
	}

	without, err := s.Get(context.Background(), r.ID, false)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	plain, err := json.Marshal(without)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if strings.Contains(string(plain), "cook_log") {
		t.Errorf("marshal(without log) = %s, want no cook_log key", plain)
	}

	with, err := s.Get(context.Background(), r.ID, true)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	full, err := json.Marshal(with)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if !strings.Contains(string(full), `"cook_log":[`) {
		t.Errorf("marshal(with log) = %s, want a cook_log array", full)
	}
}

func TestJSONShapes(t *testing.T) {
	s := newService(t)
	r := create(t, s, RecipeInput{Title: "Suppe"})
	got, err := s.Get(context.Background(), r.ID, true)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	b, err := json.Marshal(got)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	for _, want := range []string{
		`"id":`, `"title":`, `"description":`, `"source_url":`, `"translated":`, `"cuisine":`, `"servings":`,
		`"prep_min":`, `"cook_min":`, `"total_min":`, `"seasons":[]`, `"tags":[]`, `"rating":null`,
		`"last_cooked":null`, `"cooked_count":0`, `"photos":[]`, `"ingredients":[]`, `"steps":[]`,
		`"collections":[]`, `"cook_log":[]`,
	} {
		if !strings.Contains(string(b), want) {
			t.Errorf("marshal = %s, want it to contain %s", b, want)
		}
	}
	// Slices marshal as [], never null (rating and last_cooked are meant to be null here).
	for _, nullSlice := range []string{`"seasons":null`, `"tags":null`, `"photos":null`, `"ingredients":null`,
		`"steps":null`, `"collections":null`, `"cook_log":null`} {
		if strings.Contains(string(b), nullSlice) {
			t.Errorf("marshal = %s, want no %s", b, nullSlice)
		}
	}
}

// TestPhotoIDsNeverReuse pins the AUTOINCREMENT on photos: photo files are served with an immutable cache, so a
// deleted photo's id must never come back on a later one.
func TestPhotoIDsNeverReuse(t *testing.T) {
	s := newService(t)
	r := create(t, s, RecipeInput{Title: "Suppe"})
	first, err := s.AddPhoto(context.Background(), r.ID)
	if err != nil {
		t.Fatalf("AddPhoto: %v", err)
	}
	newest, err := s.AddPhoto(context.Background(), r.ID)
	if err != nil {
		t.Fatalf("AddPhoto: %v", err)
	}
	if err := s.DeletePhoto(context.Background(), r.ID, newest); err != nil {
		t.Fatalf("DeletePhoto: %v", err)
	}
	again, err := s.AddPhoto(context.Background(), r.ID)
	if err != nil {
		t.Fatalf("AddPhoto: %v", err)
	}
	if again <= newest || again <= first {
		t.Errorf("photo ids = %d, %d, then %d: the deleted id came back", first, newest, again)
	}
}

func TestCollections(t *testing.T) {
	s := newService(t)
	ctx := context.Background()
	erste := create(t, s, RecipeInput{Title: "Erste"})
	zweite := create(t, s, RecipeInput{Title: "Zweite"})

	col, err := s.CreateCollection(ctx, "  Sonntage  ")
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}
	if col.Name != "Sonntage" || col.Count != 0 {
		t.Errorf("CreateCollection = %+v, want Sonntage, 0", col)
	}
	for _, id := range []int64{erste.ID, zweite.ID, zweite.ID} {
		if err := s.AddToCollection(ctx, col.ID, id); err != nil {
			t.Fatalf("AddToCollection: %v", err)
		}
	}
	cols, err := s.Collections(ctx)
	if err != nil {
		t.Fatalf("Collections: %v", err)
	}
	if len(cols) != 1 || cols[0].ID != col.ID || cols[0].Count != 2 {
		t.Errorf("Collections = %+v, want one collection with 2 recipes", cols)
	}
	got, err := s.Get(ctx, erste.ID, false)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if len(got.Collections) != 1 || got.Collections[0].ID != col.ID || got.Collections[0].Name != "Sonntage" {
		t.Errorf("recipe collections = %+v, want Sonntage", got.Collections)
	}

	if err := s.RenameCollection(ctx, col.ID, "Feiertage"); err != nil {
		t.Fatalf("RenameCollection: %v", err)
	}
	if err := s.RemoveFromCollection(ctx, col.ID, zweite.ID); err != nil {
		t.Fatalf("RemoveFromCollection: %v", err)
	}
	cols, _ = s.Collections(ctx)
	if cols[0].Name != "Feiertage" || cols[0].Count != 1 {
		t.Errorf("Collections = %+v, want Feiertage with 1 recipe", cols)
	}

	if err := s.DeleteCollection(ctx, col.ID); err != nil {
		t.Fatalf("DeleteCollection: %v", err)
	}
	cols, _ = s.Collections(ctx)
	if len(cols) != 0 {
		t.Errorf("Collections = %+v, want none", cols)
	}
	got, _ = s.Get(ctx, erste.ID, false)
	if len(got.Collections) != 0 {
		t.Errorf("recipe collections = %+v, want none (the recipes stay)", got.Collections)
	}

	// The unhappy paths. (A freshly allocated id can recycle a deleted one, so "missing" is a far-away id.)
	const missing = 4242
	if _, err := s.CreateCollection(ctx, "  "); err == nil {
		t.Error("CreateCollection(blank) = nil, want a ValidationError")
	}
	if err := s.RenameCollection(ctx, missing, "Neu"); !errors.Is(err, ErrNotFound) {
		t.Errorf("RenameCollection(missing) = %v, want ErrNotFound", err)
	}
	if err := s.RenameCollection(ctx, missing, ""); err == nil {
		t.Error("RenameCollection(blank name) = nil, want a ValidationError")
	}
	if err := s.DeleteCollection(ctx, missing); !errors.Is(err, ErrNotFound) {
		t.Errorf("DeleteCollection(missing) = %v, want ErrNotFound", err)
	}
	if err := s.AddToCollection(ctx, missing, erste.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("AddToCollection(missing collection) = %v, want ErrNotFound", err)
	}
	neu, err := s.CreateCollection(ctx, "Neu")
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}
	if err := s.AddToCollection(ctx, neu.ID, missing); !errors.Is(err, ErrNotFound) {
		t.Errorf("AddToCollection(missing recipe) = %v, want ErrNotFound", err)
	}
	if err := s.RemoveFromCollection(ctx, missing, erste.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("RemoveFromCollection(missing collection) = %v, want ErrNotFound", err)
	}
}

func TestPhotos(t *testing.T) {
	s := newService(t)
	r := create(t, s, RecipeInput{Title: "Suppe"})

	id1, err := s.AddPhoto(context.Background(), r.ID)
	if err != nil {
		t.Fatalf("AddPhoto: %v", err)
	}
	id2, err := s.AddPhoto(context.Background(), r.ID)
	if err != nil {
		t.Fatalf("AddPhoto: %v", err)
	}
	got, err := s.Get(context.Background(), r.ID, false)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if len(got.Photos) != 2 || got.Photos[0].ID != id1 || got.Photos[1].ID != id2 {
		t.Errorf("photos = %+v, want %d then %d", got.Photos, id1, id2)
	}
	// A card's photo_id is the first photo by position.
	cards, err := s.List(context.Background(), Filter{})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(cards) != 1 || cards[0].PhotoID == nil || *cards[0].PhotoID != id1 {
		t.Errorf("cards = %+v, want photo %d", cards, id1)
	}
	exists, err := s.PhotoExists(context.Background(), id1)
	if err != nil || !exists {
		t.Errorf("PhotoExists(%d) = %v, %v, want true", id1, exists, err)
	}
	if err := s.DeletePhoto(context.Background(), r.ID, id1); err != nil {
		t.Fatalf("DeletePhoto: %v", err)
	}
	exists, err = s.PhotoExists(context.Background(), id1)
	if err != nil || exists {
		t.Errorf("PhotoExists(deleted) = %v, %v, want false", exists, err)
	}
	if err := s.DeletePhoto(context.Background(), r.ID, id1); !errors.Is(err, ErrNotFound) {
		t.Errorf("DeletePhoto again = %v, want ErrNotFound", err)
	}
	if err := s.DeletePhoto(context.Background(), 404, id2); !errors.Is(err, ErrNotFound) {
		t.Errorf("DeletePhoto(other recipe) = %v, want ErrNotFound", err)
	}
	if _, err := s.AddPhoto(context.Background(), 404); !errors.Is(err, ErrNotFound) {
		t.Errorf("AddPhoto(missing recipe) = %v, want ErrNotFound", err)
	}
}
