// Decide every window issue as the desk would have at filing time, for several systems on the same issues.
// node scripts/backfill_decide.mjs <search.jsonl> <truth.json> <corpus.json> <queries.json> <learnings.json> <outdir> [variants=meko,meko_l,bm25,bm25_l]
import fs from 'node:fs';
import crypto from 'node:crypto';
import { card } from '../lib/card.mjs';
import { BM25 } from '../lib/bm25.mjs';
import { buildCandidates } from '../lib/recall.mjs';
import { verify, verifyRepeat } from '../lib/verify.mjs';
import { usage } from '../lib/llm.mjs';
import { confirm } from '../lib/confirm.mjs';
const BODIES = process.env.BODIES ? JSON.parse(fs.readFileSync(process.env.BODIES, 'utf8')) : null;
const CCACHE_F = () => outdir + '/confirm-cache.jsonl';
const [searchP, truthP, corpusP, queriesP, learnP, outdir, vlist = 'meko,meko_l,bm25,bm25_l'] = process.argv.slice(2);
const THRESHOLD = 0.9;
const variants = vlist.split(',');
const truth = new Map(JSON.parse(fs.readFileSync(truthP, 'utf8')).issues.map(t => [t.n, t]));
const corpus = JSON.parse(fs.readFileSync(corpusP, 'utf8'));
const queries = JSON.parse(fs.readFileSync(queriesP, 'utf8'));
const learnings = JSON.parse(fs.readFileSync(learnP, 'utf8'));
const search = new Map(fs.readFileSync(searchP, 'utf8').trim().split('\n').filter(Boolean).map(l => { const o = JSON.parse(l); return [o.n, o]; }));
const learnText = l => 'Maintainer decision ' + l.decided_at + ' by @' + l.decider + ': #' + l.dup + ' is a duplicate of #' + l.orig + '. Report #' + l.dup + ': ' + l.dup_title + '. Original #' + l.orig + ': ' + l.orig_title + '.';
const bm = new BM25(corpus);
const bmL = new BM25(learnings.map(l => ({ n: l.orig, filed: l.decided_at, text: learnText(l), l })));
fs.mkdirSync(outdir, { recursive: true });
const CACHE = outdir + '/verify-cache.jsonl';
const cache = new Map(fs.existsSync(CACHE) ? fs.readFileSync(CACHE, 'utf8').trim().split('\n').filter(Boolean).map(l => { const o = JSON.parse(l); return [o.key, o.v]; }) : []);
function cands(v, q, text) {
  if (v.startsWith('meko')) {
    const s = search.get(q.n); if (!s) return null;
    const c = buildCandidates({ mem: s.mem, kb: s.kb }, { asOf: q.filed, n: q.n, learnings: v === 'meko_l' });
    return Object.assign(c, { band: s.band, ms: s.ms });
  }
  const docs = bm.search(text, { before: q.filed, exclude: q.n, k: 20 }).map(d => ({ n: d.n, filed: d.filed, own: d.text, text: d.text, score: d.score, learnings: [] }));
  if (v === 'bm25') return docs;
  // BM25 + the same dated maintainer decisions, scored on the same scale by a second index; merged by score rank
  const byN = new Map(docs.map(d => [d.n, d]));
  for (const h of bmL.search(text, { before: q.filed, k: 10 })) {
    const l = h.l; if (l.dup === q.n || l.orig === q.n) continue;
    let c = byN.get(l.orig); if (!c) { c = { n: l.orig, filed: l.orig_filed, own: '', text: '', score: 0, learnings: [] }; byN.set(l.orig, c); }
    c.learnings.push({ ...l, text: learnText(l) }); c.score = Math.max(c.score, h.score);
  }
  return [...byN.values()].map(c => c.learnings.length ? { ...c, confirmed: true, decision: c.learnings.map(l => l.text).join('\n').slice(0, 700),
    text: (c.own ? c.own.slice(0, 450) + '\n' : '') + c.learnings.slice(0, 2).map(l => '[Maintainer decision ' + l.decided_at.slice(0, 10) + ' by @' + l.decider + '] #' + l.dup + ' was closed as a duplicate of #' + l.orig + '. Report #' + l.dup + ': ' + l.dup_title).join('\n') } : c).sort((a, b) => b.score - a.score);
}
async function decide(text, cs) {
  for (const c of cs) if (!c.filed) c.filed = truth.get(c.n)?.filed || '';
  for (const c of cs) if (!c.own && c.confirmed) { const t = truth.get(c.n); if (t) c.text = '#' + c.n + ' ' + t.title + '\n' + c.text; }
  const top5 = cs.slice(0, 5);
  const key = crypto.createHash('sha256').update(text + '|' + top5.map(c => c.n + ':' + c.text).join('|')).digest('hex').slice(0, 24);
  if (cache.has(key)) return { ...cache.get(key), cached: true };
  let v = await verify(text, cs, { k: 5 });
  const out = { match: v.match, confidence: v.confidence, why: v.why, tokens: v.usage?.total_tokens || 0 };
  cache.set(key, out); fs.appendFileSync(CACHE, JSON.stringify({ key, v: out }) + '\n');
  return out;
}
const ccache = new Map(fs.existsSync(outdir + '/confirm-cache.jsonl') ? fs.readFileSync(outdir + '/confirm-cache.jsonl', 'utf8').trim().split('\n').filter(Boolean).map(l => { const o = JSON.parse(l); return [o.n + '>' + o.o, o]; }) : []);
async function confirmLink(n, o) {
  const k = n + '>' + o; if (ccache.has(k)) return ccache.get(k);
  const a = BODIES?.[o], b = BODIES?.[n]; if (!a || !b) return { n, o, duplicate: false, why: 'no text', tokens: 0 };
  const c = await confirm({ n: o, ...a }, b); const out = { n, o, duplicate: c.duplicate, why: c.why, tokens: c.usage?.total_tokens || 0 };
  ccache.set(k, out); fs.appendFileSync(CCACHE_F(), JSON.stringify(out) + '\n'); return out;
}
for (const v of variants) {
  const outP = outdir + '/' + v + '.jsonl';
  const done = new Set(fs.existsSync(outP) ? fs.readFileSync(outP, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
  const todo = queries.filter(q => !done.has(q.n));
  console.error(v, 'todo', todo.length);
  let i = 0;
  await Promise.all(Array.from({ length: +(process.env.CONC || 8) }, async () => {
    while (i < todo.length) {
      const q = todo[i++]; const text = card(q.title, q.body);
      const cs = cands(v, q, text); if (!cs) continue;
      let d; try { d = await decide(text, cs); } catch (e) { console.error('verify fail', q.n, e.message.slice(0, 160)); continue; }
      const t = truth.get(q.n);
      const accept = t?.dup_of ? [...truth.values()].filter(x => x.cluster === t.cluster && x.n !== q.n && x.filed < q.filed).map(x => x.n) : [];
      const possible = d.match != null && d.confidence >= THRESHOLD ? d.match : null;
      let cf = null; if (possible != null && BODIES) { try { cf = await confirmLink(q.n, possible); } catch (e) { console.error('confirm fail', q.n, e.message.slice(0, 160)); continue; } }
      const linked = possible != null && (!BODIES || cf?.duplicate) ? possible : null;
      const lc = linked ? cs.find(c => c.n === linked) : null;
      fs.appendFileSync(outP, JSON.stringify({ n: q.n, filed: q.filed, system: v, positive: !!t?.dup_of, accept, top: cs.slice(0, 5).map(c => c.n), rank: cs.findIndex(c => accept.includes(c.n)),
        linked, possible, confirm_why: cf?.why ?? null, conf: d.confidence, proposed: d.match, why: d.why, correct: linked != null && accept.includes(linked), via_learning: lc?.learnings?.length ? lc.learnings.map(l => ({ dup: l.dup, decided_at: l.decided_at, decider: l.decider })) : null,
        learnings_seen: cs.learningsSeen ?? null, band: cs.band ?? null, tokens: d.tokens + (cf?.tokens || 0), cached: !!d.cached, bot_filed: !!t?.bot_filed }) + '\n');
    }
  }));
}
console.error('llm usage', JSON.stringify(usage));
