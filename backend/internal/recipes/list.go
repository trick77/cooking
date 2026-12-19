package recipes

import (
	"context"
	"database/sql"
	"strings"
)

// cardSelect is the card columns every listing shares: the recipe, its cooking history and its first photo.
const cardSelect = `
SELECT r.id, r.title, r.total_min, r.rating, cl.last_cooked, COALESCE(cl.cooked_count, 0), r.seasons,
       (SELECT p.id FROM photos p WHERE p.recipe_id = r.id ORDER BY p.position, p.id LIMIT 1)
FROM recipes r
LEFT JOIN (SELECT recipe_id, MAX(cooked_on) AS last_cooked, COUNT(*) AS cooked_count
           FROM cook_log GROUP BY recipe_id) cl ON cl.recipe_id = r.id`

// List returns the cards matching f. A query runs as an FTS5 prefix search over titles, descriptions, ingredient
// names, steps, tags and cuisine (every word must match, the last word may be a prefix) and ranks by bm25 unless f
// names a sort. The other filters combine with AND. MaxMinutes keeps recipes timed between 1 and that many minutes
// (0 total_min means "not timed" and never matches), Season keeps the recipes carrying that season or all-year ones
// (mask 0). Sort is "new" (created_at desc), "cooked" (last cooked desc, never cooked last), "rating" (rated first,
// desc) or "title".
func (s *Service) List(ctx context.Context, f Filter) ([]RecipeCard, error) {
	match := buildFTSQuery(strings.TrimSpace(f.Query))
	from := cardSelect
	where := []string{"1 = 1"}
	args := []any{}
	if match != "" {
		from += "\nJOIN recipes_fts ON recipes_fts.rowid = r.id"
		where = append(where, "recipes_fts MATCH ?")
		args = append(args, match)
	}
	if f.MaxMinutes > 0 {
		where = append(where, "r.total_min > 0 AND r.total_min <= ?")
		args = append(args, f.MaxMinutes)
	}
	if cuisine := strings.TrimSpace(f.Cuisine); cuisine != "" {
		where = append(where, "LOWER(r.cuisine) = LOWER(?)")
		args = append(args, cuisine)
	}
	if tag := strings.TrimSpace(f.Tag); tag != "" {
		where = append(where, `EXISTS (SELECT 1 FROM recipe_tags rt WHERE rt.recipe_id = r.id AND LOWER(rt.tag) = LOWER(?))`)
		args = append(args, tag)
	}
	if season := strings.TrimSpace(f.Season); season != "" {
		mask, err := seasonMask([]string{season})
		if err != nil {
			return nil, err
		}
		where = append(where, "(r.seasons = 0 OR (r.seasons & ?) <> 0)")
		args = append(args, mask)
	}
	if f.MinRating != 0 {
		if f.MinRating < 1 || f.MinRating > 5 {
			return nil, &ValidationError{Message: "die Bewertung muss zwischen 1 und 5 liegen"}
		}
		where = append(where, "r.rating >= ?")
		args = append(args, f.MinRating)
	}
	if f.Collection != 0 {
		where = append(where, `EXISTS (SELECT 1 FROM collection_recipes cr WHERE cr.recipe_id = r.id AND cr.collection_id = ?)`)
		args = append(args, f.Collection)
	}
	orderBy, err := listOrder(f.Sort, match != "")
	if err != nil {
		return nil, err
	}
	var sb strings.Builder
	sb.WriteString(from)
	sb.WriteString("\nWHERE ")
	sb.WriteString(strings.Join(where, "\n  AND "))
	sb.WriteString(orderBy)
	rows, err := s.db.QueryContext(ctx, sb.String(), args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	cards := []RecipeCard{}
	for rows.Next() {
		card, err := scanCard(rows)
		if err != nil {
			return nil, err
		}
		cards = append(cards, card)
	}
	return cards, rows.Err()
}

// listOrder is the ORDER BY clause: bm25 relevance when there is a search and no explicit sort, otherwise f's sort
// ("new" being the default without a query).
func listOrder(sort string, ranked bool) (string, error) {
	switch sort {
	case "":
		if ranked {
			return "\nORDER BY bm25(recipes_fts), r.id", nil
		}
		return "\nORDER BY r.created_at DESC, r.id DESC", nil
	case "new":
		return "\nORDER BY r.created_at DESC, r.id DESC", nil
	case "cooked":
		return "\nORDER BY (cl.last_cooked IS NULL), cl.last_cooked DESC, r.id DESC", nil
	case "rating":
		return "\nORDER BY (r.rating IS NULL), r.rating DESC, r.id DESC", nil
	case "title":
		return "\nORDER BY r.title_norm ASC, r.id ASC", nil
	}
	return "", &ValidationError{Message: "unbekannte Sortierung: " + sort}
}

// scanCard reads one cardSelect row.
func scanCard(row interface{ Scan(dest ...any) error }) (RecipeCard, error) {
	var (
		c      RecipeCard
		rating sql.NullInt64
		last   sql.NullString
		season int64
		photo  sql.NullInt64
	)
	if err := row.Scan(&c.ID, &c.Title, &c.TotalMin, &rating, &last, &c.CookedCount, &season, &photo); err != nil {
		return RecipeCard{}, err
	}
	c.Seasons = seasonNames(int(season))
	if rating.Valid {
		v := int(rating.Int64)
		c.Rating = &v
	}
	if last.Valid {
		v := last.String
		c.LastCooked = &v
	}
	if photo.Valid {
		v := photo.Int64
		c.PhotoID = &v
	}
	return c, nil
}

// Tags returns every tag in use, distinct and sorted, without the empty one.
func (s *Service) Tags(ctx context.Context) ([]string, error) {
	return distinct(ctx, s.db, `SELECT DISTINCT tag FROM recipe_tags WHERE tag <> '' ORDER BY tag`)
}

// Cuisines returns every cuisine in use, distinct and sorted, without the empty one.
func (s *Service) Cuisines(ctx context.Context) ([]string, error) {
	return distinct(ctx, s.db, `SELECT DISTINCT cuisine FROM recipes WHERE cuisine <> '' ORDER BY cuisine`)
}

func distinct(ctx context.Context, db *sql.DB, query string) ([]string, error) {
	rows, err := db.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []string{}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// buildFTSQuery turns free text into a safe FTS5 MATCH expression: every whitespace-separated word is a quoted
// literal phrase (a double quote inside is doubled), so user input can never be FTS5 syntax; words join with a
// space, which FTS5 reads as AND. The last word gets a prefix * so a half-typed word matches. Returns "" when there
// is no usable word.
func buildFTSQuery(raw string) string {
	fields := strings.Fields(raw)
	quoted := make([]string, 0, len(fields))
	for i, field := range fields {
		term := `"` + strings.ReplaceAll(field, `"`, `""`) + `"`
		if i == len(fields)-1 {
			term += "*"
		}
		quoted = append(quoted, term)
	}
	return strings.Join(quoted, " ")
}
