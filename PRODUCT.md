# Product

<!-- impeccable:product-schema 1 -->
<!-- All facts below are inferred from the hackathon brief and the event rules (no interview was possible: autonomous sub-agent). -->

## Platform

web

## Stack
delegated (inferred): plain static HTML/CSS/JS served by a small Node server on Fly.io; no framework, so cold start shows the product in under 5 s.

## Users
Primary (inferred): maintainers and support engineers who triage new GitHub issues on a large open-source database (YugabyteDB). Situation: a new report lands; before investigating they need to know whether the team has already seen or fixed this problem. Secondary: hackathon judges (Yugabyte/Meko CMO, architect, CTO) evaluating it in a few minutes.

## Product Purpose
"Already Solved": an AI support desk where every issue the team already triaged answers its repeats at filing time. Paste a new issue: it says "Seen before: #N" (with status as of that moment: fixed by PR, or still open) or "New problem: escalate", and shows why. Success = repeats caught with the right original, top-1, few false alarms, measured by replaying the real tracker in time order.

## Positioning
Memory with provenance and a review gate: agents propose links, maintainers confirm, confirmed links become shared team knowledge in Meko that every agent reuses. Evaluated against maintainers' own "Duplicate of #N" ground truth with a strict no-future-knowledge cutoff.

## Operating Context
GitHub issue tracker (yugabyte/yugabyte-db). Meko context engine (memory, knowledge base, conversations, self-learning) and Meko AMP Postgres as the status ledger. LLM calls through a capped relay.

## Capabilities and Constraints
- Real public data only (GitHub issues, cited). Anything synthetic is labelled.
- Every number on the page comes from one numbers.json measured on the final commit.
- Free tiers only: Meko lifetime quotas (1,000 context searches) mean live searches are rationed and cached.

## Brand Commitments
Name: Already Solved. Built by Touko Ursin with AI agents (Claude). Light, minimal UI (brief).

## Evidence on Hand
yugabyte-db issue tracker (about 30k issues) and maintainers' duplicate links; replay results in numbers.json.
