// Package web embeds the built UI (web/dist) and serves it as a single-page app: the shell on the routes the client
// router knows, a real 404 everywhere else, and the og: tags of a recipe page in the shell's head.
package web

import (
	"context"
	"embed"
	"fmt"
	"html"
	"io/fs"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/trick77/ship/kit/spa"
)

// distFS holds the Vite build, or only .gitkeep in a fresh clone (ship check empties it before the UI build; the
// image builds its own).
//
//go:embed all:dist
var distFS embed.FS

// placeholder is what an unbuilt binary answers on the app's routes, with a 503: a Go-only build says so instead of
// serving a blank page.
//
//go:embed placeholder.html
var placeholder []byte

// Recipe is what a recipe page's og: tags need. web stays free of the recipes package: the caller passes the lookup.
type Recipe struct {
	// Title is the recipe's title: og:title and the page title.
	Title string
	// Description is the recipe's description, shortened for og:description.
	Description string
	// PhotoID is the recipe's first photo, nil when it has none (then there is no og:image).
	PhotoID *int64
}

const (
	// ogDescriptionMax is how long og:description gets before it is cut short with an ellipsis.
	ogDescriptionMax = 200
	// titleSuffix is what every recipe page appends to its title.
	titleSuffix = " – Cooking"
)

// titleRE finds the shell's <title> to replace it per request.
var titleRE = regexp.MustCompile(`(?is)<title>.*?</title>`)

// Dist is the embedded UI build, rooted at dist.
func Dist() fs.FS {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		panic(err) // dist is embedded at build time; this is a programmer error
	}
	return sub
}

// Handler serves d through kit's spa: files as they are, /assets/ cached forever, the shell on the app's routes
// (shellRoute) and the placeholder there when the UI was not built. lookup answers /rezepte/{id}'s og: material;
// nil serves the plain shell.
func Handler(d fs.FS, lookup func(ctx context.Context, id int64) (Recipe, bool)) http.Handler {
	return spa.Handler(d, spa.Options{
		APIPrefix:   "/api",
		Placeholder: placeholder,
		Routes:      shellRoute,
		Index:       ogIndex(lookup),
	})
}

// shellRoute is the app's route allowlist, mirroring the client router (ids numeric). Anything else is a real 404,
// so a typo does not look like an empty page.
func shellRoute(path string) bool {
	switch path {
	case "/", "/rezepte", "/neu", "/einkauf":
		return true
	}
	for _, base := range []string{"/rezepte/", "/sammlungen/"} {
		rest, ok := strings.CutPrefix(path, base)
		if !ok {
			continue
		}
		id, sub, _ := strings.Cut(rest, "/")
		if !numeric(id) {
			return false
		}
		if base == "/sammlungen/" {
			return sub == ""
		}
		return sub == "" || sub == "kochen" || sub == "bearbeiten"
	}
	return false
}

// numeric reports whether s is a non-empty run of decimal digits.
func numeric(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// ogIndex is the shell rewrite per request: exactly /rezepte/{id} of a known recipe gets its og: tags and title,
// everything else the shell unchanged. It never modifies index.
func ogIndex(lookup func(context.Context, int64) (Recipe, bool)) func([]byte, *http.Request) []byte {
	return func(index []byte, r *http.Request) []byte {
		id, ok := ogID(r.URL.Path)
		if !ok || lookup == nil {
			return index
		}
		rec, ok := lookup(r.Context(), id)
		if !ok {
			return index
		}
		return ogInject(index, rec, absoluteBase(r), id)
	}
}

// ogID is the recipe id of exactly /rezepte/{id}: the og: tags belong to one recipe page, not its subpages.
func ogID(path string) (int64, bool) {
	rest, ok := strings.CutPrefix(path, "/rezepte/")
	if !ok || !numeric(rest) {
		return 0, false
	}
	id, err := strconv.ParseInt(rest, 10, 64)
	if err != nil {
		return 0, false
	}
	return id, true
}

// ogInject is index with the og: tags before </head> and the <title> replaced by "<title> – Cooking". Everything
// user-provided is HTML-escaped.
func ogInject(index []byte, rec Recipe, base string, id int64) []byte {
	tags := []string{
		`<meta property="og:title" content="` + html.EscapeString(rec.Title) + `">`,
		`<meta property="og:type" content="article">`,
		`<meta property="og:site_name" content="Cooking">`,
		`<meta property="og:url" content="` + html.EscapeString(fmt.Sprintf("%s/rezepte/%d", base, id)) + `">`,
		`<meta property="og:description" content="` + html.EscapeString(shorten(rec.Description, ogDescriptionMax)) + `">`,
	}
	if rec.PhotoID != nil {
		tags = append(tags, `<meta property="og:image" content="`+
			html.EscapeString(fmt.Sprintf("%s/api/v1/photos/%d/large", base, *rec.PhotoID))+`">`)
	}
	// ReplaceAllLiteralString, not ReplaceAllString: a recipe title may hold "$1" or "$&", which the regexp
	// replacement would expand.
	out := titleRE.ReplaceAllLiteralString(string(index), "<title>"+html.EscapeString(rec.Title)+titleSuffix+"</title>")
	if !strings.Contains(out, "</head>") {
		return index // no head to say anything in: the plain shell
	}
	return []byte(strings.Replace(out, "</head>", strings.Join(tags, "\n")+"\n</head>", 1))
}

// shorten cuts s to n runes and marks the cut with an ellipsis.
func shorten(s string, n int) string {
	s = strings.TrimSpace(s)
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return strings.TrimSpace(string(r[:n])) + "…"
}

// absoluteBase is the site's origin as the request saw it: the scheme from X-Forwarded-Proto (the proxy's) or TLS,
// the host from the request.
func absoluteBase(r *http.Request) string {
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	if p := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Proto"), ",")[0]); p != "" {
		scheme = p
	}
	return scheme + "://" + r.Host
}
