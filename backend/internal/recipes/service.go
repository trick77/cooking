package recipes

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

// Service is the recipe store over a database handle (see internal/store for opening one).
type Service struct {
	db *sql.DB
}

// New returns a recipe service over db.
func New(db *sql.DB) *Service { return &Service{db: db} }

// input is a RecipeInput trimmed, validated and folded into what the database stores.
type input struct {
	title, titleNorm                     string
	description, sourceURL, sourceNorm   string
	cuisine                              string
	translated                           bool
	servings, prepMin, cookMin, totalMin int
	seasons                              int
	tags                                 []string
	ingredients                          []Ingredient
	steps                                []Step
}

// normalizeInput trims and validates in: a title, servings at least 1 (0 means 4) and the four season names.
func normalizeInput(in RecipeInput) (input, error) {
	n := input{
		title:       strings.TrimSpace(in.Title),
		description: strings.TrimSpace(in.Description),
		sourceURL:   strings.TrimSpace(in.SourceURL),
		cuisine:     strings.TrimSpace(in.Cuisine),
		translated:  in.Translated,
		prepMin:     in.PrepMin,
		cookMin:     in.CookMin,
		totalMin:    in.TotalMin,
	}
	if n.title == "" {
		return input{}, &ValidationError{Message: "bitte gib dem Rezept einen Titel"}
	}
	n.titleNorm = NormalizeTitle(n.title)
	n.sourceNorm = NormalizeURL(n.sourceURL)
	n.servings = in.Servings
	if n.servings == 0 {
		n.servings = 4
	}
	if n.servings < 1 {
		return input{}, &ValidationError{Message: "die Portionenzahl muss mindestens 1 betragen"}
	}
	seasons, err := seasonMask(in.Seasons)
	if err != nil {
		return input{}, err
	}
	n.seasons = seasons
	n.tags = normalizeTags(in.Tags)
	n.ingredients = make([]Ingredient, 0, len(in.Ingredients))
	for _, ing := range in.Ingredients {
		ing.Unit = strings.TrimSpace(ing.Unit)
		ing.Name = strings.TrimSpace(ing.Name)
		ing.Note = strings.TrimSpace(ing.Note)
		ing.Section = strings.TrimSpace(ing.Section)
		n.ingredients = append(n.ingredients, ing)
	}
	n.steps = make([]Step, 0, len(in.Steps))
	for _, step := range in.Steps {
		step.Text = strings.TrimSpace(step.Text)
		n.steps = append(n.steps, step)
	}
	return n, nil
}

// normalizeTags trims, drops empties and dedupes (case-insensitively, keeping the first spelling).
func normalizeTags(tags []string) []string {
	out := make([]string, 0, len(tags))
	seen := make(map[string]bool, len(tags))
	for _, tag := range tags {
		tag = strings.TrimSpace(tag)
		key := strings.ToLower(tag)
		if tag == "" || seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, tag)
	}
	return out
}

// Create stores a new recipe with its ingredients, steps and tags and returns the stored recipe (without the cook
// log).
func (s *Service) Create(ctx context.Context, in RecipeInput) (Recipe, error) {
	n, err := normalizeInput(in)
	if err != nil {
		return Recipe{}, err
	}
	now := time.Now().UnixMilli()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Recipe{}, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := checkSource(ctx, tx, n.sourceNorm, 0); err != nil {
		return Recipe{}, err
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO recipes
		(title, title_norm, description, source_url, source_norm, cuisine, servings,
		 prep_min, cook_min, total_min, seasons, translated, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		n.title, n.titleNorm, n.description, n.sourceURL, n.sourceNorm, n.cuisine, n.servings,
		n.prepMin, n.cookMin, n.totalMin, n.seasons, n.translated, now, now)
	if err != nil {
		return Recipe{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return Recipe{}, err
	}
	if err := writeChildren(ctx, tx, id, n); err != nil {
		return Recipe{}, err
	}
	if err := tx.Commit(); err != nil {
		return Recipe{}, err
	}
	return s.Get(ctx, id, false)
}

// Update replaces the recipe id and its ingredients, steps and tags. It returns ErrNotFound for a missing recipe and
// a *DuplicateSourceError when another recipe carries the source URL.
func (s *Service) Update(ctx context.Context, id int64, in RecipeInput) (Recipe, error) {
	n, err := normalizeInput(in)
	if err != nil {
		return Recipe{}, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Recipe{}, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := checkSource(ctx, tx, n.sourceNorm, id); err != nil {
		return Recipe{}, err
	}
	res, err := tx.ExecContext(ctx, `UPDATE recipes SET
		title = ?, title_norm = ?, description = ?, source_url = ?, source_norm = ?, cuisine = ?, servings = ?,
		prep_min = ?, cook_min = ?, total_min = ?, seasons = ?, translated = ?, updated_at = ?
		WHERE id = ?`,
		n.title, n.titleNorm, n.description, n.sourceURL, n.sourceNorm, n.cuisine, n.servings,
		n.prepMin, n.cookMin, n.totalMin, n.seasons, n.translated, time.Now().UnixMilli(), id)
	if err != nil {
		return Recipe{}, err
	}
	if rows, err := res.RowsAffected(); err != nil || rows == 0 {
		return Recipe{}, ErrNotFound
	}
	if err := writeChildren(ctx, tx, id, n); err != nil {
		return Recipe{}, err
	}
	if err := tx.Commit(); err != nil {
		return Recipe{}, err
	}
	return s.Get(ctx, id, false)
}

// Delete removes the recipe with everything hanging off it, the search index included.
func (s *Service) Delete(ctx context.Context, id int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	res, err := tx.ExecContext(ctx, `DELETE FROM recipes WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if rows, err := res.RowsAffected(); err != nil || rows == 0 {
		return ErrNotFound
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM recipes_fts WHERE rowid = ?`, id); err != nil {
		return err
	}
	return tx.Commit()
}

// Get returns the recipe id. withLog adds the cook_log array to the result; without it, the JSON marshals with no
// cook_log key at all.
func (s *Service) Get(ctx context.Context, id int64, withLog bool) (Recipe, error) {
	var (
		r           Recipe
		rating      sql.NullInt64
		lastCooked  sql.NullString
		seasons     int64
		description string
	)
	err := s.db.QueryRowContext(ctx, `SELECT title, description, source_url, translated, cuisine, servings,
		prep_min, cook_min, total_min, seasons, rating
		FROM recipes WHERE id = ?`, id).
		Scan(&r.Title, &description, &r.SourceURL, &r.Translated, &r.Cuisine, &r.Servings,
			&r.PrepMin, &r.CookMin, &r.TotalMin, &seasons, &rating)
	if errors.Is(err, sql.ErrNoRows) {
		return Recipe{}, ErrNotFound
	}
	if err != nil {
		return Recipe{}, err
	}
	r.ID = id
	r.Description = description
	r.Seasons = seasonNames(int(seasons))
	if rating.Valid {
		v := int(rating.Int64)
		r.Rating = &v
	}
	if r.Ingredients, err = s.ingredients(ctx, id); err != nil {
		return Recipe{}, err
	}
	if r.Steps, err = s.steps(ctx, id); err != nil {
		return Recipe{}, err
	}
	if r.Tags, err = s.tags(ctx, id); err != nil {
		return Recipe{}, err
	}
	if r.Photos, err = s.photos(ctx, id); err != nil {
		return Recipe{}, err
	}
	if r.Collections, err = s.collectionRefs(ctx, id); err != nil {
		return Recipe{}, err
	}
	if err := s.db.QueryRowContext(ctx, `SELECT MAX(cooked_on), COUNT(*) FROM cook_log WHERE recipe_id = ?`, id).
		Scan(&lastCooked, &r.CookedCount); err != nil {
		return Recipe{}, err
	}
	if lastCooked.Valid {
		v := lastCooked.String
		r.LastCooked = &v
	}
	if withLog {
		log, err := s.cookLog(ctx, id)
		if err != nil {
			return Recipe{}, err
		}
		r.CookLog = &log
	}
	return r, nil
}

// FindBySource returns the recipe already carrying url (compared as NormalizeURL does), nil when there is none.
func (s *Service) FindBySource(ctx context.Context, url string) (*Ref, error) {
	norm := NormalizeURL(url)
	if norm == "" {
		return nil, nil
	}
	var ref Ref
	err := s.db.QueryRowContext(ctx, `SELECT id, title FROM recipes WHERE source_norm = ? LIMIT 1`, norm).
		Scan(&ref.ID, &ref.Title)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &ref, nil
}

// Similar returns the recipes whose normalized title is the same as title's — the same recipe under another
// spelling ("Älplermagronen!" vs "alplermagronen"). excludeID drops the recipe itself (0 keeps every recipe).
func (s *Service) Similar(ctx context.Context, title string, excludeID int64) ([]Ref, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, title FROM recipes
		WHERE title_norm = ? AND id <> ? ORDER BY id`, NormalizeTitle(title), excludeID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	refs := []Ref{}
	for rows.Next() {
		var ref Ref
		if err := rows.Scan(&ref.ID, &ref.Title); err != nil {
			return nil, err
		}
		refs = append(refs, ref)
	}
	return refs, rows.Err()
}

// SetRating rates the recipe 1..5, or clears the rating when rating is nil.
func (s *Service) SetRating(ctx context.Context, id int64, rating *int) error {
	if rating != nil && (*rating < 1 || *rating > 5) {
		return &ValidationError{Message: "die Bewertung muss zwischen 1 und 5 liegen"}
	}
	var value any
	if rating != nil {
		value = *rating
	}
	res, err := s.db.ExecContext(ctx, `UPDATE recipes SET rating = ? WHERE id = ?`, value, id)
	if err != nil {
		return err
	}
	if rows, err := res.RowsAffected(); err != nil || rows == 0 {
		return ErrNotFound
	}
	return nil
}

// checkSource rejects a source_norm another recipe (any but excludeID) already carries. Inside a write transaction
// (the lock is taken at BEGIN) this cannot race a concurrent write.
func checkSource(ctx context.Context, tx *sql.Tx, sourceNorm string, excludeID int64) error {
	if sourceNorm == "" {
		return nil
	}
	var ref Ref
	err := tx.QueryRowContext(ctx, `SELECT id, title FROM recipes WHERE source_norm = ? AND id <> ? LIMIT 1`,
		sourceNorm, excludeID).Scan(&ref.ID, &ref.Title)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return &DuplicateSourceError{Ref: ref}
}

// writeChildren replaces a recipe's ingredients, steps and tags and rewrites its search row; every write of the
// recipe runs it inside the same transaction, so the search index never drifts.
func writeChildren(ctx context.Context, tx *sql.Tx, id int64, n input) error {
	for _, del := range []string{
		`DELETE FROM ingredients WHERE recipe_id = ?`,
		`DELETE FROM steps WHERE recipe_id = ?`,
		`DELETE FROM recipe_tags WHERE recipe_id = ?`,
	} {
		if _, err := tx.ExecContext(ctx, del, id); err != nil {
			return err
		}
	}
	for i, ing := range n.ingredients {
		if _, err := tx.ExecContext(ctx, `INSERT INTO ingredients
			(recipe_id, position, amount, unit, name, note, section) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id, i, ing.Amount, ing.Unit, ing.Name, ing.Note, ing.Section); err != nil {
			return err
		}
	}
	for i, step := range n.steps {
		if _, err := tx.ExecContext(ctx, `INSERT INTO steps (recipe_id, position, text, timer_min) VALUES (?, ?, ?, ?)`,
			id, i, step.Text, step.TimerMin); err != nil {
			return err
		}
	}
	for _, tag := range n.tags {
		if _, err := tx.ExecContext(ctx, `INSERT INTO recipe_tags (recipe_id, tag) VALUES (?, ?)`, id, tag); err != nil {
			return err
		}
	}
	return rewriteFTS(ctx, tx, id, n)
}

// rewriteFTS writes the recipe's search row: what a word from the title, description, an ingredient name, a step, a
// tag or the cuisine should find.
func rewriteFTS(ctx context.Context, tx *sql.Tx, id int64, n input) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM recipes_fts WHERE rowid = ?`, id); err != nil {
		return err
	}
	ingredients := make([]string, 0, len(n.ingredients))
	for _, ing := range n.ingredients {
		ingredients = append(ingredients, ing.Name)
	}
	steps := make([]string, 0, len(n.steps))
	for _, step := range n.steps {
		steps = append(steps, step.Text)
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO recipes_fts
		(rowid, title, description, ingredients, steps, tags, cuisine) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		id, n.title, n.description, strings.Join(ingredients, " "), strings.Join(steps, " "),
		strings.Join(n.tags, " "), n.cuisine)
	return err
}

func (s *Service) ingredients(ctx context.Context, id int64) ([]Ingredient, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT amount, unit, name, note, section
		FROM ingredients WHERE recipe_id = ? ORDER BY position`, id)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []Ingredient{}
	for rows.Next() {
		var ing Ingredient
		if err := rows.Scan(&ing.Amount, &ing.Unit, &ing.Name, &ing.Note, &ing.Section); err != nil {
			return nil, err
		}
		out = append(out, ing)
	}
	return out, rows.Err()
}

func (s *Service) steps(ctx context.Context, id int64) ([]Step, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT text, timer_min FROM steps WHERE recipe_id = ? ORDER BY position`, id)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []Step{}
	for rows.Next() {
		var step Step
		if err := rows.Scan(&step.Text, &step.TimerMin); err != nil {
			return nil, err
		}
		out = append(out, step)
	}
	return out, rows.Err()
}

func (s *Service) tags(ctx context.Context, id int64) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT tag FROM recipe_tags WHERE recipe_id = ? ORDER BY tag`, id)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []string{}
	for rows.Next() {
		var tag string
		if err := rows.Scan(&tag); err != nil {
			return nil, err
		}
		out = append(out, tag)
	}
	return out, rows.Err()
}

func (s *Service) photos(ctx context.Context, id int64) ([]Photo, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id FROM photos WHERE recipe_id = ? ORDER BY position, id`, id)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []Photo{}
	for rows.Next() {
		var p Photo
		if err := rows.Scan(&p.ID); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Service) collectionRefs(ctx context.Context, id int64) ([]CollectionRef, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT c.id, c.name
		FROM collection_recipes cr JOIN collections c ON c.id = cr.collection_id
		WHERE cr.recipe_id = ? ORDER BY c.name COLLATE NOCASE, c.id`, id)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []CollectionRef{}
	for rows.Next() {
		var c CollectionRef
		if err := rows.Scan(&c.ID, &c.Name); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Service) cookLog(ctx context.Context, id int64) ([]CookEntry, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, cooked_on, note FROM cook_log
		WHERE recipe_id = ? ORDER BY cooked_on DESC, id DESC`, id)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []CookEntry{}
	for rows.Next() {
		var e CookEntry
		if err := rows.Scan(&e.ID, &e.CookedOn, &e.Note); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}
