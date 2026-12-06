# Pre-registration: the prediction ledger

Written and committed 2026-12-06, before the first issue it covers was filed. Revised 2026-12-06 19:25 UTC, still before any covered issue existed: blind independent labels of the Oct-Nov replay showed the recall agent links follow-ups and variants as repeats, so its prompt is being tuned on the separate Apr-Sep 2026 dev window and the start moves to 2026-12-07T18:00:00Z. The method files and their SHA-256s below are final at the last commit before the start; nothing changes after it; if the method ever changes, the new method gets a new start time and both are reported.

**Question.** When a new yugabyte-db issue is filed, can the desk say which earlier issue it repeats, before a maintainer does, and is Meko memory (with maintainers' past decisions promoted as Learnings) better at it than keyword search?

**What is called.** Every issue filed in github.com/yugabyte/yugabyte-db on or after **2026-12-07T18:00:00Z**, each exactly once, in filing order, by `watch/watch.mjs` run in batches: the GitHub Action `.github/workflows/watch.yml` every two hours while Actions runs on this account (on 2026-12-06 it does not: "account is locked due to a billing issue"), otherwise a batch run of the same script on a cloud machine. Each call uses only what existed when the issue was filed (issues filed and maintainer decisions made before it). Each call is appended to `ledger/predictions.jsonl` with the time its batch ran and committed to this repository. Calls are never edited or deleted. A call made after a maintainer had already decided is flagged (`decided_before`) and reported apart: it still tests the frozen method on issues that did not exist when the method was written, but not the lead time. Bot-filed issues are included and flagged.

**Method (frozen).** Memory: Meko OSS 1.20261126.1, restored from the tracker up to 2026-12-03 (8,957 issues filed since 2025-04-01, one memory each, dated) plus 382 dated maintainer duplicate decisions promoted as Learnings; each run adds the issues filed since and the maintainer decisions made since (same strict rule as `scripts/truth_all.py`). Search: `context_search` memory (50) and knowledge base (10); `lib/recall.mjs` keeps only issues filed and decisions made before the new issue was filed. Recall agent: `lib/verify.mjs`, top 5 candidates, model gpt-6-luna through the hackathon relay; it proposes #N when it calls the relation "same" with confidence >= **0.9**. Second check: `lib/confirm.mjs` reads the new issue and #N in full (the same model; earlier issues' texts as they stood on 2026-12-03 from the release asset `bodies.json.gz`, issues filed since as fetched) and must also say "duplicate". A call is **"repeat of #N"** when both agree, **"possibly #N"** when only the recall agent proposed it, else **"new"**. The recall prompt and the second check were chosen on the Apr-Sep 2026 dev window only (blind labels: share of repeat calls judged right 39% with the first prompt, 57% with the tuned prompt, 85% with the second check; `results/backfill/dev/` on the upgrade-v2 branch), never on the Oct-Nov test window.

**Baseline arm (same issues, same time).** BM25 keyword search over the same issues, plus the same maintainer decisions in a second BM25 index merged by original, and the same recall agent, second check and threshold. This was the strongest fair baseline in the Oct-Nov 2026 replay.

**Ground truth.** A maintainer decision: a human closes the issue and a human names the original as "duplicate of #N" (not hedged), or GitHub's marked-as-duplicate event by a human (`watch/decisions.py`). A "repeat" call is **right** when its #N is in the same duplicate cluster as the maintainer's original, **wrong** when it names another issue, **missed** when it said "new" or "possibly". "Possibly" calls are reported apart with their own right/wrong counts. Calls on issues no maintainer has marked are **open** and are not counted as right or wrong.

**Reported (in `ledger/score.json` and on the desk).** Issues called; repeats called; maintainer duplicates; right, wrong, missed for each arm; how many right calls came before the maintainer's decision and the median lead in hours; median time from filing to call. Final numbers are read on the last ledger commit before judging (2027-01-17). With about 45 issues a day and about one maintainer duplicate a day, expect 30 to 50 maintainer duplicates in the window: this is a small sample and is reported with its count, never as a percentage alone.

**Not claimed.** That open calls are right or wrong; that the desk ever posted on the real tracker (it never does: it only reads).

**Files and SHA-256 at registration.**
```
e24ddc0e5859a206e4e50667ddc90cd271f199719f2389fe8a9a0edf1c722555  lib/recall.mjs
e0fe7e407155630e8ead4cf49afd59f51252a0f92cb0dbca707154cb02fe1149  lib/verify.mjs
bcbd94e6b00943d561fe1bee78174f5758492b108ba8caeb38e02dfdb91670a6  lib/confirm.mjs
91e416bc4b4f75da5b905ee444780bc92b9526df925da2620d6883091d583bdf  lib/card.mjs
627c798a67462da5120c0392fed0699b64e5fd7a59db470682ddab2d574f429e  lib/bm25.mjs
611cd76301f642c0bf246ded8399bf6131be9b55114449668cba305bf44932d5  watch/watch.mjs
4d6ae8f4a234bcc08538e01c040a47e7cd07bddb335ffa6fd7c0ad67a7a73c07  watch/decisions.py
bbf013050b4feae782c9b3e00929e3a281f20467f5ef0d2cd17714bd8f45e8a9  watch/fetch_updates.py
```
