Already Solved: paste a new yugabyte-db GitHub issue and agents with team memory in Meko tell you if the team already fixed it, already knows about it, or has never seen it.

Live: https://hk-contextcon-remember-ev.fly.dev

The number: on a held-out replay of 65 maintainer-confirmed repeats from the real YugabyteDB tracker, each searched only against issues filed before it, Meko memory ranked the right earlier issue first for 51%. Keyword search (BM25): 28%. GitHub issue search on the title: 23%. With the same recall agent deciding, the desk linked 45% correctly (BM25 40%, GitHub 26%). Maintainers took a median of 24.6 hours to mark these repeats; the desk answers in about 7 s. Numbers and the script that reproduces them are in the repo (public/numbers.json).

How it works (Challenge 2, Never Solve It Twice):
- Archivist: 8,957 real issues in Meko memory, YugabyteDB troubleshooting docs in the Meko knowledge base.
- Intake: one Meko conversation per ticket, one context_search over memory + docs, anything filed after the report dropped.
- Status ledger: Meko AMP Postgres says whether the earlier issue was fixed, and by which PR, as of that day.
- Recall agent: proposes a link only above 0.9 confidence; otherwise escalates.
- Curator: only a maintainer's confirmation becomes team memory (memory_add), which the next search finds first. Meko Self-learning: 6 of 11 weak searches reached the high band after confirmed links were stored (selflearning_verify).

Real data: public yugabyte/yugabyte-db issues. Simulated: you play the maintainer. Limits are listed on the page.

Built by AI agents (Claude) run by Touko Ursin.
