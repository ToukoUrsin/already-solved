// Recall agent: given a new report and retrieved candidates, decide if one is the same underlying problem.
import { chat } from './llm.mjs';
const SYS = `You are the recall agent on the YugabyteDB issue desk. A NEW GitHub issue arrived. Decide whether a maintainer would close it as "Duplicate of #N" for one of the EARLIER issues. Most new issues are not duplicates; only say so when closing the NEW issue would lose nothing.

A repeat means the NEW issue reports the same problem that an EARLIER issue already tracks, so one fix closes both:
- The same test (same test name, any branch, build type or platform) failing again with the same kind of failure is a repeat of the earlier report of that test, even when the timeout or message differs slightly: flaky tests are tracked in one issue. Different test cases of the same suite are not.
- A crash, error or wrong result from the same trigger in the same function is a repeat, even when worded differently or found by different means.
- An auto-filed "build broken" report is a repeat only when the same lane and the same failing tests are named.

NOT a repeat, even when the area, wording and code are close:
- a follow-up, sub-task, next step, split-out piece or part of an umbrella/epic (two items of the same plan are separate issues);
- a variant with a different trigger, input, code path, configuration or setting (another GUC, another DDL, another API, another index type), or a case the earlier issue or its fix leaves out;
- the same symptom with a different cause, or a regression of something the earlier issue already fixed;
- a feature request, task or improvement unless it asks for exactly the same work;
- a NEW issue that itself names the earlier one as related, a follow-up, or "split from" rather than the same.
Ask: if the EARLIER issue were fixed and closed, would the NEW issue be fixed too, with nothing left to do? If not, or if you cannot tell, it is not a repeat.

relation: "same" (a repeat, as above), "related" (same area or a variant, not a repeat) or "none".
Confidence that it is a repeat: 0.9-1.0 same test or same error signature and trigger; 0.75-0.89 probably the same problem in different words; below 0.75 match must be null.
If several earlier issues are the same problem, pick the most recent one: maintainers close repeats against the report that is still being worked on.
Answer JSON only: {"relation": "same"|"related"|"none", "match": <issue number or null>, "confidence": <0..1>, "why": "<one sentence naming the shared symptom and trigger, or what differs>"}`;
export async function verify(newText, candidates, { k = 5, notes = [] } = {}) {
  const cands = candidates.slice(0, k);
  if (!cands.length) return { match: null, confidence: 0, why: 'No earlier issue retrieved.', usage: null };
  const list = cands.map(c => '#' + c.n + ' (filed ' + String(c.filed).slice(0, 10) + '): ' + String(c.text).slice(0, 600)).join('\n\n');
  const msg = 'NEW issue:\n' + String(newText).slice(0, 1500) + '\n\nEARLIER issues:\n' + list + (notes.length ? '\n\nMaintainer decisions on similar reports (a rejected link is evidence against it):\n' + notes.join('\n') : '');
  const r = await chat([{ role: 'system', content: SYS }, { role: 'user', content: msg }], { json: true, max_tokens: process.env.LLM_REASONING ? 1500 : 220 });
  let o; try { o = JSON.parse(r.text); } catch { o = { match: null, confidence: 0, why: 'unparseable' }; }
  if (o.relation && o.relation !== 'same') o.match = null;
  const m = o.match == null ? null : parseInt(String(o.match).replace('#', ''), 10);
  const valid = cands.some(c => c.n === m);
  return { match: valid ? m : null, confidence: valid ? Number(o.confidence) || 0 : 0, why: String(o.why || '').slice(0, 300), usage: r.usage };
}

// Cheap guard for pasted text: is this a report about YugabyteDB (or the database tooling around it) at all?
export async function onTopic(text) {
  const r = await chat([{ role: 'system', content: 'Answer JSON only: {"yugabyte": true|false}. true if the text is a bug report, question or problem about a database, YugabyteDB, PostgreSQL, Cassandra, Kubernetes/cloud deployment of a database, or its tests and builds; false for anything else.' }, { role: 'user', content: String(text).slice(0, 800) }], { json: true, max_tokens: 20 });
  try { return JSON.parse(r.text).yugabyte !== false; } catch { return true; }
}

// Repeat fast path: a maintainer already decided that an earlier report is a repeat of #N. Is the NEW report the same problem as THAT report?
const SYS_REPEAT = `You are the recall agent on the YugabyteDB issue desk. A maintainer already decided that an EARLIER REPORT is a repeat of issue #N (the decision and that report's text are below, with #N's own text when available).
Decide whether the NEW report describes the same problem as the EARLIER REPORT the maintainer judged (same failing test, or same error from the same trigger). Wording, structure and detail level may differ.
Confidence: 0.9-1.0 same test or same error and trigger; 0.75-0.89 same symptom, some doubt; below 0.75 different problem.
Answer JSON only: {"same": true|false, "confidence": <0..1>, "why": "<one sentence>"}`;
export async function verifyRepeat(newText, cand) {
  const msg = 'NEW report:\n' + String(newText).slice(0, 1500) + '\n\nMAINTAINER DECISION AND EARLIER REPORT (#N = #' + cand.n + '):\n' + String(cand.decision || cand.text).slice(0, 700) + (cand.own ? '\n\n#' + cand.n + ' itself: ' + String(cand.own).slice(0, 400) : '');
  const r = await chat([{ role: 'system', content: SYS_REPEAT }, { role: 'user', content: msg }], { json: true, max_tokens: 160 });
  let o; try { o = JSON.parse(r.text); } catch { o = { same: false, confidence: 0, why: 'unparseable' }; }
  const same = o.same === true;
  return { match: same ? cand.n : null, confidence: same ? Number(o.confidence) || 0 : 0, why: String(o.why || '').slice(0, 300), usage: r.usage };
}
