package importer

import (
	"net/url"
	"strings"
	"testing"
)

func TestExtractImages(t *testing.T) {
	base, err := url.Parse("https://example.com/rezept/kuchen")
	if err != nil {
		t.Fatal(err)
	}
	got := resolveImages(base, []string{
		"https://cdn.example.com/a.jpg",
		"/img/b.jpg",                        // relative to the page
		"img/c.jpg",                         // relative to the page's directory
		"https://cdn.example.com/a.jpg",     // twice
		"data:image/png;base64,AAA",         // no image URL
		"javascript:void(0)",                // ditto
		"  https://cdn.example.com/d.jpg  ", // padded
	})
	want := []string{
		"https://cdn.example.com/a.jpg",
		"https://example.com/img/b.jpg",
		"https://example.com/rezept/img/c.jpg",
		"https://cdn.example.com/d.jpg",
	}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("resolveImages = %v, want %v", got, want)
	}

	// The cap is maxImages, in page order.
	var many []string
	for i := range 12 {
		many = append(many, "https://cdn.example.com/"+string(rune('a'+i))+".jpg")
	}
	if got := resolveImages(base, many); len(got) != maxImages {
		t.Errorf("resolveImages(12) = %d images, want %d", len(got), maxImages)
	}
}

func TestReadableText(t *testing.T) {
	doc := []byte(`<html><head><script>var secret = 1;</script><style>.a{}</style></head>
		<body><nav>Menu</nav><header>Top</header><h1>Rahmschnitzel</h1>
		<p>Schnitzel & Rahm, 2 Stück.</p><noscript>no js</noscript><footer>Ende</footer></body></html>`)
	got := readableText(doc)
	for _, want := range []string{"Rahmschnitzel", "Schnitzel & Rahm"} {
		if !strings.Contains(got, want) {
			t.Errorf("readableText = %q, want it to contain %q", got, want)
		}
	}
	for _, unwanted := range []string{"secret", ".a{}", "Menu", "Top", "no js", "Ende", "<h1>"} {
		if strings.Contains(got, unwanted) {
			t.Errorf("readableText = %q, want no %q", got, unwanted)
		}
	}

	// Long pages are cut at maxPromptChars.
	long := readableText([]byte(strings.Repeat("wort ", 10_000)))
	if len([]rune(long)) != maxPromptChars {
		t.Errorf("readableText length = %d, want %d", len([]rune(long)), maxPromptChars)
	}
}

func TestOGImages(t *testing.T) {
	amp := "&" + "amp;" // spelled out: the entity must survive the source, the test asserts it is decoded
	doc := []byte(`
		<meta property="og:image" content="https://a.example/1.jpg?a=1` + amp + `b=2">
		<meta content="https://a.example/2.jpg" property='og:image'>
		<meta name="og:image" content="/3.jpg">
		<meta property="og:title" content="Suppe">`)
	got := ogImages(doc)
	if len(got) != 3 || got[0] != "https://a.example/1.jpg?a=1&b=2" || got[1] != "https://a.example/2.jpg" || got[2] != "/3.jpg" {
		t.Errorf("ogImages = %v, want the three images (entities decoded)", got)
	}
}

func TestFindRecipeForms(t *testing.T) {
	for _, tc := range []struct {
		name string
		doc  any
		want string
	}{
		{"object", map[string]any{"@type": "Recipe", "name": "A"}, "A"},
		{"type array", map[string]any{"@type": []any{"NutritionInformation", "Recipe"}, "name": "B"}, "B"},
		{"graph", map[string]any{"@graph": []any{map[string]any{"@type": "WebPage"}, map[string]any{"@type": "recipe", "name": "C"}}}, "C"},
		{"main entity", map[string]any{"@type": "WebPage", "mainEntity": map[string]any{"@type": "Recipe", "name": "D"}}, "D"},
		{"array", []any{map[string]any{"@type": "WebSite"}, map[string]any{"@type": "Recipe", "name": "E"}}, "E"},
		{"none", map[string]any{"@type": "WebPage"}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := findRecipe(tc.doc)
			if tc.want == "" {
				if m != nil {
					t.Errorf("findRecipe = %+v, want none", m)
				}
				return
			}
			if m == nil || m["name"] != tc.want {
				t.Errorf("findRecipe = %+v, want the %s recipe", m, tc.want)
			}
		})
	}
}
