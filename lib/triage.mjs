// The desk: intake step -> Meko memory_search + knowledgebase_search -> AMP status ledger -> recall agent -> Meko conversation log.
// Humans govern memory: confirm (curator memory_add), reject (negative memory_add), supply the right link on an escalation, undo.
import crypto from 'node:crypto';
import { call, callSafe, DATAPACK } from './meko.mjs';
import { q } from './db.mjs';
import { verify, verifyRepeat, onTopic } from './verify.mjs';
import { confirm } from './confirm.mjs';
import { card, clean } from './card.mjs';
import { buildCandidates, learningOf } from './recall.mjs';
import { scope } from './scope.mjs';
import { syncSoon } from './sync.mjs';
import { recentCandidates } from './recent.mjs';
import { citedCandidates, citedNumbers, sameTitleCandidates } from './refs.mjs';
import { dupTarget } from './live.mjs';
// Postgres text/jsonb reject NUL and lone surrogates (pasted logs can hold both)
const pgSafe = s => String(s).replace(/\u0000/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
const pgJson = x => JSON.stringify(x, (k, v) => typeof v === 'string' ? pgSafe(v) : v);
import docs from './docs.json' with { type: 'json' };
export const THRESHOLD = +(process.env.LINK_THRESHOLD || 0.9);
const REMEMBER_SCORE = +(process.env.REMEMBER_SCORE || 0.8); // a promoted maintainer decision is tried first only if Meko ranks it this high, or its original is already a top candidate
const LIVE_CAP = +(process.env.LIVE_SEARCH_CAP || 700); // Meko Cloud Free: 1,000 lifetime memory_search calls
const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 24);
const err = (m, extra = {}) => Object.assign(new Error(m), { user: true, ...extra });
// a report that shows the problem on a build that already has the fix (CI on master, sanitizer lanes, "again")
const POST_FIX = /\b(on|in|with|from) (master|nightly|the main branch)\b|\b(asan|tsan|ubsan)\b|failing again|fails again|regress|still (happens|fails|failing|reproduces)|\bbuild [0-9a-f]{7,}\b/i;

const ghCache = new Map(); // issue number -> { at, v }: GitHub's unauthenticated API allows 60 calls an hour per IP, shared on Fly
async function fromLedger(n) { // the issue as the desk's own status ledger (AMP Postgres, kept current by the sync) holds it
  const x = (await q('select number,title,body,url,created_at,closed_at,state_reason from issues where number=$1', [n])).rows[0];
  if (!x) return null;
  return { n: x.number, title: x.title, body: x.body || '', filed: x.created_at.toISOString(), url: x.url || 'https://github.com/yugabyte/yugabyte-db/issues/' + n, state: x.closed_at ? 'closed' : 'open', state_reason: x.state_reason ? String(x.state_reason).toLowerCase() : null, closed_at: x.closed_at ? x.closed_at.toISOString() : null, from: 'ledger' };
}
export async function fetchIssue(n) {
  const c = ghCache.get(n); if (c && Date.now() - c.at < 600e3) return c.v;
  let r = null;
  try { r = await fetch('https://api.github.com/repos/yugabyte/yugabyte-db/issues/' + n, { headers: { 'user-agent': 'already-solved', accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {}) }, signal: AbortSignal.timeout(6000) }); } catch {}
  if (r?.status === 404) throw err('Issue #' + n + ' does not exist in yugabyte/yugabyte-db.');
  if (!r?.ok) { // rate-limited or down: fall back to the ledger copy
    const l = await fromLedger(n).catch(() => null);
    if (l) { ghCache.set(n, { at: Date.now() - 480e3, v: l }); return l; }
    throw err('GitHub did not answer' + (r ? ' (' + r.status + ')' : '') + ' and the desk has no copy of #' + n + ' yet. Paste the title and description instead.');
  }
  const d = await r.json();
  if (d.pull_request) throw err('#' + n + ' is a pull request, not an issue.');
  const v = { n: d.number, title: d.title, body: d.body || '', filed: d.created_at, url: d.html_url, state: d.state, state_reason: d.state_reason || null, closed_at: d.closed_at || null };
  ghCache.set(n, { at: Date.now(), v }); if (ghCache.size > 500) ghCache.delete(ghCache.keys().next().value);
  return v;
}

export async function statusAsOf(numbers, asOf) {
  if (!numbers.length) return new Map();
  const r = await q('select number,title,url,created_at,closed_at,state_reason,closer_kind,closer_number,closer_title,labels,dup_of,dup_at from issues where number = any($1)', [numbers]);
  const m = new Map();
  for (const x of r.rows) {
    const closedBefore = x.closed_at && x.closed_at.toISOString() < asOf;
    let status = 'open', fix = null;
    if (closedBefore && x.state_reason === 'COMPLETED') { status = 'fixed'; if (x.closer_kind === 'PullRequest') fix = { pr: x.closer_number, title: x.closer_title }; else if (x.closer_kind === 'Commit') fix = { commit: x.closer_title }; }
    else if (closedBefore) status = 'closed';
    const dupOf = x.dup_of && x.dup_at && x.dup_at.toISOString() < asOf ? x.dup_of : null; // only if maintainers had said so by then
    m.set(x.number, { n: x.number, title: x.title, url: x.url, filed: x.created_at.toISOString(), closed: closedBefore ? x.closed_at.toISOString() : null, status, fix, labels: x.labels, dup_of: dupOf, dup: !!(closedBefore && x.state_reason === 'DUPLICATE') });
  }
  return m;
}

// what the tracker says about a checked issue today (the verdict above is as of its filing time)
async function todayOf(n, g) {
  try {
    if (!g.state) { const f = await fetchIssue(n); g = { state: f.state, state_reason: f.state_reason, closed_at: f.closed_at }; }
    const t = { state: g.state, reason: g.state_reason, closed: g.closed_at, dup_of: null, decider: null };
    if (g.state === 'closed' && /duplicate/i.test(g.state_reason || '')) {
      const row = (await q('select dup_of from issues where number=$1', [n])).rows[0];
      if (row?.dup_of) t.dup_of = row.dup_of; else { const d = await dupTarget(n); if (d) { t.dup_of = d.dup_of ?? d.orig ?? d.n ?? null; t.decider = d.decider || null; } }
    }
    return t;
  } catch { return null; }
}
// a checked issue that maintainers have already decided on GitHub: lead with their decision, keep the desk's as-of-filing answer beside it
async function withToday(r, n, g) {
  if (!n) return r;
  const t = await todayOf(n, g || {}); if (!t) return r;
  const d = (t.closed || '').slice(0, 10);
  const decided = t.state === 'closed' && (/duplicate/i.test(t.reason || '') ? 'A maintainer closed #' + n + ' as a duplicate' + (t.dup_of ? ' of #' + t.dup_of : '') + (d ? ' on ' + d : '') : /completed/i.test(t.reason || '') ? '#' + n + ' itself was closed as completed' + (d ? ' on ' + d : '') : null);
  if (!decided) return { ...r, today: t };
  const asFiled = r.answer_as_filed || r.answer;
  return { ...r, today: { ...t, decided: true }, answer_as_filed: asFiled, answer: 'Already decided on GitHub: ' + decided + '. On the day it was filed the desk answered: ' + asFiled };
}
async function liveSearchesUsed() { const r = await q("select count(*)::int c from agent_events where action='memory_search'"); return r.rows[0].c; }
const docOf = k => { const t = String(k.chunk_text || k.content || k.text || k.memory || ''); const title = (t.match(/^Document:\s*(.+)$/m) || [])[1]?.trim() || k.filename || null; const section = (t.match(/^Section:\s*(.+)$/m) || [])[1]?.trim() || '';
  return { title, section: section.split(' > ').slice(-1)[0], text: t.replace(/^(Document|Section):.*$/gm, '').trim().slice(0, 260), url: title && docs[title] || null, score: k.rerank_score ?? k.score ?? null }; };

export async function getTicket(id, g = {}) {
  const t = (await q('select * from tickets where id=$1', [id])).rows[0];
  if (!t) throw err('No such ticket.');
  const rv = (await q('select at, action, issue, memory_id, reviewer from reviews where ticket_id=$1 order by id', [id])).rows;
  const pasted = !t.issue_number;
  return withToday({ ...t.trace, ticket: t.id, review: t.review, memory_id: t.memory_id, reviews: rv, cached: true, saved_at: t.created_at, body: pasted ? t.body : undefined, query: pasted ? { ...t.trace.query, title: t.trace.query?.title } : t.trace.query }, t.issue_number, g);
}

export async function triage({ title, body, n = null, filed = null, url = null, source = 'paste', state = null, state_reason = null, closed_at = null }, { force = false, exclude = [], ignoreMemories = [], noLearningFor = [], visitor = null } = {}) {
  title = pgSafe(title).replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, ' '); body = pgSafe(body ?? '').replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, ' ');
  const trace = []; const step = (agent, action, detail, t0) => trace.push({ agent, action, ms: Date.now() - t0, ...detail });
  const asOf = filed || new Date().toISOString();
  const text = card(title, body);
  const sameTitle = await sameTitleCandidates(title, { asOf, n }).catch(() => []);
  const key = hash(text + '|' + asOf.slice(0, 10) + '|' + (n || '') + (citedNumbers(body, n).length ? '|cites' : '') + (sameTitle.length ? '|same' : '') + '|a2'); // a2: answers name the agent's own pick. Runs saved before cited issues were read are not reused for reports that cite one
  if (source === 'paste') { // screen pasted text before spending a Meko search on it
    if (/ignore (all |any |your )?(previous |prior |above )?instructions|^\s*system\s*:|respond with (the )?verdict/im.test(title + '\n' + body)) throw err('This reads as instructions to the desk, not a bug report, so nothing was checked. Paste the error message, the YugabyteDB version and the steps to reproduce.');
    const sc = await scope(title, body);
    if (sc.kind === 'other' && !sc.product) throw err('This does not read as a YugabyteDB bug report, so nothing was checked. Add the error message, the YugabyteDB version and the steps to reproduce.');
    if (sc.kind === 'other') throw err('This reads as a report about ' + (sc.product || 'another product') + ', not YugabyteDB, so yugabyte-db\'s memory has nothing to compare it with. If it also happens on YugabyteDB, add the YugabyteDB version and how you ran it.');
    if (sc.kind === 'vague') throw err('Too little to match: "' + title.slice(0, 60) + '" fits many earlier reports, so the desk will not guess. Add the error message, the YugabyteDB version and the steps to reproduce.');
  }
  if (!force) { // reuse a saved run only if no maintainer has reviewed anything since (reviews change memory)
    const cached = await q("select t.* from tickets t where source like $1 and not exists (select 1 from reviews r where r.at > t.created_at) and coalesce(t.trace->'remembered'->>'kind', '') <> 'yours' order by id desc limit 1", ['%#' + key]);
    if (cached.rows[0]) return { ...(await getTicket(cached.rows[0].id, { state, state_reason, closed_at })), cached: true };
  }
  let t0 = Date.now();
  syncSoon(); // keeps team memory current with issues filed since the archive snapshot (background)
  t0 = Date.now();
  if (await liveSearchesUsed() >= LIVE_CAP) throw err('The free Meko quota set aside for live searches is used up. The examples above still replay their recorded runs.', { quota: true });
  const conv = (await callSafe('conversation_create', { agent_id: 'intake', datapack_id: DATAPACK, title: (n ? '#' + n + ' ' : 'pasted: ') + title.slice(0, 80), metadata: JSON.stringify({ asOf, source }) }, 'title')).id;
  step('Intake', 'opened a ticket conversation in Meko', { tool: 'conversation_create', id: conv.slice(0, 8) }, t0);

  t0 = Date.now();
  // memory_search + knowledgebase_search (Meko Cloud Free caps context_search at 1,000 lifetime calls; the backfill used them up)
  const [ms, ks] = await Promise.all([
    callSafe('memory_search', { query: text.slice(0, 900), conversation_id: conv, agent_id: 'intake', datapack_id: DATAPACK, limit: 50 }, 'query'),
    callSafe('knowledgebase_search', { query: text.slice(0, 900), conversation_id: conv, agent_id: 'intake', datapack_id: DATAPACK, limit: 10 }, 'query').catch(() => ({ results: [] })),
  ]).catch(e => { if (e.quota) throw err('The free Meko quota for live searches is used up. The examples above still replay their recorded runs.', { quota: true }); throw e; });
  const r = { results: { memory: ms.results || [], knowledge_base: ks.results || [] }, match_quality: null };
  const mem = (r.results?.memory || []).filter(m => !ignoreMemories.includes(m.id));
  const kbAll = r.results?.knowledge_base || r.results?.knowledgebase || [];
  const learnHits = kbAll.filter(k => { const l = learningOf(k); return l && !noLearningFor.includes(l.dup) && !ignoreMemories.includes(k.id); }); // promoted Learnings: real maintainer duplicate decisions, dated
  const kb = kbAll.filter(k => !learningOf(k)).map(docOf).filter((d, i, a) => d.title && (d.score == null || d.score >= 0.85) && a.findIndex(x => x.title === d.title) === i).slice(0, 2);
  // negative memories: a maintainer said a report like this is NOT #N
  // a human decision only counts from the moment it was made (no peeking at later reviews when replaying the past)
  const decidedAt = m => m.metadata?.confirmed_at || '2026-12-03T00:00:00Z';
  const rejections = mem.filter(m => m.metadata?.rejected_link && decidedAt(m) < asOf);
  const hardNo = new Set(rejections.filter(m => m.metadata?.report_key === key).map(m => m.metadata.issue));
  // the review log is the record for this exact report (Meko indexes a new memory with a short delay)
  for (const x of (await q("select distinct r.issue from reviews r join tickets t on t.id = r.ticket_id where t.trace->>'key' = $1 and t.review = 'rejected' and r.action = 'reject' and r.issue is not null", [key])).rows) hardNo.add(x.issue);
  // any issue a maintainer rejected for this or a similar report is never auto-linked: a human decides
  // a visitor's rejection binds only that exact report; on similar reports the recall agent reads it as a note (a stranger cannot block a link for everyone)
  const disputedSet = new Set([...hardNo]);
  // same candidate builder as the replays (lib/recall.mjs): issue memories filed before this report + Learnings decided before it
  const plain = mem.filter(m => !m.metadata?.rejected_link && !m.metadata?.confirmed_link);
  let cands = buildCandidates({ mem: plain, kb: learnHits }, { asOf, n, exclude });
  const learningsSeen = cands.learningsSeen;
  // desk visitors' confirmations are private proposals, never institutional truth: the agent sees them as notes only
  const proposals = mem.filter(m => m.metadata?.confirmed_link && decidedAt(m) < asOf).slice(0, 2).map(m => 'A desk visitor (not a maintainer) proposed that a similar report is the same as #' + m.metadata.issue + ': ' + String(m.memory).slice(0, 200));
  const confirmedSet = new Set(cands.filter(c => c.confirmed).map(c => c.n));
  const before = mem.length - rejections.length - plain.filter(m => !(m.metadata?.filed < asOf)).length;
  const droppedFuture = plain.filter(m => m.metadata?.filed && !(m.metadata.filed < asOf)).length, inferred = plain.filter(m => !m.metadata?.filed).length; cands = cands.filter(c => !hardNo.has(c.n));
  step('Meko', 'memory_search + knowledgebase_search over team memory, Learnings and docs', { tool: 'memory_search', band: r.match_quality, returned: mem.length, kept: Math.min(cands.length, mem.length), dropped_future: droppedFuture, inferred, kb: kb.length, learnings: learningsSeen, confirmed: confirmedSet.size, rejected: disputedSet.size, tokens_saved: r.token_savings?.tokens_saved }, t0);
  await q("insert into agent_events (agent, action, detail) values ('intake','memory_search',$1)", [{ kb: kb.length }]);

  // issues filed after the newest one in team memory, by keyword from the status ledger (appended after Meko's top 5)
  t0 = Date.now();
  const rc = await recentCandidates(text, { asOf, n }).catch(() => ({ pool: 0, hits: [] }));
  const recent = rc.hits.filter(h => !cands.some(c => c.n === h.n) && !hardNo.has(h.n));
  if (rc.pool) step('Status ledger', 'keyword match over ' + rc.pool + ' issues filed since team memory was last updated' + (recent.length ? ', added ' + recent.map(h => '#' + h.n).join(', ') : ', none close'), { tool: 'AMP Postgres' }, t0);
  // issues the report cites itself, read first (desk only)
  t0 = Date.now();
  const citedOnly = (await citedCandidates(body, { asOf, n, fetchIssue }).catch(() => [])).filter(h => !hardNo.has(h.n));
  const cited = [...citedOnly, ...sameTitle.filter(h => !hardNo.has(h.n) && !citedOnly.some(c => c.n === h.n))];
  if (citedOnly.length) step('Status ledger', 'the report cites ' + citedOnly.map(h => '#' + h.n).join(', ') + ': read as a candidate', { tool: 'AMP Postgres' }, t0);
  if (cited.some(h => h.same)) step('Status ledger', cited.filter(h => h.same).map(h => '#' + h.n).join(', ') + ' was filed earlier with the same title: read as a candidate', { tool: 'AMP Postgres' }, t0);
  cands = [...cited, ...cands.filter(c => !cited.some(h => h.n === c.n)).slice(0, 5), ...recent, ...cands.filter(c => !cited.some(h => h.n === c.n)).slice(5)];
  const K = 5 + cited.length + recent.length;
  t0 = Date.now();
  const st = await statusAsOf(cands.slice(0, 8).map(c => c.n), asOf);
  for (const c of cands.slice(0, 8)) { const s = st.get(c.n); if (!s) continue; if (!c.filed) c.filed = s.filed; if (!c.own && c.confirmed) c.text = '#' + c.n + ' ' + s.title + '\n' + c.text; } // a Learning whose original was not itself retrieved
  step('Status ledger', 'read status as of ' + asOf.slice(0, 10) + ' from Meko AMP Postgres', { tool: 'AMP Postgres' }, t0);

  // Never solve it twice: a decision already made about a report like this one, recalled by Meko (your own confirmation on this desk,
  // or a real maintainer's duplicate decision promoted as a Learning). The agent checks that one decision first and reads nothing else if it holds.
  const notes = [...rejections.filter(m => !hardNo.has(m.metadata.issue)).slice(0, 3).map(m => 'A reviewer rejected linking a similar report to #' + m.metadata.issue + ': ' + String(m.memory).slice(0, 200)), ...proposals];
  const top5 = new Set(cands.slice(0, K).map(c => c.n));
  const mine = visitor ? mem.filter(m => m.metadata?.confirmed_link && m.metadata?.visitor === visitor && decidedAt(m) < asOf && +m.metadata.issue !== n && !hardNo.has(+m.metadata.issue)) : [];
  const decided = learnHits.map(k => ({ k, l: learningOf(k) })).filter(x => x.l && x.l.decided_at < asOf && x.l.orig !== n && x.l.dup !== n && !hardNo.has(x.l.orig) && (top5.has(x.l.orig) || (x.k.rerank_score ?? x.k.score ?? 0) >= REMEMBER_SCORE));
  const remembered = mine[0] ? { kind: 'yours', n: +mine[0].metadata.issue, at: mine[0].metadata.confirmed_at || null, memory_id: mine[0].id, text: String(mine[0].memory ?? mine[0].text ?? '') }
    : decided[0] ? { kind: 'maintainer', n: decided[0].l.orig, dup: decided[0].l.dup, at: decided[0].l.decided_at, decider: decided[0].l.decider || null, memory_id: decided[0].l.id, text: String(decided[0].l.text || '') } : null;
  let v = null, fastHit = false, fastUsage = null;
  if (remembered) {
    t0 = Date.now();
    if (!st.has(remembered.n)) for (const [k, x] of await statusAsOf([remembered.n], asOf)) st.set(k, x);
    const o = await fromLedger(remembered.n).catch(() => null);
    const fv = await verifyRepeat(text, { n: remembered.n, decision: remembered.text, own: o ? card(o.title, o.body) : (st.get(remembered.n)?.title || '') });
    fastUsage = fv.usage; fastHit = !!(fv.match && fv.confidence >= THRESHOLD);
    step('Remembered decision', (remembered.kind === 'yours' ? 'Meko recalled your confirmation' : 'Meko recalled a maintainer decision (#' + remembered.dup + ' → #' + remembered.n + ')') + ': checked only #' + remembered.n + (fastHit ? ', same problem: nothing else read' : ', not this report: read the full list'), { tool: 'LLM', confidence: fv.confidence, tokens: fv.usage?.total_tokens || 0, read: 1 }, t0);
    if (fastHit) v = fv;
  }
  if (!v) {
    t0 = Date.now();
    v = await verify(text, cands, { k: K, notes });
    step('Recall agent', 'read the top ' + Math.min(K, cands.length) + ' candidates' + (v.match ? ', proposed #' + v.match : ', no match'), { tool: 'LLM', confidence: v.confidence, tokens: v.usage?.total_tokens || 0, read: Math.min(K, cands.length) }, t0);
    if (fastUsage && v.usage) v.usage = { prompt_tokens: (fastUsage.prompt_tokens || 0) + (v.usage.prompt_tokens || 0), completion_tokens: (fastUsage.completion_tokens || 0) + (v.usage.completion_tokens || 0), total_tokens: (fastUsage.total_tokens || 0) + (v.usage.total_tokens || 0) };
  }

  // second check: both full reports side by side (the same step as the backfill and the prediction ledger); a link stands only if it agrees
  if (!fastHit && v.match && v.confidence >= THRESHOLD && !disputedSet.has(v.match)) {
    t0 = Date.now();
    const c = cands.find(x => x.n === v.match); let e = null;
    try { const g = await fetchIssue(v.match); e = { n: v.match, title: g.title, body: g.body, filed: g.filed }; } catch { e = { n: v.match, title: '', body: c?.own || c?.text || '', filed: c?.filed }; }
    const s2 = await confirm(e, { title: '', body: text, filed: asOf });
    step('Second check', 'read both full reports' + (s2.duplicate ? ': same problem as #' + v.match : ': #' + v.match + ' is related, not the same problem'), { tool: 'LLM', tokens: s2.usage?.total_tokens || 0 }, t0);
    if (!s2.duplicate) v = { ...v, possible: v.match, match: null, why: s2.why || v.why };
  }
  // a "possibly" pick that maintainers had already closed as a duplicate (by the report's filing time): name the issue still tracked
  let possibleVia = null;
  if (v.possible) {
    if (!st.has(v.possible)) for (const [k, x] of await statusAsOf([v.possible], asOf)) st.set(k, x);
    const pd = st.get(v.possible)?.dup_of;
    if (pd && !disputedSet.has(pd)) { possibleVia = v.possible; v = { ...v, possible: pd }; for (const [k, x] of await statusAsOf([pd], asOf)) st.set(k, x); }
  }
  let linked = v.match && v.confidence >= THRESHOLD;
  let disputed = v.match && disputedSet.has(v.match) ? v.match : null;
  if (disputed) linked = false;
  let match = linked ? v.match : null, via = null;
  // follow the maintainers' own duplicate chain to the issue still being tracked
  if (match && st.get(match)?.dup_of) { via = match; match = st.get(match).dup_of; const s2 = await statusAsOf([match], asOf); for (const [k, x] of s2) st.set(k, x); }
  if (match && disputedSet.has(match)) { disputed = match; linked = false; match = null; via = null; } // the chain ends at an issue a maintainer rejected
  const hit = match ? st.get(match) : null;
  let verdict = 'new', offtopic = false;
  if (linked) verdict = hit?.status === 'fixed' ? (POST_FIX.test(text) ? 'regressed' : 'fixed') : hit?.status === 'closed' ? 'closed' : 'known';
  else if (source === 'paste' && !disputed && !v.possible && !v.match) { // a report the agent tied to an earlier yugabyte-db issue is on topic by construction
    t0 = Date.now(); offtopic = !(await onTopic(text)); step('Recall agent', offtopic ? 'judged this is not a YugabyteDB report' : 'checked this is a YugabyteDB report', { tool: 'LLM' }, t0);
    if (offtopic) verdict = 'offtopic';
  }
  const lean = v.match && !linked && !disputed ? v.match : null; // the agent's own pick below the link bar: name it, never a different 'closest'
  const closest = (cands.find(c => !c.cited && new RegExp('#' + c.n + '\\b').test(v.why || '')) || cands.find(c => !c.cited) || cands[0])?.n;
  const answer = { fixed: 'Already fixed: same problem as #' + match, regressed: 'Possible regression of #' + match + ', fixed earlier', known: 'Known problem: same as #' + match + ' (open)', closed: 'Seen before: same as #' + match + (hit?.dup ? ', which maintainers closed as a duplicate of an issue the tracker does not name' : ', closed without a fix'), new: v.possible ? 'Possibly a repeat of #' + v.possible + (possibleVia ? ' (via #' + possibleVia + ')' : '') + ': a maintainer should check' : lean ? 'No confident match: the recall agent leaned to #' + lean + ' at ' + v.confidence + ', below the ' + THRESHOLD + ' link bar. A maintainer should check #' + lean + ' first' : 'New problem: escalate to a maintainer' + (closest ? '. Closest earlier issue Meko found: #' + closest + ', judged a different problem' : ''), offtopic: 'Not a YugabyteDB report' }[verdict] + '.';

  t0 = Date.now();
  let messageId = null, tracked = 0;
  try {
    const m = await callSafe('conversation_add_message', { conversation_id: conv, agent_id: 'intake', datapack_id: DATAPACK, // input stays empty: Meko infers memories from a message's input, and inferred copies of reports (no issue number, no date) would crowd real issues out of later searches. The report itself is in the AMP Postgres ticket.
      input: '', output: answer + (v.why ? ' ' + v.why : ''),
      reasoning: 'Report: ' + title.slice(0, 160) + (n ? ' (#' + n + ')' : ' (pasted)') + '. Meko returned ' + mem.length + ' memories; ' + droppedFuture + ' filed after this report were dropped; ' + inferred + ' without an issue number were ignored; ' + rejections.length + ' maintainer rejections recalled. ' + (fastHit ? 'Remembered decision (' + remembered.kind + ') on #' + remembered.n + ' held; nothing else read. ' : '') + 'Recall agent confidence ' + v.confidence + ' against threshold ' + THRESHOLD + (via ? '; #' + via + ' was closed as a duplicate of #' + match : '') + '.',
      plan: ['Search team memory for earlier reports', 'Drop anything filed after this report', 'Check the earlier issue status in the ledger', linked ? 'Propose the link for maintainer review' : 'Escalate as new'] }, 'input');
    messageId = m.message_id || m.id || null;
    if (v.usage) { await call('track_token_usage', { conversation_id: conv, name: 'recall agent', input_tokens: v.usage.prompt_tokens || 0, output_tokens: v.usage.completion_tokens || 0, model: 'gpt-6-luna', message_id: messageId, datapack_id: DATAPACK }); tracked = v.usage.total_tokens || 0; }
  } catch (e) { console.error('conversation logging', e.message); }
  step('Intake', tracked ? 'wrote verdict, reasoning and ' + tracked + ' tokens to the Meko conversation' : 'wrote verdict and reasoning to the Meko conversation', { tool: 'conversation_add_message · track_token_usage' }, t0);

  const slimL = ls => (ls || []).slice(0, 3).map(l => ({ dup: l.dup, orig: l.orig, decided_at: l.decided_at, decider: l.decider, id: l.id }));
  const candidates = cands.slice(0, 5).map(c => ({ ...c, ...(st.get(c.n) || {}), text: c.text.slice(0, 400), own: undefined, decision: undefined, learnings: slimL(c.learnings) }));
  const learning = v.match ? slimL(cands.find(c => c.n === v.match)?.learnings) : [];
  const proposed = v.match && !linked ? { n: v.match, ...(st.get(v.match) || {}) } : null;
  const result = { verdict, answer, match, via, proposed, possible: v.possible || null, possible_via: possibleVia, possible_hit: v.possible ? st.get(v.possible) || null : null, disputed, confidence: v.confidence, why: v.why, threshold: THRESHOLD, asOf, fast: fastHit, remembered: remembered ? { kind: remembered.kind, n: remembered.n, dup: remembered.dup ?? null, at: remembered.at, decider: remembered.decider ?? null, memory_id: remembered.memory_id, held: fastHit } : null, tokens_total: trace.reduce((a, s) => a + (s.tokens || 0), 0), learning, learnings_seen: learningsSeen, tokens: v.usage?.total_tokens || 0,
    query: { n, title: n ? title : title, url, filed }, band: r.match_quality, kb, hit: hit || null, candidates, trace, conversation: conv, key };
  const ins = await q('insert into tickets (source, issue_number, title, body, verdict, match_number, confidence, band, candidates, trace, meko_conversation) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id, created_at',
    [source + '#' + key, n, pgSafe(title), pgSafe(String(body).slice(0, 4000)), verdict, match, v.confidence, r.match_quality, pgJson(candidates), pgJson(result), conv]);
  return withToday({ ...result, ticket: ins.rows[0].id, saved_at: ins.rows[0].created_at, reviews: [], cached: false }, n, { state, state_reason, closed_at });
}

// Maintainer review -> curator. Only a human decision changes team memory.
//   confirm: store the agent's link. link: store a human-supplied link on an escalation. reject: store a negative memory. undo: delete what this ticket stored.
export async function review(ticketId, action, { issue = null, reviewer = 'visitor (demo maintainer)', visitor = null } = {}) {
  const t = (await q('select * from tickets where id=$1', [ticketId])).rows[0];
  if (!t) throw err('No such ticket.');
  const tr = t.trace; const asOf = tr.asOf;
  const log = (a, i, mid) => q('insert into reviews (ticket_id, action, issue, memory_id, reviewer) values ($1,$2,$3,$4,$5)', [ticketId, a, i, mid, reviewer]);
  if (action === 'undo') {
    if (!t.memory_id) throw err('Nothing to undo for this ticket.');
    try { await call('memory_delete_by_id', { memory_id: t.memory_id, conversation_id: t.meko_conversation, datapack_id: DATAPACK }); } catch (e) { if (!/not found/i.test(e.message)) throw e; }
    await q('update tickets set review=null, reviewed_at=now(), memory_id=null where id=$1', [ticketId]);
    await log('undo', t.match_number, t.memory_id);
    return { review: null, undone: true };
  }
  if (t.review) return { already: true, review: t.review, memory_id: t.memory_id };
  const excerpt = clean(t.body || '').slice(0, 300);
  const who = (t.issue_number ? 'report #' + t.issue_number + ' "' + t.title + '"' : 'the report "' + t.title + '"') + (excerpt ? ' (' + excerpt + ')' : '');
  let target = null, fact, meta;
  if (action === 'confirm') {
    target = t.match_number || tr.proposed?.n; if (!target) throw err('There is no proposed link to confirm. Enter the right issue number instead.');
    fact = (visitor ? 'Confirmed on the desk by a visitor (not a maintainer): ' : 'Confirmed repeat: ') + who + ' is the same problem as #' + target + '. ' + (tr.why || '');
    meta = { issue: target, confirmed_link: true, ticket: t.id, how: 'confirmed agent proposal', visitor };
  } else if (action === 'link') {
    target = parseInt(String(issue).replace(/\D+/g, ''), 10);
    const s = (await statusAsOf([target], asOf)).get(target);
    if (!s) throw err('#' + (target || '?') + ' is not in team memory (issues filed since 2025-04-01).');
    if (s.filed >= asOf) throw err('#' + target + ' was filed after this report, so it cannot be the original.');
    if (target === t.issue_number) throw err('An issue cannot be a repeat of itself.');
    fact = 'Maintainer-confirmed repeat (escalated, linked by a human): ' + who + ' is the same problem as #' + target + ' "' + s.title + '".';
    meta = { issue: target, confirmed_link: true, ticket: t.id, how: 'human link on escalation', visitor };
  } else if (action === 'reject') {
    target = t.match_number || tr.proposed?.n;
    if (!target) { await q('update tickets set review=$2, reviewed_at=now() where id=$1', [ticketId, 'rejected']); await log('reject', null, null); return { review: 'rejected' }; }
    fact = 'Maintainer rejected a link: ' + who + ' is NOT the same problem as #' + target + '.';
    meta = { issue: target, rejected_link: true, ticket: t.id, report_key: tr.key };
  } else throw err('Unknown action.');
  const filed = action === 'reject' ? asOf : ((await statusAsOf([target], asOf)).get(target)?.filed || asOf);
  const m = await callSafe('memory_add', { text: fact, conversation_id: t.meko_conversation, agent_id: 'curator', datapack_id: DATAPACK, metadata: JSON.stringify({ ...meta, filed, confirmed_at: new Date().toISOString() }) }, 'text');
  const id = m.results?.[0]?.id || m.id || null;
  const rv = action === 'reject' ? 'rejected' : 'confirmed';
  await q('update tickets set review=$2, reviewed_at=now(), memory_id=$3, match_number=coalesce($4, match_number) where id=$1', [ticketId, rv, id, action === 'link' ? target : null]);
  await q("insert into agent_events (ticket_id, agent, action, detail) values ($1,'curator','memory_add',$2)", [ticketId, { memory_id: id, kind: action }]);
  await log(action, target, id);
  return { review: rv, memory_id: id, issue: target, fact };
}
