package httpapi

import (
	"html"
	"net/http"
	"strings"
	"testing"
)

func TestOG(t *testing.T) {
	f := newFixture(t, theNow)
	title := `Tomatensuppe "<>&`
	rec := f.newRecipe(recipeInput(title))
	path := "/rezepte/" + itoa(rec.ID)

	// No photo: the shell carries the escaped og: tags and its new title, but no og:image.
	body := f.do(http.MethodGet, path, "", false, nil).Body.String()
	esc := html.EscapeString(title)
	for _, want := range []string{
		`og:title" content="` + esc + `"`,
		`og:type" content="article"`,
		`og:site_name" content="Cooking"`,
		`og:url" content="http://example.com` + path + `"`,
		`<title>` + esc + ` – Cooking</title>`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("shell =\n%s\nwant it to contain %s", body, want)
		}
	}
	if strings.Contains(body, "og:image") {
		t.Error("a recipe without photo must have no og:image")
	}

	// With a photo: og:image is the absolute photo URL.
	photoID, err := f.recipes.AddPhoto(t.Context(), rec.ID)
	if err != nil {
		t.Fatalf("AddPhoto: %v", err)
	}
	body = f.do(http.MethodGet, path, "", false, nil).Body.String()
	if want := `og:image" content="http://example.com/api/v1/photos/` + itoa(photoID) + `/large"`; !strings.Contains(body, want) {
		t.Errorf("shell =\n%s\nwant it to contain %s", body, want)
	}

	// An unknown id and the subpages get the plain shell.
	for _, plain := range []string{"/rezepte/9999", path + "/kochen"} {
		got := f.do(http.MethodGet, plain, "", false, nil).Body.String()
		if strings.Contains(got, "og:title") || !strings.Contains(got, "<title>Cooking</title>") {
			t.Errorf("%s =\n%s\nwant the plain shell", plain, got)
		}
	}
}
