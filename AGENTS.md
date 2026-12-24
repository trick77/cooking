# Cooking

Personal cooking web app: Go backend, React UI embedded in the binary.

## Rules

- Commit subjects + PR titles: Go style `area: what` (`server: …`, `ui: …`, `repo: …`), gated by ship; release notes list them by area.
- Fresh clone: `make hooks` before the first push (no Makefile: `go run github.com/trick77/ship@master hooks`; check, conform and init install it too); without the pre-push hook a push skips the gate.
- Env vars: `BACKEND_*`, never the project name.
- Schema: read `docs/schema.md` first (generated, header has the command).
- SQLite FTS5 is a loadable extension in ncruces since v0.38: `sqlite3.AutoExtension(fts5.Register)` in `store`, without it "no such module: fts5".
- The chat model has reasoning always on and its completion cap counts reasoning: `MaxAnswerTokens`, never `MaxTokens`.
- `BACKEND_AUTH_MODE=dev` boots on loopback only.
- No e2e suite in the repo on purpose; Playwright runs live in `.scratch/`.
- Image fetches go through `webfetch.GuardedControl`, cannot reach loopback; tests inject a client.
- No README on purpose.
- UI name is "Cooking" (capital C) wherever it is visible; repo, module and image stay lowercase.
