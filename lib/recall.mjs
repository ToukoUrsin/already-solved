// One candidate builder for the live desk and the replays, so what is measured is what is demoed.
// Inputs: Meko context_search buckets. memory = issue memories {issue, filed}; knowledge_base = promoted Learnings
// (one per real maintainer duplicate decision, dated). Nothing dated after asOf is used.
export const LEARN_RX = /Maintainer decision (\S+) by @(\S+): #(\d+) is a duplicate of #(\d+)/;
export function learningOf(item) {
  const md = item.metadata || {};
  if (md.learning && md.decided_at) return { orig: +md.issue, dup: +md.dup, decided_at: md.decided_at, decider: md.decider, id: item.id, text: item.text ?? item.memory, score: item.score };
  const m = LEARN_RX.exec(String(item.text ?? item.memory ?? item.chunk_text ?? item.content ?? ''));
  return m ? { orig: +m[4], dup: +m[3], decided_at: m[1], decider: m[2], id: item.id, text: item.text ?? item.memory ?? item.chunk_text ?? item.content, score: item.score ?? item.rerank_score } : null;
}
export function buildCandidates({ mem = [], kb = [] }, { asOf, n = null, learnings = true, exclude = [] }) {
  const byN = new Map();
  for (const m of mem) {
    const md = m.metadata || {}; const i = +md.issue;
    if (!i || md.learning || md.rejected_link || md.confirmed_link) continue;
    if (!(md.filed < asOf) || i === n || exclude.includes(i)) continue;
    const c = byN.get(i);
    if (!c) byN.set(i, { n: i, filed: md.filed, own: String(m.text ?? m.memory ?? ''), text: String(m.text ?? m.memory ?? ''), score: m.score ?? 0, memory_id: m.id, learnings: [] });
  }
  const used = [];
  if (learnings) for (const k of kb) {
    const l = learningOf(k); if (!l) continue;
    if (!(l.decided_at < asOf) || l.dup === n || l.orig === n || exclude.includes(l.orig)) continue;
    used.push(l);
    let c = byN.get(l.orig);
    if (!c) { c = { n: l.orig, filed: null, own: '', text: '', score: 0, learnings: [] }; byN.set(l.orig, c); }
    c.learnings.push(l); c.score = Math.max(c.score, l.score ?? 0);
  }
  const out = [...byN.values()].map(c => c.learnings.length ? { ...c, confirmed: true,
      decision: c.learnings.map(l => l.text).join('\n').slice(0, 700),
      text: (c.own ? c.own.slice(0, 450) + '\n' : '') + c.learnings.slice(0, 2).map(l => '[Maintainer decision ' + l.decided_at.slice(0, 10) + ' by @' + l.decider + '] ' + String(l.text).replace(LEARN_RX, '#$3 was closed as a duplicate of #$4').slice(0, 300)).join('\n') } : c)
    .sort((a, b) => b.score - a.score);
  return Object.assign(out, { learningsSeen: used.length });
}
