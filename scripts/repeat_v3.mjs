// Never solve it twice, v3: the desk checks a decision Meko recalls first (lib/triage.mjs "Remembered decision"). Method fixed before the run (results/repeat-v3/METHOD.md).
// Inputs: the same 34 reworded repeat reports (results/repeat_test.v1.jsonl: n, orig, accept, asOf, paraphrase), unchanged.
// For each report C (a maintainer really closed C as a duplicate of A) and its rewording C':
//   cold: the desk checks C' with C hidden and every Learning about C ignored, as if the decision had not been made
//   curator: writes the maintainer's real decision the way the live curator now does (dated, with C's own words) and memory_promote's it
//   warm: the desk checks C' again, C still hidden
// Both runs use the same as-of time: one minute after the maintainer's decision. Tokens are every LLM token of the check (recall agent, remembered decision, second check).
// node scripts/repeat_v3.mjs results/repeat_test.v1.jsonl results/repeat-v3/runs.jsonl
import fs from 'node:fs';
import { triage } from '../lib/triage.mjs';
import { call, callSafe, DATAPACK } from '../lib/meko.mjs';
import { dupTarget } from '../lib/live.mjs';
import { q, pool } from '../lib/db.mjs';
import { card } from '../lib/card.mjs';
const [inPath, out] = process.argv.slice(2);
const rows = fs.readFileSync(inPath, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
const sum = r => r.trace.reduce((a, s) => a + (s.ms || 0), 0);
const pick = (r, ok) => ({ verdict: r.verdict, match: r.match, via: r.via, possible: r.possible, correct: r.match != null && (ok.has(r.match) || ok.has(r.via)), possible_right: r.match == null && r.possible != null && ok.has(r.possible), wrong: r.match != null && !(ok.has(r.match) || ok.has(r.via)), confidence: r.confidence, tokens: r.trace.reduce((a, s) => a + (s.tokens || 0), 0), read: r.trace.filter(s => s.agent === 'Recall agent' || s.agent === 'Remembered decision').reduce((a, s) => a + (s.read || 0), 0), second_check: r.trace.some(s => s.agent === 'Second check'), ms: sum(r), remembered: r.remembered ? { kind: r.remembered.kind, n: r.remembered.n, dup: r.remembered.dup, held: r.remembered.held } : null, ticket: r.ticket });
let conv = null;
for (const row of rows) {
  if (done.has(row.n)) continue;
  const ok = new Set(row.accept), C = row.n, A = row.orig;
  const t = await dupTarget(C);
  const decided_at = t?.decided_at || row.asOf, decider = t?.decider || null;
  const asOf = new Date(Math.max(Date.parse(row.asOf), Date.parse(decided_at) + 60e3)).toISOString();
  const input = { title: row.paraphrase.title, body: row.paraphrase.body, filed: asOf, source: 'experiment' };
  const cold = await triage(input, { force: true, exclude: [C], noLearningFor: [C] });
  // the curator: the maintainer's real decision, dated, with the decided report's own words, promoted to collective memory
  const o = (await q('select title from issues where number=$1', [A])).rows[0], d = (await q('select title, body from issues where number=$1', [C])).rows[0];
  conv ||= (await call('conversation_create', { agent_id: 'curator', datapack_id: DATAPACK, title: 'curator: repeat test (v3) maintainer decisions -> Learnings' })).id;
  const text = 'Maintainer decision ' + decided_at + (decider ? ' by @' + decider : '') + ': #' + C + ' is a duplicate of #' + A + '. Original #' + A + ': ' + (o?.title || '') + '. Report #' + C + ': ' + card(d?.title || '', d?.body || '').slice(0, 600);
  const m = await callSafe('memory_add', { text, conversation_id: conv, agent_id: 'curator', datapack_id: DATAPACK, metadata: JSON.stringify({ issue: A, dup: C, decided_at, decider, learning: true, filed: decided_at, test: 'repeat-v3' }) }, 'text');
  const added = m.results?.[0]?.id || m.id || null;
  await new Promise(s => setTimeout(s, 8000));
  if (added) await call('memory_promote', { memory_ids: [added], conversation_id: conv, agent_id: 'curator', datapack_id: DATAPACK });
  await new Promise(s => setTimeout(s, 12000));
  const warm = await triage(input, { force: true, exclude: [C] });
  const r = { n: C, orig: A, accept: row.accept, asOf, decided_at, learning_added: added, cold: pick(cold, ok), warm: pick(warm, ok) };
  fs.appendFileSync(out, JSON.stringify(r) + '\n');
  console.error(C, 'cold', r.cold.verdict, r.cold.correct, r.cold.tokens, r.cold.read, '| warm', r.warm.verdict, r.warm.correct, r.warm.tokens, r.warm.read, r.warm.remembered?.held);
}
await pool.end();
