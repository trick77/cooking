package recipes

import (
	"context"
	"crypto/rand"
	"math/big"
	"sort"
	"time"
)

// germanSeason is the season's name in the home screen's wording.
var germanSeason = map[string]string{
	"spring": "Frühling",
	"summer": "Sommer",
	"autumn": "Herbst",
	"winter": "Winter",
}

// homeRowLimit is how many cards a suggestion row holds at most ("at most ~10 cards each").
const homeRowLimit = 10

// SeasonOf is t's meteorological season: December to February winter, March to May spring, June to August summer,
// September to November autumn.
func SeasonOf(t time.Time) string {
	switch t.Month() {
	case time.December, time.January, time.February:
		return "winter"
	case time.March, time.April, time.May:
		return "spring"
	case time.June, time.July, time.August:
		return "summer"
	default:
		return "autumn"
	}
}

// cardRow is a card with what the home screen sorts and filters by.
type cardRow struct {
	card      RecipeCard
	mask      int
	titleNorm string
	cooked    string // last cooked date, "" when never
}

// Home builds the home screen for now: its season, the suggestion rows (only recipes in season or all year; empty
// rows skipped; German titles; homeRowLimit cards each) and recent, the up-to-10 most recently cooked recipes from
// every season — history, not a suggestion.
//
// Rows: season ("Passt in den …", recipes explicitly carrying the season), quick ("Schnell gemacht", 1..30 minutes),
// favorites ("Lieblinge", rated 4 or 5), forgotten ("Lange nicht gekocht", cooked before, oldest last_cooked first)
// and never ("Noch nie gekocht").
func (s *Service) Home(ctx context.Context, now time.Time) (Home, error) {
	rows, err := s.allCardRows(ctx)
	if err != nil {
		return Home{}, err
	}
	season := SeasonOf(now)
	bit := seasonBits[season]
	home := Home{Season: season, Rows: []HomeRow{}, Recent: []RecipeCard{}}
	var explicit, quick, favorites, forgotten, never []cardRow
	for _, r := range rows {
		if r.cooked != "" {
			home.Recent = append(home.Recent, r.card)
		}
		if r.mask != 0 && r.mask&bit == 0 { // out of season: neither a suggestion nor a surprise candidate
			continue
		}
		if r.mask&bit != 0 {
			explicit = append(explicit, r)
		}
		if r.card.TotalMin >= 1 && r.card.TotalMin <= 30 {
			quick = append(quick, r)
		}
		if r.card.Rating != nil && *r.card.Rating >= 4 {
			favorites = append(favorites, r)
		}
		if r.cooked != "" {
			forgotten = append(forgotten, r)
		} else {
			never = append(never, r)
		}
	}
	byTitle := func(a, b cardRow) bool {
		return a.titleNorm < b.titleNorm || (a.titleNorm == b.titleNorm && a.card.ID < b.card.ID)
	}
	sort.Slice(explicit, func(i, j int) bool { return byTitle(explicit[i], explicit[j]) })
	sort.Slice(quick, func(i, j int) bool {
		return quick[i].card.TotalMin < quick[j].card.TotalMin ||
			(quick[i].card.TotalMin == quick[j].card.TotalMin && byTitle(quick[i], quick[j]))
	})
	sort.Slice(favorites, func(i, j int) bool {
		ra, rb := *favorites[i].card.Rating, *favorites[j].card.Rating
		return ra > rb || (ra == rb && byTitle(favorites[i], favorites[j]))
	})
	sort.Slice(forgotten, func(i, j int) bool {
		return forgotten[i].cooked < forgotten[j].cooked ||
			(forgotten[i].cooked == forgotten[j].cooked && byTitle(forgotten[i], forgotten[j]))
	})
	sort.Slice(never, func(i, j int) bool { return byTitle(never[i], never[j]) })
	sort.Slice(home.Recent, func(i, j int) bool {
		ca, cb := home.Recent[i], home.Recent[j]
		return *ca.LastCooked > *cb.LastCooked || (*ca.LastCooked == *cb.LastCooked && ca.ID > cb.ID)
	})
	rowsOut := []HomeRow{
		{Key: "season", Title: "Passt in den " + germanSeason[season], Recipes: cards(explicit)},
		{Key: "quick", Title: "Schnell gemacht", Recipes: cards(quick)},
		{Key: "favorites", Title: "Lieblinge", Recipes: cards(favorites)},
		{Key: "forgotten", Title: "Lange nicht gekocht", Recipes: cards(forgotten)},
		{Key: "never", Title: "Noch nie gekocht", Recipes: cards(never)},
	}
	for _, row := range rowsOut {
		if len(row.Recipes) > 0 {
			home.Rows = append(home.Rows, row)
		}
	}
	if len(home.Recent) > homeRowLimit {
		home.Recent = home.Recent[:homeRowLimit]
	}
	return home, nil
}

// cards is a row's cards, at most homeRowLimit.
func cards(rows []cardRow) []RecipeCard {
	out := make([]RecipeCard, 0, homeRowLimit)
	for _, r := range rows {
		if len(out) == homeRowLimit {
			break
		}
		out = append(out, r.card)
	}
	return out
}

// Surprise returns a random recipe in season or all year, nil when there is none. rnd picks a uniform index in
// [0, n) — pass a func for a deterministic draw in tests; nil draws from crypto/rand.
func (s *Service) Surprise(ctx context.Context, now time.Time, rnd func(n int) int) (*RecipeCard, error) {
	rows, err := s.allCardRows(ctx)
	if err != nil {
		return nil, err
	}
	bit := seasonBits[SeasonOf(now)]
	candidates := make([]RecipeCard, 0, len(rows))
	for _, r := range rows {
		if r.mask == 0 || r.mask&bit != 0 {
			candidates = append(candidates, r.card)
		}
	}
	if len(candidates) == 0 {
		return nil, nil
	}
	idx, err := draw(len(candidates), rnd)
	if err != nil {
		return nil, err
	}
	return &candidates[idx], nil
}

// draw is a uniform index in [0, n): rnd's, or crypto/rand's when rnd is nil.
func draw(n int, rnd func(n int) int) (int, error) {
	if rnd != nil {
		idx := rnd(n)
		if idx < 0 {
			idx = 0
		}
		if idx >= n {
			idx = n - 1
		}
		return idx, nil
	}
	v, err := rand.Int(rand.Reader, big.NewInt(int64(n)))
	if err != nil {
		return 0, err
	}
	return int(v.Int64()), nil
}

// allCardRows is every recipe as a card, in id order.
func (s *Service) allCardRows(ctx context.Context) ([]cardRow, error) {
	rows, err := s.db.QueryContext(ctx, cardSelect+" ORDER BY r.id")
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := []cardRow{}
	for rows.Next() {
		card, err := scanCard(rows)
		if err != nil {
			return nil, err
		}
		mask, err := seasonMask(card.Seasons)
		if err != nil {
			return nil, err
		}
		row := cardRow{card: card, mask: mask, titleNorm: NormalizeTitle(card.Title)}
		if card.LastCooked != nil {
			row.cooked = *card.LastCooked
		}
		out = append(out, row)
	}
	return out, rows.Err()
}
