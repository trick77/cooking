package recipes

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// AddPhoto books a photo slot on the recipe (next position) and returns its id; the HTTP layer stores the file under
// that id. A missing recipe is ErrNotFound.
func (s *Service) AddPhoto(ctx context.Context, recipeID int64) (int64, error) {
	if err := s.exists(ctx, `SELECT 1 FROM recipes WHERE id = ?`, recipeID); err != nil {
		return 0, err
	}
	res, err := s.db.ExecContext(ctx, `INSERT INTO photos (recipe_id, position, created_at)
		VALUES (?, (SELECT COALESCE(MAX(position) + 1, 0) FROM photos WHERE recipe_id = ?), ?)`,
		recipeID, recipeID, time.Now().UnixMilli())
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// DeletePhoto drops the photo photoID of the recipe recipeID. A photo of another recipe or a missing one is
// ErrNotFound.
func (s *Service) DeletePhoto(ctx context.Context, recipeID, photoID int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM photos WHERE id = ? AND recipe_id = ?`, photoID, recipeID)
	if err != nil {
		return err
	}
	if rows, err := res.RowsAffected(); err != nil || rows == 0 {
		return ErrNotFound
	}
	return nil
}

// PhotoExists reports whether photoID is booked, so the HTTP layer can decide between the file and a 404.
func (s *Service) PhotoExists(ctx context.Context, photoID int64) (bool, error) {
	var one int
	err := s.db.QueryRowContext(ctx, `SELECT 1 FROM photos WHERE id = ?`, photoID).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}
