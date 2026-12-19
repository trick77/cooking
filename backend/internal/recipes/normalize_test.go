package recipes

import (
	"testing"
	"time"
)

func TestNormalizeURL(t *testing.T) {
	for _, tc := range []struct{ name, in, want string }{
		{"lowercases scheme and host", "HTTPS://Example.COM/Rezept", "https://example.com/Rezept"},
		{"strips www", "https://www.example.com/rezept", "https://example.com/rezept"},
		{"strips www with port", "https://www.example.com:8443/rezept", "https://example.com:8443/rezept"},
		{"keeps the port", "https://example.com:8443/rezept", "https://example.com:8443/rezept"},
		{"strips the fragment", "https://example.com/rezept#zubereitung", "https://example.com/rezept"},
		{"strips a trailing slash", "https://example.com/rezept/", "https://example.com/rezept"},
		{"strips a root slash", "https://example.com/", "https://example.com"},
		{"strips tracking parameters", "https://example.com/rezept?utm_source=nl&utm_campaign=x&fbclid=1&gclid=2&id=7",
			"https://example.com/rezept?id=7"},
		{"keeps other parameters", "https://example.com/rezept?b=2&a=1", "https://example.com/rezept?a=1&b=2"},
		{"trims", "  https://example.com/rezept  ", "https://example.com/rezept"},
		{"not a url", "Omas Kochbuch", "Omas Kochbuch"},
		{"empty", "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := NormalizeURL(tc.in); got != tc.want {
				t.Errorf("NormalizeURL(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

func TestNormalizeTitle(t *testing.T) {
	for _, tc := range []struct{ in, want string }{
		{"Älplermagronen!", "alplermagronen"},
		{"alplermagronen", "alplermagronen"},
		{"  Cacio   e  Pepe ", "cacio e pepe"},
		{"cacio-e-pepe", "cacio e pepe"},
		{"Rösti (gross)", "rosti gross"},
		{"Crème brûlée", "creme brulee"},
		{"Käse-Spätzle", "kase spatzle"},
		{"", ""},
	} {
		if got := NormalizeTitle(tc.in); got != tc.want {
			t.Errorf("NormalizeTitle(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestSeasonOf(t *testing.T) {
	for month, want := range map[int]string{
		1: "winter", 2: "winter", 3: "spring", 4: "spring", 5: "spring", 6: "summer",
		7: "summer", 8: "summer", 9: "autumn", 10: "autumn", 11: "autumn", 12: "winter",
	} {
		if got := SeasonOf(date(2026, time.Month(month), 15)); got != want {
			t.Errorf("SeasonOf(month %d) = %q, want %q", month, got, want)
		}
	}
}
