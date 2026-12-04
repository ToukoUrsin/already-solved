# Already Solved

Paste a new yugabyte-db GitHub issue; a desk built on Meko memory tells you if the team already fixed it, already knows it, or has never seen it, and a maintainer's decision becomes memory the next report reuses.

**Live:** https://hk-contextcon-remember-ev.fly.dev  
**Video (101 s):** https://hk-contextcon-remember-ev.fly.dev/video

## The numbers

**Never solve it twice.** On 34 real repeat reports, the desk checked a reworded copy of each report before and after the curator stored the maintainer's real decision in Meko. First time: 15 of 34 linked to the right issue and 16 sent to a maintainer. Repeat: **28 of 34 linked, 3 sent to a maintainer**, with 1 candidate read instead of 5 and 716 LLM tokens instead of 1407 (medians). Wrong links stayed at 3. Time per check did not drop (7.9 s vs 8.9 s median): the saving is the escalations and the tokens. For scale: on the tracker, a median of 34.8 hours passed between a report being filed and someone marking it a duplicate (n=54; elapsed time, not effort).

**Retrieval, replayed without looking ahead.** On a held-out split of 56 reports that a human maintainer closed as duplicates, plus 64 issues nobody marked, each searched only against issues filed before it:

| Test split (56 repeats, 64 new issues) | Meko memory | BM25 + same agent | GitHub search + same agent |
|---|---|---|---|
| Right issue ranked first | 55% | 32% | 25% |
| Right issue in top 5 | 73% | 63% | 32% |
| Repeats linked to the right issue (threshold 0.9) | 50% (95% CI 37%–63%) | 45% | 29% |
| Repeats linked to a wrong issue | 5% | 7% | 7% |
| New issues linked to something | 17% | 11% | 2% |

On the 34 human-written repeats alone, Meko ranked the original first for 18 vs BM25 12.

**Against Yugabyte's own duplicate bot.** The tracker already has a bot (`yb-agentk-dev`) that comments with possible duplicates. On the test split it commented on 19 of the 56 human-decided repeats and named the right original somewhere in its comment 7 times (as its first suggestion 2 times). On the same 19, Meko ranked the original first 11 times and the desk linked it 11 times (`scripts/bot_compare.py`). Small sample, and the bot sees threads later than the desk does.

Plainly: Meko's retrieval is clearly better at putting the original on top. The end-to-end decision of a first-time check is only slightly better than BM25 (the intervals overlap) and links more new issues to something. Where Meko clearly pays off is the second time: a stored maintainer decision.

Every number comes from [`public/numbers.json`](public/numbers.json), which records the commit and time it was measured on.

### Ground truth

A repeat counts only if a human maintainer decided it: a human closed the report and wrote "duplicate of #N" as a statement, or closed it as a duplicate. Bot suggestions (`yb-agentk-dev`, `yugabyte-ci`), questions ("Is this a duplicate of #N?"), hedges ("likely", "I think") and negations are dropped (`scripts/strict_truth.py`). That removed 12 looser pairs from an earlier version of this test.

## Run it

```sh
npm ci
cp .env.example .env   # fill in, then export the variables
node scripts/migrate.mjs                      # AMP Postgres tables
node server.mjs                               # http://localhost:8080
```

| Variable | What |
|---|---|
| `MEKO_API_KEY` | Meko MCP key (https://mcp.mekodata.ai/mcp) |
| `MEKO_DATAPACK` | datapack id holding the memories and docs |
| `AMP_PG_HOST`, `AMP_PG_PORT`, `AMP_PG_USER`, `AMP_PG_PASSWORD` | the datapack's AMP Postgres endpoint (status ledger, tickets, reviews) |
| `LLM_BASE_URL`, `LLM_API_KEY` | any OpenAI-compatible chat endpoint for the recall agent |
| `LINK_THRESHOLD` | link confidence, default 0.9 |
| `LIVE_SEARCH_CAP` | stop live checks after this many Meko searches (free tier) |
| `PORT` | default 8080 |

Deploy: `fly deploy` (Dockerfile, `fly.toml`).

### Reproduce the numbers

```sh
# 1. snapshot of all yugabyte-db issues (GitHub GraphQL, needs a GitHub token)
python3 tools/fetch_issues.py yugabyte/yugabyte-db data/yb-issues.jsonl
python3 scripts/pairs.py data/yb-issues.jsonl data/pairs.json
node scripts/build_eval.mjs data/yb-issues.jsonl data/pairs.json 2025-04-01 data/eval.json        # + data/eval.corpus.json
python3 scripts/strict_truth.py data/yb-issues.jsonl data/eval.json data/eval.strict.json data/pairs.strict.json
# 2. Meko memory, docs and the AMP ledger
node scripts/ingest.mjs data/yb-issues.jsonl data/eval.corpus.json data/memory_ids.jsonl
node scripts/kb_upload.mjs data/docs/*.md
node scripts/ledger_dups.mjs data/dupat.json
# 3. replay the three systems (searches are cached per query, so re-scoring needs no new searches)
for s in meko bm25 github; do ISSUES=data/yb-issues.jsonl node scripts/replay.mjs data/eval.json data/eval.corpus.json $s all results/final-$s-all.jsonl; done
# 4. first time vs repeat
node scripts/repeat_test.mjs data/yb-issues.jsonl data/eval.strict.json data/dupat.json results/repeat_test.jsonl
# 5. numbers
ISSUES=data/yb-issues.jsonl node scripts/numbers.mjs data/eval.strict.json results 0.9 > public/numbers.json
```

The recall agent prompt and the 0.9 threshold were frozen on the dev split before the test split ran. The repeat check (`verifyRepeat` in `lib/verify.mjs`) was added after a first run of the repeat test showed the full-read agent second-guessing stored maintainer decisions; that first run covered 11 of the 34 cases, so treat the repeat result as partly tuned.

## Architecture

```
browser ──> server.mjs (Fly.io)
             ├─ Intake ── Meko conversation_create (one per report)
             ├─ Meko context_search: 8,957 issues in memory, YugabyteDB docs in the knowledge base,
             │                       maintainer decisions (confirmed and rejected links)
             ├─ drop anything filed, or decided, after the report (no peeking)
             ├─ Status ledger ── Meko AMP Postgres (30,674 issues: closed when, by which PR or commit,
             │                   closed as a duplicate of what) → follow the duplicate chain to the issue still tracked
             ├─ Recall agent (the only LLM step)
             │    stored maintainer decision on top? → check the report against that decision only
             │    otherwise                         → read the top 5, link at 0.9 confidence
             ├─ verdict: already fixed / regression (fixed, back on a newer build) / known open / closed unfixed / new / not YugabyteDB
             ├─ Meko conversation_add_message + track_token_usage (reasoning, plan, tokens per report)
             └─ Maintainer: confirm · not the same · enter the right original · undo
                  └─ Curator ── Meko memory_add / memory_delete_by_id, dated; every review logged in AMP Postgres
                       a rejection is a hard stop for that report and blocks auto-linking that issue for similar
                       reports (they go to a maintainer, with the rejection shown), until it is undone
```

Code: `lib/triage.mjs` (the desk and the curator), `lib/verify.mjs` (recall agent), `lib/meko.mjs` (MCP client), `scripts/` (data, replay, repeat test, numbers, deck).

**Meko Self-learning:** the page reads `selflearning_status` live (context quality of the datapack's recent searches and Meko's to-do list). Maintainer decisions stay curator memories rather than `memory_promote`d learnings on purpose: Meko cannot yet delete or edit a promoted memory over MCP, and every decision here must be undoable.

**Self-learning check:** Meko's Self-learning log flagged 11 weak searches that were maintainer-confirmed repeats; after the curator stored each decision, `selflearning_verify` moved 6 of 11 to the high band. That only shows memory sticking for the same report; the repeat test above is the stronger evidence.

## Real, synthetic, simulated

- **Real:** every issue, title, date, status, fix and duplicate decision comes from the public GitHub tracker of [yugabyte/yugabyte-db](https://github.com/yugabyte/yugabyte-db) (snapshot 2026-12-03). Docs in the knowledge base: [YugabyteDB docs](https://github.com/yugabyte/yugabyte-db/tree/master/docs), Apache-2.0. Maintainer decisions in the repeat test are the real ones from each GitHub thread.
- **Synthetic:** the reworded reports in the repeat test (an LLM paraphrase of each real report; the real report is hidden from the search).
- **Simulated:** nobody at Yugabyte uses this desk. On the live site you play the maintainer; your reviews do go into the live Meko memory, are logged, and can be undone.

## Limits

- Ground truth is incomplete: maintainers don't mark every repeat, so some "new issues linked to something" may be real repeats.
- Issue text is as it reads today; authors can edit after filing.
- Repeats whose original predates the 2025-04-01 corpus are left out; checking an issue filed before then says so instead of guessing.
- Most repeats point at issues still open, so most verdicts are "known" rather than "already fixed": in the test split no human-decided repeat pointed at an issue fixed before it was filed. One recorded example (#36459) is a miss the desk escalated.
- The regression flag is a rule (the report names master, a CI or sanitizer lane, or says it happens again), not a model.
- The Meko firewall rejects some SQL-looking text; those calls are retried with SQL punctuation softened (`lib/defang.mjs`).
- Live checks run on the Meko free tier and are capped; the recorded examples always work.
- Reviews on the demo are anonymous. A real desk would put them behind the team's GitHub login.

Built by Touko Ursin with AI agents (Claude). MIT license.
