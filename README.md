# Already Solved

Paste a new yugabyte-db GitHub issue; agents with team memory in Meko tell you if the team already fixed it, already knows about it, or has never seen it.

**Live:** https://hk-contextcon-remember-ev.fly.dev  
**Video:** https://youtu.be/HHgS1AI2wj8

## The number

On a held-out replay of 65 maintainer-confirmed repeat reports (each searched only against issues filed before it), **Meko memory ranked the right earlier issue first for 51%** of them, keyword search (BM25) for 28%, and GitHub's own issue search on the title for 23%.

| Held-out test split (65 repeats, 64 new issues) | Already Solved (Meko) | BM25 + same agent | GitHub search + same agent |
|---|---|---|---|
| Right issue ranked first | 51% | 28% | 23% |
| Right issue in top 5 | 71% | 60% | 29% |
| Repeats linked to the right issue (agent, threshold 0.9) | 45% (95% CI 33%–57%) | 40% | 26% |
| Repeats linked to a wrong issue | 8% | 8% | 9% |
| New issues linked to something | 17% | 11% | 2% |

First time vs repeat: maintainers took a median of 24.6 hours to mark these test repeats as duplicates (n=63, from the GitHub timeline); the desk answers in a median of 7.1 s in 5 agent steps.

Plainly: Meko's retrieval is much better at putting the original on top. The end-to-end decision with the same agent is only slightly better than BM25 (the confidence intervals overlap) and links more new issues to something; some of those may be real repeats nobody marked (see Limits).

All numbers come from [`public/numbers.json`](public/numbers.json) (measured 2026-12-04 on commit `31cb8b3`).

### Reproduce

```sh
npm install
# 1. snapshot of all yugabyte-db issues + duplicate pairs (GitHub GraphQL, needs a GitHub token)
python3 tools/fetch_issues.py yugabyte/yugabyte-db data/yb-issues.jsonl && python3 scripts/pairs.py data/yb-issues.jsonl data/pairs.json
node scripts/build_eval.mjs data/yb-issues.jsonl data/pairs.json 2025-04-01 data/eval.json   # + data/eval.corpus.json
# 2. Meko memory + AMP ledger (MEKO_API_KEY, AMP_PG_* set)
node scripts/ingest.mjs data/yb-issues.jsonl data/eval.corpus.json data/memory_ids.jsonl
# 3. replay the three systems (LLM_API_KEY for the agent)
for s in meko bm25 github; do ISSUES=data/yb-issues.jsonl node scripts/replay.mjs data/eval.json data/eval.corpus.json $s all results/final-$s-all.jsonl; done
node scripts/learn.mjs data/yb-issues.jsonl <log:report:original,...> > results/learning.json   # Self-learning loop
ISSUES=data/yb-issues.jsonl node scripts/numbers.mjs data/eval.json results 0.9 > public/numbers.json
```

The recall agent prompt and the 0.9 threshold were frozen on a separate dev split before the test split ran.

## Architecture

```
browser ──> server.mjs (Fly.io)
             ├─ Intake agent ── Meko conversation_create
             ├─ Meko context_search (memory: 8,957 issues, KB: YugabyteDB troubleshooting docs, confirmed links)
             ├─ drop anything filed after the report (no peeking at the future)
             ├─ Status ledger ── Meko AMP Postgres (30,674 issues: closed when, by which PR)
             ├─ Recall agent ── LLM reads top 5, proposes a link + confidence
             ├─ verdict: fixed (green) / known open (amber) / new (red)
             ├─ Meko conversation_add_message + track_token_usage (reasoning, plan, tokens per ticket)
             └─ maintainer clicks Confirm ── Curator agent ── Meko memory_add (confirmed link, found first next time)
Self-learning: selflearning_status → shortfalls → Curator memory_add → selflearning_verify
```

Meko is in the real path of every live check: memory and docs search, the conversation log, token tracking, the AMP Postgres status ledger, and the learning loop. Code: `lib/triage.mjs` (the desk), `lib/meko.mjs` (MCP client), `lib/verify.mjs` (recall agent), `scripts/` (data, eval, replay, numbers).

**Learning loop, measured:** Meko's Self-learning log flagged 11 weak searches that were maintainer-confirmed repeats. After the Curator stored each confirmed link, Meko's replay moved 6 of 11 to the high band (avg best score 0.716 → 0.761). This shows memory sticking for the same report, not generalisation.

## Real, synthetic, simulated

- **Real:** every issue, title, date, status, fix PR and the 461 "Duplicate of #N" links come from the public GitHub tracker of [yugabyte/yugabyte-db](https://github.com/yugabyte/yugabyte-db) (snapshot 2026-12-03). Docs in the knowledge base: [YugabyteDB docs](https://github.com/yugabyte/yugabyte-db/tree/master/docs), Apache-2.0.
- **Simulated:** nobody at Yugabyte uses this desk. "Confirm link as maintainer" is the visitor playing the maintainer; confirmed links do go into the live Meko memory.
- **Synthetic:** none. Recorded examples on the page are real past issues replayed through the live pipeline as of the day they were filed.

## Limits

- Ground truth is incomplete: maintainers don't mark every repeat, so some "new issues linked to something" may be real repeats.
- Issue text is as it reads today; authors can edit after filing.
- 12 repeats whose original predates the 2025-04-01 corpus are left out.
- Most repeats point at issues still open, so most verdicts are "known" rather than "already fixed".
- The Meko firewall rejects some SQL-looking text; those reports are retried with SQL punctuation removed (`lib/defang.mjs`).
- Live checks run on the Meko free tier and are capped; the recorded examples always work.

Built by Touko Ursin with AI agents (Claude). MIT license.
