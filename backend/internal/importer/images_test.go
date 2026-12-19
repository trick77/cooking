package importer

import (
	"context"
	"errors"
	"log/slog"
	"net/url"
	"slices"
	"testing"
)

// thumbPage is a page as migusto builds it: 300 px renditions of two crops in the recipe data, a 600 px og:image,
// and one crop's large renditions in a srcset only.
const thumbPage = `<html><head>
<script type="application/ld+json">{"@type":"Recipe","name":"Filet","image":[
 "https://img.example.com/w-300/aa/filet-16-9.jpg","https://img.example.com/w-300/bb/filet-4-3.jpg"]}</script>
<meta property="og:image" content="https://img.example.com/w-600/aa/filet-16-9.jpg">
</head><body>
<img srcSet="https://img.example.com/w-640/bb/filet-4-3.webp 640w, https://img.example.com/w-1920/bb/filet-4-3.webp 1920w, https://img.example.com/w-3840/bb/filet-4-3.webp 3840w">
</body></html>`

// sizes is a PhotoSizer over a fixed table of widths; an address it does not know fails.
func sizes(widths map[string]int) PhotoSizer {
	return func(_ context.Context, u string) (int, int, error) {
		if w, ok := widths[u]; ok {
			return w, w / 2, nil
		}
		return 0, 0, errors.New("no such image")
	}
}

func TestImport_takesLargePhotos(t *testing.T) {
	f := newFixture(t, thumbPage)
	f.llmSrv.SetReply(germanDraft)
	f.svc.size = sizes(map[string]int{
		"https://img.example.com/w-300/aa/filet-16-9.jpg":  300,
		"https://img.example.com/w-300/bb/filet-4-3.jpg":   300,
		"https://img.example.com/w-600/aa/filet-16-9.jpg":  600,
		"https://img.example.com/w-1920/bb/filet-4-3.webp": 1920,
	})
	res, err := f.importPage(t, "/filet")
	if err != nil {
		t.Fatalf("Import: %v", err)
	}
	if want := []string{"https://img.example.com/w-1920/bb/filet-4-3.webp"}; !slices.Equal(res.Draft.ImageURLs, want) {
		t.Errorf("image_urls = %v, want only the large photo %v", res.Draft.ImageURLs, want)
	}
}

func TestPickPhotos(t *testing.T) {
	const host = "https://x.example"
	for _, tc := range []struct {
		name   string
		images []string
		html   string
		widths map[string]int
		want   []string
	}{
		{"photos stay in order", []string{"/a.jpg", "/b.jpg"}, "",
			map[string]int{"/a.jpg": 1200, "/b.jpg": 2000}, []string{"/a.jpg", "/b.jpg"}},
		{"a thumbnail beside a photo goes", []string{"/a.jpg", "/b.jpg"}, "",
			map[string]int{"/a.jpg": 800, "/b.jpg": 1200}, []string{"/b.jpg"}},
		{"nothing large: the biggest", []string{"/a.jpg", "/b.jpg"}, "",
			map[string]int{"/a.jpg": 300, "/b.jpg": 700}, []string{"/b.jpg"}},
		{"only tiny ones: none", []string{"/a.jpg"}, "", map[string]int{"/a.jpg": 300}, nil},
		{"nothing loads: the save tries again", []string{"/a.jpg", "/b.jpg"}, "", nil, []string{"/a.jpg", "/b.jpg"}},
		{"an unmeasured photo outlives a thumbnail", []string{"/slow.jpg", "/b.jpg"}, "",
			map[string]int{"/b.jpg": 300}, []string{"/slow.jpg"}},
		{"a picture's formats are one image", []string{"/w-300/cake.jpg"},
			`<picture><source type="image/webp" srcset="/w-640/cake.webp 640w, /w-1920/cake.webp 1920w">
			 <img srcset="/w-640/cake.jpg 640w, /w-1920/cake.jpg 1920w"></picture>`,
			map[string]int{"/w-300/cake.jpg": 300, "/w-1920/cake.webp": 1920, "/w-1920/cake.jpg": 1920},
			[]string{"/w-1920/cake.webp"}},
		{"hero and teaser with different widths", []string{"/cake-300x200.jpg"},
			`<img srcset="/cake-640x427.jpg 640w"><img srcset="/cake-640x427.jpg 640w, /cake-1800x1200.jpg 1800w">`,
			map[string]int{"/cake-300x200.jpg": 300, "/cake-1800x1200.jpg": 1800}, []string{"/cake-1800x1200.jpg"}},
		{"another recipe's image of the same name", []string{"/recipes/123/main.jpg"},
			`<img srcset="/recipes/456/main.jpg 1600w">`,
			map[string]int{"/recipes/123/main.jpg": 800, "/recipes/456/main.jpg": 1600}, []string{"/recipes/123/main.jpg"}},
		{"another query is another image", []string{"/i.php?id=1&w=700"}, `<img srcset="/i.php?id=2&amp;w=1600 1600w">`,
			map[string]int{"/i.php?id=1&w=700": 700, "/i.php?id=2&w=1600": 1600}, []string{"/i.php?id=1&w=700"}},
		{"the size in the query", []string{"/i.php?id=1&w=300"}, `<img srcset="/i.php?id=1&amp;w=1600 1600w">`,
			map[string]int{"/i.php?id=1&w=300": 300, "/i.php?id=1&w=1600": 1600}, []string{"/i.php?id=1&w=1600"}},
		{"one image once", []string{"/w-1200/cake.jpg", "/w-600/cake.jpg"}, `<img srcset="/w-1920/cake.webp 1920w">`,
			map[string]int{"/w-1200/cake.jpg": 1200, "/w-600/cake.jpg": 600, "/w-1920/cake.webp": 1920},
			[]string{"/w-1200/cake.jpg"}},
		{"one image once, without a srcset", []string{"/w-1200/cake.jpg", "/w-1600/cake.jpg"}, "",
			map[string]int{"/w-1200/cake.jpg": 1200, "/w-1600/cake.jpg": 1600}, []string{"/w-1200/cake.jpg"}},
		{"the next variant when one does not load", []string{"/cake-300.jpg"},
			`<img srcset="/cake-300.jpg 300w, /cake-1200.jpg 1200w, /cake-6000.jpg 6000w">`,
			map[string]int{"/cake-300.jpg": 300, "/cake-1200.jpg": 1200}, []string{"/cake-1200.jpg"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			base, err := url.Parse(host)
			if err != nil {
				t.Fatal(err)
			}
			abs := func(paths []string) []string {
				var out []string
				for _, p := range paths {
					out = append(out, host+p)
				}
				return out
			}
			widths := map[string]int{}
			for p, w := range tc.widths {
				widths[host+p] = w
			}
			s := &Service{size: sizes(widths), log: slog.New(slog.DiscardHandler)}
			got := s.pickPhotos(context.Background(), page{images: abs(tc.images), sets: srcsets(base, []byte(tc.html))})
			if want := abs(tc.want); !slices.Equal(got, want) {
				t.Errorf("photos = %v, want %v", got, want)
			}
		})
	}
}

func TestSrcsets(t *testing.T) {
	base, err := url.Parse("https://example.com/recipe")
	if err != nil {
		t.Fatal(err)
	}
	sets := srcsets(base, []byte(`
<img srcset="/c/w_300,h_200/cake.jpg 300w, /c/w_900,h_600/cake.jpg 900w,/c/w_1700,h_900/cake.jpg 1700w">
<source type="image/avif" srcset="/pie.avif 2000w">
<img srcset="/x.jpg 2x">`))
	// The wanted size first, then downwards; a comma inside an address is no separator.
	want := []string{
		"https://example.com/c/w_1700,h_900/cake.jpg",
		"https://example.com/c/w_900,h_600/cake.jpg",
		"https://example.com/c/w_300,h_200/cake.jpg",
	}
	set := sets.find("https://example.com/c/w_150,h_100/cake.png", 150)
	if set == nil || !slices.Equal(set.preferred(), want) {
		t.Errorf("set = %+v, want %v", set, want)
	}
	for _, none := range []string{"https://example.com/pie.avif", "https://example.com/x.jpg"} {
		if got := sets.find(none, 0); got != nil {
			t.Errorf("find(%s) = %+v, want none", none, got)
		}
	}
}
