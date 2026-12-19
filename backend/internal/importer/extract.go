package importer

import (
	"encoding/json"
	"html"
	"net/url"
	"regexp"
	"strings"
)

// What one page may contribute: a prompt-sized text and a handful of photos.
const (
	// maxPageBytes is the biggest page fetched (the fetcher's cap).
	maxPageBytes = 5 << 20
	// maxPromptChars is how much page content reaches the model, JSON-LD and text alike.
	maxPromptChars = 20_000
	// maxImages is how many photo candidates one page yields.
	maxImages = 8
)

// page is what one fetch contributes to the model and the draft.
type page struct {
	// jsonLD is the schema.org Recipe object as JSON, empty when the page has none.
	jsonLD []byte
	// text is the page's readable text (pages without JSON-LD).
	text string
	// images are the photo candidates from the page itself, absolute http(s) URLs, page order, de-duplicated.
	images []string
	// title is the JSON-LD recipe's own name, as the page has it (untranslated); empty without one.
	title string
	// larger maps an image to its bigger variant in one of the page's srcsets (largerImages).
	larger map[string]string
}

// extract reads one recipe page against its own URL: the schema.org Recipe from its JSON-LD (a top-level object or
// array, an @graph, a nested mainEntity), else its readable text, and the photo candidates (JSON-LD image, then
// og:image). The model never supplies images.
func extract(base *url.URL, doc []byte) page {
	var p page
	var recipe map[string]any
	for _, body := range ldJSONRE.FindAllSubmatch(doc, -1) {
		var v any
		if err := json.Unmarshal(body[1], &v); err != nil {
			continue
		}
		if recipe = findRecipe(v); recipe != nil {
			break
		}
	}
	var candidates []string
	if recipe != nil {
		trimmed := trimJSONLD(recipe)
		if raw, err := json.Marshal(trimmed); err == nil && len(raw) <= maxPromptChars {
			p.jsonLD = raw
		}
		imageURLs(recipe["image"], &candidates)
		if name, ok := recipe["name"].(string); ok {
			p.title = strings.TrimSpace(html.UnescapeString(name))
		}
	}
	candidates = append(candidates, ogImages(doc)...)
	p.images = resolveImages(base, candidates)
	p.larger = largerImages(base, doc)
	if len(p.jsonLD) == 0 {
		p.text = readableText(doc)
	}
	return p
}

// ldJSONRE finds the bodies of the JSON-LD script blocks.
var ldJSONRE = regexp.MustCompile(`(?is)<script\b[^>]*type\s*=\s*["']?application/ld\+json["']?[^>]*>(.*?)</script>`)

// metaRE and attrRE read the attributes of one <meta …> tag; their order is free.
var (
	metaRE = regexp.MustCompile(`(?is)<meta\b[^>]*>`)
	attrRE = regexp.MustCompile(`(?is)([a-z][a-z0-9:_-]*)\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)`)
)

// stripREs remove the parts of a page that are never prose (one per tag: Go's regexp has no backreference).
var stripREs = []*regexp.Regexp{
	regexp.MustCompile(`(?is)<script\b[^>]*>.*?</script>`),
	regexp.MustCompile(`(?is)<style\b[^>]*>.*?</style>`),
	regexp.MustCompile(`(?is)<noscript\b[^>]*>.*?</noscript>`),
	regexp.MustCompile(`(?is)<svg\b[^>]*>.*?</svg>`),
	regexp.MustCompile(`(?is)<nav\b[^>]*>.*?</nav>`),
	regexp.MustCompile(`(?is)<header\b[^>]*>.*?</header>`),
	regexp.MustCompile(`(?is)<footer\b[^>]*>.*?</footer>`),
}

// tagRE is everything that is markup.
var tagRE = regexp.MustCompile(`(?s)<[^>]*>`)

// findRecipe digs the schema.org Recipe object out of one JSON-LD document.
func findRecipe(v any) map[string]any {
	switch t := v.(type) {
	case []any:
		for _, e := range t {
			if m := findRecipe(e); m != nil {
				return m
			}
		}
	case map[string]any:
		if isRecipe(t) {
			return t
		}
		for _, key := range []string{"mainEntity", "@graph"} {
			if m := findRecipe(t[key]); m != nil {
				return m
			}
		}
	}
	return nil
}

// trimKeys are the JSON-LD keys no draft needs: reviews and ratings pile up to
// a whole page of the prompt, and the essentials (title, ingredients, steps,
// image) are never among them.
var trimKeys = map[string]bool{
	"review": true, "reviews": true, "comment": true, "comments": true,
	"aggregaterating": true, "video": true, "nutrition": true, "publisher": true,
	"author": true, "editor": true, "interactionstatistic": true,
	"mainentityofpage": true, "ispartof": true, "potentialaction": true,
	"datepublished": true, "datemodified": true, "inlanguage": true,
	"sameas": true, "award": true, "keywords": true,
}

// trimJSONLD drops those keys everywhere in the parsed document, so a Recipe
// with a year of reviews still measures as itself before the size check (which
// then falls back to the page text only when it is still too large).
func trimJSONLD(v any) any {
	switch t := v.(type) {
	case map[string]any:
		for key, value := range t {
			if trimKeys[strings.ToLower(key)] {
				delete(t, key)
				continue
			}
			t[key] = trimJSONLD(value)
		}
		return t
	case []any:
		for i := range t {
			t[i] = trimJSONLD(t[i])
		}
		return t
	}
	return v
}

// isRecipe reports whether a JSON-LD object is of @type Recipe.
func isRecipe(m map[string]any) bool {
	switch t := m["@type"].(type) {
	case string:
		return strings.EqualFold(t, "Recipe")
	case []any:
		for _, e := range t {
			if s, ok := e.(string); ok && strings.EqualFold(s, "Recipe") {
				return true
			}
		}
	}
	return false
}

// imageURLs appends one JSON-LD image value: a URL string, a list of them, or {url}/{contentUrl} objects.
func imageURLs(v any, out *[]string) {
	switch t := v.(type) {
	case string:
		*out = append(*out, t)
	case []any:
		for _, e := range t {
			imageURLs(e, out)
		}
	case map[string]any:
		for _, key := range []string{"url", "contentUrl"} {
			if s, ok := t[key].(string); ok {
				*out = append(*out, s)
				return
			}
		}
	}
}

// ogImages is every og:image the page's <meta> tags name (attribute values are HTML-unescaped: & in a URL is
// an &, not the entity).
func ogImages(doc []byte) []string {
	var out []string
	for _, tag := range metaRE.FindAll(doc, -1) {
		attrs := tagAttrs(tag)
		if strings.ToLower(attrs["property"]) == "og:image" || strings.ToLower(attrs["name"]) == "og:image" {
			if v := attrs["content"]; v != "" {
				out = append(out, v)
			}
		}
	}
	return out
}

// resolveImages makes the candidates absolute http(s) URLs against base, in order, without doubles, at most
// maxImages.
func resolveImages(base *url.URL, candidates []string) []string {
	out := make([]string, 0, maxImages)
	seen := map[string]bool{}
	for _, c := range candidates {
		s, ok := resolveImage(base, c)
		if !ok || seen[s] {
			continue
		}
		seen[s] = true
		out = append(out, s)
		if len(out) == maxImages {
			break
		}
	}
	return out
}

// readableText is the page as prose: no scripts, styles or page chrome, markup gone, whitespace collapsed, capped.
func readableText(doc []byte) string {
	s := string(doc)
	for _, re := range stripREs {
		s = re.ReplaceAllString(s, " ")
	}
	s = html.UnescapeString(tagRE.ReplaceAllString(s, " "))
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > maxPromptChars {
		s = string(r[:maxPromptChars])
	}
	return s
}
