# Never solve it twice, v3: method (fixed before the run)

- Question: once a maintainer has decided that report C is a duplicate of A, does the desk answer the next report of the same problem better, faster and cheaper?
- Cases: the same 34 human-decided repeats as the earlier repeat tests (a maintainer closed each C as a duplicate of A). The reworded report C' for each is reused unchanged from `results/repeat_test.v1.jsonl` (an LLM paraphrase of C, written for the first test).
- Desk: this commit's `lib/triage.mjs` on Meko Cloud, with the frozen recall agent and second check (`lib/verify.mjs`, `lib/confirm.mjs`, SHA-256s in PREREG.md). New in this version: when Meko recalls a decision already made about a report like this one, the agent checks that decision first (`verifyRepeat`); if it holds, nothing else is read and there is no second check. If it does not hold, the full path runs and its tokens are added.
- Cold: C' checked with C hidden and every Learning about C ignored.
- Curator: the maintainer's real decision (date and maintainer from the GitHub thread) is written to Meko with C's own words and promoted to collective memory, as the live curator now does.
- Warm: C' checked again, C still hidden.
- Same as-of time for both runs: one minute after the maintainer's decision.
- Reported: linked to the right issue, linked to a wrong issue, "possibly" with the right issue, escalated; every LLM token of the check, issues the agent read, and wall time (medians); how often the remembered decision was recalled and held. One run, no re-runs, no case dropped after the run.
