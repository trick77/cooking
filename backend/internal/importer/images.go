package importer

import (
	"context"
	"html"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// minPhotoPx is the longer side from which an image is a photo. The recipe page shows it across the whole screen,
	// anything smaller is a thumbnail blown up. Sites do put thumbnails into their recipe data (migusto: 300 px).
	minPhotoPx = 1000
	// wantPhotoPx is the width asked of a srcset: what the photo store keeps at most.
	wantPhotoPx = 1600
	// photoTimeout bounds the measuring. It runs beside the model call, which usually takes longer.
	photoTimeout = 15 * time.Second
)

// PhotoSizer reports the pixel size of the image at url.
type PhotoSizer func(ctx context.Context, url string) (width, height int, err error)

// srcsetTagRE finds the tags that carry a srcset, srcsetRE one "url 640w" candidate in it.
var (
	srcsetTagRE = regexp.MustCompile(`(?is)<(?:img|source|link)\b[^>]*srcset[^>]*>`)
	srcsetRE    = regexp.MustCompile(`(\S+)\s+(\d+)w`)
)

// largerImages maps the images of the page's srcsets to their best variant: the smallest one of at least wantPhotoPx,
// else the widest. An image is found by its address and by its host and file name (the recipe data often names a
// rendition the srcset does not list). A name that stands for two different images maps to nothing.
func largerImages(base *url.URL, doc []byte) map[string]string {
	out := map[string]string{}
	add := func(key, best string) {
		if have, ok := out[key]; ok && have != best {
			best = ""
		}
		out[key] = best
	}
	for _, tag := range srcsetTagRE.FindAll(doc, -1) {
		attrs := tagAttrs(tag)
		// The photo store reads no AVIF.
		if strings.Contains(attrs["type"], "avif") {
			continue
		}
		srcset := attrs["srcset"]
		if srcset == "" {
			srcset = attrs["imagesrcset"]
		}
		var variants []string
		best, bestWidth := "", 0
		for _, m := range srcsetRE.FindAllStringSubmatch(srcset, -1) {
			u, ok := resolveImage(base, strings.TrimLeft(m[1], ","))
			width, err := strconv.Atoi(m[2])
			if !ok || err != nil {
				continue
			}
			variants = append(variants, u)
			if bestWidth < wantPhotoPx && width > bestWidth || width >= wantPhotoPx && width < bestWidth {
				best, bestWidth = u, width
			}
		}
		keys := map[string]bool{}
		for _, v := range variants {
			keys[v], keys[imageName(v)] = true, true
		}
		for key := range keys {
			add(key, best)
		}
	}
	return out
}

// imageName is an image address reduced to its host and its file name without the extension, "" when it has none.
func imageName(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	file := path.Base(u.Path)
	name := strings.TrimSuffix(file, path.Ext(file))
	if name == "" || name == "." || name == "/" {
		return ""
	}
	return u.Host + "/" + name
}

// tagAttrs is a tag's attributes, names in lower case, values HTML-unescaped.
func tagAttrs(tag []byte) map[string]string {
	attrs := map[string]string{}
	for _, kv := range attrRE.FindAllSubmatch(tag, -1) {
		attrs[strings.ToLower(string(kv[1]))] = html.UnescapeString(strings.Trim(string(kv[2]), `"'`))
	}
	return attrs
}

// resolveImage is ref as an absolute http(s) URL against base, false when it is none.
func resolveImage(base *url.URL, ref string) (string, bool) {
	u, err := url.Parse(strings.TrimSpace(ref))
	if err != nil {
		return "", false
	}
	abs := base.ResolveReference(u)
	if abs.Host == "" || (abs.Scheme != "http" && abs.Scheme != "https") {
		return "", false
	}
	return abs.String(), true
}

// pickPhotos drops the thumbnails from a page's images: each is measured, one under minPhotoPx gives way to its larger
// srcset variant, and what is still too small is left out. Without a single real photo the biggest image stays, and
// when nothing could be measured the list comes back as it was.
func (s *Service) pickPhotos(ctx context.Context, p page) []string {
	if s.size == nil || len(p.images) == 0 {
		return p.images
	}
	ctx, cancel := context.WithTimeout(ctx, photoTimeout)
	defer cancel()

	type photo struct {
		url string
		px  int
	}
	measure := func(u string) photo {
		w, h, err := s.size(ctx, u)
		if err != nil {
			return photo{url: u}
		}
		return photo{url: u, px: max(w, h)}
	}
	found := make([]photo, len(p.images))
	var wg sync.WaitGroup
	for i, u := range p.images {
		wg.Go(func() {
			found[i] = measure(u)
			if found[i].px >= minPhotoPx {
				return
			}
			larger := p.larger[u]
			if larger == "" {
				larger = p.larger[imageName(u)]
			}
			if larger == "" || larger == u {
				return
			}
			if alt := measure(larger); alt.px > found[i].px {
				found[i] = alt
			}
		})
	}
	wg.Wait()

	var out []string
	var biggest photo
	seen := map[string]bool{}
	for _, f := range found {
		if f.px > biggest.px {
			biggest = f
		}
		if f.px >= minPhotoPx && !seen[f.url] {
			seen[f.url] = true
			out = append(out, f.url)
		}
	}
	switch {
	case len(out) > 0:
		return out
	case biggest.px > 0:
		return []string{biggest.url}
	default:
		return p.images
	}
}
