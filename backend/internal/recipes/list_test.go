package recipes

import (
	"context"
	"reflect"
	"testing"
)

// ids is the card ids in order, what the assertions below compare.
func ids(cards []RecipeCard) []int64 {
	out := make([]int64, len(cards))
	for i, c := range cards {
		out[i] = c.ID
	}
	return out
}

func TestListSearch(t *testing.T) {
	s := newService(t)
	kuchen := create(t, s, RecipeInput{
		Title:       "Schokoladenkuchen",
		Description: "saftig und schokoladig",
		Tags:        []string{"süss", "backen"},
		Ingredients: []Ingredient{{Amount: floatp(200), Unit: "g", Name: "Zucker"}},
		Steps:       []Step{{Text: "Ofen auf 180 Grad vorheizen"}},
	})
	suppe := create(t, s, RecipeInput{
		Title:       "Gemüsesuppe",
		Tags:        []string{"herzhaft"},
		Ingredients: []Ingredient{{Amount: floatp(1), Unit: "TL", Name: "Salz"}},
		Steps:       []Step{{Text: "Gemüse würfeln"}},
	})

	for _, tc := range []struct {
		name, query string
		want        []int64
	}{
		{"title word", "Schokoladenkuchen", []int64{kuchen.ID}},
		{"title prefix", "Schoko", []int64{kuchen.ID}},
		{"ingredient name", "Zucker", []int64{kuchen.ID}},
		{"ingredient prefix", "Zuck", []int64{kuchen.ID}},
		{"step word", "vorheizen", []int64{kuchen.ID}},
		{"tag", "süss", []int64{kuchen.ID}},
		{"description word", "saftig", []int64{kuchen.ID}},
		{"every word must match", "Zucker vorheiz", []int64{kuchen.ID}},
		{"across recipes", "gEmÜsE", []int64{suppe.ID}},
		{"no match", "Pizza", []int64{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := s.List(context.Background(), Filter{Query: tc.query})
			if err != nil {
				t.Fatalf("List(%q): %v", tc.query, err)
			}
			if !reflect.DeepEqual(ids(got), tc.want) {
				t.Errorf("List(%q) = %v, want %v", tc.query, ids(got), tc.want)
			}
		})
	}
}

// TestListSearchSafe feeds FTS5 operators and quotes into the search; the query must come back as a normal result
// (or none), never a syntax error.
func TestListSearchSafe(t *testing.T) {
	s := newService(t)
	create(t, s, RecipeInput{Title: "Suppe mit AND", Ingredients: []Ingredient{{Name: `"Zucker"`}}})
	for _, query := range []string{
		`"`, `*`, `AND`, `-`, `" * AND -`, `Zucker"`, `"Zucker`, `Suppe OR Suppe`, `NOT Suppe`,
		`Suppe * Zucker`, `(Suppe`, `Zucker)`, `^Suppe`, `Suppe NEAR Zucker`, `""`, `'''`,
	} {
		got, err := s.List(context.Background(), Filter{Query: query})
		if err != nil {
			t.Errorf("List(%q) = %v, want no error", query, err)
			continue
		}
		t.Logf("List(%q) = %d hits", query, len(got))
	}
}

func TestListFilters(t *testing.T) {
	s := newService(t)
	winter := create(t, s, RecipeInput{
		Title: "Gemüsegratin", Cuisine: "schweizerisch", Seasons: []string{"winter"}, TotalMin: 60,
		Tags: []string{"herzhaft"},
	})
	summer := create(t, s, RecipeInput{
		Title: "Gazpacho", Cuisine: "italienisch", Seasons: []string{"summer"}, TotalMin: 20, Tags: []string{"kalt"},
	})
	allyear := create(t, s, RecipeInput{
		Title: "Rösti", Cuisine: "schweizerisch", TotalMin: 0,
	})
	quick := create(t, s, RecipeInput{Title: "Salat", TotalMin: 25})
	if err := s.SetRating(context.Background(), winter.ID, intp(5)); err != nil {
		t.Fatalf("SetRating: %v", err)
	}
	if err := s.SetRating(context.Background(), summer.ID, intp(3)); err != nil {
		t.Fatalf("SetRating: %v", err)
	}
	col, err := s.CreateCollection(context.Background(), "Favoriten")
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}
	if err := s.AddToCollection(context.Background(), col.ID, winter.ID); err != nil {
		t.Fatalf("AddToCollection: %v", err)
	}

	for _, tc := range []struct {
		name   string
		filter Filter
		want   []int64
	}{
		{"max minutes", Filter{MaxMinutes: 30}, []int64{summer.ID, quick.ID}},
		{"cuisine", Filter{Cuisine: "schweizerisch"}, []int64{winter.ID, allyear.ID}},
		{"cuisine case-insensitive", Filter{Cuisine: "SCHWEIZERISCH"}, []int64{winter.ID, allyear.ID}},
		{"tag", Filter{Tag: "herzhaft"}, []int64{winter.ID}},
		{"season keeps all-year", Filter{Season: "winter"}, []int64{winter.ID, allyear.ID, quick.ID}},
		{"season summer", Filter{Season: "summer"}, []int64{summer.ID, allyear.ID, quick.ID}},
		{"min rating", Filter{MinRating: 4}, []int64{winter.ID}},
		{"collection", Filter{Collection: col.ID}, []int64{winter.ID}},
		{"combined", Filter{Cuisine: "schweizerisch", MaxMinutes: 60, MinRating: 4}, []int64{winter.ID}},
		{"query and filter", Filter{Query: "Gemüse", Season: "winter"}, []int64{winter.ID}},
		{"nothing matches", Filter{Cuisine: "griechisch"}, []int64{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := s.List(context.Background(), tc.filter)
			if err != nil {
				t.Fatalf("List(%+v): %v", tc.filter, err)
			}
			if !sameIDs(ids(got), tc.want) {
				t.Errorf("List(%+v) = %v, want %v", tc.filter, ids(got), tc.want)
			}
		})
	}

	// An unknown season or sort is a validation error, not a silent fallback.
	if _, err := s.List(context.Background(), Filter{Season: "monsoon"}); err == nil {
		t.Error("List(unknown season) = nil, want a ValidationError")
	}
	if _, err := s.List(context.Background(), Filter{Sort: "chaos"}); err == nil {
		t.Error("List(unknown sort) = nil, want a ValidationError")
	}
}

// sameIDs compares ids as sets: filters return them in whatever sort is active.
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

func TestListSorts(t *testing.T) {
	s := newService(t)
	old := create(t, s, RecipeInput{Title: "Altes Gericht"})
	fresh := create(t, s, RecipeInput{Title: "Frisches Gericht"})
	never := create(t, s, RecipeInput{Title: "Ungekochtes Gericht"})
	third := create(t, s, RecipeInput{Title: "Drittes Gericht"})

	if _, err := s.AddCooked(context.Background(), fresh.ID, date(2026, 12, 1), ""); err != nil {
		t.Fatalf("AddCooked: %v", err)
	}
	if _, err := s.AddCooked(context.Background(), old.ID, date(2020, 1, 1), ""); err != nil {
		t.Fatalf("AddCooked: %v", err)
	}
	if err := s.SetRating(context.Background(), third.ID, intp(2)); err != nil {
		t.Fatalf("SetRating: %v", err)
	}
	if err := s.SetRating(context.Background(), old.ID, intp(5)); err != nil {
		t.Fatalf("SetRating: %v", err)
	}

	// cooked: last cooked first, the never-cooked ones last.
	got, err := s.List(context.Background(), Filter{Sort: "cooked"})
	if err != nil {
		t.Fatalf("List(cooked): %v", err)
	}
	if !sameIDs(ids(got), []int64{fresh.ID, old.ID, never.ID, third.ID}) {
		t.Fatalf("List(cooked) = %v, want all four", ids(got))
	}
	if ids(got)[0] != fresh.ID || ids(got)[1] != old.ID {
		t.Errorf("List(cooked) = %v, want %d then %d first", ids(got), fresh.ID, old.ID)
	}
	lastTwo := map[int64]bool{ids(got)[2]: true, ids(got)[3]: true}
	if !lastTwo[never.ID] || !lastTwo[third.ID] {
		t.Errorf("List(cooked) = %v, want the never-cooked ones last", ids(got))
	}

	// rating: best first, unrated last.
	got, err = s.List(context.Background(), Filter{Sort: "rating"})
	if err != nil {
		t.Fatalf("List(rating): %v", err)
	}
	if ids(got)[0] != old.ID || ids(got)[1] != third.ID {
		t.Errorf("List(rating) = %v, want %d then %d first", ids(got), old.ID, third.ID)
	}
	lastTwo = map[int64]bool{ids(got)[2]: true, ids(got)[3]: true}
	if !lastTwo[fresh.ID] || !lastTwo[never.ID] {
		t.Errorf("List(rating) = %v, want the unrated ones last", ids(got))
	}

	// new: most recently created first.
	got, err = s.List(context.Background(), Filter{Sort: "new"})
	if err != nil {
		t.Fatalf("List(new): %v", err)
	}
	if ids(got)[0] != third.ID || ids(got)[3] != old.ID {
		t.Errorf("List(new) = %v, want %d first and %d last", ids(got), third.ID, old.ID)
	}

	// title: alphabetical.
	got, err = s.List(context.Background(), Filter{Sort: "title"})
	if err != nil {
		t.Fatalf("List(title): %v", err)
	}
	if ids(got)[0] != old.ID {
		t.Errorf("List(title) = %v, want %d first", ids(got), old.ID)
	}
}

func TestTagsAndCuisines(t *testing.T) {
	s := newService(t)
	create(t, s, RecipeInput{Title: "A", Cuisine: "italienisch", Tags: []string{"süss", "backen"}})
	create(t, s, RecipeInput{Title: "B", Cuisine: "schweizerisch", Tags: []string{"süss", "herzhaft"}})
	create(t, s, RecipeInput{Title: "C", Tags: []string{" "}})

	tags, err := s.Tags(context.Background())
	if err != nil {
		t.Fatalf("Tags: %v", err)
	}
	if want := []string{"backen", "herzhaft", "süss"}; !reflect.DeepEqual(tags, want) {
		t.Errorf("Tags = %v, want %v", tags, want)
	}
	cuisines, err := s.Cuisines(context.Background())
	if err != nil {
		t.Fatalf("Cuisines: %v", err)
	}
	if want := []string{"italienisch", "schweizerisch"}; !reflect.DeepEqual(cuisines, want) {
		t.Errorf("Cuisines = %v, want %v", cuisines, want)
	}
}

func TestFTSStaysInSync(t *testing.T) {
	s := newService(t)
	r := create(t, s, RecipeInput{Title: "Pancakes mit Ahornsirup"})

	hit := func(query string) bool {
		t.Helper()
		got, err := s.List(context.Background(), Filter{Query: query})
		if err != nil {
			t.Fatalf("List(%q): %v", query, err)
		}
		return len(got) > 0
	}
	if !hit("Pancakes") {
		t.Fatal("the created recipe is not findable")
	}

	if _, err := s.Update(context.Background(), r.ID, RecipeInput{Title: "Waffeln mit Rahm"}); err != nil {
		t.Fatalf("Update: %v", err)
	}
	if hit("Pancakes") {
		t.Error("the old title is still findable after Update")
	}
	if !hit("Waffeln") {
		t.Error("the new title is not findable after Update")
	}
	if !hit("Rahm") {
		t.Error("the new ingredient is not findable after Update")
	}

	if err := s.Delete(context.Background(), r.ID); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if hit("Waffeln") {
		t.Error("the deleted recipe is still findable")
	}
}
