package importer

import "strings"

// The stages of one import, in order.
const (
	// StageFetch is the page being fetched.
	StageFetch = "fetch"
	// StageRead is the model reading the page; it has written nothing yet.
	StageRead = "read"
	// StageWrite is the model writing the draft.
	StageWrite = "write"
)

// Progress is where a running import stands.
type Progress struct {
	Stage string `json:"stage"`
	// Title is the recipe's name as the page has it, when the page says (from StageRead on).
	Title string `json:"title,omitempty"`
	// Ingredients and Steps count what the model has written so far (StageWrite).
	Ingredients int `json:"ingredients,omitempty"`
	Steps       int `json:"steps,omitempty"`
}

// writeProgress turns the model's answer, piece by piece, into StageWrite reports: one when it starts writing, then
// one per new ingredient or step. The unfinished JSON is not parsed, its keys are counted: "name" stands only in an
// ingredient and "timer_min" only in a step, and a quote inside a value is escaped, so no text can pass for a key.
func writeProgress(title string, progress func(Progress)) func(string) {
	var answer strings.Builder
	var last Progress
	return func(delta string) {
		answer.WriteString(delta)
		now := Progress{
			Stage: StageWrite, Title: title,
			Ingredients: strings.Count(answer.String(), `"name"`),
			Steps:       strings.Count(answer.String(), `"timer_min"`),
		}
		if now != last {
			last = now
			progress(now)
		}
	}
}
