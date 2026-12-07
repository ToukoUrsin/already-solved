// Issues a report cites itself ("#9915 happens again", an issue link): the desk reads them as candidates even when they predate
// team memory, but only if they were filed before the report. Desk only; the pre-registered ledger method does not use this.
import { q } from './db.mjs';
import { card } from './card.mjs';
const RX = /(?:^|[^\w/&])#(\d{3,6})\b(?!\s+(?:0x|in\s))|github\.com\/yugabyte\/yugabyte-db\/issues\/(\d{3,6})/gi; // not backtrace frames ("#10 0x...")
export function citedNumbers(text, self = null) {
  const out = []; let m; RX.lastIndex = 0;
  while ((m = RX.exec(String(text || ''))) && out.length < 3) { const n = +(m[1] || m[2]); if (n && n !== self && !out.includes(n)) out.push(n); }
  return out;
}
export async function citedCandidates(body, { asOf, n = null, fetchIssue } = {}) {
  const nums = citedNumbers(body, n); const hits = [];
  for (const k of nums) {
    let d = null;
    try { const x = (await q('select number,title,body,created_at from issues where number=$1', [k])).rows[0]; if (x) d = { n: x.number, title: x.title, body: x.body || '', filed: x.created_at.toISOString() }; } catch {}
    if (!d && fetchIssue) { try { const g = await fetchIssue(k); d = { n: g.n, title: g.title, body: g.body, filed: g.filed }; } catch {} }
    if (!d || !(d.filed < asOf)) continue;
    const t = card(d.title, d.body, d.n);
    hits.push({ n: d.n, filed: d.filed, own: t, text: '[The report itself cites #' + d.n + '] ' + t, score: 0, cited: true, learnings: [] });
  }
  return hits;
}
