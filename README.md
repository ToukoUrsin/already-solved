# Already Solved

Paste a new yugabyte-db GitHub issue; a desk built on Meko memory says whether the team already fixed it, already knows it, or has never seen it, and names the original issue. Real maintainers' duplicate decisions become Meko Learnings the next report reuses.

**Live:** https://hk-contextcon-remember-ev.fly.dev  
**Video:** https://hk-contextcon-remember-ev.fly.dev/video

## The numbers

**As if it had been running live.** Every one of the 2,695 yugabyte-db issues filed 2026-10-01 to 2026-11-30, in filing order, each checked only against issues filed and maintainer decisions made before it. Same issues, same recall agent and second check, two kinds of search:

| 2026-10-01 to 2026-11-30, 2,695 issues | Meko memory | Keyword search (BM25) + same agent |
|---|---|---|
| Repeat calls made | 83 | 53 |
| …that a maintainer later closed as that duplicate | 15 | 10 |
| …that named the wrong original | 0 | 0 |
| …that no maintainer marked, judged the same problem by a blind labeler | 56 | 36 |
| Maintainer duplicates caught (of 47) | 15 (32%, 95% CI 20%–46%) | 10 (21%, 95% CI 12%–35%) |
| Median hours the call came before the maintainer's decision | 10.7 | 1 |

Paired on the same issues: Meko caught 5 maintainer duplicates keyword search missed (#35906, #35938, #36094, #36590, #36930) and keyword search caught 0 that Meko missed. For scale, maintainers took a median of 12.5 hours to mark these 47 duplicates.

Plainly: the desk is careful rather than complete. It caught about a third of the maintainer duplicates and named no wrong original, and 86% of its repeat calls (95% CI 76%–92%) are the same problem either by a maintainer's decision or by the blind labeler. Turning maintainer decisions into Learnings made no measurable difference in this window (Learnings on and off gave the same 15 catches).

**Never solve it twice, on this desk.** When a maintainer marks a report as a duplicate, the curator stores that decision in Meko as a Learning with the decided report's own words. When the same problem comes back in other words, Meko recalls the decision and the agent checks the report against that decision only (`verifyRepeat`); if it holds, nothing else is read and no second check runs; if not, the full path runs. We reused the 34 reworded repeat reports of the earlier repeat tests (a maintainer really closed each original report as a duplicate) and checked each three ways, same as-of time, one run each, method fixed before each run (`results/repeat-v3/METHOD.md`, rows in `runs.jsonl`, `base.jsonl`, `full.jsonl`):

| | Nothing about the case in memory | Decided report in Meko, no Learning (strongest fair baseline) | Plus the decision as a Learning (the live desk) |
|---|---|---|---|
| Linked to the right issue | 10 of 34 | 34 of 34 | 33 of 34 |
| Right original named (linked or "possibly") | 16 | 34 | 34 |
| Linked to a wrong issue | 0 | 0 | 0 |
| Issues the agent read (median) | 5 | 5 | 1 |
| LLM tokens, every step (median) | 2,622 | 2,868 | 714 |
| Second check run | 21 | 32 | 7 |
| Seconds (median) | 5.5 | 5.7 | 3.9 |

Plain memory was already right on all 34; the Learning did not add accuracy (one case, #38659, went from a link to "possibly" with the same issue). Its gain is cost: about a quarter of the tokens, one issue read, and the second check skipped when the decision holds. With the decided report hidden too, the Learning alone took the desk from 10 to 29 right links. The first live-condition run was cut at case 26 when the staging machine stopped (log kept in `full.attempt1.log`); the reported run is the complete rerun. Earlier versions of this test (`results/repeat-v2/`) used the full path for every report and found no cost gain.

**The live desk, on Meko Cloud, on the same 47.** The full replay used Meko OSS because Meko Cloud Free allows 1,000 searches in total. The desk on the site uses Meko Cloud, so it was run on the 47 maintainer duplicates as of each one's filing time (`scripts/cloud_test.mjs`, `results/cloud-test.jsonl`): 15 caught, 0 wrong originals, 9 more answered "possibly" with the right issue and 2 "possibly" with a wrong one, 21 missed; the right issue was in its top five 37 times. Keyword search caught 10 of the same 47. Only the Cloud desk caught #35307, #35582, #36590, #36613, #36839, #39237; only keyword search caught #35011. Median 1,770 LLM tokens per check.

**Tuned on a separate window.** The recall prompt and the second check were chosen on 2026-04-01 to 2026-09-30 (2,597 issues) and never on the test window. Share of repeat calls judged the same problem there: 39% with the first prompt, 57% with the tuned prompt, 85% with the second check (`results/backfill/dev/`).

**Blind labels.** Maintainers do not mark every repeat. Repeat calls they never marked were labeled by a separate model (claude-opus-5-5) that sees only the two issue texts, not which system made the call (`scripts/label_pairs.mjs`, `results/backfill/labels.jsonl`). On the 16 calls a maintainer did confirm, it said "same" 15 times. The labels are a model's opinion and are always shown apart from maintainer decisions.

**Pre-registered, not running yet: the prediction ledger.** [PREREG.md](PREREG.md) freezes the method (with SHA-256s) to call every yugabyte-db issue filed from 2026-12-07T18:00:00Z on, once, into `ledger/predictions.jsonl` on the `main` branch, before maintainers decide. Its runner (GitHub Actions on this repo) is not available yet, so the ledger holds no calls; issues filed before it runs are never backfilled. Calls are never edited.

Every number comes from [`public/numbers.json`](public/numbers.json) (`node scripts/numbers_v2.mjs`), which records the commit and time it was measured on. The first version's replay and repeat test are kept under "Earlier test" on the site (`results/replay-numbers.json`).

### Ground truth

A repeat counts only if a human maintainer decided it: a human closed the report and wrote "duplicate of #N" as a statement, or closed it as a duplicate. Bot suggestions (`yb-agentk-dev`, `yugabyte-ci`), questions ("Is this a duplicate of #N?"), hedges ("likely", "I think") and negations are dropped (`scripts/strict_truth.py`, `scripts/truth_all.py`).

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
# 1. snapshot of all yugabyte-db issues (GitHub GraphQL, needs a GitHub token) and the human duplicate decisions
python3 tools/fetch_issues.py yugabyte/yugabyte-db data/yb-issues.jsonl
python3 scripts/truth_all.py data/yb-issues.jsonl data/truth.json data/learnings.json
# 2. Meko OSS on a cloud machine: ingest the issues as memory and the decisions as Learnings, search every issue (scripts/oss/run.sh)
# 3. decide every issue as of its filing time, Meko and BM25 arms, with and without Learnings
node scripts/backfill_decide.mjs search.jsonl results/backfill/truth-window.json eval.corpus.json results/backfill/queries-window.json learnings.json results/backfill
# 4. blind labels for calls maintainers never marked, then the numbers
node scripts/label_pairs.mjs pairs.jsonl results/backfill/labels.jsonl
node scripts/numbers_v2.mjs > public/numbers.json
```

## Architecture

```
browser ──> server.mjs (Fly.io)
             ├─ Intake ── Meko conversation_create (one per report)
             ├─ Meko memory_search + knowledgebase_search: 8,957 issues in memory, YugabyteDB docs,
             │                       maintainer decisions as Learnings (context_search on Meko OSS for the test and the ledger)
             ├─ drop anything filed, or decided, after the report (no peeking)
             ├─ desk only (not in the replay): issues the report cites, and an earlier issue with the same title, are read as candidates too
             ├─ Status ledger ── Meko AMP Postgres (30,674 issues: closed when, by which PR or commit,
             │                   closed as a duplicate of what) → follow the duplicate chain to the issue still tracked
             ├─ Recall agent (the only LLM step)
             │    a decision Meko recalls (a maintainer's Learning, or your own confirmation)?
             │         → check the report against that decision only; if it holds: 1 issue read, no second check
             │    otherwise → read the top 5, propose one only if "same" at 0.9
             ├─ Second check (same LLM): read both full reports; the link stands only if it says "duplicate",
             │                           else "possibly #N" and the report goes to a maintainer
             ├─ verdict: already fixed / regression (fixed, back on a newer build) / known open / closed unfixed / possibly a repeat / new / not YugabyteDB
             │    (an issue maintainers already closed shows their decision first, the desk's as-of-filing answer beside it)
             ├─ Meko conversation_add_message + track_token_usage (reasoning, plan, tokens per report)
             ├─ Curator ── real maintainers' duplicate decisions on GitHub → Meko Learnings, dated
             └─ Visitor review: private proposals (logged, undoable), never promoted to Meko memory
```

Code: `lib/triage.mjs` (the desk and the curator), `lib/verify.mjs` (recall agent), `lib/confirm.mjs` (second check), `watch/` (prediction ledger), `lib/meko.mjs` (MCP client), `scripts/` (data, replay, repeat test, numbers, deck).

**Meko Self-learning:** the page reads `selflearning_status` live. Real maintainers' duplicate decisions are `memory_promote`d to collective memory as Learnings (all 382 on Meko OSS, 92 on the Cloud datapack, `scripts/learnings_cloud.mjs`). Visitor reviews are written to Meko memory as notes the recall agent reads on similar reports; they are never promoted, so they stay undoable (Meko cannot edit or delete a promoted memory over MCP). New maintainer decisions are picked up live: when the archivist sync sees an issue closed as a duplicate with a maintainer's "Duplicate of #N" comment, the curator writes and promotes it the same way (`lib/sync.mjs`).

**Gap agent:** Meko's Self-learning log listed 87 weak searches. The gap agent (`scripts/gap_agent.mjs`) added YugabyteDB docs pages for them (the knowledge base now holds 82 pages) and re-ran 50 with `selflearning_verify`: 31 improved, 15 unchanged, 4 worse; 37 could not be re-run (Meko Free datapack limit on saved test prompts).

## Real, synthetic, simulated

- **Real:** every issue, title, date, status, fix and duplicate decision comes from the public GitHub tracker of [yugabyte/yugabyte-db](https://github.com/yugabyte/yugabyte-db) (snapshot 2026-12-03). Docs in the knowledge base: [YugabyteDB docs](https://github.com/yugabyte/yugabyte-db/tree/master/docs), Apache-2.0. Maintainer decisions in the repeat test are the real ones from each GitHub thread.
- **Synthetic:** the reworded reports in the repeat test (an LLM paraphrase of each real report; the real report is hidden from the search).
- **Model-labeled:** whether a repeat call that maintainers never marked is the same problem (blind labeler, shown apart from maintainer decisions).
- **Simulated:** nobody at Yugabyte uses this desk and it never posts on GitHub. Visitor reviews on the live site are private proposals, logged and undoable, and never promoted to Meko memory.

## Limits

- 47 maintainer duplicates in the test window is a small sample; the intervals above are wide.
- The full replay ran on Meko OSS, because Meko Cloud Free allows 1,000 searches in total. The live desk uses Meko Cloud, which ranks differently (same top issue in 10 of 40 shared searches); on the 47 maintainer duplicates it caught the same number, 15, with 0 wrong, but its false-alarm rate on the other 2,648 issues was not measured on Cloud.
- Ground truth is incomplete: maintainers don't mark every repeat; the blind labels fill that gap with a model's opinion.
- Issue text is as it reads today; authors can edit after filing.
- Repeats whose original predates the 2025-04-01 corpus are left out; checking an issue filed before then says so instead of guessing.
- Most repeats point at issues still open, so most verdicts are "known" rather than "already fixed": in the test split no human-decided repeat pointed at an issue fixed before it was filed. Two recorded examples (#39753, #36459) are misses the desk escalated.
- The regression flag is a rule (the report names master, a CI or sanitizer lane, or says it happens again), not a model.
- The Meko firewall rejects some SQL-looking text; those calls are retried with SQL punctuation softened (`lib/defang.mjs`).
- Live checks run on the Meko free tier and are capped; the recorded examples always work.
- Reviews on the demo are anonymous. A real desk would put them behind the team's GitHub login.

Built by Touko Ursin with AI agents (Claude). MIT license.
