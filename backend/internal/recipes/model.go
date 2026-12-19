// Package recipes manages cooking recipes: metadata, ingredients, steps, tags, collections, ratings, the cook log and
// the home screen's suggestions. Search runs on the FTS5 index that the write paths keep in sync.
package recipes

// Recipe is a full recipe, the JSON shape the API returns. Slices always marshal as [], never null; only CookLog is
// omitted when the caller did not ask for it.
//
// Table: recipes
type Recipe struct {
	ID          int64           `json:"id"`
	Title       string          `json:"title"`
	Description string          `json:"description"`
	SourceURL   string          `json:"source_url"`
	Translated  bool            `json:"translated"`
	Cuisine     string          `json:"cuisine"`
	Servings    int             `json:"servings"`
	PrepMin     int             `json:"prep_min"`
	CookMin     int             `json:"cook_min"`
	TotalMin    int             `json:"total_min"`
	Seasons     []string        `json:"seasons"`
	Tags        []string        `json:"tags"`
	Rating      *int            `json:"rating"`
	LastCooked  *string         `json:"last_cooked"`
	CookedCount int             `json:"cooked_count"`
	Photos      []Photo         `json:"photos"`
	Ingredients []Ingredient    `json:"ingredients"`
	Steps       []Step          `json:"steps"`
	Collections []CollectionRef `json:"collections"`
	// CookLog is only set when the caller asked for it (Get's withLog): omitted when not asked for, [] when the
	// recipe was never cooked.
	CookLog *[]CookEntry `json:"cook_log,omitempty"`
}

// Photo is one photo of a recipe. The image file itself is served separately, by id.
//
// Table: photos
type Photo struct {
	ID int64 `json:"id"`
}

// Ingredient is one line of a recipe's ingredient list. Amount is nil when the recipe only names the ingredient.
//
// Table: ingredients
type Ingredient struct {
	Amount *float64 `json:"amount"`
	Unit   string   `json:"unit"`
	Name   string   `json:"name"`
	Note   string   `json:"note"`
	// Section is the shopping list's department for this ingredient.
	Section string `json:"section"`
}

// Step is one preparation step. TimerMin is nil when the step needs no timer.
//
// Table: steps
type Step struct {
	Text     string `json:"text"`
	TimerMin *int   `json:"timer_min"`
}

// CollectionRef is a collection as a recipe's membership entry (id and name only).
//
// Table: collections
type CollectionRef struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// CookEntry is one "gekocht am" record. CookedOn is a date as YYYY-MM-DD.
//
// Table: cook_log
type CookEntry struct {
	ID       int64  `json:"id"`
	CookedOn string `json:"cooked_on"`
	Note     string `json:"note"`
}

// Ref is a recipe reference (duplicates, similar titles).
//
// Table: recipes
type Ref struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
}

// RecipeCard is the list/home screen's card.
//
// Table: recipes
type RecipeCard struct {
	ID          int64    `json:"id"`
	Title       string   `json:"title"`
	TotalMin    int      `json:"total_min"`
	Rating      *int     `json:"rating"`
	LastCooked  *string  `json:"last_cooked"`
	CookedCount int      `json:"cooked_count"`
	Seasons     []string `json:"seasons"`
	// PhotoID is the recipe's first photo by position, nil when there is none.
	PhotoID *int64 `json:"photo_id"`
}

// RecipeInput is everything a recipe write carries. ImageURLs is passed through untouched here; the HTTP layer
// downloads the files.
//
// Table: -
type RecipeInput struct {
	Title       string       `json:"title"`
	Description string       `json:"description"`
	SourceURL   string       `json:"source_url"`
	Translated  bool         `json:"translated"`
	Cuisine     string       `json:"cuisine"`
	Servings    int          `json:"servings"`
	PrepMin     int          `json:"prep_min"`
	CookMin     int          `json:"cook_min"`
	TotalMin    int          `json:"total_min"`
	Seasons     []string     `json:"seasons"`
	Tags        []string     `json:"tags"`
	Ingredients []Ingredient `json:"ingredients"`
	Steps       []Step       `json:"steps"`
	ImageURLs   []string     `json:"image_urls"`
}

// Home is the home screen: the current season, suggestion rows and the "zuletzt gekocht" history.
//
// Table: -
type Home struct {
	Season string       `json:"season"`
	Rows   []HomeRow    `json:"rows"`
	Recent []RecipeCard `json:"recent"`
}

// HomeRow is one suggestion row. Key is one of season, quick, favorites, forgotten, never.
//
// Table: -
type HomeRow struct {
	Key     string       `json:"key"`
	Title   string       `json:"title"`
	Recipes []RecipeCard `json:"recipes"`
}

// Collection is a named recipe collection with its size.
//
// Table: collections
type Collection struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// Filter narrows and orders List. Fields combine with AND; zero values leave that filter off. Sort is "" (bm25 when
// there is a query, else "new"), "new", "cooked", "rating" or "title".
//
// Table: -
type Filter struct {
	Query      string
	MaxMinutes int
	Cuisine    string
	Tag        string
	Season     string
	MinRating  int
	Collection int64
	Sort       string
}
