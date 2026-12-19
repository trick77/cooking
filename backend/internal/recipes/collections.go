package recipes

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

// Collections returns every collection with its recipe count, sorted by name.
func (s *Service) Collections(ctx context.Context) ([]Collection, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT c.id, c.name,
		(SELECT COUNT(*) FROM collection_recipes cr WHERE cr.collection_id = c.id)
		FROM collections c ORDER BY c.name COLLATE NOCASE, c.id`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []Collection{}
	for rows.Next() {
		var c Collection
		if err := rows.Scan(&c.ID, &c.Name, &c.Count); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// GetCollection returns the collection id with its recipe count; a missing one is ErrNotFound.
func (s *Service) GetCollection(ctx context.Context, id int64) (Collection, error) {
	var c Collection
	err := s.db.QueryRowContext(ctx, `SELECT c.id, c.name,
		(SELECT COUNT(*) FROM collection_recipes cr WHERE cr.collection_id = c.id)
		FROM collections c WHERE c.id = ?`, id).Scan(&c.ID, &c.Name, &c.Count)
	if errors.Is(err, sql.ErrNoRows) {
		return Collection{}, ErrNotFound
	}
	if err != nil {
		return Collection{}, err
	}
	return c, nil
}

// CreateCollection stores a new, empty collection and returns it.
func (s *Service) CreateCollection(ctx context.Context, name string) (Collection, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return Collection{}, &ValidationError{Message: "bitte gib der Sammlung einen Namen"}
	}
	res, err := s.db.ExecContext(ctx, `INSERT INTO collections (name) VALUES (?)`, name)
	if err != nil {
		return Collection{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return Collection{}, err
	}
	return Collection{ID: id, Name: name}, nil
}

// RenameCollection renames the collection id; a missing one is ErrNotFound.
func (s *Service) RenameCollection(ctx context.Context, id int64, name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return &ValidationError{Message: "bitte gib der Sammlung einen Namen"}
	}
	res, err := s.db.ExecContext(ctx, `UPDATE collections SET name = ? WHERE id = ?`, name, id)
	if err != nil {
		return err
	}
	if rows, err := res.RowsAffected(); err != nil || rows == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteCollection removes the collection; its recipes stay.
func (s *Service) DeleteCollection(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM collections WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if rows, err := res.RowsAffected(); err != nil || rows == 0 {
		return ErrNotFound
	}
	return nil
}

// AddToCollection adds the recipe rid to the collection cid (idempotent). A missing collection or recipe is
// ErrNotFound.
func (s *Service) AddToCollection(ctx context.Context, cid, rid int64) error {
	if err := s.exists(ctx, `SELECT 1 FROM collections WHERE id = ?`, cid); err != nil {
		return err
	}
	if err := s.exists(ctx, `SELECT 1 FROM recipes WHERE id = ?`, rid); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `INSERT OR IGNORE INTO collection_recipes (collection_id, recipe_id) VALUES (?, ?)`,
		cid, rid)
	return err
}

// RemoveFromCollection takes the recipe rid out of the collection cid. A missing collection is ErrNotFound; a recipe
// that was not a member is no error.
func (s *Service) RemoveFromCollection(ctx context.Context, cid, rid int64) error {
	if err := s.exists(ctx, `SELECT 1 FROM collections WHERE id = ?`, cid); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM collection_recipes WHERE collection_id = ? AND recipe_id = ?`, cid, rid)
	return err
}

// exists reports ErrNotFound when the query has no row.
func (s *Service) exists(ctx context.Context, query string, id int64) error {
	var one int
	err := s.db.QueryRowContext(ctx, query, id).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}
