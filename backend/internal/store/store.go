// Package store opens Cooking's SQLite database (pure-Go ncruces driver, kit's DSN) and applies the embedded
// migrations. The schema lives in migrations/0001_init.sql.
package store

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/ncruces/go-sqlite3"
	_ "github.com/ncruces/go-sqlite3/driver" // registers "sqlite3", with the SQLite build it bundles
	"github.com/ncruces/go-sqlite3/ext/fts5" // the search index stands on FTS5, a loadable extension in this build
	"github.com/trick77/ship/kit/migrate"
	"github.com/trick77/ship/kit/sqlitex"
)

func init() {
	// Every connection gets the FTS5 extension exactly once (recipes_fts is an fts5 table).
	sqlite3.AutoExtension(fts5.Register)
}

//go:embed migrations/*.sql
var migrationsFS embed.FS

// migrations is the embedded migrations directory, files at its root as kit's runner reads them.
func migrations() fs.FS {
	sub, err := fs.Sub(migrationsFS, "migrations")
	if err != nil {
		panic(err) // embedded at build time; a programmer error
	}
	return sub
}

// Open opens the SQLite database at path (creating its directory), migrated to the current schema. The pool is safe
// for concurrent use: WAL journal, a busy timeout and foreign keys per connection, and every transaction takes the
// write lock up front (_txlock=immediate).
func Open(ctx context.Context, path string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite3", sqlitex.DSN(path, "_txlock=immediate"))
	if err != nil {
		return nil, err
	}
	if _, err := migrate.Up(ctx, db, migrations(), migrate.Options{Dialect: migrate.SQLite}); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate %s: %w", path, err)
	}
	return db, nil
}
