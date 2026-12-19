package recipes

import (
	"context"
	"math/rand/v2"
	"testing"
	"time"
)

// homeFixture builds the screen's test kitchen: in every season, one per season, one that only cooks in summer and
// one with no seasons field at all.
func homeFixture(t *testing.T) (s *Service, suppe, kuerbis, gazpacho, salat, brot Recipe) {
	t.Helper()
	s = newService(t)
	suppe = create(t, s, RecipeInput{Title: "Suppe", Seasons: []string{}, TotalMin: 20})
	kuerbis = create(t, s, RecipeInput{Title: "Kürbisgratin", Seasons: []string{"winter", "autumn"}, TotalMin: 60})
	gazpacho = create(t, s, RecipeInput{Title: "Gazpacho", Seasons: []string{"summer"}, TotalMin: 10})
	salat = create(t, s, RecipeInput{Title: "Salat", TotalMin: 10})
	brot = create(t, s, RecipeInput{Title: "Brot", TotalMin: 90}) // no seasons field: all year

	if err := s.SetRating(context.Background(), kuerbis.ID, intp(5)); err != nil {
		t.Fatalf("SetRating: %v", err)
	}
	if _, err := s.AddCooked(context.Background(), salat.ID, date(2026, time.January, 5), ""); err != nil {
		t.Fatalf("AddCooked: %v", err)
	}
	if _, err := s.AddCooked(context.Background(), suppe.ID, date(2026, time.January, 1), ""); err != nil {
		t.Fatalf("AddCooked: %v", err)
	}
	if _, err := s.AddCooked(context.Background(), suppe.ID, date(2026, time.January, 10), ""); err != nil {
		t.Fatalf("AddCooked: %v", err)
	}
	return s, suppe, kuerbis, gazpacho, salat, brot
}

func TestHome(t *testing.T) {
	s, suppe, kuerbis, gazpacho, salat, brot := homeFixture(t)
	winter := date(2026, 1, 15) // a winter day: Gazpacho is out of season

	home, err := s.Home(context.Background(), winter)
	if err != nil {
		t.Fatalf("Home: %v", err)
	}
	if home.Season != "winter" {
		t.Errorf("season = %q, want winter", home.Season)
	}

	rows := map[string]HomeRow{}
	for _, row := range home.Rows {
		rows[row.Key] = row
	}
	wantTitles := map[string]string{
		"season": "Passt in den Winter", "quick": "Schnell gemacht", "favorites": "Lieblinge",
		"forgotten": "Lange nicht gekocht", "never": "Noch nie gekocht",
	}
	if len(rows) != len(wantTitles) {
		t.Errorf("rows = %d (%v), want %d", len(rows), keys(rows), len(wantTitles))
	}
	for key, title := range wantTitles {
		row, ok := rows[key]
		if !ok {
			t.Errorf("row %q is missing", key)
			continue
		}
		if row.Title != title {
			t.Errorf("row %q title = %q, want %q", key, row.Title, title)
		}
		for _, c := range row.Recipes {
			if c.ID == gazpacho.ID {
				t.Errorf("row %q holds the summer recipe", key)
			}
		}
	}
	for _, c := range home.Recent {
		if c.ID == gazpacho.ID {
			t.Error("recent holds the summer recipe")
		}
	}

	// The season row holds the recipe carrying winter, not the all-year ones.
	if got := ids(rows["season"].Recipes); !sameIDs(got, []int64{kuerbis.ID}) {
		t.Errorf("season row = %v, want only %d", got, kuerbis.ID)
	}
	// Quick: the in-season recipes timed 1..30 minutes.
	if got := ids(rows["quick"].Recipes); !sameIDs(got, []int64{suppe.ID, salat.ID}) {
		t.Errorf("quick row = %v, want %d and %d", got, suppe.ID, salat.ID)
	}
	if rows["quick"].Recipes[0].ID != salat.ID {
		t.Errorf("quick row = %v, want %d first (fastest first)", ids(rows["quick"].Recipes), salat.ID)
	}
	// Favorites: rated 4 or 5.
	if got := ids(rows["favorites"].Recipes); !sameIDs(got, []int64{kuerbis.ID}) {
		t.Errorf("favorites row = %v, want only %d", got, kuerbis.ID)
	}
	// Forgotten: cooked before, oldest last_cooked first.
	if got := ids(rows["forgotten"].Recipes); len(got) != 2 || got[0] != salat.ID || got[1] != suppe.ID {
		t.Errorf("forgotten row = %v, want %d then %d", got, salat.ID, suppe.ID)
	}
	// Never: cooked nothing yet (the all-year recipes without a season field included).
	if got := ids(rows["never"].Recipes); !sameIDs(got, []int64{kuerbis.ID, brot.ID}) {
		t.Errorf("never row = %v, want %d and %d", got, kuerbis.ID, brot.ID)
	}
	// Recent is history: the most recently cooked first, any season.
	if got := ids(home.Recent); len(got) != 2 || got[0] != suppe.ID || got[1] != salat.ID {
		t.Errorf("recent = %v, want %d then %d", got, suppe.ID, salat.ID)
	}
}

func TestSurprise(t *testing.T) {
	s, suppe, kuerbis, _, salat, brot := homeFixture(t)
	winter := date(2026, 1, 15)
	allowed := map[int64]bool{suppe.ID: true, kuerbis.ID: true, salat.ID: true, brot.ID: true}

	// Every draw lands in season; the summer recipe is never on the table.
	for seed := uint64(0); seed < 200; seed++ {
		prng := rand.New(rand.NewPCG(seed, seed))
		card, err := s.Surprise(context.Background(), winter, prng.IntN)
		if err != nil {
			t.Fatalf("Surprise: %v", err)
		}
		if card == nil {
			t.Fatal("Surprise = nil, want a card")
		}
		if !allowed[card.ID] {
			t.Fatalf("Surprise = %d, want one of %v", card.ID, allowed)
		}
	}

	// A kitchen with only out-of-season recipes surprises no one.
	onlySummer := newService(t)
	summer := create(t, onlySummer, RecipeInput{Title: "Gazpacho", Seasons: []string{"summer"}})
	card, err := onlySummer.Surprise(context.Background(), winter, nil)
	if err != nil {
		t.Fatalf("Surprise: %v", err)
	}
	if card != nil {
		t.Errorf("Surprise = %+v, want nil", card)
	}
	home, err := onlySummer.Home(context.Background(), winter)
	if err != nil {
		t.Fatalf("Home: %v", err)
	}
	if len(home.Rows) != 0 || len(home.Recent) != 0 {
		t.Errorf("Home = %+v, want no rows and no recent", home)
	}

	// The summer recipe is a normal recipe all the same: the list finds it.
	got, err := onlySummer.List(context.Background(), Filter{Query: "Gazpacho"})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(got) != 1 || got[0].ID != summer.ID {
		t.Errorf("List = %v, want only %d", ids(got), summer.ID)
	}
}

func TestSeasonRowsFollowSeason(t *testing.T) {
	s := newService(t)
	spring := create(t, s, RecipeInput{Title: "Spargel", Seasons: []string{"spring"}})
	summer := create(t, s, RecipeInput{Title: "Gazpacho", Seasons: []string{"summer"}})
	autumn := create(t, s, RecipeInput{Title: "Kürbis", Seasons: []string{"autumn"}})
	winter := create(t, s, RecipeInput{Title: "Fondue", Seasons: []string{"winter"}})
	for _, tc := range []struct {
		when time.Time
		seat string
		want int64
	}{
		{date(2026, 3, 20), "Passt in den Frühling", spring.ID},
		{date(2026, 6, 20), "Passt in den Sommer", summer.ID},
		{date(2026, 9, 20), "Passt in den Herbst", autumn.ID},
		{date(2026, 12, 20), "Passt in den Winter", winter.ID},
	} {
		home, err := s.Home(context.Background(), tc.when)
		if err != nil {
			t.Fatalf("Home: %v", err)
		}
		if len(home.Rows) == 0 || home.Rows[0].Key != "season" {
			t.Fatalf("Home(%v) rows = %+v, want the season row first", tc.when, home.Rows)
		}
		if home.Rows[0].Title != tc.seat {
			t.Errorf("Home(%v) row title = %q, want %q", tc.when, home.Rows[0].Title, tc.seat)
		}
		if got := ids(home.Rows[0].Recipes); !sameIDs(got, []int64{tc.want}) {
			t.Errorf("Home(%v) season row = %v, want only %d", tc.when, got, tc.want)
		}
	}
}

// keys is a map's keys, for a readable failure message.
func keys(rows map[string]HomeRow) []string {
	out := make([]string, 0, len(rows))
	for key := range rows {
		out = append(out, key)
	}
	return out
}
