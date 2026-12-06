# Never solve it twice, on the v2 desk: method (fixed before the run)

- Cases: the 34 human-written repeat reports of the first version's repeat test (a maintainer closed each report C as a duplicate of A, test split, not bot-filed). The reworded report C' for each is reused unchanged from that test (`results/repeat_test.v1.jsonl`), so the inputs are the same as before.
- Desk: this commit's `lib/triage.mjs` with the frozen recall agent and second check (`lib/verify.mjs`, `lib/confirm.mjs`, SHA-256s in PREREG.md), on Meko Cloud.
- Cold: C' checked with C itself hidden and the Learning "C is a duplicate of A" ignored.
- Curator: the maintainer's real decision (date and maintainer from the GitHub thread) is written to Meko and promoted as a Learning, unless Meko already holds it.
- Warm: C' checked again with C hidden.
- Same as-of time for both runs: one minute after the maintainer's decision.
- Reported: linked to the right issue, linked to a wrong issue, "possibly" with the right issue, escalated; LLM tokens and candidates read (medians); whether the Learning was on the linked candidate. No re-runs, no case dropped after the run.
