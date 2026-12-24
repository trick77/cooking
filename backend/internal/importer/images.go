package importer

import (
	"cmp"
	"context"
	"errors"
	"html"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/trick77/ship/kit/logging"
)

const (
	// minPhotoPx is the longer side from which an image is a photo. The recipe page shows it across the whole screen,
	// anything smaller is a thumbnail blown up. Sites do put thumbnails into their recipe data (migusto: 300 px).
	minPhotoPx = 1000
	// fallbackPhotoPx is the least a page without a real photo may contribute; below it, no photo is the better one.
	fallbackPhotoPx = 600
	// wantPhotoPx is the width asked of a srcset: what the photo store keeps at most.
	wantPhotoPx = 1600
	// maxVariants is how many variants of one image are tried: the widest may be an original too big to fetch.
	maxVariants = 3
	// photoTimeout bounds the measuring. It runs beside the model call, which usually takes longer.
	photoTimeout = 15 * time.Second
)

// PhotoSizer reports the pixel size of the image at url.
type PhotoSizer func(ctx context.Context, url string) (width, height int, err error)

var (
	// srcsetTagRE finds the tags that carry a srcset, srcsetRE one "url 640w" candidate in it.
	srcsetTagRE = regexp.MustCompile(`(?is)<(?:img|source|link)\b[^>]*srcset[^>]*>`)
	srcsetRE    = regexp.MustCompile(`(\S+)\s+(\d+)w`)
	// numberRE is one number in an address, heightRE the height behind an already replaced width ("#x200", "#,h_200").
	numberRE = regexp.MustCompile(`\d+`)
	heightRE = regexp.MustCompile(`#(x|,h_)\d+`)
)

// variant is one rendition of an image, with the width its srcset declares.
type variant struct {
	url   string
	width int
}

// imageSet is one image in all the renditions the page's srcsets list.
type imageSet struct{ variants []variant }

// preferred is the set's renditions in the order to try them: from wantPhotoPx up, then from there down.
func (s *imageSet) preferred() []string {
	sorted := slices.SortedFunc(slices.Values(s.variants), func(a, b variant) int {
		aBig, bBig := a.width >= wantPhotoPx, b.width >= wantPhotoPx
		switch {
		case aBig != bBig && aBig:
			return -1
		case aBig != bBig:
			return 1
		case aBig:
			return cmp.Compare(a.width, b.width)
		default:
			return cmp.Compare(b.width, a.width)
		}
	})
	out := make([]string, 0, maxVariants)
	for _, v := range sorted {
		if !slices.Contains(out, v.url) && len(out) < maxVariants {
			out = append(out, v.url)
		}
	}
	return out
}

// imageSets finds an image's set by its address or by its imageKey.
type imageSets map[string]*imageSet

// find is the set of the image at raw, width pixels wide, nil when no srcset lists it.
func (s imageSets) find(raw string, width int) *imageSet {
	if set := s[raw]; set != nil {
		return set
	}
	return s[imageKey(raw, width)]
}

// srcsets reads the page's srcsets. Tags that show the same image (a <picture>'s formats, a hero and its teaser) end
// up in one set.
func srcsets(base *url.URL, doc []byte) imageSets {
	sets := imageSets{}
	for _, tag := range srcsetTagRE.FindAll(doc, -1) {
		attrs := tagAttrs(tag)
		// The photo store reads no AVIF.
		if strings.Contains(attrs["type"], "avif") {
			continue
		}
		var found []variant
		for _, m := range srcsetRE.FindAllStringSubmatch(cmp.Or(attrs["srcset"], attrs["imagesrcset"]), -1) {
			u, ok := resolveImage(base, strings.TrimLeft(m[1], ","))
			width, err := strconv.Atoi(m[2])
			if ok && err == nil {
				found = append(found, variant{u, width})
			}
		}
		var set *imageSet
		for _, v := range found {
			if set = sets.find(v.url, v.width); set != nil {
				break
			}
		}
		if set == nil {
			set = &imageSet{}
		}
		set.variants = append(set.variants, found...)
		for _, v := range found {
			sets[v.url], sets[imageKey(v.url, v.width)] = set, set
		}
	}
	return sets
}

// imageKey is an image address without what tells its renditions apart: its own width (and the height behind it) and
// the file extension. Everything else must match, so /recipes/123/main.jpg never passes for /recipes/456/main.jpg.
func imageKey(raw string, width int) string {
	u, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	own := strconv.Itoa(width)
	key := u.Host + strings.TrimSuffix(u.Path, path.Ext(u.Path)) + "?" + u.RawQuery
	key = numberRE.ReplaceAllStringFunc(key, func(n string) string {
		if n == own {
			return "#"
		}
		return n
	})
	return heightRE.ReplaceAllString(key, "#$1#")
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

// photo is one measured image: px is its longer side, 0 when it could not be measured.
type photo struct {
	url string
	px  int
	// set is the image's srcset renditions, nil without; key identifies an image that has none.
	set *imageSet
	key string
}

// same reports whether two photos are renditions of one image.
func (p photo) same(o photo) bool {
	return p.url == o.url || p.key == o.key || p.set != nil && p.set == o.set
}

// pickPhotos drops the thumbnails from a page's images: each is measured, one under minPhotoPx gives way to a larger
// srcset rendition, and what is still too small is left out, as is a second rendition of the same image. A page
// without a real photo yields the images that could not be measured (the save tries them again) and the biggest one
// from fallbackPhotoPx up, possibly nothing.
func (s *Service) pickPhotos(ctx context.Context, p page) []string {
	if s.size == nil || len(p.images) == 0 {
		return p.images
	}
	ctx, cancel := context.WithTimeout(ctx, photoTimeout)
	defer cancel()

	found := make([]photo, len(p.images))
	var wg sync.WaitGroup
	for i, u := range p.images {
		wg.Go(func() { found[i] = s.largest(ctx, u, p.sets) })
	}
	wg.Wait()

	var photos []photo
	var rest []string
	var biggest photo
	for _, f := range found {
		switch {
		case f.px >= minPhotoPx:
			if !slices.ContainsFunc(photos, f.same) {
				photos = append(photos, f)
			}
		case f.px == 0:
			rest = append(rest, f.url)
		case f.px > biggest.px:
			biggest = f
		}
	}
	if len(photos) > 0 {
		out := make([]string, len(photos))
		for i, f := range photos {
			out[i] = f.url
		}
		return out
	}
	if biggest.px >= fallbackPhotoPx {
		rest = append(rest, biggest.url)
	}
	return rest
}

// largest measures the image at u and, when it is a thumbnail, its srcset renditions until one is a photo.
func (s *Service) largest(ctx context.Context, u string, sets imageSets) photo {
	px, width := s.measure(ctx, u)
	set := sets.find(u, width)
	best := photo{url: u, px: px, set: set, key: imageKey(u, width)}
	if set == nil {
		return best
	}
	for _, alt := range set.preferred() {
		if best.px >= minPhotoPx {
			break
		}
		if px, _ := s.measure(ctx, alt); px > best.px {
			best.url, best.px = alt, px
		}
	}
	return best
}

// measure is the image's longer side and its width, zeros when it does not load.
func (s *Service) measure(ctx context.Context, u string) (px, width int) {
	w, h, err := s.size(ctx, u)
	if err != nil {
		// A cancelled import is no finding about the image.
		if !errors.Is(ctx.Err(), context.Canceled) {
			s.log.WarnContext(ctx, "import photo not measured", "url", u, logging.Err(err))
		}
		return 0, 0
	}
	return max(w, h), w
}
