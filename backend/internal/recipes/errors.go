package recipes

import "errors"

// ErrNotFound is the error a lookup of a missing recipe (or cook log entry, photo) returns. Match with errors.Is; the
// HTTP layer turns it into a 404.
var ErrNotFound = errors.New("rezept nicht gefunden")

// ErrDuplicateSource is the sentinel every duplicate-source error wraps. Match with errors.Is; extract the existing
// recipe with errors.As into *DuplicateSourceError.
var ErrDuplicateSource = errors.New("dieses Rezept ist bereits gespeichert")

// DuplicateSourceError is returned when a recipe's source URL is already stored for another recipe.
type DuplicateSourceError struct {
	// Ref is the recipe already carrying the source URL.
	Ref Ref
}

// Error implements the error interface.
func (e *DuplicateSourceError) Error() string { return ErrDuplicateSource.Error() }

// Unwrap makes errors.Is(err, ErrDuplicateSource) match.
func (e *DuplicateSourceError) Unwrap() error { return ErrDuplicateSource }

// ValidationError is a rejected input; Message is the user-facing text (German, Swiss spelling, "du").
type ValidationError struct {
	// Message is the user-facing text to show.
	Message string
}

// Error implements the error interface.
func (e *ValidationError) Error() string { return e.Message }
