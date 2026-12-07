const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = s => s ? String(s).slice(0, 10) : '';
const issueUrl = n => 'https://github.com/yugabyte/yugabyte-db/issues/' + n;
const prUrl = n => 'https://github.com/yugabyte/yugabyte-db/pull/' + n;
const num = x => typeof x === 'number' && Number.isFinite(x);
const pct = x => num(x) ? (x * 100).toFixed(0) + '%' : '';
const int = x => num(x) ? x.toLocaleString('en') : '';
const ci = a => Array.isArray(a) && num(a[0]) && num(a[1]) ? (a[0] * 100).toFixed(0) + '–' + (a[1] * 100).toFixed(0) + '%' : '';
const hrs = x => num(x) ? (x >= 48 ? (Math.round(x / 2.4) / 10) + ' days' : (Math.round(x * 10) / 10) + ' h') : '';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mon = s => { const d = new Date(s); return isNaN(d) ? null : { m: MON[d.getUTCMonth()], y: d.getUTCFullYear(), d: d.getUTCDate() }; };
const shortDay = s => { const d = mon(s); return d ? d.m + ' ' + d.d : ''; };
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SERIES = { meko: { name: 'Already Solved (Meko memory + recall agent)', short: 'Already Solved', color: '#2448B8' }, bm25: { name: 'Keyword search (BM25) + the same recall agent', short: 'BM25 + agent', color: '#8C8576' }, github: { name: 'GitHub issue search on the title', short: 'GitHub search', color: '#C9C0AC' } };
let busy = false, current = null, EX = [], NUM = null;

const VID = (() => { try { let v = localStorage.getItem('vid'); if (!v) { v = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('vid', v); } return v; } catch { return null; } })(); // your own confirmations are remembered for you
const BAND = { fixed: 'Already fixed', regressed: 'Fixed before, back again', known: 'Known problem, still open', closed: 'Seen before, closed unfixed', new: 'New problem: escalate', offtopic: 'Not a YugabyteDB report', rejected: 'Not the same: escalate', possible: 'Possibly a repeat: check', decided: 'Already decided on GitHub' };
const BANDCLASS = { fixed: 'fixed', regressed: 'new', known: 'known', closed: 'known', new: 'new', offtopic: 'idle', rejected: 'new', possible: 'known' };
const link = n => '<a href="' + issueUrl(n) + '" target="_blank" rel="noopener">#' + n + '</a>';
function statusChip(c) {
  if (!c || !c.status) return '';
  const label = c.status === 'fixed' ? 'fixed ' + day(c.closed) : c.status === 'closed' ? 'closed ' + day(c.closed) : 'open';
  return '<span class="chip ' + esc(c.status) + '">' + esc(label) + '</span>';
}
const fixText = h => h?.fix?.pr ? ' by <a href="' + prUrl(h.fix.pr) + '" target="_blank" rel="noopener">PR #' + h.fix.pr + '</a>' : h?.fix?.commit ? ' by commit “' + esc(h.fix.commit.slice(0, 90)) + '”' : '';
const on = d => d ? ' on ' + day(d) : '';
function verdictLine(r) {
  const h = r.hit || (r.candidates || []).find(c => c.n === r.match) || {};
  const via = r.via ? ' <span class="hint">(the closest report, ' + link(r.via) + ', was closed as a duplicate of it)</span>' : '';
  const conf = num(r.confidence) ? r.confidence.toFixed(2) : null;
  switch (r.verdict) {
    case 'fixed': return ['Same problem as ' + link(r.match) + ', fixed' + fixText(h) + on(h.closed) + '.' + via, 'Point the reporter to the fix.' + (h.closed ? ' If they already run a build from after ' + day(h.closed) + ', it is a regression: reopen ' + link(r.match) + '.' : '')];
    case 'regressed': return ['Looks like ' + link(r.match) + ' again. It was fixed' + fixText(h) + on(h.closed) + '.' + via, 'This report shows it on a newer build (master, CI or a sanitizer lane), so treat it as a regression: reopen ' + link(r.match) + ' or link the two.'];
    case 'known': return ['Same problem as ' + link(r.match) + (h.filed ? ', open since ' + day(h.filed) : ', still open') + '.' + via, 'Link the report to ' + link(r.match) + ' and add any new detail there.'];
    case 'closed': return ['Same problem as ' + link(r.match) + ', closed without a fix' + on(h.closed) + '.' + via, 'Maintainers decided not to fix it then. Check that thread before reopening.'];
    case 'offtopic': return ['This does not read like a YugabyteDB report, so nothing was linked.', ''];
    default:
      if (r.proposed && r.disputed) return ['No auto-link. A maintainer rejected ' + link(r.disputed) + ' for this or a similar report' + (r.disputed !== r.proposed.n ? ' (the recall agent picked ' + link(r.proposed.n) + ', which maintainers had closed as a duplicate of it)' : conf ? ', although the recall agent rated it ' + conf : '') + '.', 'A maintainer should decide: confirm it, reject it again, or enter the right issue.'];
      if (r.possible) { const p = r.possible_hit || {}; const pst = p.status === 'fixed' ? ', fixed' + on(p.closed) : p.status === 'closed' ? ', closed without a fix' + on(p.closed) : p.filed ? ', open since ' + day(p.filed) : '';
        return ['Possibly the same problem as ' + link(r.possible) + pst + '.' + (r.possible_via ? ' <span class="hint">(the closest report, ' + link(r.possible_via) + ', was closed as a duplicate of it)</span>' : ''), 'The recall agent picked it; the second check read both reports in full and could not confirm they are the same, so nothing was linked. A maintainer should look at ' + link(r.possible) + ' first.']; }
      if (r.proposed) return ['No confident match. Closest: ' + link(r.proposed.n) + (conf ? ' at confidence ' + conf : '') + (num(r.threshold) ? '; the desk links at ' + r.threshold : '') + '.', 'A maintainer should decide: confirm it, reject it, or enter the right issue.'];
      return [r.candidates?.length ? 'The recall agent read the closest earlier issues and judged none the same problem. Closest: ' + link(r.candidates[0].n) + '.' : 'Nothing like it in team memory (issues filed since April 2025).', 'Send it to a maintainer. If they know the original, a proposal here records it.'];
  }
}

/* ---------- the lit path ---------- */
const stepOf = (r, agent, i = 0) => (r.trace || []).filter(t => t.agent === agent)[i] || null;
function agentLine(name, t, extra) {
  const bits = [];
  if (t && num(t.ms)) bits.push(int(t.ms) + ' ms');
  if (t && num(t.tokens) && t.tokens > 0) bits.push(int(t.tokens) + ' tokens');
  if (extra) bits.push(extra);
  return '<p class="agent"><span class="who">' + esc(name) + '</span>' + (bits.length ? '<span class="meta">' + bits.join(' · ') + '</span>' : '') + '</p>';
}
function node(i, key, title, active, agents, body) {
  return '<li class="node' + (active ? ' on' : ' off') + '" style="--i:' + i + '" data-k="' + key + '"><span class="dot" aria-hidden="true"></span><span class="rail" aria-hidden="true"></span>' +
    '<div class="nb"><h4>' + title + '</h4>' + agents + '<div class="nc">' + body + '</div></div></li>';
}
function pathHtml(r) {
  if (!r) { // idle: the same path, unlit, explains what will happen
    return '<ol class="path idle">' +
      node(0, 'report', 'Report', false, '<p class="agent"><span class="who">Intake</span></p>', '<p class="dim">The issue you check, as it read when it was filed.</p>') +
      node(1, 'meko', 'Meko memory', false, '<p class="agent"><span class="who">Meko</span></p>', '<p class="dim">Earlier issues from Meko memory and the knowledge base, only those filed before the report.</p>') +
      node(2, 'learning', 'Learning', false, '<p class="agent"><span class="who">Curator</span></p>', '<p class="dim">A real maintainer\'s duplicate decision, promoted to Meko collective memory.</p>') +
      node(3, 'orig', 'Original issue', false, '<p class="agent"><span class="who">Recall agent</span><span class="meta">Status ledger</span></p>', '<p class="dim">The issue it repeats, its status as of filing and its fix PR.</p>') +
      node(4, 'docs', 'Docs passage', false, '<p class="agent"><span class="who">Meko</span><span class="meta">knowledge base</span></p>', '<p class="dim">A troubleshooting passage from the YugabyteDB docs.</p>') + '</ol>';
  }
  const q = r.query || {}, intake = stepOf(r, 'Intake', 0), meko = stepOf(r, 'Meko'), ledger = stepOf(r, 'Status ledger'), recall = stepOf(r, 'Recall agent'), wrote = stepOf(r, 'Intake', 1);
  // 1 report
  const rep = (q.n ? '<p class="big"><a class="num" href="' + issueUrl(q.n) + '" target="_blank" rel="noopener">#' + q.n + '</a></p>' : '<p class="big">Pasted report</p>') +
    (q.title ? '<p class="clamp3">' + esc(q.title) + '</p>' : '') + (q.filed ? '<p class="small">filed ' + day(q.filed) + '</p>' : '');
  // 2 meko memory
  const pick = r.match || r.proposed?.n;
  const cands = (r.candidates || []).slice(0, 3).map(c => '<li class="' + (c.n === pick || c.n === r.via ? 'pick' : '') + '"><a class="num" href="' + issueUrl(c.n) + '" target="_blank" rel="noopener">#' + c.n + '</a>' +
    (num(c.score) && c.score > 0 ? '<span class="sc num">' + c.score.toFixed(2) + '</span>' : c.confirmed ? '<span class="sc">Learning</span>' : '') + '<span class="ct">' + esc(c.title || c.text || '') + '</span></li>').join('');
  const mstats = [];
  if (meko?.band || r.band) mstats.push('match quality <b>' + esc(meko?.band || r.band) + '</b>');
  if (meko && num(meko.kept) && num(meko.returned)) mstats.push('kept ' + meko.kept + ' of ' + meko.returned + (meko.dropped_future > 0 ? ', ' + meko.dropped_future + ' filed later dropped' : '') + (meko.inferred > 0 ? ', ' + meko.inferred + ' without an issue number ignored' : ''));
  if (meko && num(meko.learnings) && meko.learnings > 0) mstats.push(meko.learnings + ' Learning' + (meko.learnings > 1 ? 's' : '') + ' recalled');
  const mem = (mstats.length ? '<p class="small">' + mstats.join(' · ') + '</p>' : '') + (cands ? '<ol class="mini">' + cands + '</ol>' : '<p class="dim">Nothing retrieved.</p>');
  // 3 learning
  const L = (r.learning || []).filter(l => l && l.dup && l.orig);
  const RM = r.remembered, hm = s => s ? ' at ' + String(s).slice(11, 16) + ' UTC' : '';
  const learnBody = RM ? (RM.kind === 'yours' ? '<p>Your confirmation' + hm(RM.at) + ': a report like this is ' + link(RM.n) + '.</p>' : '<p>Maintainer ' + (RM.decider ? '<b>@' + esc(RM.decider) + '</b> ' : '') + 'closed ' + link(RM.dup) + ' as a duplicate of ' + link(RM.n) + on(RM.at) + '.</p>') +
      '<p class="small">' + (RM.held ? 'Recalled by Meko and checked first. It holds, so nothing else was read.' : 'Recalled by Meko and checked first. Not this report, so the full list was read.') + '</p>'
    : L.length ? L.slice(0, 2).map(l => '<p>Maintainer ' + (l.decider ? '<b>@' + esc(l.decider) + '</b> ' : '') + 'closed ' + link(l.dup) + ' as a duplicate of ' + link(l.orig) + on(l.decided_at) + '.</p>').join('') + '<p class="small">Promoted to Meko collective memory by the curator agent.</p>'
    : '<p class="dim">No maintainer Learning on the issue it named. The recall agent decided from the issues alone.</p>';
  // 4 original
  const h = r.match ? (r.hit || (r.candidates || []).find(c => c.n === r.match) || { n: r.match }) : null;
  const conf = recall && num(recall.confidence) ? 'confidence ' + recall.confidence.toFixed(2) : num(r.confidence) ? 'confidence ' + r.confidence.toFixed(2) : '';
  let orig;
  if (h) orig = '<p class="big"><a class="num" href="' + issueUrl(h.n || r.match) + '" target="_blank" rel="noopener">#' + (h.n || r.match) + '</a> ' + statusChip(h) + '</p>' + (h.title ? '<p class="clamp3">' + esc(h.title) + '</p>' : '') +
    (h.fix?.pr ? '<p class="small">fixed by <a href="' + prUrl(h.fix.pr) + '" target="_blank" rel="noopener">PR #' + h.fix.pr + '</a></p>' : h.status === 'fixed' ? '<p class="small">fixed; no linked PR found</p>' : '') +
    (r.via ? '<p class="small">reached through ' + link(r.via) + ', which maintainers closed as its duplicate</p>' : '');
  else if (r.possible && !r.disputed) { const p = r.possible_hit || { n: r.possible }; orig = '<p class="big">Possibly <a class="num" href="' + issueUrl(r.possible) + '" target="_blank" rel="noopener">#' + r.possible + '</a> ' + statusChip(p) + '</p>' + (p.title ? '<p class="clamp3">' + esc(p.title) + '</p>' : '') + '<p class="small">Not linked: the second check could not confirm it is the same problem.' + (r.possible_via ? ' Reached through ' + link(r.possible_via) + ', which maintainers closed as its duplicate.' : '') + '</p>'; }
  else if (r.proposed) orig = '<p class="big">No link</p><p class="small">Closest: ' + link(r.proposed.n) + (conf ? ', ' + conf : '') + (num(r.threshold) ? ', below ' + r.threshold : '') + '.</p>';
  else orig = '<p class="big">None</p><p class="small">' + (r.verdict === 'offtopic' ? 'Not a YugabyteDB report.' : 'New problem: goes to a maintainer.') + '</p>';
  const origAgents = agentLine('Recall agent', recall, conf) + (ledger ? agentLine('Status ledger', ledger, 'as of ' + day(r.asOf)) : '');
  // 5 docs
  const d = (r.kb || [])[0];
  const docBody = d && d.title ? '<p><b>' + (d.url ? '<a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.title) + '</a>' : esc(d.title)) + '</b>' + (d.section ? ' <span class="small">· ' + esc(d.section) + '</span>' : '') + '</p>' + (d.text ? '<p class="clamp4 quote">' + esc(d.text) + '</p>' : '')
    : '<p class="dim">No docs passage scored high enough for this report.</p>';
  // totals
  const ms = (r.trace || []).reduce((a, t) => a + (num(t.ms) ? t.ms : 0), 0);
  const tok = num(r.tokens) && r.tokens > 0 ? r.tokens : (r.trace || []).reduce((a, t) => a + (num(t.tokens) ? t.tokens : 0), 0);
  const tot = [];
  if (tok > 0) tot.push('<b class="num">' + int(tok) + '</b> LLM tokens');
  if (ms > 0) tot.push('<b class="num">' + (ms / 1000).toFixed(1) + '</b> s');
  if (r.trace?.length) tot.push(r.trace.length + ' steps');
  const conv = wrote ? '<span>Intake wrote the verdict and reasoning to Meko conversation' + (r.conversation ? ' <span class="mono">' + esc(String(r.conversation).slice(0, 8)) + '</span>' : '') + (num(wrote.ms) ? ' · ' + int(wrote.ms) + ' ms' : '') + '</span>' : '';
  return '<ol class="path">' +
    node(0, 'report', 'Report', true, agentLine('Intake', intake), rep) +
    node(1, 'meko', 'Meko memory', true, agentLine('Meko', meko, meko?.tool), mem) +
    node(2, 'learning', RM ? 'Remembered decision' : 'Learning', !!(RM && RM.held) || L.length > 0, '<p class="agent"><span class="who">' + (RM ? 'Meko memory' : 'Curator') + '</span></p>', learnBody) +
    node(3, 'orig', 'Original issue', !!h || !!(r.possible && !r.disputed), origAgents, orig) +
    node(4, 'docs', 'Docs passage', !!(d && d.title), '<p class="agent"><span class="who">Meko</span><span class="meta">knowledge base</span></p>', docBody) + '</ol>' +
    (tot.length || conv ? '<p class="totals">' + (tot.length ? '<span>Total: ' + tot.join(' · ') + '</span>' : '') + conv + '</p>' : '');
}
function light(el) {
  const p = el && el.querySelector('.path:not(.idle)'); if (!p) return;
  if (reduced()) { p.classList.add('go'); return; }
  requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add('go')));
}
function rememberLine(r) { // Never solve it twice: a decision already made, recalled by Meko, checked first
  const R = r.remembered; if (!R || !R.held || r.example) return '';
  const who = R.kind === 'yours' ? 'your confirmation' + (R.at ? ' from ' + String(R.at).slice(11, 16) + ' UTC' : '') + ' that a report like this is ' + link(R.n) : (R.decider ? '@' + esc(R.decider) + '\'s' : 'a maintainer\'s') + ' decision that ' + link(R.dup) + ' is a duplicate of ' + link(R.n);
  return '<p class="remember"><b>Remembered.</b> Meko recalled ' + who + '. The agent checked only that: <span class="num">1</span> issue read, <span class="num">' + (r.tokens_total || r.tokens || 0).toLocaleString('en-US') + '</span> LLM tokens, no second pass.' + (R.kind === 'yours' ? ' <span class="hint">Your confirmations are remembered for you only; for other visitors they stay a note.</span>' : '') + '</p>';
}
function todayLine(r) { // what GitHub says about a checked issue now; the verdict is as of its filing day
  const t = r.today, n = r.query?.n; if (!t || !n || r.example || t.decided) return '';
  let s;
  if (t.state === 'open') s = '#' + n + ' is still open.';
  else if (/duplicate/i.test(t.reason || '')) s = '#' + n + ' was closed as a duplicate' + (t.dup_of ? ' of ' + link(t.dup_of) : '') + on(t.closed) + (t.decider ? ' by ' + esc(t.decider) : '') + '.';
  else if (/completed/i.test(t.reason || '')) s = '#' + n + ' itself was closed as completed' + on(t.closed) + ': check that thread for the fix.';
  else if (/not_planned/i.test(t.reason || '')) s = '#' + n + ' was closed as not planned' + on(t.closed) + '.';
  else s = '#' + n + ' is closed' + on(t.closed) + '.';
  return '<p class="today"><b>Today on GitHub:</b> ' + s + ' <span class="hint">The verdict above is what the desk could know on the day it was filed.</span></p>';
}
function renderIdle() {
  $('#out').innerHTML = '<article class="tag idle-tag" id="tag"><div class="band idle"><span>Waiting for a report</span></div><div class="tag-body"><p class="idle-copy">The verdict lights this path from left to right, naming the agent behind each step. Band colours: <b class="c-fixed">green</b> already fixed before you filed, <b class="c-known">amber</b> a known problem, <b class="c-new">red</b> new or a regression: send it to a maintainer.</p>' + pathHtml(null) + '</div></article>';
}

function renderTag(r) {
  current = r;
  r.candidates ||= []; r.trace ||= [];
  const decided = r.today?.decided && r.query?.n && !r.example && r.review !== 'rejected';
  const v = decided ? 'decided' : r.review === 'rejected' && r.verdict !== 'new' ? 'rejected' : r.verdict === 'new' && r.possible && !r.disputed ? 'possible' : r.verdict;
  const shown = r.match || r.proposed?.n || (v === 'possible' ? r.possible : null);
  let [line, next] = verdictLine(r);
  if (decided) { // maintainers already settled it: their decision leads, the desk's as-of-filing answer is shown beside it, misses included
    const t = r.today, n = r.query.n, dupe = /duplicate/i.test(t.reason || '');
    const named = t.dup_of && (r.match === t.dup_of || r.via === t.dup_of || r.possible === t.dup_of);
    const asFiled = '<b>On the day #' + n + ' was filed' + (r.asOf ? ' (' + day(r.asOf) + ')' : '') + ', the desk answered:</b> ' + line + (t.dup_of ? (named ? ' <span class="c-fixed">It named the same issue.</span>' : ' <span class="c-new">It did not name #' + t.dup_of + ': a miss.</span>') : '');
    line = dupe ? 'A maintainer closed #' + n + ' as a duplicate' + (t.dup_of ? ' of ' + link(t.dup_of) : '') + on(t.closed) + (t.decider ? ' (@' + esc(t.decider) + ')' : '') + '.' : '#' + n + ' itself was closed as completed' + on(t.closed) + '.';
    next = asFiled;
  }
  if (r.review === 'rejected' && shown) { line = 'Your proposal: this is not the same problem as ' + link(shown) + '.'; next = 'Escalated to a maintainer. Rechecking this report will not link it to ' + link(shown) + ' again, and similar reports will not be auto-linked there.'; }
  const m = shown ? (r.hit && r.match ? r.hit : r.candidates.find(c => c.n === shown) || r.proposed || (shown === r.possible ? r.possible_hit : null)) : null;
  const asOf = r.asOf ? (r.example ? 'as filed ' + day(r.asOf) : 'checked ' + day(r.asOf)) : '';
  const q = r.query || {};
  let truth = '';
  if (r.example && r.groundTruth) {
    const g = r.groundTruth, acc = g.accept || [];
    const ok = g.orig ? (r.match && (acc.includes(r.match) || acc.includes(r.via))) : !r.match;
    truth = '<div class="truth ' + (ok ? 'ok' : 'miss') + '"><b>' + (ok ? 'Matches what maintainers did' : 'Differs from what maintainers did') + ':</b> ' +
      (g.orig ? 'a maintainer closed #' + q.n + ' as a duplicate of ' + link(g.orig) + on(g.closed) + (g.evidence ? ' (“' + esc(g.evidence) + '”)' : '') + '.' : 'nobody marked #' + q.n + ' as a repeat.') + '</div>';
  }
  const live = !r.example && r.ticket;
  const saved = live && r.cached ? '<p class="saved">Saved run from ' + day(r.saved_at || r.asOf) + '. <button class="link" id="rerun" type="button">Run it again live</button></p>' : '';
  let actions = '';
  if (live && !r.review && r.verdict !== 'offtopic') {
    const target = r.match || r.proposed?.n;
    actions = '<div class="review"><h3>Your review <span class="hint">written to Meko memory, undoable</span></h3><div class="actions">' + (target ? '<button id="confirm">Propose: same as #' + target + '</button><button class="ghost" id="reject">Propose: not the same</button>' : '') +
      '<form class="linkform" id="linkform"><label for="orig" class="hint">' + (target ? 'Or propose the right original' : 'Know the original? Propose it') + '</label><span class="row"><input id="orig" type="text" inputmode="numeric" placeholder="Issue number" autocomplete="off"' + (!target && r.possible ? ' value="' + r.possible + '"' : '') + '><button class="ghost" type="submit">Save proposal</button></span></form>' +
      '<p class="hint demo">Your review goes into Meko memory (memory_add), logged and undoable. Your next report of the same problem is checked against it first; for other visitors it is only a note. It never overrules a maintainer: only real maintainers\' decisions on GitHub are promoted to Meko collective memory as Learnings.</p></div></div>';
  }
  const cands = r.candidates.length ? '<div class="cands"><h3>Earlier issues Meko recalled</h3>' + r.candidates.map(c =>
    '<div class="cand' + (c.n === shown || c.n === r.via ? ' pick' : '') + '"><a class="num" href="' + issueUrl(c.n) + '" target="_blank" rel="noopener">#' + c.n + '</a><span class="t" title="' + esc(c.title || c.text) + '">' + esc(c.title || c.text) + '</span><span class="chips">' + (num(c.score) && c.score > 0 ? '<span class="num sc">' + c.score.toFixed(2) + '</span>' : '') + (c.confirmed ? '<span class="conf" title="A real maintainer decision about this issue, promoted to Meko as a Learning">Learning</span>' : '') + statusChip(c) + '</span></div>').join('') + '</div>' : '';
  const docs = (r.kb || []).length > 1 ? '<div class="docs"><h3>Docs Meko found</h3>' + r.kb.map(d => '<p>' + (d.url ? '<a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.title) + '</a>' : esc(d.title)) + (d.section ? ' <span class="hint">· ' + esc(d.section) + '</span>' : '') + '<br><span class="hint">' + esc(String(d.text || '').slice(0, 160)) + '…</span></p>').join('') + '</div>' : '';
  const trace = r.trace.length ? '<div class="trace"><h3>Every step</h3><ol>' + r.trace.map(t =>
    '<li><span class="who">' + esc(t.agent) + '</span><span>' + esc(t.action) + (t.tool ? ' <span class="tool mono">' + esc(t.tool) + '</span>' : '') + (num(t.returned) ? ' · ' + (t.band ? 'band <b>' + esc(t.band) + '</b>, ' : '') + (num(t.kept) && num(t.returned) ? 'kept ' + t.kept + ' of ' + t.returned : '') + (t.dropped_future > 0 ? ' (' + t.dropped_future + ' filed later, dropped)' : '') + (t.inferred > 0 ? ' (' + t.inferred + ' without an issue number, ignored)' : '') + (t.kb ? ', ' + t.kb + ' doc' + (t.kb > 1 ? 's' : '') : '') + (t.learnings ? ', ' + t.learnings + ' Learning' + (t.learnings > 1 ? 's' : '') : '') + (t.rejected ? ', ' + t.rejected + ' maintainer rejection' + (t.rejected > 1 ? 's' : '') : '') : '') + (t.tokens ? ' · ' + t.tokens + ' tokens' : '') + '</span><span class="ms num">' + (num(t.ms) ? t.ms + ' ms' : '') + '</span></li>').join('') + '</ol></div>' : '';
  const historyHtml = r.reviews?.length ? '<div class="history"><h3>Review log</h3><ul>' + r.reviews.map(x => '<li><span class="num">' + esc(String(x.at).slice(0, 16).replace('T', ' ')) + '</span> ' + esc(x.reviewer || 'visitor') + ': ' + esc(x.action) + (x.issue ? ' #' + x.issue : '') + '</li>').join('') + '</ul></div>' : '';
  const more = cands || docs || trace || historyHtml ? '<details class="more"><summary>Candidates and every step</summary>' + cands + docs + trace + historyHtml + '</details>' : '';
  const facts = [
    num(r.confidence) ? '<span>Recall agent confidence <b class="num">' + r.confidence.toFixed(2) + '</b>' + (num(r.threshold) ? ' <span class="hint">(links at ' + r.threshold + ')</span>' : '') + (!r.match && r.possible && num(r.threshold) && r.confidence >= r.threshold ? ' <span class="hint">· the second check overruled it: related, not the same</span>' : '') + '</span>' : '',
    r.band ? '<span>Meko match quality <b>' + esc(r.band) + '</b></span>' : '',
  ].join('');
  $('#out').innerHTML = '<article class="tag' + (r.match && !r.review ? ' proposal' : '') + (r.review === 'confirmed' ? ' torn' : '') + (r.review === 'rejected' ? ' rejected' : '') + '" id="tag">' +
    '<div class="band ' + (v === 'decided' ? (/completed/i.test(r.today.reason || '') ? 'fixed' : 'known') : BANDCLASS[v] || 'idle') + '"><span>' + (BAND[v] || 'Verdict') + '</span>' + (asOf ? '<span class="num">' + esc(asOf) + '</span>' : '') + '</div>' +
    '<div class="tag-body">' + saved + '<div class="head"><p class="verdict-line">' + line + '</p>' + rememberLine(r) + (m?.title && r.review !== 'rejected' && !decided ? '<p class="orig-title">' + esc(m.title) + '</p>' : '') +
    (next ? '<p class="next">' + next + '</p>' : '') + todayLine(r) + '</div>' +
    pathHtml(r) +
    (r.why ? '<p class="why"><span class="hint">Recall agent:</span> ' + esc(r.why) + '</p>' : '') + (facts ? '<div class="facts">' + facts + '</div>' : '') + truth +
    (r.example ? '<p class="hint" style="margin-top:14px">Recorded run of a real issue as of the day it was filed. Check a new issue above to use the live desk and add your own review.</p>' : '') +
    actions + '<div class="stamp" id="stamp">' + stampText(r) + '</div>' + more + '</div></article>';
  light($('#out'));
  if (live && !r.review) {
    $('#confirm') && ($('#confirm').onclick = () => doReview('confirm')); $('#reject') && ($('#reject').onclick = () => doReview('reject'));
    $('#linkform') && ($('#linkform').onsubmit = e => { e.preventDefault(); const v = $('#orig').value.trim(); if (!/\d/.test(v)) { $('#err').textContent = 'Enter the original issue number.'; $('#orig').focus(); return; } doReview('link', v); });
  }
  $('#undo') && ($('#undo').onclick = () => doReview('undo'));
  $('#rerun') && ($('#rerun').onclick = () => run(current.query.n ? { ref: String(current.query.n), force: true } : { title: current.query.title, body: current._body || '', force: true }, 'Checking again'));
  if (live && history.replaceState) history.replaceState(null, '', '?t=' + r.ticket);
}
function stampText(r) {
  if (r.review === 'confirmed') return '<b>Saved to Meko memory.</b> The curator stored your proposal' + (r.memory_id ? ' as <span class="mono">' + esc(String(r.memory_id).slice(0, 8)) + '</span>' : '') + '. <b>Now paste the same problem in other words:</b> Meko recalls your confirmation and the desk checks only #' + (r.match_number || r.match || r.proposed?.n || '') + ' first. For other visitors it stays a note, never a maintainer decision. <button class="link" id="undo" type="button">Undo</button>';
  if (r.review === 'rejected') return '<b>Rejection saved to Meko memory.</b> ' + (r.memory_id ? 'The curator stored “not the same problem” in Meko as <span class="mono">' + esc(String(r.memory_id).slice(0, 8)) + '</span>. Rechecking this report will not link it there, and the recall agent reads the rejection as a visitor\'s note on similar reports. <button class="link" id="undo" type="button">Undo</button>' : 'Nothing was proposed, so nothing was stored.');
  return '';
}
async function doReview(action, issue) {
  document.querySelectorAll('#tag button').forEach(b => b.disabled = true); $('#err').textContent = '';
  try {
    await post('/api/review', { ticket: current.ticket, action, issue });
    const fresh = await (await fetch('/api/ticket/' + current.ticket)).json();
    renderTag({ ...fresh, cached: false });
    loadActivity();
  } catch (e) { $('#err').textContent = e.message; document.querySelectorAll('#tag button').forEach(b => b.disabled = false); }
}
async function post(url, data) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(VID ? { ...data, visitor: VID } : data) });
  let j; try { j = await res.json(); } catch { throw new Error('The server did not answer. Try again in a moment.'); }
  if (!res.ok) throw new Error(j.error || 'Request failed.');
  return j;
}
function loading(label) {
  const s = NUM?.desk_seconds;
  const t = s && num(s.median) ? ' Without intake, recorded runs took a median of ' + s.median + ' s' + (num(s.max) ? ', at most ' + s.max + ' s' : '') + '.' : '';
  $('#out').innerHTML = '<article class="tag loading"><div class="band"><span>' + esc(label) + '</span><span class="pulse"></span></div><div class="tag-body"><p class="idle-copy">Searching team memory in Meko, then the recall agent reads the candidates.' + t + '</p>' + pathHtml(null) + '</div></article>';
}
const toOut = () => $('#out').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
async function run(payload, label) {
  if (busy) { $('#err').textContent = 'Still checking the previous report. Wait for its verdict, then send this one.'; return; }
  busy = true; $('#err').textContent = '';
  if (history.replaceState) history.replaceState(null, '', payload.example ? '?example=' + payload.example : location.pathname);
  document.querySelectorAll('button').forEach(b => b.disabled = true);
  loading(label); toOut();
  try {
    const ex = payload.example && EX.find(e => e.id === payload.example);
    // recorded run of a real historical issue, replayed exactly as the desk answered it (same as the server's example replay)
    const res = ex ? { ...ex.result, ticket: ex.ticket ?? null, cached: true, example: true } : await post('/api/triage', payload);
    res._body = payload.body; renderTag(res);
  }
  catch (e) { $('#err').textContent = e.message; $('#out').innerHTML = '<article class="tag"><div class="band idle"><span>No verdict</span></div><div class="tag-body"><p class="idle-copy">' + esc(e.message) + '</p></div></article>'; }
  finally { busy = false; document.querySelectorAll('button').forEach(b => b.disabled = false); }
}
$('#byRef').addEventListener('submit', e => { e.preventDefault(); const ref = $('#ref').value.trim(); if (!ref) { $('#err').textContent = 'Type an issue number or paste its link.'; $('#ref').focus(); return; } $('#title').value = ''; $('#body').value = ''; run({ ref }, 'Checking #' + ref.replace(/\D+/g, ' ').trim().split(' ').pop()); });
$('#byText').addEventListener('submit', e => { e.preventDefault(); const title = $('#title').value.trim(), body = $('#body').value.trim(); if (title.length < 8) { $('#err').textContent = 'Give the report a title of at least a few words.'; $('#title').focus(); return; } $('#ref').value = ''; run({ title, body }, 'Checking your report'); });
renderIdle();

fetch('/examples.json').then(r => r.json()).then(list => {
  EX = list;
  if (list[0]?.result?.query?.n) $('#ref').placeholder = 'e.g. ' + list[0].result.query.n + ' or its GitHub link';
  $('#examples').innerHTML = list.map(e => '<button class="ex" type="button" data-id="' + esc(e.id) + '"><span class="num">#' + e.result.query.n + '</span><span class="et">' + esc(e.result.query.title) + '</span></button>').join('');
  $('#examples').querySelectorAll('button').forEach(b => b.onclick = () => run({ example: b.dataset.id }, 'Replaying #' + b.querySelector('.num').textContent.slice(1)));
  const sp = new URLSearchParams(location.search), want = sp.get('example'), tk = sp.get('t');
  if (tk && /^\d+$/.test(tk)) fetch('/api/ticket/' + tk).then(r => r.ok ? r.json() : Promise.reject()).then(t => { if (t.query?.n) $('#ref').value = t.query.n; else { $('#title').value = t.query?.title || ''; $('#body').value = t.body || ''; $('#pasteBox').open = true; } renderTag({ ...t, cached: false }); }).catch(() => { $('#err').textContent = 'That saved check was not found.'; });
  if (want) { const bs = [...$('#examples').querySelectorAll('button')]; const b = bs.find(x => x.dataset.id === want || x.dataset.id === 'ex' + want) || bs[+want]; b && b.click(); }
}).catch(() => { $('.replay-chips').hidden = true; });

/* ---------- numbers ---------- */
async function loadNumbers() {
  const get = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
  const N = await get('/numbers.json') || {};
  if (!N.backfill) { const M = await get('/numbers.mock.json'); if (M) for (const k of ['backfill', 'parity', 'gap', 'learnings']) if (N[k] == null && M[k] != null) N[k] = M[k]; }
  return N;
}
function windowLabel(w) {
  const a = mon(w?.from), b = mon(w?.to); if (!a || !b) return '';
  if (a.y === b.y) return a.m === b.m ? a.m + ' ' + a.y : a.m + '–' + b.m + ' ' + a.y;
  return a.m + ' ' + a.y + '–' + b.m + ' ' + b.y;
}
function scoreboard(B, C) {
  if (!B || !B.systems) return;
  const rows = [['meko_l', B.systems.meko_l], ['bm25_l', B.systems.bm25_l]].filter(([, s]) => s);
  if (!rows.length) return;
  const wl = windowLabel(B.window), P = num(B.positives) ? B.positives : null;
  $('#scoreTitle').innerHTML = 'Every issue filed on yugabyte-db' + (wl ? ' in ' + wl : '') + (num(B.issues) ? ' <span class="num">(' + int(B.issues) + ')</span>' : '') + ', called the moment it was filed';
  const cell = (label, v, cls = '') => '<td class="' + cls + '" data-l="' + label + '">' + (v === '' || v == null ? '<span class="na">–</span>' : v) + '</td>';
  $('#board').innerHTML = '<thead><tr><th scope="col">System</th><th scope="col">Called “repeat”</th><th scope="col">Maintainers agreed</th><th scope="col">Wrong original</th><th scope="col">Judged repeats <span class="hint">not marked by a maintainer</span></th><th scope="col">Duplicates caught' + (P ? ' <span class="hint">of ' + P + '</span>' : '') + '</th></tr></thead><tbody>' +
    rows.map(([k, s], i) => '<tr class="' + (i === 0 ? 'us' : '') + '"><th scope="row">' + esc(k === 'meko_l' ? 'Already Solved (Meko)' : 'Keyword search + same agent') + '</th>' +
      cell('Called', int(s.links), 'num') + cell('Agreed', int(s.correct), 'num') + cell('Wrong', int(s.wrong_on_dup), 'num') + cell('Judged repeats', int(s.judged_same), 'num') +
      cell('Caught' + (P ? ' of ' + P : ''), '<span class="num">' + int(s.correct) + '</span> <span class="hint">(' + pct(s.recall) + ')</span>' + (ci(s.recall_ci95) ? ' <span class="ci">95% CI ' + ci(s.recall_ci95) + '</span>' : ''), 'caught') + '</tr>').join('') + '</tbody>';
  const m = B.systems.meko_l, mh = B.maintainer_hours;
  const parts = [];
  if (num(m.precision_judged)) parts.push('<b class="num">' + pct(m.precision_judged) + '</b> of the desk\'s repeat calls were right (maintainer-confirmed or judged the same problem by a separate model that saw only the two reports)');
  if (num(m.lead_hours_median)) parts.push('it called the duplicates it caught at filing, a median of <b class="num">' + hrs(m.lead_hours_median) + '</b> before a maintainer marked them' + (mh && num(mh.median) ? ' (all ' + mh.n + ' duplicates: a median of ' + hrs(mh.median) + ' to mark)' : ''));
  else if (mh && num(mh.median)) parts.push('maintainers took a median of <b class="num">' + hrs(mh.median) + '</b> to mark all ' + mh.n + ' duplicates');
  if (C && num(C.right)) parts.push('this run used Meko OSS for all ' + int(B.issues) + ' issues; the live desk on this page (Meko Cloud) repeated it on the ' + C.n + ' maintainer duplicates: <b class="num">' + C.right + '</b> caught, <b class="num">' + C.wrong + '</b> wrong, keyword search <span class="num">' + C.bm25_right + '</span>');
  $('#scoreFoot').innerHTML = parts.length ? parts.join('; ') + '.' : '';
  $('#scoreFoot').hidden = !parts.length;
  $('#score').hidden = false;
}
function backfillSection(N) {
  const B = N.backfill;
  if (B && Array.isArray(B.order) && B.systems) {
    const wl = windowLabel(B.window), L = B.labeler || {};
    $('#bfTitle').textContent = 'Does it work? Every issue' + (wl ? ' of ' + wl : '') + ', called as it was filed.';
    $('#bfSub').innerHTML = (num(B.issues) ? '<span class="num">' + int(B.issues) + '</span> issues, each checked only against what existed the moment it was filed. ' : '') +
      (num(B.positives) ? 'Maintainers later marked <span class="num">' + B.positives + '</span> of them as duplicates: a call is right when it names the original they named. ' : '') +
      'Calls on issues maintainers never marked were judged blind by a separate model' + (L.model ? ' (' + esc(L.model) + ')' : '') + ' that saw only the two reports, not which system made the call' +
      (num(L.maintainer_confirmed) ? '; it agreed with the maintainers on <span class="num">' + L.confirmed_judged_same + '</span> of <span class="num">' + L.maintainer_confirmed + '</span> confirmed links' : '') + '.';
    const rows = B.order.map(k => [k, B.systems[k]]).filter(([, s]) => s);
    $('#bfTable').innerHTML = '<thead><tr><th scope="col">System</th><th scope="col">Repeat calls</th><th scope="col">Maintainers agreed</th><th scope="col">Wrong original</th><th scope="col">Judged same / related</th><th scope="col">Right calls</th><th scope="col">Duplicates caught <span class="hint">of ' + int(B.positives) + '</span></th><th scope="col">Tokens per issue</th></tr></thead><tbody>' +
      rows.map(([k, s], i) => '<tr class="' + (i === 0 ? 'us' : '') + '"><th scope="row">' + esc(s.label || k) + '</th><td class="num">' + int(s.links) + '</td><td class="num">' + int(s.correct) + '</td><td class="num">' + int(s.wrong_on_dup) + '</td>' +
        '<td class="num">' + int(s.judged_same) + ' / ' + int(s.judged_related) + '</td>' +
        '<td class="num">' + pct(s.precision_judged) + (ci(s.precision_judged_ci95) ? ' <span class="ci">' + ci(s.precision_judged_ci95) + '</span>' : '') + '</td>' +
        '<td class="num">' + int(s.correct) + ' <span class="hint">(' + pct(s.recall) + ')</span>' + (ci(s.recall_ci95) ? ' <span class="ci">' + ci(s.recall_ci95) + '</span>' : '') + '</td>' +
        '<td class="num">' + int(s.tokens_avg) + '</td></tr>').join('') + '</tbody>';
    const notes = [];
    const pr = B.paired?.meko_l_vs_bm25_l;
    if (pr) notes.push('Same issues, same agent, only the search differs: Meko memory caught <b class="num">' + pr.only_a.length + '</b> maintainer duplicates keyword search missed (' + pr.only_a.map(link).join(', ') + '); keyword search caught <b class="num">' + pr.only_b.length + '</b> that Meko missed.');
    const ml = B.systems.meko_l, mk = B.systems.meko;
    if (ml && mk) notes.push('Learnings on or off: <span class="num">' + int(ml.correct) + '</span> vs <span class="num">' + int(mk.correct) + '</span> duplicates caught; <span class="num">' + int(ml.via_learning_correct) + '</span> right calls came through a Learning in this window. Maintainers rarely repeat a decision within two months, so this test cannot show what Learnings add.');
    const D = N.dev;
    if (D?.prompt1) notes.push('The recall prompt and the second check were chosen on ' + windowLabel(D.window) + ' (<span class="num">' + int(D.issues) + '</span> issues), never on this window: right calls <span class="num">' + pct(D.prompt1.precision_judged) + '</span> with the first prompt, <span class="num">' + pct(D.prompt2.precision_judged) + '</span> with the tuned prompt, <span class="num">' + pct(D.prompt2_second_check.precision_judged) + '</span> with the second check.');
    if (ml?.possible_only) notes.push('When the second check disagreed, the desk said “new” and named the closest earlier report as related: <span class="num">' + int(ml.possible_only.links) + '</span> times here, <span class="num">' + int(ml.possible_only.correct) + '</span> of them a maintainer duplicate.');
    $('#bfTable').insertAdjacentHTML('afterend', '<p class="hint tnote">Ranges are 95% confidence intervals. Right calls = maintainer-confirmed plus judged the same problem, over all repeat calls.</p>' + notes.map(t => '<p class="bf-note">' + t + '</p>').join(''));
    const C = (B.catches || []).filter(c => c && c.n);
    if (C.length) {
      $('#catches').innerHTML = C.map(c => '<li><span class="pair">' + link(c.n) + ' <span class="arr" aria-hidden="true">→</span> ' + (c.orig ? link(c.orig) : '') + '</span><span class="tt">' + esc(c.title || '') + '</span>' +
        '<span class="small">' + (c.decider || num(c.lead_hours) ? 'maintainer ' + (c.decider ? '@' + esc(c.decider) + ' ' : '') + 'marked it' + (num(c.lead_hours) ? ' <b class="num">' + hrs(c.lead_hours) + '</b> after filing' : '') : '') + '</span></li>').join('');
      $('#catchesBox').hidden = false;
    }
    const U = (B.unclosed || []).filter(u => u && u.n);
    { // the wall: every repeat call of the replay, each a real issue pair, in filing order
      const ml0 = B.systems?.meko_l || {}, rel = num(ml0.judged_related) ? ml0.judged_related : 0;
      const tiles = [...C.map(c => ({ ...c, k: 'w-conf' })), ...U.map(u => ({ ...u, k: 'w-same' }))].sort((a, b) => a.n - b.n);
      if (tiles.length) {
        const short = t => esc(String(t || '').replace(/^(\[[^\]]*\]\s*)+/, '').replace(/`/g, '').slice(0, 70));
        $('#wall').innerHTML = tiles.map((c, i) => '<a class="tile ' + c.k + '" style="--i:' + i + '" href="' + issueUrl(c.n) + '" target="_blank" rel="noopener" title="' + esc(c.title || '') + '"><span class="pair">#' + c.n + ' <span aria-hidden="true">→</span> #' + c.orig + '</span><span class="tt">' + short(c.title) + '</span></a>').join('') +
          Array.from({ length: rel }, (_, j) => '<span class="tile w-rel" style="--i:' + (tiles.length + j) + '"><span class="pair">related</span><span class="tt">labeler: related, not the same</span></span>').join('');
        $('#wallTitle').innerHTML = 'Every repeat call it made: <span class="num">' + int(tiles.length + rel) + '</span>';
        $('#wallLegend').innerHTML = '<b class="c-fixed">Green ' + int(C.length) + '</b>: a maintainer later closed the report as that duplicate. <b class="c-accent">Blue ' + int(U.length) + '</b>: maintainers never marked it; a blind labeler judged the two the same problem. <b>Grey ' + int(rel) + '</b>: the labeler judged them related, not the same. Each call was made the moment the issue was filed, before any maintainer decision.';
        $('#wallBox').hidden = false;
        const wl = $('#wall');
        if (reduced() || !('IntersectionObserver' in window)) wl.classList.add('go');
        else { const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { wl.classList.add('go'); io.disconnect(); } }, { threshold: 0.25 }); io.observe(wl); }
      }
    }
    const W = (B.wrong || []).filter(w => w && w.n);
    if (W.length) {
      $('#wrongBox h3').textContent = 'Where it named the wrong original';
      $('#wrong').innerHTML = W.map(w => '<li><span class="pair">' + link(w.n) + ' <span class="arr" aria-hidden="true">→</span> <s>' + link(w.linked) + '</s></span><span class="tt">' + esc(w.title || '') + '</span><span class="small">' + (w.accept?.length ? 'maintainers named ' + w.accept.map(link).join(', ') : '') + '</span></li>').join('');
      $('#wrongBox').hidden = false;
    } else if (U.length) {
      $('#wrongBox h3').textContent = 'Repeats maintainers never marked';
      $('#wrong').innerHTML = '<li class="hint">No repeat call named the wrong original on an issue maintainers marked. ' + int(U.length) + ' calls were on issues still open as separate reports, judged the same problem:</li>' +
        U.slice(0, 8).map(u => '<li><span class="pair">' + link(u.n) + ' <span class="arr" aria-hidden="true">→</span> ' + link(u.orig) + '</span><span class="tt">' + esc(u.title || '') + '</span><span class="small">' + esc(u.why || '') + '</span></li>').join('');
      $('#wrongBox').hidden = false;
    }
  } else { $('#bfTable').closest('.tablewrap').hidden = true; }
  const p = N.parity;
  if (p && num(p.n) && num(p.top1_same)) {
    $('#parity').innerHTML = 'The same <span class="num">' + p.n + '</span> searches on Meko Cloud and on self-hosted Meko OSS returned the same top issue <span class="num">' + p.top1_same + '</span> times' + (num(p.avg_overlap5) ? '; on average <span class="num">' + p.avg_overlap5.toFixed(1) + '</span> of the top five were shared' : '') + '. The live desk runs on Cloud; the full-window test and the ledger run on OSS (Meko Free caps Cloud searches at 1,000 per account).';
    $('#parityBox').hidden = false;
  }
  const g = N.gap;
  if (g && num(g.shortfalls)) {
    const parts = ['Meko\'s Self-learning log flagged <span class="num">' + g.shortfalls + '</span> searches that came back weak.'];
    if (num(g.kb_pages)) parts.push('A gap agent added YugabyteDB docs pages for them; the Meko knowledge base now holds <span class="num">' + g.kb_pages + '</span> pages.');
    if (num(g.verified)) parts.push('Re-run <span class="num">' + g.verified + '</span>: ' + [num(g.improved) ? '<span class="num">' + g.improved + '</span> improved' : '', num(g.unchanged) ? '<span class="num">' + g.unchanged + '</span> unchanged' : '', num(g.worse) ? '<span class="num">' + g.worse + '</span> worse' : ''].filter(Boolean).join(', ') + '.');
    if (num(g.not_rerun) && g.not_rerun > 0) parts.push('<span class="num">' + g.not_rerun + '</span> not re-run' + (g.not_rerun_reason ? ': ' + esc(g.not_rerun_reason) : '') + '.');
    $('#gap').innerHTML = parts.join(' ');
    $('#gapBox').hidden = false;
  }
  ledgerBox(N);
}
const REPO_RAW = 'https://raw.githubusercontent.com/ToukoUrsin/already-solved/main/';
function ledgerBox(N) {
  const start = N.ledger_prereg?.start; if (!start) return;
  const box = $('#ledgerBox'); if (!box) return;
  const base = 'Pre-registered plan: every yugabyte-db issue filed from <b class="num">' + esc(start.slice(0, 16).replace('T', ' ')) + ' UTC</b> is to get one call from a frozen copy of this method, committed to GitHub before maintainers decide, with keyword search run beside it. <a href="https://github.com/ToukoUrsin/already-solved/blob/main/PREREG.md" target="_blank" rel="noopener">The plan</a> · <a href="https://github.com/ToukoUrsin/already-solved/blob/main/ledger/README.md" target="_blank" rel="noopener">the ledger</a>.';
  $('#ledgerText').innerHTML = base;
  box.hidden = false;
  if (Date.now() < Date.parse(start)) return; // nothing to read before the first covered issue
  fetch(REPO_RAW + 'ledger/score.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject()).then(s => {
    if (!num(s.issues) || !s.issues) return;
    $('#ledgerStats').innerHTML = 'As of ' + esc(String(s.updated_at || '').slice(0, 16).replace('T', ' ')) + ' UTC: <span class="num">' + int(s.issues) + '</span> issues called, <span class="num">' + int(s.repeats_called) + '</span> repeats; maintainers have marked <span class="num">' + int(s.maintainer_duplicates) + '</span> duplicates so far: desk right <span class="num">' + int(s.right) + '</span>, wrong <span class="num">' + int(s.wrong) + '</span>, missed <span class="num">' + int(s.missed) + '</span>' + (s.bm25 ? '; keyword search right <span class="num">' + int(s.bm25.right) + '</span>, wrong <span class="num">' + int(s.bm25.wrong) + '</span>' : '') + (num(s.right_ahead_of_maintainer) && s.right_ahead_of_maintainer ? '; <span class="num">' + s.right_ahead_of_maintainer + '</span> right calls came before the maintainer' + (num(s.lead_h_median) ? ', a median of ' + hrs(s.lead_h_median) + ' earlier' : '') : '') + '.';
  }).catch(() => { $('#ledgerStats').textContent = 'Not running yet: its runner (GitHub Actions on this repo) is not available, so no calls have been committed. Calls are never backfilled after maintainers decide, so issues filed before it runs stay uncalled.'; });
}

function bars(N) {
  const rows = [['hit1', 'Right earlier issue ranked first by the search', N.n_repeats], ['caught', 'Repeats the agent linked to the right issue', N.n_repeats], ['false_alarm', 'New issues linked to something (lower is better)', N.n_new]];
  const W = 520, rowH = 26, labelW = 132, plotW = W - labelW - 56;
  let y = 0, svg = '';
  for (const [k, title, n] of rows) {
    svg += '<text x="0" y="' + (y + 14) + '" class="ct">' + esc(title) + ' <tspan class="cn">(n=' + n + ')</tspan></text>'; y += 24;
    for (const s of ['meko', 'bm25', 'github']) {
      const v = N.systems[s]?.[k]; if (!num(v)) continue; const w = Math.max(2, v * plotW);
      svg += '<g class="bar" tabindex="0"><title>' + esc(SERIES[s].name) + ': ' + pct(v) + ' (' + N.systems[s][k + '_n'] + ' of ' + n + ')</title>' +
        '<text x="' + (labelW - 8) + '" y="' + (y + rowH / 2 + 4) + '" text-anchor="end" class="cl">' + esc(SERIES[s].short) + '</text>' +
        '<rect x="' + labelW + '" y="' + (y + 3) + '" width="' + w + '" height="' + (rowH - 6) + '" rx="3" fill="' + SERIES[s].color + '"/>' +
        '<text x="' + (labelW + w + 6) + '" y="' + (y + rowH / 2 + 4) + '" class="cv">' + pct(v) + '</text></g>';
      y += rowH + 2;
    }
    y += 18;
  }
  return '<svg viewBox="0 0 ' + W + ' ' + y + '" width="100%" role="img" aria-label="Replay results by system"><style>.ct{font:600 13px Archivo,sans-serif;fill:#1B1A17}.cn{font-weight:400;fill:#6B665B}.cl{font:13px Archivo,sans-serif;fill:#4A463D}.cv{font:12px ui-monospace,Menlo,Consolas,monospace;fill:#1B1A17}.bar:focus{outline:none}.bar:focus rect,.bar:hover rect{opacity:.85}</style>' + svg + '</svg>';
}
function earlier(N) {
  const s = N.systems;
  if (!s?.meko || !s?.bm25 || !s?.github) { $('.earlier').hidden = true; return; }
  const when = N.replay_measured_at || N.measured_at;
  $('#earlierTitle').textContent = 'Earlier test' + (when ? ' (' + shortDay(when) + ')' : '') + ': held-out duplicates, replayed';
  $('#headline').innerHTML = 'We replayed ' + N.n_repeats + ' reports that a human maintainer closed as duplicates between ' + day(N.query_start) + ' and ' + day(N.snapshot) + ', each searched only against issues filed before it. Meko memory ranked the right earlier issue first for <span class="num">' + pct(s.meko.hit1) + '</span>, keyword search for <span class="num">' + pct(s.bm25.hit1) + '</span>, GitHub search on the title for <span class="num">' + pct(s.github.hit1) + '</span>. With the same agent deciding, the desk linked <span class="num">' + pct(s.meko.caught) + '</span> correctly (keyword: ' + pct(s.bm25.caught) + ') and linked <span class="num">' + pct(s.meko.false_alarm) + '</span> of new issues to something (keyword: ' + pct(s.bm25.false_alarm) + ').';
  $('#chart').innerHTML = bars(N) + '<figcaption>Held-out test split. Ground truth is the maintainers\' own "Duplicate of #N" links on github.com/yugabyte/yugabyte-db. Hover a bar for counts.</figcaption>';
  const row = (label, f) => '<tr><th>' + label + '</th>' + ['meko', 'bm25', 'github'].map(x => '<td class="num">' + f(s[x]) + '</td>').join('') + '</tr>';
  $('#table').innerHTML = '<tr><th></th><th>Already Solved</th><th>BM25 + agent</th><th>GitHub search</th></tr>' +
    row('Right link, repeats', v => pct(v.caught)) + row('Wrong link, repeats', v => pct(v.wrong_link)) + row('Any link, new issues', v => pct(v.false_alarm)) + row('Right issue ranked first', v => pct(v.hit1)) + row('Right issue in top 5', v => pct(v.recall5));
  $('#method').innerHTML = esc(N.method || '') + (N.measured_at ? ' Measured ' + day(N.measured_at) + (N.commit ? ' on commit <span class="mono">' + esc(N.commit) + '</span>' : '') + '.' : '');
  if (N.repeat?.cold && N.repeat?.warm) { const R = N.repeat, c = R.cold, w = R.warm, rowr = (l, a, b) => '<tr><th>' + l + '</th><td class="num">' + a + '</td><td class="num">' + b + '</td></tr>';
    const mh = N.maintainer_hours;
    $('#repeat').innerHTML = '<h3>First time vs repeat</h3><p>The first time a problem arrives, nobody has decided anything yet' + (mh && num(mh.median) ? ': maintainers took a median of <span class="num">' + mh.median + ' hours</span> to call these reports duplicates' + (num(mh.n) ? ' (n=' + mh.n + ')' : '') : '') + '. Once one maintainer decision is in Meko, the next report of the same problem is a repeat. We measured it on ' + R.n + ' real cases: the desk checked a reworded copy of each report before and after the curator stored the maintainer\'s real decision.</p>' +
      '<table class="t"><tr><th></th><th>First time</th><th>Repeat</th></tr>' + rowr('Linked to the right issue', c.correct + ' of ' + R.n, w.correct + ' of ' + R.n) + rowr('Sent to a maintainer', c.escalated, w.escalated) + rowr('Linked to a wrong issue', c.wrong, w.wrong) + rowr('Candidates the agent read (median)', c.median_read, w.median_read) + rowr('LLM tokens (median)', int(c.median_tokens), int(w.median_tokens)) + rowr('Seconds (median)', c.median_seconds, w.median_seconds) + '</table>' +
      '<p class="hint" style="margin-top:8px">' + esc(R.what || '') + ' Same desk code, same threshold.' + (num(w.fast) ? ' Repeat runs took the fast path (one candidate) in ' + w.fast + ' of ' + R.n + ' cases.' : '') + (R.examples?.length ? ' Open one: ' + R.examples.map(e => '<a href="/?t=' + e.cold_ticket + '">first time</a> / <a href="/?t=' + e.warm_ticket + '">repeat</a> (#' + e.n + ')').join(', ') + '.' : '') + '</p>'; }
}
function twiceSection(N) {
  if (N.repeat_v3?.cold && N.repeat_v3?.warm) return twiceSection3(N);
  const R = N.repeat_v2; if (!R?.cold || !R?.warm) return;
  const c = R.cold, w = R.warm, row = (l, a, b, hi) => '<tr' + (hi ? ' class="us"' : '') + '><th scope="row">' + l + '</th><td class="num">' + a + '</td><td class="num">' + b + '</td></tr>';
  $('#twiceLede').innerHTML = 'Once a maintainer decides that one report repeats another, the curator stores that decision in Meko as a Learning. Does the next report of the same problem get the right answer? We took the ' + int(R.n) + ' reworded repeat reports from our first repeat test and checked each twice on this desk: once with its maintainer decision hidden, once with it in memory.';
  $('#twiceTable').innerHTML = '<thead><tr><th scope="col"></th><th scope="col">Decision hidden</th><th scope="col">Decision in Meko</th></tr></thead><tbody>' +
    row('Right original named (linked or “possibly”)', int(c.right_named) + ' of ' + int(R.n), int(w.right_named) + ' of ' + int(R.n), true) +
    row('Linked to the right issue', int(c.linked_right), int(w.linked_right)) + row('Linked to a wrong issue', int(c.linked_wrong), int(w.linked_wrong)) +
    row('Learning recalled by the search', int(c.learning_recalled), int(w.learning_recalled)) +
    row('Candidates read (median)', c.median_read, w.median_read) + row('LLM tokens (median)', int(Math.round(c.median_tokens)), int(Math.round(w.median_tokens))) + '</tbody>';
  const call = x => x.match ? 'linked #' + x.match : x.possible ? '“possibly” #' + x.possible : 'new, no pick';
  $('#twiceList').innerHTML = (R.changed || []).map(x => '<li><span class="pair">' + link(x.n) + ' <span class="arr" aria-hidden="true">→</span> ' + link(x.orig) + '</span><span class="tt">hidden: <a href="/?t=' + esc(x.cold.ticket) + '">' + call(x.cold) + '</a> · in Meko: <a href="/?t=' + esc(x.warm.ticket) + '">' + call(x.warm) + '</a></span><span class="small ' + (x.better ? 'c-fixed' : x.worse ? 'c-new' : '') + '">' + (x.better ? (x.cold.match && !x.warm.match ? 'better: wrong link withdrawn' : 'better: right original named') : x.worse ? 'worse' : 'neither right') + '</span></li>').join('');
  $('#twiceNote').innerHTML = esc(R.what || '') + ' Not cheaper: this desk reads five candidates for every report so that live answers and the replay follow one path. The first version took a one-candidate shortcut on repeats (results below, under the earlier test).';
  $('#twiceBox').hidden = false;
}
function twiceSection3(N) { // never solve it twice, v3: a remembered decision is checked first
  const R = N.repeat_v3, c = R.cold, p = R.plain, f = R.full;
  if (!p || !f) return;
  const cols = [['Nothing about the case in memory', c], ['Decided report in Meko memory, no Learning', p], ['Plus the decision as a Learning (the live desk)', f]];
  const row = (l, g, hi) => '<tr' + (hi ? ' class="us"' : '') + '><th scope="row">' + l + '</th>' + cols.map(([, x]) => '<td class="num">' + g(x) + '</td>').join('') + '</tr>';
  $('#twiceLede').innerHTML = 'Once a maintainer decides that one report repeats another, the curator stores that decision in Meko as a Learning, with the decided report\'s own words. When the same problem comes back in other words, Meko recalls the decision and the agent checks only that; if it holds, nothing else is read and no second check runs. We took the ' + int(R.n) + ' reworded repeat reports from our earlier repeat tests and checked each three times. The middle column is the strongest fair baseline: the decided report is already in Meko memory and the ledger knows how it was closed, just no Learning.';
  $('#twiceTable').innerHTML = '<thead><tr><th scope="col"></th>' + cols.map(([h]) => '<th scope="col">' + h + '</th>').join('') + '</tr></thead><tbody>' +
    row('Linked to the right issue', x => int(x.linked_right) + ' of ' + int(R.n), true) +
    row('Right original named (linked or “possibly”)', x => int(x.right_named)) + row('Linked to a wrong issue', x => int(x.linked_wrong)) +
    row('Its own decision recalled and held', x => x === f ? int(x.held) : '–') +
    row('Issues the agent read (median)', x => x.median_read) + row('LLM tokens, every step (median)', x => int(Math.round(x.median_tokens)), true) +
    row('Second check run', x => int(x.second_checks)) + row('Seconds (median)', x => x.median_seconds) + '</tbody>';
  const call = x => x.match ? 'linked #' + x.match : x.possible ? '“possibly” #' + x.possible : 'new, no pick';
  $('#twiceList').innerHTML = (R.plain_vs_full || []).map(x => '<li><span class="pair">' + link(x.n) + ' <span class="arr" aria-hidden="true">→</span> ' + link(x.orig) + '</span><span class="tt">no Learning: <a href="/?t=' + esc(x.plain.ticket) + '">' + call(x.plain) + '</a> · with it: <a href="/?t=' + esc(x.full.ticket) + '">' + call(x.full) + '</a></span><span class="small ' + (x.better ? 'c-fixed' : x.worse ? 'c-new' : '') + '">' + (x.better ? 'better' : x.worse ? 'worse' : 'same outcome') + '</span></li>').join('') || '<li class="hint">None: every call was the same.</li>';
  $('#twiceNote').innerHTML = 'Plain memory was as right or righter (' + int(p.linked_right) + ' vs ' + int(f.linked_right) + ' linked); the Learning\'s gain is cost: ' + int(Math.round(p.median_tokens)) + ' → ' + int(Math.round(f.median_tokens)) + ' median LLM tokens, ' + p.median_read + ' → ' + f.median_read + ' issue read, second check ' + int(p.second_checks) + ' → ' + int(f.second_checks) + ' times. With the decided report hidden as well, the Learning alone still linked ' + int(R.warm.linked_right) + ' (' + int(c.linked_right) + ' without it). ' + esc(R.what || '') + ' Try it on the desk: confirm a link, then paste the same problem in other words.';
  $('#twiceBox').hidden = false;
}
loadNumbers().then(N => {
  NUM = N;
  try { twiceSection(N); } catch (e) { console.error(e); }
  scoreboard(N.backfill, N.cloud);
  backfillSection(N);
  earlier(N);
  for (const el of document.querySelectorAll('[data-k]:not(.node)')) { const v = N[el.dataset.k]; if (v != null && v !== '') el.textContent = /_start$/.test(el.dataset.k) ? day(v) : String(v); }
  if (N.truth_html) $('#truth').innerHTML = N.truth_html;
  if (N.bot?.repeat && N.bot?.desk_on_bot_subset) { const B = N.bot, D = B.desk_on_bot_subset;
    $('#botcmp').innerHTML = '<h3>Against Yugabyte\'s own duplicate bot</h3><p>The tracker already has a bot (yb-agentk-dev) that comments with possible duplicates. On the test split it commented on <span class="num">' + B.repeat.commented + ' of ' + B.repeat.n + '</span> human-decided repeats. On those ' + D.n + ', the bot named the right original somewhere in its comment <span class="num">' + B.repeat.named_right + '</span> times (as its first suggestion ' + B.repeat.first_right + '). On the same ' + D.n + ', Meko ranked it first <span class="num">' + D.first_right + '</span> times and the desk linked it <span class="num">' + D.linked_right + '</span> times. Small sample; the bot reads the full thread later, the desk only the report as filed.</p>'; }
  if (N.learning?.runs?.length) { const L = N.learning;
    $('#learn').innerHTML = '<h3>The learning loop, measured</h3><p>Meko\'s Self-learning log flags searches that came back with only a weak match. ' + L.n + ' of those were reports maintainers later marked as repeats. For each, the Curator stored the maintainer\'s link as a memory, then Meko replayed the same search: <span class="num">' + L.to_high + ' of ' + L.n + '</span> now reach the high band (average best score ' + L.avg_before.toFixed(2) + ' → ' + L.avg_after.toFixed(2) + '). This shows the team memory sticks for the same report; it is not part of the replay tests above.</p>' +
      '<div class="tablewrap"><table class="t"><tr><th>Report</th><th>Confirmed original</th><th>Before</th><th>After</th></tr>' + L.runs.map(r => '<tr><td>' + link(r.report) + ' ' + esc(String(r.title || '').slice(0, 64)) + '</td><td>' + link(r.original) + '</td><td class="num">' + esc(r.before) + ' ' + r.before_score.toFixed(2) + '</td><td class="num">' + esc(r.after) + ' ' + r.after_score.toFixed(2) + '</td></tr>').join('') + '</table></div>'; }
  if (!learningsLoaded && N.learnings && num(N.learnings.promoted_cloud)) learnCountFallback(N.learnings);
  $('#foot').innerHTML = 'Built by Touko Ursin with AI agents (Claude). Issue data: public GitHub issues of <a href="https://github.com/yugabyte/yugabyte-db">yugabyte/yugabyte-db</a>' + (N.snapshot ? ', snapshot ' + day(N.snapshot) : '') + '. Docs: <a href="https://github.com/yugabyte/yugabyte-db/tree/master/docs">YugabyteDB docs</a> (Apache-2.0).' + (N.repo ? ' Code: <a href="' + esc(N.repo) + '">' + esc(N.repo.replace('https://', '')) + '</a>.' : '');
  if (N.repo) $('#repoLink').href = N.repo;
}).catch(() => { $('#headline').textContent = 'Replay results are not available right now.'; });

/* ---------- learnings (real maintainers) and private proposals (visitors) ---------- */
let learningsLoaded = false;
function learnCountFallback(L) {
  $('#learnCount').innerHTML = 'The curator promoted <b class="num">' + int(L.promoted_cloud) + '</b>' + (num(L.decisions_total) ? ' of <span class="num">' + int(L.decisions_total) + '</span>' : '') + ' real maintainer duplicate decisions to Meko collective memory as Learnings.';
  $('#learnList').hidden = true;
}
fetch('/api/learnings').then(r => r.ok ? r.json() : Promise.reject()).then(L => {
  const items = (L.items || []).filter(x => x && x.dup && x.orig).sort((a, b) => String(b.decided_at || '').localeCompare(String(a.decided_at || ''))).slice(0, 8);
  if (!items.length && !num(L.promoted)) return Promise.reject();
  learningsLoaded = true;
  $('#learnCount').innerHTML = num(L.promoted) ? 'The curator promoted <b class="num">' + int(L.promoted) + '</b>' + (num(L.total) ? ' of <span class="num">' + int(L.total) + '</span>' : '') + ' real maintainer duplicate decisions to Meko collective memory. Every new check sees them, dated, so nothing decided after a report can leak into its verdict.' + (items.length ? ' Newest:' : '') : '';
  $('#learnList').innerHTML = items.map(x => '<li><span class="num when">' + day(x.decided_at) + '</span><span class="lt">' + (x.decider ? '<b>@' + esc(x.decider) + '</b> closed ' : 'Closed ') + link(x.dup) + ' as a duplicate of ' + link(x.orig) +
    (x.dup_title || x.orig_title ? '<span class="small">' + esc(x.orig_title || x.dup_title) + '</span>' : '') + '</span></li>').join('');
  $('#learnList').hidden = !items.length;
}).catch(() => {
  if (NUM?.learnings && num(NUM.learnings.promoted_cloud)) learnCountFallback(NUM.learnings);
  else if (!learningsLoaded) $('#learnList').hidden = true;
});

function loadActivity() {
  fetch('/api/activity').then(r => r.ok ? r.json() : Promise.reject()).then(a => {
    if (!a.recent?.length) { $('#activity').innerHTML = '<li class="hint">No visitor reviews yet. Check an issue above and propose a link.</li>'; return; }
    $('#activity').innerHTML = '<li class="hint">' + int(a.tickets) + (a.tickets == 1 ? ' live check' : ' live checks') + ' by visitors, ' + int(a.confirmed) + (a.confirmed == 1 ? ' link' : ' links') + ' proposed as the same problem.</li>' + a.recent.map(t =>
      '<li><span class="num when">' + day(t.created_at) + '</span><span class="lt">' + (t.issue_number ? link(t.issue_number) + ' ' + esc(String(t.title || '').slice(0, 60)) : '<span class="hint">a pasted report</span>') + ': <b>' + (t.match_number ? '#' + t.match_number : t.verdict === 'offtopic' ? 'not YugabyteDB' : 'new') + '</b>' + (t.review ? ' · proposal: ' + esc(t.review) : '') + '</span></li>').join('');
  }).catch(() => { $('#activity').innerHTML = '<li class="hint">Visitor activity is unavailable right now.</li>'; });
}
loadActivity();

/* ---------- live strip ---------- */
const hoursBetween = (a, b) => { const x = Date.parse(a), y = Date.parse(b); return num(x) && num(y) ? (y - x) / 36e5 : null; };
fetch('/api/live').then(r => r.ok ? r.json() : Promise.reject()).then(L => {
  const items = (L.items || []).filter(x => x && x.n);
  if (!items.length) return;
  let right = 0, decided = 0;
  $('#liveList').innerHTML = items.map(x => {
    const linked = x.match && x.verdict !== 'new' && x.verdict !== 'offtopic';
    const call = linked ? '<span class="call rep">repeat of ' + link(x.match) + '</span>' : '<span class="call new">' + (x.verdict === 'offtopic' ? 'not YugabyteDB' : 'new: escalate') + '</span>';
    let out = '<span class="out wait">waiting for maintainers</span>';
    if (x.outcome) {
      decided++;
      const ok = x.outcome.dup_of ? x.outcome.dup_of === x.match : !linked;
      if (ok && x.outcome.dup_of) right++;
      const lead = x.outcome.decided_at ? hoursBetween(x.called_at || x.filed, x.outcome.decided_at) : null;
      out = '<span class="out ' + (ok ? 'ok' : 'miss') + '">' + (x.outcome.dup_of ? 'maintainer: duplicate of ' + link(x.outcome.dup_of) : 'maintainer closed it') + (x.outcome.decided_at ? ' ' + day(x.outcome.decided_at) : '') + (ok && x.outcome.dup_of && num(lead) && lead > 0 ? ' · desk was ' + hrs(lead) + ' earlier' : '') + '</span>';
    }
    return '<li><span class="ln">' + link(x.n) + (x.filed ? ' <span class="small">' + day(x.filed) + '</span>' : '') + '</span><span class="lt">' + esc(x.title || '') + '</span>' + call + out + '</li>';
  }).join('');
  $('#liveSub').innerHTML = 'The desk calls each new issue as it is filed, before anyone has replied, then waits to see what maintainers decide.' + (decided ? ' So far maintainers have decided <span class="num">' + decided + '</span> of these <span class="num">' + items.length + '</span>.' : '');
  $('#live').hidden = false;
}).catch(() => {});

/* ---------- Meko self-learning, read live ---------- */
fetch('/api/learning').then(r => r.ok ? r.json() : Promise.reject()).then(L => {
  const q = L.quality || {}; if (!q.searches) return;
  const todo = (L.todo || []).find(t => t.id === 'add_context');
  $('#mekolive').innerHTML = '<h3>Meko Self-learning, read live</h3><p>Of the last <span class="num">' + q.searches + '</span> searches on this datapack' + (L.window?.from ? ' (' + day(L.window.from) + ' to today)' : '') + ', <span class="num">' + q.high + '</span> found a strong match: context quality <span class="num">' + q.pct + '%</span>.' + (todo ? ' Meko\'s to-do list: ' + esc(String(todo.title).toLowerCase()) + '. A maintainer decision promoted by the curator is the context that fixes them.' : '') + ' <span class="hint">From selflearning_status, cached briefly.</span></p>';
}).catch(() => {});

/* ---------- team memory, kept current ---------- */
fetch('/api/memory').then(r => r.ok ? r.json() : null).then(m => {
  if (!m) return;
  const base = 'Team memory: 8,957 issues filed 1 Apr 2025 to 3 Dec 2026';
  const extra = (m.ledger_since_snapshot || 0) - (m.since_snapshot || 0);
  $('#memLine').textContent = m.since_snapshot ? base + ', plus ' + m.since_snapshot.toLocaleString('en') + ' filed since, added as they arrive' + (extra > 0 ? '; ' + extra.toLocaleString('en') + ' newer ones (to #' + m.ledger_newest + ') are matched by keyword until they fit the free memory budget' : ' (newest #' + m.newest + ')') + '. Checked ' + day(m.at) + '.' : base + '.';
}).catch(() => {});
