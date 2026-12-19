package recipes

import (
	"net"
	"net/url"
	"strings"
	"unicode"
)

// trackingParams are the query parameters advertisers append to a URL; they identify a campaign, never a recipe.
var trackingParams = map[string]bool{
	"fbclid": true,
	"gclid":  true,
}

// NormalizeURL folds a source URL into its canonical form so the same recipe found twice recognises itself: lowercase
// scheme and host, no leading www., no fragment, no trailing slash and no tracking parameters (utm_*, fbclid,
// gclid). A value that parses no URL comes back trimmed but otherwise untouched.
func NormalizeURL(s string) string {
	s = strings.TrimSpace(s)
	u, err := url.Parse(s)
	if err != nil || (u.Scheme == "" && u.Host == "") {
		return s
	}
	u.Scheme = strings.ToLower(u.Scheme)
	host := strings.ToLower(u.Host)
	if h, p, splitErr := net.SplitHostPort(host); splitErr == nil {
		host = net.JoinHostPort(strings.TrimPrefix(h, "www."), p)
	} else {
		host = strings.TrimPrefix(host, "www.")
	}
	u.Host = host
	// A fragment that is a route (#/rezept/12, #!seite) is part of the address:
	// two hash-routed pages are two recipes. Everything else (a #top anchor) is
	// decoration and drops.
	if !strings.HasPrefix(u.Fragment, "/") && !strings.HasPrefix(u.Fragment, "!") {
		u.Fragment = ""
		u.RawFragment = ""
	}
	u.Path = strings.TrimRight(u.Path, "/")
	if u.RawQuery != "" {
		q := u.Query() // sorts keys and drops malformed parameters: equal URLs must end up equal
		for key := range q {
			k := strings.ToLower(key)
			if strings.HasPrefix(k, "utm_") || trackingParams[k] {
				delete(q, key)
			}
		}
		u.RawQuery = q.Encode()
	}
	return u.String()
}

// NormalizeTitle folds a title into the form Similar compares: lowercase, diacritics and punctuation gone (ä, ö, ü
// fold to a, o, u, ß to ss), runs of whitespace collapsed. "Älplermagronen!" becomes "alplermagronen".
func NormalizeTitle(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		switch {
		case r == 'ß':
			b.WriteString("ss")
		case diacritics[r] != 0:
			b.WriteRune(diacritics[r])
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			b.WriteRune(r)
		default:
			b.WriteByte(' ') // punctuation separates: "cacio-e-pepe" and "cacio e pepe" agree
		}
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

// diacritics folds the accented Latin letters to their ASCII base, so no golang.org/x/text dependency is needed.
var diacritics = map[rune]rune{
	'à': 'a', 'á': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a', 'å': 'a', 'ā': 'a', 'ă': 'a', 'ą': 'a', 'æ': 'a',
	'ç': 'c', 'ć': 'c', 'ĉ': 'c', 'ċ': 'c', 'č': 'c',
	'ď': 'd', 'đ': 'd',
	'è': 'e', 'é': 'e', 'ê': 'e', 'ë': 'e', 'ē': 'e', 'ĕ': 'e', 'ė': 'e', 'ę': 'e', 'ě': 'e',
	'ĝ': 'g', 'ğ': 'g', 'ġ': 'g', 'ģ': 'g',
	'ĥ': 'h', 'ħ': 'h',
	'ì': 'i', 'í': 'i', 'î': 'i', 'ï': 'i', 'ī': 'i', 'ĭ': 'i', 'į': 'i', 'ı': 'i',
	'ĵ': 'j',
	'ķ': 'k',
	'ĺ': 'l', 'ļ': 'l', 'ľ': 'l', 'ł': 'l',
	'ñ': 'n', 'ń': 'n', 'ņ': 'n', 'ň': 'n',
	'ò': 'o', 'ó': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o', 'ø': 'o', 'ō': 'o', 'ŏ': 'o', 'ő': 'o', 'œ': 'o',
	'ŕ': 'r', 'ŗ': 'r', 'ř': 'r',
	'ś': 's', 'ŝ': 's', 'ş': 's', 'š': 's',
	'ţ': 't', 'ť': 't', 'ŧ': 't',
	'ù': 'u', 'ú': 'u', 'û': 'u', 'ü': 'u', 'ū': 'u', 'ŭ': 'u', 'ů': 'u', 'ű': 'u', 'ų': 'u',
	'ŵ': 'w',
	'ý': 'y', 'ÿ': 'y', 'ŷ': 'y',
	'ź': 'z', 'ż': 'z', 'ž': 'z',
}

// seasonOrder lists the season names in the order they marshal, and seasonBits is each name's bit in the recipes
// table's 4-bit season mask.
var (
	seasonOrder = []string{"spring", "summer", "autumn", "winter"}
	seasonBits  = map[string]int{"spring": 1, "summer": 2, "autumn": 4, "winter": 8}
)

// seasonMask folds season names into the mask; 0 (no name) means all year. An unknown name is a ValidationError.
func seasonMask(names []string) (int, error) {
	var mask int
	for _, name := range names {
		name = strings.ToLower(strings.TrimSpace(name))
		bit, ok := seasonBits[name]
		if !ok {
			return 0, &ValidationError{Message: "unbekannte Jahreszeit " + name + " (spring, summer, autumn, winter)"}
		}
		mask |= bit
	}
	return mask, nil
}

// seasonNames is the mask as the season names in seasonOrder; the slice is empty (marshals as [], never null) when
// the recipe is all year.
func seasonNames(mask int) []string {
	names := []string{}
	for _, name := range seasonOrder {
		if mask&seasonBits[name] != 0 {
			names = append(names, name)
		}
	}
	return names
}
