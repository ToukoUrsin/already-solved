// The memory map on the first screen: node scripts/map_data.mjs > public/map.json
// From the same replay rows as numbers.json (results/backfill/meko_l.jsonl, labels.jsonl) plus filing dates of the originals.
import fs from 'node:fs';
const B = 'results/backfill/';
const J = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const L = f => fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const rows = L(B + 'meko_l.jsonl'), bm = new Map(L(B + 'bm25_l.jsonl').map(r => [r.n, r]));
const labels = new Map(L(B + 'labels.jsonl').map(l => [l.n + '>' + l.o, l.label]));
const titles = new Map(J(B + 'queries-window.json').map(q => [q.n, q.title]));
const truth = new Map(J(B + 'truth-window.json').issues.map(t => [t.n, t]));
const orig = new Map(J(B + 'originals.json').map(o => [o.n, o]));
const mem = J(B + 'memory-days.json');
const W0 = '2026-10-01T00:00:00Z', W1 = '2026-12-01T00:00:00Z', M0 = '2025-04-01T00:00:00Z';
const min = t => Math.round((Date.parse(t) - Date.parse(W0)) / 60000);
const h = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 36e5 * 10) / 10;
const kind = r => r.linked != null ? (r.correct ? 'confirmed' : r.positive ? 'wrong' : (labels.get(r.n + '>' + r.linked) || 'unlabeled')) : (r.positive ? 'missed' : null);
const K = { confirmed: 1, same: 2, related: 3, missed: 4, wrong: 5, unlabeled: 6, different: 7 };
const issues = rows.slice().sort((a, b) => a.filed < b.filed ? -1 : 1).map(r => [r.n, min(r.filed), K[kind(r)] || 0]);
const arcs = rows.filter(r => kind(r)).map(r => {
  const k = kind(r), o = r.linked ?? r.accept[0], t = truth.get(r.n), oo = orig.get(o);
  return { n: r.n, o, k, t: min(r.filed), of: oo?.filed || null, title: titles.get(r.n) || '', otitle: oo?.title || '', kw: !!bm.get(r.n)?.correct,
    decided_at: t?.decided_at || null, decider: t?.decider || null, lead_h: k === 'confirmed' && t?.decided_at ? h(r.filed, t.decided_at) : null, back_days: oo?.filed ? Math.round((Date.parse(r.filed) - Date.parse(oo.filed)) / 864e5) : null };
}).sort((a, b) => a.t - b.t);
const count = k => arcs.filter(a => a.k === k).length;
const memDays = Object.entries(mem.days).filter(([d]) => d < W0.slice(0, 10)).sort();
const out = { what: 'Replay of yugabyte-db issues filed ' + W0.slice(0, 10) + ' to 2026-11-30, each checked the moment it was filed (Meko memory + maintainer Learnings, recall agent, second check). One arc per call.',
  window: [W0, W1], memory_from: M0, memory_before_window: memDays.reduce((s, [, c]) => s + c, 0), memory_days: memDays,
  counts: { issues: issues.length, links: arcs.filter(a => a.k !== 'missed').length, confirmed: count('confirmed'), same: count('same'), related: count('related'), wrong: count('wrong'), missed: count('missed'), positives: rows.filter(r => r.positive).length, keyword_confirmed: [...bm.values()].filter(r => r.correct).length },
  issues, arcs };
process.stdout.write(JSON.stringify(out));
