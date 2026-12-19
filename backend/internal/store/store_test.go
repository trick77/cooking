package store

import (
	"context"
	"path/filepath"
	"testing"
)

// TestOpen migrates a fresh database and proves the bundled SQLite build has FTS5 (the recipes search stands on it).
func TestOpen(t *testing.T) {
	db, err := Open(context.Background(), filepath.Join(t.TempDir(), "nested", "cooking.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer func() { _ = db.Close() }()

	var tables int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('recipes', 'recipes_fts')`).Scan(&tables); err != nil {
		t.Fatalf("count tables: %v", err)
	}
	if tables != 2 {
		t.Errorf("tables = %d, want 2 (recipes, recipes_fts)", tables)
	}
}

// TestFTS5 runs a full-text round trip on the migrated schema: the tokenizer folds diacritics, so a query without them
// finds a title with them.
func TestFTS5(t *testing.T) {
	db, err := Open(context.Background(), filepath.Join(t.TempDir(), "cooking.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer func() { _ = db.Close() }()

	if _, err := db.Exec(`INSERT INTO recipes_fts(rowid, title, description, ingredients, steps, tags, cuisine)
		VALUES (1, 'Älplermagronen', '', 'Käse', 'Käse schmelzen', 'schweizerisch', '')`); err != nil {
		t.Fatalf("insert into fts: %v", err)
	}
	var got int
	for _, q := range []string{`"alplermagronen"`, `"alpler"*`, `"kase"`, `"schmel"*`} {
		if err := db.QueryRow(`SELECT COUNT(*) FROM recipes_fts WHERE recipes_fts MATCH ?`, q).Scan(&got); err != nil {
			t.Fatalf("match %s: %v", q, err)
		}
		if got != 1 {
			t.Errorf("match %s = %d hits, want 1", q, got)
		}
	}
	if _, err := db.Exec(`DELETE FROM recipes_fts WHERE rowid = 1`); err != nil {
		t.Fatalf("delete from fts: %v", err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM recipes_fts WHERE recipes_fts MATCH '"kase"'`).Scan(&got); err != nil {
		t.Fatalf("match after delete: %v", err)
	}
	if got != 0 {
		t.Errorf("match after delete = %d hits, want 0", got)
	}
}
