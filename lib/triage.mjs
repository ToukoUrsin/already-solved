// The desk: intake agent -> Meko context_search -> AMP status ledger -> recall agent -> Meko conversation log.
import crypto from 'node:crypto';
import { call, callSafe, DATAPACK } from './meko.mjs';
import { q } from './db.mjs';
import { verify } from './verify.mjs';
import { card } from './card.mjs';
export const THRESHOLD = +(process.env.LINK_THRESHOLD || 0.9);
const LIVE_CAP = +(process.env.LIVE_SEARCH_CAP || 450);
const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 24);

export async function fetchIssue(n) {
  const r = await fetch('https://api.github.com/repos/yugabyte/yugabyte-db/issues/' + n, { headers: { 'user-agent': 'already-solved', accept: 'application/vnd.github+json' } });
  if (r.status === 404) throw Object.assign(new Error('Issue #' + n + ' does not exist in yugabyte/yugabyte-db.'), { user: true });
  if (!r.ok) throw Object.assign(new Error('GitHub did not answer (' + r.status + '). Paste the title and description instead.'), { user: true });
  const d = await r.json();
  if (d.pull_request) throw Object.assign(new Error('#' + n + ' is a pull request, not an issue.'), { user: true });
  return { n: d.number, title: d.title, body: d.body || '', filed: d.created_at, url: d.html_url };
}

export async function statusAsOf(numbers, asOf) {
  if (!numbers.length) return new Map();
  const r = await q('select number,title,url,created_at,closed_at,state_reason,closer_kind,closer_number,closer_title,labels from issues where number = any($1)', [numbers]);
  const m = new Map();
  for (const x of r.rows) {
    const closedBefore = x.closed_at && x.closed_at.toISOString() < asOf;
    let status = 'open', fix = null;
    if (closedBefore && x.state_reason === 'COMPLETED') { status = 'fixed'; if (x.closer_kind === 'PullRequest') fix = { pr: x.closer_number, title: x.closer_title }; else if (x.closer_kind === 'Commit') fix = { commit: x.closer_title }; }
    else if (closedBefore) status = 'closed';
    m.set(x.number, { n: x.number, title: x.title, url: x.url, filed: x.created_at.toISOString(), closed: closedBefore ? x.closed_at.toISOString() : null, status, fix, labels: x.labels });
  }
  return m;
}

async function liveSearchesUsed() { const r = await q("select count(*)::int c from agent_events where action='context_search'"); return r.rows[0].c; }

export async function triage({ title, body, n = null, filed = null, url = null, source = 'paste' }) {
  const trace = []; const step = (agent, action, detail, t0) => trace.push({ agent, action, ms: Date.now() - t0, ...detail });
  const asOf = filed || new Date().toISOString();
  const text = card(title, body);
  const key = hash(text + '|' + asOf.slice(0, 10) + '|' + (n || ''));
  const cached = await q('select * from tickets where source like $1 order by id desc limit 1', ['%#' + key]);
  if (cached.rows[0]) return { ...cached.rows[0].trace, ticket: cached.rows[0].id, cached: true };

  let t0 = Date.now();
  if (await liveSearchesUsed() >= LIVE_CAP) throw Object.assign(new Error('The free Meko quota set aside for live searches is used up. The examples above still replay their recorded runs.'), { user: true, quota: true });
  const conv = (await call('conversation_create', { agent_id: 'intake', datapack_id: DATAPACK, title: (n ? '#' + n + ' ' : '') + title.slice(0, 80), metadata: JSON.stringify({ asOf, source }) })).id;
  step('Intake agent', 'opened a ticket conversation in Meko', { tool: 'conversation_create' }, t0);

  t0 = Date.now();
  const r = await callSafe('context_search', { query: text.slice(0, 900), conversation_id: conv, agent_id: 'intake', datapack_id: DATAPACK, limit: 50, prompt: title.slice(0, 200) }, 'query');
  const mem = r.results?.memory || [];
  const kb = (r.results?.knowledge_base || []).slice(0, 3);
  const confirmed = mem.filter(m => m.metadata?.confirmed_link);
  let cands = mem.map(m => ({ n: m.metadata?.issue, filed: m.metadata?.filed, text: m.memory, score: m.score, memory_id: m.id, agent: m.agent_id, confirmed: !!m.metadata?.confirmed_link }))
    .filter(c => c.n && c.n !== n && c.filed < asOf);
  const confirmedSet = new Set(cands.filter(c => c.confirmed).map(c => c.n)); // a curator memory marks its original as maintainer-confirmed
  for (const c of cands) if (confirmedSet.has(c.n)) c.confirmed = true;
  const seen = new Set(); cands = cands.filter(c => !seen.has(c.n) && seen.add(c.n));
  step('Meko', 'context_search over team memory + docs', { tool: 'context_search', band: r.match_quality, hint: r.agent_hint, returned: mem.length, kept: cands.length, dropped_future: mem.length - cands.length, kb: kb.length, confirmed: confirmed.length, tokens_saved: r.token_savings?.tokens_saved }, t0);
  await q("insert into agent_events (agent, action, detail) values ('intake','context_search',$1)", [{ band: r.match_quality }]);

  t0 = Date.now();
  const st = await statusAsOf(cands.slice(0, 8).map(c => c.n), asOf);
  step('Status ledger', 'read issue status as of ' + asOf.slice(0, 10) + ' from Meko AMP Postgres', { tool: 'AMP Postgres' }, t0);

  t0 = Date.now();
  const v = await verify(text, cands);
  step('Recall agent', v.match ? 'proposed a link to #' + v.match : 'found no earlier issue with the same symptom', { tool: 'LLM (relay)', confidence: v.confidence, tokens: v.usage?.total_tokens }, t0);

  const linked = v.match && v.confidence >= THRESHOLD;
  const hit = linked ? st.get(v.match) : null;
  const verdict = linked ? (hit?.status === 'fixed' ? 'fixed' : 'known') : 'new';
  const answer = linked
    ? (verdict === 'fixed' ? 'Already solved: same problem as #' + v.match + (hit?.fix?.pr ? ', fixed by PR #' + hit.fix.pr : '') + '.' : 'Known problem: same as #' + v.match + ' (' + (hit?.status || 'open') + ').')
    : 'New problem: escalate to a maintainer.';

  t0 = Date.now();
  let messageId = null;
  try {
    const m = await call('conversation_add_message', { conversation_id: conv, agent_id: 'intake', datapack_id: DATAPACK, input: text.slice(0, 1500), output: answer + (v.why ? ' ' + v.why : ''),
      reasoning: 'Meko returned ' + mem.length + ' memories (band ' + r.match_quality + '); ' + (mem.length - cands.length) + ' were filed after this report and were dropped. Recall agent confidence ' + v.confidence + ' against threshold ' + THRESHOLD + '.',
      plan: ['Search team memory for earlier reports', 'Drop anything filed after this report', 'Check the earlier issue status in the ledger', linked ? 'Propose the link for maintainer review' : 'Escalate as new'] });
    messageId = m.message_id || m.id || null;
    if (v.usage) await call('track_token_usage', { conversation_id: conv, name: 'LLM Response', input_tokens: v.usage.prompt_tokens || 0, output_tokens: v.usage.completion_tokens || 0, model: 'gpt-6-luna', message_id: messageId, datapack_id: DATAPACK });
  } catch (e) { /* logging is best effort */ }
  step('Intake agent', 'wrote the verdict and its reasoning to the Meko conversation', { tool: 'conversation_add_message' }, t0);

  const candidates = cands.slice(0, 5).map(c => ({ ...c, ...(st.get(c.n) || {}), text: c.text.slice(0, 400) }));
  const result = { verdict, answer, match: linked ? v.match : null, proposed: v.match, confidence: v.confidence, why: v.why, threshold: THRESHOLD, asOf, query: { n, title, url, filed }, band: r.match_quality, hint: r.agent_hint, kb: kb.map(k => ({ text: String(k.content || k.text || k.chunk || '').slice(0, 300), source: k.filename || k.metadata?.filename || null })), candidates, trace, conversation: conv };
  const ins = await q('insert into tickets (source, issue_number, title, body, verdict, match_number, confidence, band, candidates, trace, meko_conversation) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id',
    [source + '#' + key, n, title, String(body).slice(0, 4000), verdict, result.match, v.confidence, r.match_quality, JSON.stringify(candidates), JSON.stringify(result), conv]);
  return { ...result, ticket: ins.rows[0].id, cached: false };
}

// Maintainer review -> curator agent. A proposal becomes team memory only after a human confirms it.
export async function review(ticketId, action) {
  const t = (await q('select * from tickets where id=$1', [ticketId])).rows[0];
  if (!t) throw Object.assign(new Error('No such ticket.'), { user: true });
  if (t.review) return { already: true, review: t.review, memory_id: t.memory_id };
  if (action === 'reject' || !t.match_number) {
    await q('update tickets set review=$2, reviewed_at=now() where id=$1', [ticketId, 'rejected']);
    return { review: 'rejected' };
  }
  const tr = t.trace;
  const fact = 'Maintainer-confirmed repeat: the report "' + t.title + '" is the same problem as #' + t.match_number + '. ' + (tr.why || '');
  const m = await call('memory_add', { text: fact, conversation_id: t.meko_conversation, agent_id: 'curator', datapack_id: DATAPACK, metadata: JSON.stringify({ issue: t.match_number, filed: tr.candidates?.find(c => c.n === t.match_number)?.filed || tr.asOf, confirmed_link: true, ticket: t.id }) });
  const id = m.results?.[0]?.id || null;
  await q('update tickets set review=$2, reviewed_at=now(), memory_id=$3 where id=$1', [ticketId, 'confirmed', id]);
  await q("insert into agent_events (ticket_id, agent, action, detail) values ($1,'curator','memory_add',$2)", [ticketId, { memory_id: id }]);
  return { review: 'confirmed', memory_id: id, fact };
}
