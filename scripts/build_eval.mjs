// Build the replay set from the issue dump: corpus window, positives (maintainer-confirmed repeats) and negatives.
// node scripts/build_eval.mjs <issues.jsonl> <pairs.json> <corpusStart YYYY-MM-DD> <out.json>
import fs from 'node:fs';
import readline from 'node:readline';
import { card } from '../lib/card.mjs';
const [src, pairsPath, T0, out] = process.argv.slice(2);
const issues = new Map();
for await (const line of readline.createInterface({ input: fs.createReadStream(src) })) {
  const d = JSON.parse(line);
  issues.set(d.number, d);
}
const pairs = JSON.parse(fs.readFileSync(pairsPath, 'utf8'));
// duplicate clusters (union-find over every maintainer link)
const parent = new Map(); const find = x => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x); return x; };
for (const p of pairs) { const a = find(p.dup), b = find(p.orig); if (a !== b) parent.set(a, b); if (!parent.has(b)) parent.set(b, b); }
const cluster = n => parent.has(n) ? find(n) : null;
const dups = new Set(pairs.map(p => p.dup));
const qStart = new Date(new Date(T0).getTime() + 90 * 864e5).toISOString();
const all = [...issues.values()];
const snapshot = all.reduce((m, d) => d.createdAt > m ? d.createdAt : m, '');
const corpus = all.filter(d => d.createdAt >= T0).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
const inQ = d => d.createdAt >= qStart;
let excludedOld = 0;
const positives = [];
for (const p of pairs) {
  const d = issues.get(p.dup);
  if (!inQ(d)) continue;
  if (p.orig_created < T0) { excludedOld++; continue; }
  // every earlier issue in the same duplicate cluster counts as a correct link
  const accept = all.filter(x => x.createdAt < d.createdAt && x.createdAt >= T0 && cluster(x.number) === cluster(d.number) && x.number !== d.number).map(x => x.number);
  positives.push({ n: d.number, filed: d.createdAt, orig: p.orig, accept, title: d.title, text: card(d.title, d.body), kind: 'repeat',
    orig_status_at_filing: p.solved_before ? 'fixed' : (p.orig_closed && p.orig_closed < d.createdAt ? 'closed' : 'open') });
}
// negatives: issues filed in the same period that no maintainer marked as a repeat (seeded sample, same size)
let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pool = corpus.filter(d => inQ(d) && !dups.has(d.number) && !/duplicate/i.test(JSON.stringify(d.comments || '')));
const negatives = [];
const used = new Set();
while (negatives.length < positives.length && used.size < pool.length) {
  const d = pool[Math.floor(rnd() * pool.length)]; if (used.has(d.number)) continue; used.add(d.number);
  negatives.push({ n: d.number, filed: d.createdAt, orig: null, accept: [], title: d.title, text: card(d.title, d.body), kind: 'new' });
}
const queries = [...positives, ...negatives].sort((a, b) => a.filed.localeCompare(b.filed));
for (const q of queries) q.split = rnd() < 0.3 ? 'dev' : 'test';
const res = { built: new Date().toISOString(), repo: 'yugabyte/yugabyte-db', snapshot, corpus_start: T0, query_start: qStart,
  corpus_size: corpus.length, total_issues: issues.size, total_pairs: pairs.length, positives: positives.length, negatives: negatives.length,
  excluded_original_before_corpus: excludedOld, queries };
fs.writeFileSync(out, JSON.stringify(res, null, 1));
fs.writeFileSync(out.replace(/\.json$/, '') + '.corpus.json', JSON.stringify(corpus.map(d => ({ n: d.number, filed: d.createdAt, text: card(d.title, d.body) }))));
console.log(JSON.stringify({ ...res, queries: undefined, dev: queries.filter(q => q.split === 'dev').length, test: queries.filter(q => q.split === 'test').length }));
