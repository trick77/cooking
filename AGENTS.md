# Cooking

Personal cooking web app: Go backend, React UI embedded in the binary.

## Rules

- Commit subjects + PR titles: Go style `area: what` (`server: …`, `ui: …`, `repo: …`), gated by ship; release notes list them by area.
- Fresh clone: `make hooks` before the first push (no Makefile: `go run github.com/trick77/ship@master hooks`; check, conform and init install it too); without the pre-push hook a push skips the gate.
- Env vars: `BACKEND_*`, never the project name.
- No README on purpose.
- UI name is "Cooking" (capital C) wherever it is visible; repo, module and image stay lowercase.
