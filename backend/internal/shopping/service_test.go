package shopping

import (
	"context"
	"database/sql"
	"errors"
	"math"
	"path/filepath"
	"testing"

	"github.com/trick77/cooking/internal/recipes"
	"github.com/trick77/cooking/internal/store"
)

// newDB migrates a fresh database; the recipes service shares it (the cascade tests need both views), and the raw
// handle lets the tests peek at rows the API does not expose.
func newDB(t *testing.T) (*Service, *recipes.Service, *sql.DB) {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "cooking.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return New(db), recipes.New(db), db
}

// mkRecipe stores a recipe and fails the test when it does not.
func mkRecipe(t *testing.T, rs *recipes.Service, in recipes.RecipeInput) recipes.Recipe {
	t.Helper()
	r, err := rs.Create(context.Background(), in)
	if err != nil {
		t.Fatalf("Create(%q): %v", in.Title, err)
	}
	return r
}

func TestGetAggregation(t *testing.T) {
	s, rs, _ := newDB(t)
	ctx := context.Background()
	auflauf := mkRecipe(t, rs, recipes.RecipeInput{
		Title: "Auflauf", Servings: 2,
		Ingredients: []recipes.Ingredient{
			{Amount: floatp(200), Unit: "g", Name: "Mehl", Section: "Backen"},
			{Amount: floatp(20), Unit: "g", Name: "Hefe"}, // no section: Sonstiges
			{Amount: nil, Unit: "", Name: "Salz"},         // no amount at all
		},
	})
	rund := mkRecipe(t, rs, recipes.RecipeInput{
		Title: "Rund", Servings: 3,
		Ingredients: []recipes.Ingredient{{Amount: floatp(100), Unit: "g", Name: "Mehl", Section: "Backen"}},
	})
	teig := mkRecipe(t, rs, recipes.RecipeInput{
		Title: "Teig", Servings: 4,
		Ingredients: []recipes.Ingredient{
			{Amount: floatp(400), Unit: "G", Name: "MEHL", Section: "Backen"}, // merges with "Mehl"/"g"
			{Amount: floatp(100), Unit: "g", Name: "Zucker", Section: "Backen"},
		},
	})

	if err := s.SetRecipe(ctx, auflauf.ID, 4); err != nil { // 2 -> 4 portions: every amount doubles
		t.Fatalf("SetRecipe: %v", err)
	}
	if err := s.SetRecipe(ctx, rund.ID, 1); err != nil { // 3 -> 1 portion: a third
		t.Fatalf("SetRecipe: %v", err)
	}
	if err := s.SetRecipe(ctx, teig.ID, 2); err != nil { // 4 -> 2 portions: every amount halves
		t.Fatalf("SetRecipe: %v", err)
	}
	if _, err := s.AddItem(ctx, "Apfelsaft"); err != nil {
		t.Fatalf("AddItem: %v", err)
	}

	got, err := s.Get(ctx)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}

	if len(got.Recipes) != 3 {
		t.Fatalf("recipes = %+v, want three", got.Recipes)
	}
	// Recipes come in title order with their chosen servings.
	if got.Recipes[0].ID != auflauf.ID || got.Recipes[0].Servings != 4 ||
		got.Recipes[1].ID != rund.ID || got.Recipes[1].Servings != 1 ||
		got.Recipes[2].ID != teig.ID || got.Recipes[2].Servings != 2 {
		t.Errorf("recipes = %+v, want auflauf 4, rund 1, teig 2", got.Recipes)
	}

	if len(got.Sections) != 3 {
		t.Fatalf("sections = %+v, want Backen, Sonstiges, Eigene Einträge", got.Sections)
	}
	backen := got.Sections[0]
	if backen.Name != "Backen" || len(backen.Items) != 2 {
		t.Fatalf("section 0 = %+v, want Backen with two items", backen)
	}
	// 200 * 2 (auflauf) + 100 * 1/3 (rund) + 400 * 1/2 (teig), the third rounded to two decimals.
	wantMehl := 200*2.0 + 100.0/3.0 + 400*0.5
	assertItem(t, backen.Items[0], "i:mehl|g", "Mehl", "g", wantMehl, false)
	assertItem(t, backen.Items[1], "i:zucker|g", "Zucker", "g", 50, false)

	sonst := got.Sections[1]
	if sonst.Name != "Sonstiges" || len(sonst.Items) != 2 {
		t.Fatalf("section 1 = %+v, want Sonstiges with two items", sonst)
	}
	assertItem(t, sonst.Items[0], "i:hefe|g", "Hefe", "g", 40, false)
	assertItem(t, sonst.Items[1], "i:salz|", "Salz", "", 0, false) // no amount anywhere: nil
	if sonst.Items[1].Amount != nil {
		t.Errorf("salz amount = %v, want nil", *sonst.Items[1].Amount)
	}

	eigen := got.Sections[2]
	if eigen.Name != "Eigene Einträge" || len(eigen.Items) != 1 {
		t.Fatalf("section 2 = %+v, want Eigene Einträge with one item", eigen)
	}
	assertItem(t, eigen.Items[0], eigen.Items[0].Key, "Apfelsaft", "", 0, false)
	if eigen.Items[0].CustomID == nil || *eigen.Items[0].CustomID == 0 {
		t.Errorf("custom_id = %v, want the entry's id", eigen.Items[0].CustomID)
	}
	if want := "c:" + itoa(*eigen.Items[0].CustomID); eigen.Items[0].Key != want {
		t.Errorf("key = %q, want %q", eigen.Items[0].Key, want)
	}
}

func TestSetRecipe(t *testing.T) {
	s, rs, _ := newDB(t)
	ctx := context.Background()
	r := mkRecipe(t, rs, recipes.RecipeInput{Title: "Suppe", Servings: 2})

	if err := s.SetRecipe(ctx, r.ID, 4); err != nil {
		t.Fatalf("SetRecipe: %v", err)
	}
	// Upsert: changing the servings keeps one entry.
	if err := s.SetRecipe(ctx, r.ID, 2); err != nil {
		t.Fatalf("SetRecipe: %v", err)
	}
	got, err := s.Get(ctx)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if len(got.Recipes) != 1 || got.Recipes[0].Servings != 2 {
		t.Errorf("recipes = %+v, want one with 2 servings", got.Recipes)
	}

	if err := s.SetRecipe(ctx, 404, 2); !errors.Is(err, ErrNotFound) {
		t.Errorf("SetRecipe(missing) = %v, want ErrNotFound", err)
	}
	if err := s.SetRecipe(ctx, r.ID, 0); err == nil {
		t.Error("SetRecipe(0 servings) = nil, want a ValidationError")
	}
}

func TestCheckedPersists(t *testing.T) {
	s, rs, _ := newDB(t)
	ctx := context.Background()
	r := mkRecipe(t, rs, recipes.RecipeInput{
		Title: "Suppe", Servings: 1,
		Ingredients: []recipes.Ingredient{{Amount: floatp(1), Unit: "g", Name: "Salz"}},
	})
	if err := s.SetRecipe(ctx, r.ID, 1); err != nil {
		t.Fatalf("SetRecipe: %v", err)
	}

	if err := s.SetChecked(ctx, "i:salz|g", true); err != nil {
		t.Fatalf("SetChecked: %v", err)
	}
	if checked, _ := s.Get(ctx); !checked.Sections[0].Items[0].Checked {
		t.Error("item is not checked after SetChecked(true)")
	}
	// A second Get sees the persisted mark, not a memory of the last call.
	got, _ := s.Get(ctx)
	if !got.Sections[0].Items[0].Checked {
		t.Error("the check did not persist")
	}
	if err := s.SetChecked(ctx, "i:salz|g", false); err != nil {
		t.Fatalf("SetChecked: %v", err)
	}
	got, _ = s.Get(ctx)
	if got.Sections[0].Items[0].Checked {
		t.Error("item is still checked after SetChecked(false)")
	}
	if err := s.SetChecked(ctx, " ", true); err == nil {
		t.Error("SetChecked(blank key) = nil, want a ValidationError")
	}
}

func TestCustomItems(t *testing.T) {
	s, _, db := newDB(t)
	ctx := context.Background()
	id, err := s.AddItem(ctx, "  Apfelsaft  ")
	if err != nil {
		t.Fatalf("AddItem: %v", err)
	}
	got, err := s.Get(ctx)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if len(got.Sections) != 1 || got.Sections[0].Name != "Eigene Einträge" ||
		len(got.Sections[0].Items) != 1 || got.Sections[0].Items[0].Name != "Apfelsaft" {
		t.Fatalf("Get = %+v, want the trimmed custom item", got)
	}
	if err := s.SetChecked(ctx, "c:"+itoa(id), true); err != nil {
		t.Fatalf("SetChecked: %v", err)
	}
	if err := s.DeleteItem(ctx, id); err != nil {
		t.Fatalf("DeleteItem: %v", err)
	}
	got, _ = s.Get(ctx)
	if len(got.Sections) != 0 {
		t.Errorf("Get = %+v, want the list empty again", got)
	}
	// The ticked mark of a deleted entry is gone too (no orphan key to tick a future entry).
	var orphans int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM shopping_checked WHERE key = ?`, "c:"+itoa(id)).
		Scan(&orphans); err != nil {
		t.Fatalf("count checked rows: %v", err)
	}
	if orphans != 0 {
		t.Errorf("checked rows = %d, want the deleted entry's key gone", orphans)
	}
	if _, err := s.AddItem(ctx, "   "); err == nil {
		t.Error("AddItem(blank) = nil, want a ValidationError")
	}
	if err := s.DeleteItem(ctx, id); err != nil {
		t.Errorf("DeleteItem(again) = %v, want no error", err)
	}
}

func TestRemoveRecipe(t *testing.T) {
	s, rs, _ := newDB(t)
	ctx := context.Background()
	bleibt := mkRecipe(t, rs, recipes.RecipeInput{
		Title: "Bleibt", Servings: 1,
		Ingredients: []recipes.Ingredient{{Amount: floatp(1), Unit: "g", Name: "Salz"}},
	})
	geht := mkRecipe(t, rs, recipes.RecipeInput{
		Title: "Geht", Servings: 1,
		Ingredients: []recipes.Ingredient{{Amount: floatp(2), Unit: "g", Name: "Zucker"}},
	})
	for _, id := range []int64{bleibt.ID, geht.ID} {
		if err := s.SetRecipe(ctx, id, 1); err != nil {
			t.Fatalf("SetRecipe: %v", err)
		}
	}
	if err := s.RemoveRecipe(ctx, geht.ID); err != nil {
		t.Fatalf("RemoveRecipe: %v", err)
	}
	got, err := s.Get(ctx)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if len(got.Recipes) != 1 || got.Recipes[0].ID != bleibt.ID {
		t.Errorf("recipes = %+v, want only %d", got.Recipes, bleibt.ID)
	}
	if len(got.Sections) != 1 || len(got.Sections[0].Items) != 1 || got.Sections[0].Items[0].Name != "Salz" {
		t.Errorf("sections = %+v, want only Salz", got.Sections)
	}
	if err := s.RemoveRecipe(ctx, geht.ID); err != nil {
		t.Errorf("RemoveRecipe(again) = %v, want no error", err)
	}
}

func TestDeleteRecipeCascades(t *testing.T) {
	s, rs, _ := newDB(t)
	ctx := context.Background()
	bleibt := mkRecipe(t, rs, recipes.RecipeInput{
		Title: "Bleibt", Servings: 1,
		Ingredients: []recipes.Ingredient{{Amount: floatp(1), Unit: "g", Name: "Salz"}},
	})
	geht := mkRecipe(t, rs, recipes.RecipeInput{
		Title: "Geht", Servings: 1,
		Ingredients: []recipes.Ingredient{{Amount: floatp(2), Unit: "g", Name: "Zucker"}},
	})
	for _, id := range []int64{bleibt.ID, geht.ID} {
		if err := s.SetRecipe(ctx, id, 1); err != nil {
			t.Fatalf("SetRecipe: %v", err)
		}
	}
	// Deleting the recipe takes it off the shopping list by itself (ON DELETE CASCADE).
	if err := rs.Delete(ctx, geht.ID); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	got, err := s.Get(ctx)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if len(got.Recipes) != 1 || got.Recipes[0].ID != bleibt.ID {
		t.Errorf("recipes = %+v, want only %d", got.Recipes, bleibt.ID)
	}
	for _, section := range got.Sections {
		for _, item := range section.Items {
			if item.Name == "Zucker" {
				t.Errorf("sections = %+v, want no Zucker of the deleted recipe", got.Sections)
			}
		}
	}
}

// TestChecksPruned: a ticked ingredient's key is name+unit, so when the recipe leaves the list the tick must go
// with it — it must never tick the next recipe's ingredient of the same name.
func TestChecksPruned(t *testing.T) {
	s, rs, _ := newDB(t)
	ctx := context.Background()
	salz := func(title string) recipes.Recipe {
		return mkRecipe(t, rs, recipes.RecipeInput{Title: title, Servings: 1,
			Ingredients: []recipes.Ingredient{{Amount: floatp(1), Unit: "g", Name: "Salz"}}})
	}
	tick := func() bool {
		t.Helper()
		got, err := s.Get(ctx)
		if err != nil {
			t.Fatalf("Get: %v", err)
		}
		if len(got.Sections) == 0 || len(got.Sections[0].Items) == 0 {
			return false
		}
		return got.Sections[0].Items[0].Checked
	}

	first := salz("Erstes")
	if err := s.SetRecipe(ctx, first.ID, 1); err != nil {
		t.Fatalf("SetRecipe: %v", err)
	}
	if err := s.SetChecked(ctx, "i:salz|g", true); err != nil {
		t.Fatalf("SetChecked: %v", err)
	}
	if !tick() {
		t.Fatal("the tick did not take")
	}

	// Off the list: the tick goes, the next recipe starts unticked.
	if err := s.RemoveRecipe(ctx, first.ID); err != nil {
		t.Fatalf("RemoveRecipe: %v", err)
	}
	second := salz("Zweites")
	if err := s.SetRecipe(ctx, second.ID, 1); err != nil {
		t.Fatalf("SetRecipe: %v", err)
	}
	if tick() {
		t.Error("the old tick found its way onto the next recipe")
	}

	// The same through the cascade: deleting the recipe takes the tick away before the next one joins.
	if err := s.SetChecked(ctx, "i:salz|g", true); err != nil {
		t.Fatalf("SetChecked: %v", err)
	}
	if err := rs.Delete(ctx, second.ID); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	third := salz("Drittes")
	if err := s.SetRecipe(ctx, third.ID, 1); err != nil {
		t.Fatalf("SetRecipe: %v", err)
	}
	if tick() {
		t.Error("the deleted recipe's tick survived onto the next one")
	}

	// A tick on an item that stays stays.
	if err := s.SetChecked(ctx, "i:salz|g", true); err != nil {
		t.Fatalf("SetChecked: %v", err)
	}
	if err := s.SetRecipe(ctx, third.ID, 2); err != nil {
		t.Fatalf("SetRecipe: %v", err)
	}
	if !tick() {
		t.Error("a ticked item that stayed lost its tick")
	}
}

func TestClear(t *testing.T) {
	s, rs, _ := newDB(t)
	ctx := context.Background()
	r := mkRecipe(t, rs, recipes.RecipeInput{
		Title: "Suppe", Servings: 1,
		Ingredients: []recipes.Ingredient{{Amount: floatp(1), Unit: "g", Name: "Salz"}},
	})
	if err := s.SetRecipe(ctx, r.ID, 1); err != nil {
		t.Fatalf("SetRecipe: %v", err)
	}
	if _, err := s.AddItem(ctx, "Apfelsaft"); err != nil {
		t.Fatalf("AddItem: %v", err)
	}
	if err := s.SetChecked(ctx, "i:salz|g", true); err != nil {
		t.Fatalf("SetChecked: %v", err)
	}

	if err := s.Clear(ctx); err != nil {
		t.Fatalf("Clear: %v", err)
	}
	got, err := s.Get(ctx)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if len(got.Recipes) != 0 || len(got.Sections) != 0 {
		t.Errorf("Get = %+v, want an empty list", got)
	}
	// The checks are gone too: a fresh list starts unticked.
	if err := s.SetRecipe(ctx, r.ID, 1); err != nil {
		t.Fatalf("SetRecipe: %v", err)
	}
	got, _ = s.Get(ctx)
	if got.Sections[0].Items[0].Checked {
		t.Error("the check survived Clear")
	}
}

// assertItem compares one aggregated item; wantAmount <= 0 means "compare nothing" for the amount-free cases.
func assertItem(t *testing.T, got Item, key, name, unit string, wantAmount float64, checked bool) {
	t.Helper()
	if got.Key != key || got.Name != name || got.Unit != unit || got.Checked != checked {
		t.Errorf("item = %+v, want %q (%q, %q, checked %v)", got, key, name, unit, checked)
	}
	if wantAmount <= 0 {
		return
	}
	if got.Amount == nil {
		t.Errorf("item %q amount = nil, want %v", key, wantAmount)
		return
	}
	if math.Abs(*got.Amount-wantAmount) > 0.005 {
		t.Errorf("item %q amount = %v, want %v (rounded to two decimals)", key, *got.Amount, wantAmount)
	}
}

// floatp is a *float64 literal for the test tables.
func floatp(v float64) *float64 { return &v }
