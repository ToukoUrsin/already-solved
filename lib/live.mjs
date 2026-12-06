// Live strip: the newest yugabyte-db issues, each called by the desk once, timestamped in the desk's AMP Postgres ledger
// before any maintainer decision exists; the outcome is read back from GitHub later. Plus the promoted Learnings list.
import fs from 'node:fs';
import { q } from './db.mjs';
import { call, DATAPACK } from './meko.mjs';
import { learningOf } from './recall.mjs';
const DAILY = +(process.env.LIVE_DAILY || 5); // ~40 days to judging x 5 stays inside the memory_search allowance
const GH = { 'user-agent': 'already-solved', accept: 'application/vnd.github+json' };
let listCache = null, running = false;
async function newest() {
  if (listCache && Date.now() - listCache.at < 600e3) return listCache.v;
  const r = await fetch('https://api.github.com/repos/yugabyte/yugabyte-db/issues?state=all&sort=created&direction=desc&per_page=30', { headers: GH });
  if (!r.ok) { if (listCache) return listCache.v; throw new Error('github ' + r.status); }
  const v = (await r.json()).filter(d => !d.pull_request).map(d => ({ n: d.number, title: d.title, body: d.body || '', filed: d.created_at, url: d.html_url, state: d.state, state_reason: d.state_reason, closed_at: d.closed_at }));
  listCache = { at: Date.now(), v }; return v;
}
const dupCache = new Map();
export async function dupTarget(n) { // "Duplicate of #N" in a maintainer comment, read once per closed-as-duplicate issue
  if (dupCache.has(n)) return dupCache.get(n);
  const r = await fetch('https://api.github.com/repos/yugabyte/yugabyte-db/issues/' + n + '/comments?per_page=50', { headers: GH });
  let t = null; if (r.ok) for (const c of await r.json()) { if (/\[bot\]$|^(yugabyte-ci|yb-agentk-dev)$/.test(c.user?.login || '')) continue; const m = /dup(?:licate|e)?\s+of\s+(?:issue\s+)?(?:https:\/\/github\.com\/yugabyte\/yugabyte-db\/issues\/|#)(\d+)/i.exec(c.body || ''); if (m) { t = { dup_of: +m[1], decided_at: c.created_at, decider: c.user?.login }; } }
  dupCache.set(n, t); return t;
}
async function callNew(list, triage) {
  if (running) return; running = true;
  try {
    const today = (await q("select count(*)::int c from tickets where source like 'live#%' and created_at > now() - interval '1 day'")).rows[0].c;
    let budget = Math.max(0, DAILY - today);
    const seen = new Set((await q("select issue_number from tickets where source like 'live#%' and issue_number = any($1)", [list.map(x => x.n)])).rows.map(r => r.issue_number));
    for (const d of list) {
      if (!budget) break; if (seen.has(d.n) || d.state === 'closed') continue; // only issues still open when the desk first sees them
      if (Date.now() - new Date(d.filed) > 3 * 86400e3) continue;
      try { await triage({ title: d.title, body: d.body, n: d.n, filed: d.filed, url: d.url, source: 'live' }, { force: true }); budget--; } catch (e) { console.error('live triage', d.n, e.message); break; }
    }
  } finally { running = false; }
}
export async function live(triage) {
  const list = await newest();
  callNew(list, triage).catch(e => console.error('live', e.message));
  const rows = (await q("select issue_number n, title, verdict, match_number, confidence, created_at called_at, id from tickets where source like 'live#%' order by id desc limit 12")).rows;
  const byN = new Map(list.map(d => [d.n, d]));
  const items = [];
  for (const r of rows) {
    const g = byN.get(r.n); let outcome = null;
    if (g?.state === 'closed') outcome = { state_reason: g.state_reason, closed_at: g.closed_at, ...(g.state_reason === 'duplicate' ? await dupTarget(r.n) : {}) };
    items.push({ n: r.n, title: r.title, filed: g?.filed || null, verdict: r.verdict, match: r.match_number, confidence: r.confidence, called_at: r.called_at, ticket: r.id, outcome });
  }
  const total = (await q("select count(*)::int c from tickets where source like 'live#%'")).rows[0].c;
  return { items, total, daily_cap: DAILY };
}
// Promoted Learnings: read from Meko collective memory (cached 1 h); the bundled decision list fills in titles
const ALL = JSON.parse(fs.readFileSync(new URL('./learnings.all.json', import.meta.url), 'utf8'));
const byDup = new Map(ALL.map(l => [l.dup, l]));
let lc = null, lconv = null;
export async function learnings() {
  if (lc && Date.now() - lc.at < 3600e3) return lc.v;
  let items = [], source = 'meko';
  try {
    lconv ||= (await call('conversation_create', { agent_id: 'monitor', datapack_id: DATAPACK, title: 'desk: list promoted Learnings' })).id;
    for (let page = 1; page <= 3; page++) {
      const r = await call('memory_get_all', { conversation_id: lconv, datapack_id: DATAPACK, promoted: true, page, page_size: 100 });
      const arr = r.results || r.memories || r.items || [];
      for (const m of arr) { const l = learningOf({ ...m, text: m.memory ?? m.text ?? m.content }); if (l) items.push({ ...(byDup.get(l.dup) || {}), dup: l.dup, orig: l.orig, decided_at: l.decided_at, decider: l.decider, memory_id: m.id }); }
      if (arr.length < 100) break;
    }
  } catch (e) { console.error('learnings', e.message); source = 'bundled'; }
  if (!items.length) { source = 'bundled'; items = ALL.filter(l => l.orig_filed >= '2025-04-01'); }
  items.sort((a, b) => String(b.decided_at).localeCompare(String(a.decided_at)));
  const miss = [...new Set(items.slice(0, 40).filter(i => !i.dup_title || !i.orig_title).flatMap(i => [i.dup, i.orig]))];
  if (miss.length) try { const t = new Map((await q('select number, title from issues where number = any($1)', [miss])).rows.map(r => [r.number, r.title])); for (const i of items) { i.dup_title ||= t.get(i.dup); i.orig_title ||= t.get(i.orig); } } catch {}
  const v = { total: ALL.length, promoted: items.length, source, deciders: new Set(items.map(i => i.decider)).size, items: items.slice(0, 40).map(i => ({ dup: i.dup, dup_title: i.dup_title, orig: i.orig, orig_title: i.orig_title, decided_at: i.decided_at, decider: i.decider })) };
  lc = { at: Date.now(), v }; return v;
}
