// Archivist, live: keeps team memory current. Every issue filed in yugabyte-db after the archive snapshot is written to Meko
// memory (one memory each, dated when filed), and the status ledger in AMP Postgres is refreshed for issues updated since.
// Runs at most every 15 minutes, in the background of a request; never blocks a check.
import { call, callSafe, DATAPACK } from './meko.mjs';
import { q } from './db.mjs';
import { card } from './card.mjs';
import { dupTarget } from './live.mjs';
export const SNAPSHOT = '2026-12-03T21:36:49Z';
const GH = 'https://api.github.com/repos/yugabyte/yugabyte-db/issues';
const H = { 'user-agent': 'already-solved', accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {}) };
// Meko Cloud Free caps memory adds (10K, about 9.2K used by the archive, Learnings and reviews), so live adds stop at a budget
// and keep room for maintainer reviews; issues past it are still in the status ledger and matched by keyword (lib/recent.mjs).
const BUDGET = +(process.env.SYNC_BUDGET || 400);
let running = null, lastTry = 0;
export function syncSoon() {
  if (process.env.SYNC === '0' || running || Date.now() - lastTry < 15 * 60e3) return running;
  lastTry = Date.now();
  running = sync().catch(e => console.error('sync', e.message)).finally(() => { running = null; });
  return running;
}
export async function syncState() {
  try { const r = await q("select v, at from sync_state where k='last_sync'"); return r.rows[0] ? { ...JSON.parse(r.rows[0].v), at: r.rows[0].at } : null; } catch { return null; }
}
async function sync() {
  await q('create table if not exists sync_state (k text primary key, v text, at timestamptz default now())');
  await q('create table if not exists synced_memories (number int primary key, memory_id text, at timestamptz default now())');
  const dups = [];
  const since = (await q("select v from sync_state where k='updated_since'")).rows[0]?.v || SNAPSHOT;
  let conv = null, added = 0, updated = 0, failed = 0, full = false, maxUpdated = since;
  for (let page = 1; page <= 10; page++) {
    const r = await fetch(GH + '?state=all&sort=updated&direction=asc&per_page=100&page=' + page + '&since=' + encodeURIComponent(since), { headers: H });
    if (!r.ok) throw new Error('GitHub ' + r.status);
    const list = await r.json();
    for (const d of list) {
      if (d.updated_at > maxUpdated) maxUpdated = d.updated_at;
      if (d.pull_request) continue;
      await q('insert into issues (number,title,body,url,author_assoc,labels,created_at,closed_at,state_reason) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (number) do update set title=excluded.title, closed_at=excluded.closed_at, state_reason=excluded.state_reason, labels=excluded.labels',
        [d.number, d.title, String(d.body || '').slice(0, 4000), d.html_url, d.author_association, (d.labels || []).map(l => l.name), d.created_at, d.closed_at, d.state_reason ? d.state_reason.toUpperCase() : null]);
      updated++;
      if (d.state_reason === 'duplicate' && d.closed_at > SNAPSHOT) dups.push(d);
      if (d.created_at <= SNAPSHOT) continue;
      if ((await q('select 1 from synced_memories where number=$1', [d.number])).rows.length) continue;
      if ((await q('select count(*)::int c from synced_memories')).rows[0].c >= BUDGET) { full = true; continue; }
      conv ||= (await call('conversation_create', { agent_id: 'archivist', datapack_id: DATAPACK, title: 'archivist: add issues filed since ' + since.slice(0, 16) })).id;
      let m; try { m = await callSafe('memory_add', { text: card(d.title, d.body || '', d.number), conversation_id: conv, agent_id: 'archivist', datapack_id: DATAPACK, metadata: JSON.stringify({ issue: d.number, filed: d.created_at }) }, 'text'); }
      catch (e) { console.error('sync memory_add', d.number, e.message.slice(0, 120)); failed++; continue; }
      await q('insert into synced_memories (number, memory_id) values ($1,$2) on conflict do nothing', [d.number, m.results?.[0]?.id || m.id || null]);
      added++;
    }
    if (list.length < 100) break;
  }
  const learned = await curate(dups);
  const total = (await q('select count(*)::int c, max(number) m from synced_memories')).rows[0];
  const ledger = (await q('select count(*)::int c, max(number) m from issues where created_at > $1', [SNAPSHOT])).rows[0];
  await q("insert into sync_state (k, v) values ('updated_since', $1) on conflict (k) do update set v=excluded.v, at=now()", [maxUpdated]);
  await q("insert into sync_state (k, v) values ('last_sync', $1) on conflict (k) do update set v=excluded.v, at=now()", [JSON.stringify({ added, updated, failed, since_snapshot: total.c, newest: total.m, memory_full: full, learnings_added: learned, ledger_since_snapshot: ledger.c, ledger_newest: ledger.m })]);
  console.error('sync', { added, updated, learned, total });
}
// Curator, live: a maintainer who closes an issue as a duplicate with a "Duplicate of #N" comment is a new real decision.
// It is written to Meko in the same dated form as the archived Learnings and promoted to collective memory, so the next
// similar report sees it. Only when the original is in team memory (filed since 2025-04-01); never a visitor's review.
const LEARN_BUDGET = +(process.env.LEARN_BUDGET || 100);
export async function curate(dups) {
  await q('create table if not exists synced_learnings (dup int primary key, orig int, memory_id text, decided_at text, decider text, promoted boolean default false, at timestamptz default now())');
  let n = 0; const ids = []; let conv = null;
  for (const d of dups) {
    if ((await q('select 1 from synced_learnings where dup=$1', [d.number])).rows.length) continue;
    if ((await q('select count(*)::int c from synced_learnings')).rows[0].c >= LEARN_BUDGET) break;
    const t = await dupTarget(d.number); if (!t?.dup_of || t.dup_of === d.number) continue;
    const o = (await q('select title, created_at from issues where number=$1', [t.dup_of])).rows[0];
    if (!o || new Date(o.created_at) < new Date('2025-04-01')) continue;
    conv ||= (await call('conversation_create', { agent_id: 'curator', datapack_id: DATAPACK, title: 'curator: new maintainer duplicate decisions -> Learnings' })).id;
    const own = (await q('select body from issues where number=$1', [d.number])).rows[0]?.body || '';
    // the decided report's own words go with the decision, so a later report of the same problem in other words recalls it
    const text = 'Maintainer decision ' + t.decided_at + ' by @' + t.decider + ': #' + d.number + ' is a duplicate of #' + t.dup_of + '. Original #' + t.dup_of + ': ' + o.title + '. Report #' + d.number + ': ' + card(d.title, own).slice(0, 600);
    let m; try { m = await callSafe('memory_add', { text, conversation_id: conv, agent_id: 'curator', datapack_id: DATAPACK, metadata: JSON.stringify({ issue: t.dup_of, dup: d.number, decided_at: t.decided_at, decider: t.decider, learning: true, filed: t.decided_at }) }, 'text'); }
    catch (e) { console.error('curate memory_add', d.number, e.message.slice(0, 120)); continue; }
    const id = m.results?.[0]?.id || m.id || null; if (id) ids.push(id);
    await q('insert into synced_learnings (dup, orig, memory_id, decided_at, decider) values ($1,$2,$3,$4,$5) on conflict do nothing', [d.number, t.dup_of, id, t.decided_at, t.decider]);
    n++;
  }
  if (ids.length) {
    await new Promise(s => setTimeout(s, 8000));
    try { await call('memory_promote', { memory_ids: ids, conversation_id: conv, agent_id: 'curator', datapack_id: DATAPACK }); await q('update synced_learnings set promoted=true where memory_id = any($1)', [ids]); }
    catch (e) { console.error('curate promote', e.message.slice(0, 160)); }
  }
  return n;
}
