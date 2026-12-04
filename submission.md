Already Solved: paste a new yugabyte-db GitHub issue and a support desk built on Meko memory says if the team already fixed it, already knows it, or has never seen it. A maintainer's decision becomes memory the next report reuses.

Live: https://hk-contextcon-remember-ev.fly.dev

Never solve it twice, measured on 34 real repeat reports: the desk checked a reworded copy of each before and after the curator stored the maintainer's real decision in Meko. First time: 15 of 34 linked, 16 sent to a maintainer. Repeat: 28 of 34 linked, 3 sent to a maintainer, 1 candidate read instead of 5, 716 LLM tokens instead of 1,407. Not faster (about 8 s either way). Partly tuned: the repeat check was added after a first run on 11 cases (README).

Retrieval, replayed on the real tracker without looking ahead (56 human-decided duplicates, held out): Meko ranked the original first for 55%, keyword search 32%, GitHub search 25%. Yugabyte's own duplicate bot named the right original on 7 of the 19 it commented on; Meko ranked it first on 11.

How Meko is used:
- Memory: 8,957 real issues; knowledge base: YugabyteDB docs; one context_search per report.
- AMP Postgres: status ledger (fixed when, by what, duplicate of what), tickets, audit log of every review.
- Conversations: one per report, with reasoning, plan and track_token_usage.
- Curator: only a human confirm, correction or rejection is written (memory_add), dated so replays can't peek, undoable (memory_delete_by_id). A rejection stops that link and sends similar reports to a maintainer.
- Self-learning: the page reads selflearning_status live.
- A fixed issue reported again on a newer build is flagged as a regression.

Real: public yugabyte/yugabyte-db issues and maintainer decisions. Synthetic: the reworded reports in the repeat test. Simulated: you play the maintainer. Limits are on the page and in the README.

Built by AI agents (Claude) run by Touko Ursin.
