// Cloud vs OSS parity: the same window issues searched on Meko Cloud (judge-facing desk) and on Meko OSS (backfill).
// node scripts/parity.mjs <queries.json> <oss search.jsonl> <out.json> [n=40]
import fs from 'node:fs';
import { call, DATAPACK } from '../lib/meko.mjs';
import { card } from '../lib/card.mjs';
import { buildCandidates } from '../lib/recall.mjs';
const [qp, sp, outp, nArg] = process.argv.slice(2); const N = +(nArg || 40);
const Q = JSON.parse(fs.readFileSync(qp, 'utf8'));
const oss = new Map(fs.readFileSync(sp, 'utf8').trim().split('\n').map(l => { const o = JSON.parse(l); return [o.n, o]; }));
// every 67th issue of the window: a fixed, spread sample
const sample = Q.filter((q, i) => i % Math.floor(Q.length / N) === 0).slice(0, N);
const conv = (await call('conversation_create', { agent_id: 'parity', datapack_id: DATAPACK, title: 'parity: Cloud vs OSS on ' + N + ' window issues' })).id;
const rows = [];
for (const q of sample) {
  const text = card(q.title, q.body);
  const r = await call('context_search', { query: text.slice(0, 900), conversation_id: conv, agent_id: 'parity', datapack_id: DATAPACK, limit: 50, force_source: 'memory' });
  const mem = (r.results?.memory || []).map(m => ({ id: m.id, text: m.memory, metadata: typeof m.metadata === 'string' ? JSON.parse(m.metadata) : m.metadata, score: m.score }));
  const c = buildCandidates({ mem, kb: [] }, { asOf: q.filed, n: q.n }).slice(0, 5).map(x => x.n);
  const o = buildCandidates({ mem: oss.get(q.n).mem, kb: [] }, { asOf: q.filed, n: q.n }).slice(0, 5).map(x => x.n);
  rows.push({ n: q.n, cloud: c, oss: o, top1_same: c[0] === o[0], overlap5: c.filter(x => o.includes(x)).length });
}
const out = { at: new Date().toISOString(), n: rows.length, top1_same: rows.filter(r => r.top1_same).length, avg_overlap5: +(rows.reduce((a, r) => a + r.overlap5, 0) / rows.length).toFixed(2), rows };
fs.writeFileSync(outp, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ n: out.n, top1_same: out.top1_same, avg_overlap5: out.avg_overlap5 }));
