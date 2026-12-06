// Never solve it twice, on this version of the desk (second check, promoted Learnings). Method fixed before the run (results/repeat-v2/METHOD.md).
// Inputs: the 34 reworded repeat reports of the first version's repeat test, unchanged (results/repeat_test.v1.jsonl: n, orig, accept, asOf, paraphrase).
// For each report C (a maintainer really closed C as a duplicate of A) and its rewording C':
//   cold: the desk checks C' with C hidden and the Learning "C is a duplicate of A" ignored, as if the decision had not been made
//   curator: if Meko does not already hold that Learning, the curator writes the maintainer's real decision and memory_promote's it (as the live curator does)
//   warm: the desk checks C' again, C still hidden
// Both runs use the same as-of time: after the maintainer's decision, so the Learning is not a peek.
// SYNC=0 node scripts/repeat_v2.mjs results/repeat_test.v1.jsonl results/repeat-v2/runs.jsonl
import fs from 'node:fs';
import { triage } from '../lib/triage.mjs';
import { call, callSafe, DATAPACK } from '../lib/meko.mjs';
import { dupTarget } from '../lib/live.mjs';
import { q, pool } from '../lib/db.mjs';
const [inPath, out] = process.argv.slice(2);
const known = new Set(JSON.parse(fs.readFileSync(new URL('../results/repeat-v2/known-learnings.json', import.meta.url), 'utf8')).map(x => x.dup)); // Learnings already promoted on the Cloud datapack (scripts/learnings_cloud.mjs)
const rows = fs.readFileSync(inPath, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
const sum = r => r.trace.reduce((a, s) => a + (s.ms || 0), 0);
const pick = (r, ok) => ({ verdict: r.verdict, match: r.match, via: r.via, possible: r.possible, correct: r.match != null && (ok.has(r.match) || ok.has(r.via)), possible_right: r.match == null && r.possible != null && ok.has(r.possible), wrong: r.match != null && !(ok.has(r.match) || ok.has(r.via)), confidence: r.confidence, tokens: r.tokens, read: r.trace.find(s => s.agent === 'Recall agent')?.read ?? 0, ms: sum(r), learnings_seen: r.learnings_seen || 0, learning_on_match: (r.learning || []).length > 0, ticket: r.ticket });
let conv = null;
for (const row of rows) {
  if (done.has(row.n)) continue;
  const ok = new Set(row.accept), C = row.n, A = row.orig;
  const t = await dupTarget(C);
  const decided_at = t?.decided_at || row.asOf, decider = t?.decider || null;
  const asOf = new Date(Math.max(Date.parse(row.asOf), Date.parse(decided_at) + 60e3)).toISOString();
  const input = { title: row.paraphrase.title, body: row.paraphrase.body, filed: asOf, source: 'experiment' };
  const cold = await triage(input, { force: true, exclude: [C], noLearningFor: [C] });
  // the curator: the maintainer's real decision as a promoted Learning, unless Meko already holds it
  const have = (await q("select memory_id from synced_learnings where dup=$1", [C]).catch(() => ({ rows: [] }))).rows[0];
  let added = null;
  if (!have && !known.has(C)) {
    const o = (await q('select title from issues where number=$1', [A])).rows[0], d = (await q('select title from issues where number=$1', [C])).rows[0];
    conv ||= (await call('conversation_create', { agent_id: 'curator', datapack_id: DATAPACK, title: 'curator: repeat test (v2) maintainer decisions -> Learnings' })).id;
    const text = 'Maintainer decision ' + decided_at + (decider ? ' by @' + decider : '') + ': #' + C + ' is a duplicate of #' + A + '. Report #' + C + ': ' + (d?.title || '') + '. Original #' + A + ': ' + (o?.title || '') + '.';
    const m = await callSafe('memory_add', { text, conversation_id: conv, agent_id: 'curator', datapack_id: DATAPACK, metadata: JSON.stringify({ issue: A, dup: C, decided_at, decider, learning: true, filed: decided_at }) }, 'text');
    added = m.results?.[0]?.id || m.id || null;
    await new Promise(s => setTimeout(s, 8000));
    if (added) { await call('memory_promote', { memory_ids: [added], conversation_id: conv, agent_id: 'curator', datapack_id: DATAPACK }); await q('insert into synced_learnings (dup, orig, memory_id, decided_at, decider, promoted) values ($1,$2,$3,$4,$5,true) on conflict do nothing', [C, A, added, decided_at, decider]); }
    await new Promise(s => setTimeout(s, 8000));
  }
  const warm = await triage(input, { force: true, exclude: [C] });
  const r = { n: C, orig: A, accept: row.accept, asOf, decided_at, learning_added: added, cold: pick(cold, ok), warm: pick(warm, ok) };
  fs.appendFileSync(out, JSON.stringify(r) + '\n');
  console.error(C, 'cold', r.cold.verdict, r.cold.correct, r.cold.tokens, '| warm', r.warm.verdict, r.warm.correct, r.warm.tokens, r.warm.learning_on_match);
}
await pool.end();
