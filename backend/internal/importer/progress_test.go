package importer

import (
	"context"
	"slices"
	"testing"
)

func TestImport_progress(t *testing.T) {
	f := newFixture(t, jsonLDPage)
	f.llmSrv.SetReply(germanDraft)

	var got []Progress
	if _, err := f.svc.Import(context.Background(), f.pageSrv.URL+"/cake", func(p Progress) { got = append(got, p) }); err != nil {
		t.Fatalf("Import: %v", err)
	}
	// The fake model answers in one piece, so the counts arrive at once.
	want := []Progress{
		{Stage: StageFetch},
		{Stage: StageRead, Title: "Chocolate Cake"},
		{Stage: StageWrite, Title: "Chocolate Cake", Ingredients: 2, Steps: 1},
	}
	if !slices.Equal(got, want) {
		t.Errorf("progress = %+v, want %+v", got, want)
	}
}

func TestWriteProgress(t *testing.T) {
	var got []Progress
	report := writeProgress("Kuchen", func(p Progress) { got = append(got, p) })
	// A key cut in two counts once whole, a piece that adds nothing is not reported, and a quoted word in a value is
	// no key.
	for _, delta := range []string{`{"title":`, `"Der \"name\" Kuchen",`, `"ingredients":[{"na`, `me":"Mehl"}],`, `"steps":[{"timer_min":5}]}`} {
		report(delta)
	}
	want := []Progress{
		{Stage: StageWrite, Title: "Kuchen"},
		{Stage: StageWrite, Title: "Kuchen", Ingredients: 1},
		{Stage: StageWrite, Title: "Kuchen", Ingredients: 1, Steps: 1},
	}
	if !slices.Equal(got, want) {
		t.Errorf("progress = %+v, want %+v", got, want)
	}
}
