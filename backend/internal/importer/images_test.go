package importer

import (
	"context"
	"errors"
	"net/url"
	"slices"
	"testing"
)

// thumbPage is a page as migusto builds it: 300 px renditions of three crops in the recipe data, a 600 px og:image,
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
	for _, tc := range []struct {
		name   string
		images []string
		larger map[string]string
		widths map[string]int
		want   []string
	}{
		{"photos stay in order", []string{"a", "b"}, nil, map[string]int{"a": 1200, "b": 2000}, []string{"a", "b"}},
		{"a thumbnail beside a photo goes", []string{"a", "b"}, nil, map[string]int{"a": 300, "b": 1200}, []string{"b"}},
		{"only thumbnails: the biggest", []string{"a", "b"}, nil, map[string]int{"a": 300, "b": 600}, []string{"b"}},
		{"two thumbnails of one photo", []string{"a", "b"}, map[string]string{"a": "L", "b": "L"},
			map[string]int{"a": 300, "b": 400, "L": 1600}, []string{"L"}},
		{"a photo is not swapped", []string{"a"}, map[string]string{"a": "L"}, map[string]int{"a": 1200, "L": 1600}, []string{"a"}},
		{"a variant that does not load", []string{"a"}, map[string]string{"a": "L"}, map[string]int{"a": 300}, []string{"a"}},
		{"nothing loads", []string{"a", "b"}, nil, nil, []string{"a", "b"}},
	} {
		s := &Service{size: sizes(tc.widths)}
		if got := s.pickPhotos(context.Background(), page{images: tc.images, larger: tc.larger}); !slices.Equal(got, tc.want) {
			t.Errorf("%s: %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestLargerImages(t *testing.T) {
	base, err := url.Parse("https://example.com/recipe")
	if err != nil {
		t.Fatal(err)
	}
	got := largerImages(base, []byte(`
<img srcset="/c/w_300,h_200/cake.jpg 300w, /c/w_900,h_600/cake.jpg 900w">
<source type="image/avif" srcset="/pie.avif 2000w">
<img srcset="/1/photo.jpg 800w"><img srcset="/2/photo.jpg 800w">
<img srcset="/x.jpg 2x">`))
	for key, want := range map[string]string{
		// The widest when none reaches the wanted size; a comma inside an address is no separator.
		"https://example.com/c/w_300,h_200/cake.jpg": "https://example.com/c/w_900,h_600/cake.jpg",
		"example.com/cake":                           "https://example.com/c/w_900,h_600/cake.jpg",
		// One name, two images: no guess.
		"example.com/photo":               "",
		"https://example.com/1/photo.jpg": "https://example.com/1/photo.jpg",
		"example.com/pie":                 "",
		"example.com/x":                   "",
	} {
		if got[key] != want {
			t.Errorf("larger[%s] = %q, want %q", key, got[key], want)
		}
	}
}
