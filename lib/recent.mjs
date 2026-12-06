// Issues filed after the newest one in team memory (past the live memory budget, or not synced yet), matched by keyword
// from the AMP status ledger so a brand-new duplicate is still found. The recall agent and the second check decide as usual.
import { q } from './db.mjs';
import { BM25 } from './bm25.mjs';
import { card } from './card.mjs';
import { SNAPSHOT } from './sync.mjs';
let cache = null;
async function index() {
  if (cache && Date.now() - cache.at < 10 * 60e3) return cache;
  let rows = [];
  try { rows = (await q('select i.number n, i.title, i.body, i.created_at from issues i left join synced_memories s on s.number = i.number where i.created_at > $1 and s.number is null order by i.number', [SNAPSHOT])).rows; } catch { rows = []; }
  const docs = rows.map(r => ({ n: r.n, filed: r.created_at.toISOString(), title: r.title, text: card(r.title, r.body || '', r.n) }));
  cache = { at: Date.now(), docs, bm: docs.length ? new BM25(docs) : null };
  return cache;
}
export async function recentCandidates(text, { asOf, n = null, k = 2 } = {}) {
  const ix = await index();
  if (!ix.bm) return { pool: 0, hits: [] };
  const hits = ix.bm.search(text, { before: asOf, exclude: n, k }).filter(h => h.score >= 15) // calibrated on 11 pasted test reports: true repeats scored 21-99, unrelated issues under 11;
  return { pool: ix.docs.length, hits: hits.map(h => ({ n: h.n, filed: h.filed, own: h.text, text: h.text, score: 0, recent: true, learnings: [] })) };
}
