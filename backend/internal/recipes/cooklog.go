package recipes

import (
	"context"
	"strings"
	"time"
)

// AddCooked records that the recipe was cooked on cookedOn (its date, in the time's own location) and returns the
// entry. A missing recipe is ErrNotFound.
func (s *Service) AddCooked(ctx context.Context, id int64, cookedOn time.Time, note string) (CookEntry, error) {
	if err := s.exists(ctx, `SELECT 1 FROM recipes WHERE id = ?`, id); err != nil {
		return CookEntry{}, err
	}
	note = strings.TrimSpace(note)
	date := cookedOn.Format("2006-01-02")
	res, err := s.db.ExecContext(ctx, `INSERT INTO cook_log (recipe_id, cooked_on, note) VALUES (?, ?, ?)`,
		id, date, note)
	if err != nil {
		return CookEntry{}, err
	}
	entryID, err := res.LastInsertId()
	if err != nil {
		return CookEntry{}, err
	}
	return CookEntry{ID: entryID, CookedOn: date, Note: note}, nil
}

// DeleteCooked removes the cook log entry entryID of the recipe id; an entry of another recipe or a missing one is
// ErrNotFound.
func (s *Service) DeleteCooked(ctx context.Context, id, entryID int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM cook_log WHERE id = ? AND recipe_id = ?`, entryID, id)
	if err != nil {
		return err
	}
	if rows, err := res.RowsAffected(); err != nil || rows == 0 {
		return ErrNotFound
	}
	return nil
}
