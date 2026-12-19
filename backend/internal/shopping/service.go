package shopping

import (
	"context"
	"database/sql"
	"errors"
	"math"
	"sort"
	"strconv"
	"strings"
)

// ErrNotFound is the error SetRecipe returns for a recipe that does not exist. Match with errors.Is; the HTTP layer
// turns it into a 404.
var ErrNotFound = errors.New("eintrag nicht gefunden")

// ValidationError is a rejected input; Message is the user-facing text (German, Swiss spelling, "du").
type ValidationError struct {
	// Message is the user-facing text to show.
	Message string
}

// Error implements the error interface.
func (e *ValidationError) Error() string { return e.Message }

// The sections that are not an ingredient's own department.
const (
	sectionFallback = "Sonstiges"
	sectionCustom   = "Eigene Einträge"
)

// Service is the shopping list over a database handle (see internal/store for opening one).
type Service struct {
	db *sql.DB
}

// New returns a shopping service over db.
func New(db *sql.DB) *Service { return &Service{db: db} }

// merged is one aggregated ingredient line across all listed recipes.
type merged struct {
	key, name, unit, section string
	sum                      float64
	hasAmount                bool
}

// Get builds the list: the chosen recipes, then every ingredient of them scaled by chosenServings/recipe.servings and
// merged over name and unit (case-insensitive, trimmed; amounts summed, nil only when no line has one; the sum
// rounded to 2 decimals), grouped by department ("Sonstiges" for the unfiled, the user's own entries under
// "Eigene Einträge", always last). Sections and items come in a stable order (by name), checked flags from the
// persisted keys; checked keys that name no item any more are pruned on the way out.
func (s *Service) Get(ctx context.Context) (Shopping, error) {
	out := Shopping{Recipes: []Recipe{}, Sections: []Section{}}
	rows, err := s.db.QueryContext(ctx, `SELECT r.id, r.title, sr.servings
		FROM shopping_recipes sr JOIN recipes r ON r.id = sr.recipe_id
		ORDER BY r.title_norm, r.id`)
	if err != nil {
		return Shopping{}, err
	}
	for rows.Next() {
		var r Recipe
		if err := rows.Scan(&r.ID, &r.Title, &r.Servings); err != nil {
			_ = rows.Close()
			return Shopping{}, err
		}
		out.Recipes = append(out.Recipes, r)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return Shopping{}, err
	}
	if err := rows.Close(); err != nil {
		return Shopping{}, err
	}

	items := map[string]*merged{}
	ingRows, err := s.db.QueryContext(ctx, `SELECT i.name, i.unit, i.amount, i.section, sr.servings, r.servings
		FROM shopping_recipes sr
		JOIN recipes r ON r.id = sr.recipe_id
		JOIN ingredients i ON i.recipe_id = r.id
		ORDER BY r.title_norm, r.id, i.position`)
	if err != nil {
		return Shopping{}, err
	}
	for ingRows.Next() {
		var (
			name, unit, section            string
			amount                         sql.NullFloat64
			chosenServings, recipeServings int
		)
		if err := ingRows.Scan(&name, &unit, &amount, &section, &chosenServings, &recipeServings); err != nil {
			_ = ingRows.Close()
			return Shopping{}, err
		}
		name, unit = strings.TrimSpace(name), strings.TrimSpace(unit)
		if name == "" {
			continue // a nameless line is nothing to buy
		}
		key := itemKey(name, unit)
		line := items[key]
		if line == nil {
			section = strings.TrimSpace(section)
			if section == "" {
				section = sectionFallback
			}
			line = &merged{key: key, name: name, unit: unit, section: section}
			items[key] = line
		}
		if amount.Valid {
			scaled := 1.0
			if recipeServings > 0 {
				scaled = float64(chosenServings) / float64(recipeServings)
			}
			line.sum += amount.Float64 * scaled
			line.hasAmount = true
		}
	}
	if err := ingRows.Err(); err != nil {
		_ = ingRows.Close()
		return Shopping{}, err
	}
	if err := ingRows.Close(); err != nil {
		return Shopping{}, err
	}

	customRows, err := s.db.QueryContext(ctx, `SELECT id, name FROM shopping_custom ORDER BY id`)
	if err != nil {
		return Shopping{}, err
	}
	for customRows.Next() {
		var (
			id   int64
			name string
		)
		if err := customRows.Scan(&id, &name); err != nil {
			_ = customRows.Close()
			return Shopping{}, err
		}
		items["c:"+itoa(id)] = &merged{
			key:     "c:" + itoa(id),
			name:    strings.TrimSpace(name),
			section: sectionCustom,
		}
	}
	if err := customRows.Err(); err != nil {
		_ = customRows.Close()
		return Shopping{}, err
	}
	if err := customRows.Close(); err != nil {
		return Shopping{}, err
	}

	checked := map[string]bool{}
	checkRows, err := s.db.QueryContext(ctx, `SELECT key FROM shopping_checked`)
	if err != nil {
		return Shopping{}, err
	}
	for checkRows.Next() {
		var key string
		if err := checkRows.Scan(&key); err != nil {
			_ = checkRows.Close()
			return Shopping{}, err
		}
		checked[key] = true
	}
	if err := checkRows.Err(); err != nil {
		_ = checkRows.Close()
		return Shopping{}, err
	}
	if err := checkRows.Close(); err != nil {
		return Shopping{}, err
	}

	keep := make(map[string]bool, len(items))
	for _, line := range items {
		keep[line.key] = true
	}
	if err := s.pruneChecks(ctx, keep); err != nil {
		return Shopping{}, err
	}
	sections := map[string][]Item{}
	for _, line := range items {
		item := Item{
			Key:     line.key,
			Name:    line.name,
			Unit:    line.unit,
			Checked: checked[line.key],
		}
		if line.hasAmount {
			amount := math.Round(line.sum*100) / 100
			item.Amount = &amount
		}
		if customID, ok := strings.CutPrefix(line.key, "c:"); ok {
			id := atoi64(customID)
			item.CustomID = &id
		}
		sections[line.section] = append(sections[line.section], item)
	}
	names := make([]string, 0, len(sections))
	for name := range sections {
		names = append(names, name)
	}
	sort.Slice(names, func(i, j int) bool {
		// The user's own entries come last, the rest alphabetically.
		if (names[i] == sectionCustom) != (names[j] == sectionCustom) {
			return names[j] == sectionCustom
		}
		return strings.ToLower(names[i]) < strings.ToLower(names[j])
	})
	for _, name := range names {
		items := sections[name]
		sort.Slice(items, func(i, j int) bool {
			if a, b := strings.ToLower(items[i].Name), strings.ToLower(items[j].Name); a != b {
				return a < b
			}
			if a, b := strings.ToLower(items[i].Unit), strings.ToLower(items[j].Unit); a != b {
				return a < b
			}
			return items[i].Key < items[j].Key
		})
		out.Sections = append(out.Sections, Section{Name: name, Items: items})
	}
	return out, nil
}

// SetRecipe puts the recipe on the list with its chosen servings (upsert). A recipe that does not exist is
// ErrNotFound, servings under 1 a ValidationError.
func (s *Service) SetRecipe(ctx context.Context, recipeID int64, servings int) error {
	if servings < 1 {
		return &ValidationError{Message: "die Portionenzahl muss mindestens 1 betragen"}
	}
	var one int
	err := s.db.QueryRowContext(ctx, `SELECT 1 FROM recipes WHERE id = ?`, recipeID).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	// Before the recipe joins: keys a removed recipe left behind must not tick this one's ingredients.
	if err := s.pruneStale(ctx); err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO shopping_recipes (recipe_id, servings) VALUES (?, ?)
		ON CONFLICT(recipe_id) DO UPDATE SET servings = excluded.servings`, recipeID, servings)
	return err
}

// RemoveRecipe takes the recipe off the list; a recipe that was not on it is no error. Deleting a recipe removes it
// here through the schema's cascade.
func (s *Service) RemoveRecipe(ctx context.Context, recipeID int64) error {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM shopping_recipes WHERE recipe_id = ?`, recipeID); err != nil {
		return err
	}
	return s.pruneStale(ctx)
}

// pruneStale drops the checked keys that name no item on the list right now.
func (s *Service) pruneStale(ctx context.Context) error {
	keep, err := s.currentKeys(ctx)
	if err != nil {
		return err
	}
	return s.pruneChecks(ctx, keep)
}

// currentKeys are the item keys the list has right now: the same folding Get does.
func (s *Service) currentKeys(ctx context.Context) (map[string]bool, error) {
	keep := map[string]bool{}
	rows, err := s.db.QueryContext(ctx, `SELECT i.name, i.unit
		FROM shopping_recipes sr JOIN ingredients i ON i.recipe_id = sr.recipe_id
		WHERE TRIM(i.name) <> ''`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var name, unit string
		if err := rows.Scan(&name, &unit); err != nil {
			_ = rows.Close()
			return nil, err
		}
		keep[itemKey(strings.TrimSpace(name), strings.TrimSpace(unit))] = true
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	custom, err := s.db.QueryContext(ctx, `SELECT id FROM shopping_custom`)
	if err != nil {
		return nil, err
	}
	for custom.Next() {
		var id int64
		if err := custom.Scan(&id); err != nil {
			_ = custom.Close()
			return nil, err
		}
		keep["c:"+itoa(id)] = true
	}
	if err := custom.Err(); err != nil {
		_ = custom.Close()
		return nil, err
	}
	return keep, custom.Close()
}

// pruneChecks drops every checked key outside keep: a ticked ingredient of a recipe that left the list must never
// tick the next recipe's ingredient of the same name and unit.
func (s *Service) pruneChecks(ctx context.Context, keep map[string]bool) error {
	rows, err := s.db.QueryContext(ctx, `SELECT key FROM shopping_checked`)
	if err != nil {
		return err
	}
	var stale []string
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			_ = rows.Close()
			return err
		}
		if !keep[key] {
			stale = append(stale, key)
		}
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return err
	}
	if err := rows.Close(); err != nil {
		return err
	}
	for _, key := range stale {
		if _, err := s.db.ExecContext(ctx, `DELETE FROM shopping_checked WHERE key = ?`, key); err != nil {
			return err
		}
	}
	return nil
}

// AddItem adds one of the user's own entries and returns its id.
func (s *Service) AddItem(ctx context.Context, name string) (int64, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return 0, &ValidationError{Message: "bitte gib dem Eintrag einen Namen"}
	}
	res, err := s.db.ExecContext(ctx, `INSERT INTO shopping_custom (name) VALUES (?)`, name)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// DeleteItem drops one of the user's own entries and its checked mark; an entry that is gone already is no error.
func (s *Service) DeleteItem(ctx context.Context, id int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_custom WHERE id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM shopping_checked WHERE key = ?`, "c:"+itoa(id)); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return s.pruneStale(ctx)
}

// SetChecked ticks the item key ("i:<name>|<unit>" for an ingredient, "c:<id>" for the user's own) on or off; the
// mark survives until the item or Clear goes away.
func (s *Service) SetChecked(ctx context.Context, key string, checked bool) error {
	key = strings.TrimSpace(key)
	if key == "" {
		return &ValidationError{Message: "der Eintrag braucht einen Schlüssel"}
	}
	if checked {
		_, err := s.db.ExecContext(ctx, `INSERT OR IGNORE INTO shopping_checked (key) VALUES (?)`, key)
		return err
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM shopping_checked WHERE key = ?`, key)
	return err
}

// Clear empties the list: the chosen recipes, the user's own entries and every checked mark.
func (s *Service) Clear(ctx context.Context) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	for _, del := range []string{
		`DELETE FROM shopping_recipes`,
		`DELETE FROM shopping_custom`,
		`DELETE FROM shopping_checked`,
	} {
		if _, err := tx.ExecContext(ctx, del); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// itemKey is an item's stable key: the lowercased name and unit of an ingredient ("i:"), the id of the user's own
// entry ("c:").
func itemKey(name, unit string) string {
	return "i:" + strings.ToLower(name) + "|" + strings.ToLower(unit)
}

// itoa formats an id for the item keys ("c:<id>"), atoi64 reads one back.
func itoa(id int64) string {
	return strconv.FormatInt(id, 10)
}

func atoi64(s string) int64 {
	id, _ := strconv.ParseInt(s, 10, 64)
	return id
}
