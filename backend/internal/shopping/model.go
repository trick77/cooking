// Package shopping builds the shopping list: the chosen recipes scaled to their servings, their ingredients merged
// and grouped by department, plus the user's own entries and what is already checked off.
package shopping

// Shopping is the whole list. Slices always marshal as [], never null.
//
// Table: -
type Shopping struct {
	Recipes  []Recipe  `json:"recipes"`
	Sections []Section `json:"sections"`
}

// Recipe is a recipe on the list. Servings are the chosen servings, not the recipe's own.
//
// Table: shopping_recipes
type Recipe struct {
	ID       int64  `json:"id"`
	Title    string `json:"title"`
	Servings int    `json:"servings"`
}

// Section is one department of the list ("Sonstiges" for the unfiled, "Eigene Einträge" for the user's own, always
// last).
//
// Table: -
type Section struct {
	Name  string `json:"name"`
	Items []Item `json:"items"`
}

// Item is one shopping entry: a merged ingredient or one of the user's own. Amount is the scaled sum, nil when no
// ingredient of that name carries one.
//
// Table: -
type Item struct {
	Key    string   `json:"key"`
	Name   string   `json:"name"`
	Amount *float64 `json:"amount"`
	Unit   string   `json:"unit"`
	// Checked is whether the item is ticked off.
	Checked bool `json:"checked"`
	// CustomID is set for the user's own entries (key c:<id>), omitted on ingredients.
	CustomID *int64 `json:"custom_id,omitempty"`
}
