// Curator agent works Meko's Self-learning to-do "add_context": for each weak search that is a maintainer-confirmed
// repeat, it stores the confirmed link as a memory, then replays the search with selflearning_verify.
// node scripts/learn.mjs <issues.jsonl> <log:report:original,...>  -> JSON (numbers.json "learning")
import fs from 'node:fs';
import { call, callSafe, DATAPACK } from '../lib/meko.mjs';
const [src, list] = process.argv.slice(2);
const items = list.split(',').map(s => { const [log, rep, orig] = s.split(':'); return { log, rep: +rep, orig: +orig }; });
const want = new Set(items.flatMap(i => [i.rep, i.orig]));
const iss = new Map(); for (const l of fs.readFileSync(src, 'utf8').split('\n')) { if (!l) continue; const d = JSON.parse(l); if (want.has(d.number)) iss.set(d.number, d); }
const conv = (await call('conversation_create', { agent_id: 'curator', datapack_id: DATAPACK, title: 'Self-learning: add_context' })).id;
const before = (await call('selflearning_status', { datapack_id: DATAPACK, conversation_id: conv, last: '7d' })).quality;
const runs = [];
for (const it of items) {
  const R = iss.get(it.rep), O = iss.get(it.orig);
  const fact = 'Maintainer-confirmed repeat: the report "' + R.title + '" (#' + it.rep + ') is the same problem as #' + it.orig + ' "' + O.title + '".';
  const m = await callSafe('memory_add', { text: fact, conversation_id: conv, agent_id: 'curator', datapack_id: DATAPACK, metadata: JSON.stringify({ issue: it.orig, filed: O.createdAt, confirmed_link: true, from_report: it.rep }) }, 'text');
  await new Promise(r => setTimeout(r, 7000));
  let v; try { v = await call('selflearning_verify', { datapack_id: DATAPACK, log_id: it.log, conversation_id: conv }); } catch (e) { v = { error: String(e.message).slice(0, 200) }; }
  const top = (v.top_results || [])[0];
  runs.push({ report: it.rep, original: it.orig, title: R.title.slice(0, 120), before: v.before, after: v.after, outcome: v.outcome, top_is_confirmed_link: !!top && top.id === (m.results?.[0]?.id), memory_id: m.results?.[0]?.id || null, error: v.error });
  console.error(it.rep, v.before?.band, v.before?.best_score, '->', v.after?.band, v.after?.best_score, v.outcome || v.error);
}
const after = (await call('selflearning_status', { datapack_id: DATAPACK, conversation_id: conv, last: '7d' })).quality;
console.log(JSON.stringify({ at: new Date().toISOString(), conversation: conv, quality_before: before, quality_after: after, runs }, null, 1));
