// Curator agent: write each real maintainer duplicate decision (from the tracker) into Meko as a dated memory, then promote it
// to the datapack's collective memory. Only decisions whose original is in team memory (filed since 2025-04-01) are written.
// node scripts/learnings_cloud.mjs <learnings.json> <ids.jsonl> [--dry]
import fs from 'node:fs';
import { call, DATAPACK } from '../lib/meko.mjs';
const [lp, idsP] = process.argv.slice(2); const dry = process.argv.includes('--dry');
const L = JSON.parse(fs.readFileSync(lp, 'utf8')).filter(l => l.orig_filed >= '2025-04-01');
const done = new Map(fs.existsSync(idsP) ? fs.readFileSync(idsP, 'utf8').trim().split('\n').filter(Boolean).map(x => { const o = JSON.parse(x); return [o.dup, o]; }) : []);
const todo = L.filter(l => !done.has(l.dup));
console.error('learnings', L.length, 'todo', todo.length);
if (dry) process.exit(0);
const conv = (await call('conversation_create', { agent_id: 'curator', datapack_id: DATAPACK, title: 'curator: real maintainer duplicate decisions -> Learnings' })).id;
const text = l => 'Maintainer decision ' + l.decided_at + ' by @' + l.decider + ': #' + l.dup + ' is a duplicate of #' + l.orig + '. Report #' + l.dup + ': ' + l.dup_title + '. Original #' + l.orig + ': ' + l.orig_title + '.';
const ids = [];
for (const l of todo) {
  const r = await call('memory_add', { text: text(l), conversation_id: conv, agent_id: 'curator', datapack_id: DATAPACK, metadata: JSON.stringify({ issue: l.orig, dup: l.dup, decided_at: l.decided_at, decider: l.decider, learning: true, filed: l.decided_at }) });
  const id = r.results?.[0]?.id || r.id || null; ids.push(id);
  fs.appendFileSync(idsP, JSON.stringify({ dup: l.dup, orig: l.orig, id, promoted: false }) + '\n');
}
await new Promise(s => setTimeout(s, 8000));
const p = await call('memory_promote', { memory_ids: ids.filter(Boolean), conversation_id: conv, agent_id: 'curator', datapack_id: DATAPACK });
fs.writeFileSync(idsP.replace(/\.jsonl$/, '') + '.promote.json', JSON.stringify({ conv, at: new Date().toISOString(), result: p }, null, 1));
console.error('promoted', JSON.stringify(p).slice(0, 300));
