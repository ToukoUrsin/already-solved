// Plain BM25 over issue cards: the strongest naive baseline (same text, same time cutoff, no Meko).
const STOP = new Set('the a an and or of to in on for is are was were be been with when while this that it its at by from as not no but if then than into via can could should would will we i you they he she our your their there here have has had do does did so such also only just any all some more most other over under up down out about after before between both each few how what which who why where yb yugabyte yugabytedb issue description type please confirm sensitive information jira link db'.split(' '));
export const tokenize = s => (String(s).toLowerCase().match(/[a-z0-9_]{2,}/g) || []).filter(t => !STOP.has(t));
export class BM25 {
  constructor(docs, { k1 = 1.2, b = 0.75 } = {}) {
    this.k1 = k1; this.b = b; this.docs = docs; this.tf = []; this.df = new Map(); let total = 0;
    for (const d of docs) { const toks = tokenize(d.text); total += toks.length; const m = new Map(); for (const t of toks) m.set(t, (m.get(t) || 0) + 1); this.tf.push({ m, len: toks.length }); for (const t of m.keys()) this.df.set(t, (this.df.get(t) || 0) + 1); }
    this.avg = total / Math.max(1, docs.length); this.N = docs.length;
  }
  search(query, { before, exclude, k = 10 } = {}) {
    const qt = [...new Set(tokenize(query))]; const scores = [];
    for (let i = 0; i < this.N; i++) {
      const d = this.docs[i]; if (before && d.filed >= before) continue; if (exclude && d.n === exclude) continue;
      const { m, len } = this.tf[i]; let s = 0;
      for (const t of qt) { const f = m.get(t); if (!f) continue; const df = this.df.get(t); const idf = Math.log(1 + (this.N - df + 0.5) / (df + 0.5)); s += idf * f * (this.k1 + 1) / (f + this.k1 * (1 - this.b + this.b * len / this.avg)); }
      if (s > 0) scores.push([s, i]);
    }
    scores.sort((a, b) => b[0] - a[0]);
    return scores.slice(0, k).map(([score, i]) => ({ ...this.docs[i], score }));
  }
}
