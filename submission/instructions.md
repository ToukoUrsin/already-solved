Live, nothing to install: https://hk-contextcon-remember-ev.fly.dev

Paste a yugabyte-db issue (title and description), or enter an issue number filed since 2025-04-01, and press "Check this report". Or click one of the recorded real issues under "Or replay a real issue". On a verdict you can play the maintainer: Confirm, "Not the same problem" or "Save link" write to Meko memory, and Undo removes it.

Run it yourself (Node 22):
- npm ci
- cp .env.example .env, fill in MEKO_API_KEY, MEKO_DATAPACK, AMP_PG_HOST/PORT/USER/PASSWORD, LLM_BASE_URL, LLM_API_KEY, then export them
- node scripts/migrate.mjs (AMP Postgres tables)
- node server.mjs (http://localhost:8080)

Reproduce the numbers: README section "Reproduce the numbers" (scripts/replay.mjs, scripts/repeat_test.mjs, scripts/numbers.mjs > public/numbers.json).
