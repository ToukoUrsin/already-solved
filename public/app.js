const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = s => s ? String(s).slice(0, 10) : '';
const issueUrl = n => 'https://github.com/yugabyte/yugabyte-db/issues/' + n;
const pct = x => (x * 100).toFixed(0) + '%';
const SERIES = { meko: { name: 'Already Solved (Meko memory + recall agent)', short: 'Already Solved', color: '#2D5DB0' }, bm25: { name: 'Keyword search (BM25) + the same recall agent', short: 'BM25 + agent', color: '#B25F8F' }, github: { name: 'GitHub issue search on the title', short: 'GitHub search', color: '#7F7F2C' } };
let busy = false, current = null, paused = null;
const recordedOn = r => r.recorded_at || r.saved_at || null;

const BAND = { fixed: 'Already fixed', regressed: 'Fixed before, back again', known: 'Known problem, still open', closed: 'Seen before, closed unfixed', new: 'New problem: escalate', offtopic: 'Not a YugabyteDB report', rejected: 'Not the same: escalate', paused: 'Live check paused: no verdict' };
const BANDCLASS = { fixed: 'fixed', regressed: 'new', known: 'known', closed: 'known', new: 'new', offtopic: 'idle', rejected: 'new', paused: 'idle' };
const link = n => '<a href="' + issueUrl(n) + '" target="_blank" rel="noopener">#' + n + '</a>';
function statusChip(c) {
  if (!c.status) return '';
  const label = c.status === 'fixed' ? 'fixed ' + day(c.closed) : c.status === 'closed' ? 'closed ' + day(c.closed) : 'open';
  return '<span class="chip ' + c.status + '">' + esc(label) + '</span>';
}
const fixText = h => h?.fix?.pr ? ' by <a href="https://github.com/yugabyte/yugabyte-db/pull/' + h.fix.pr + '" target="_blank" rel="noopener">PR #' + h.fix.pr + '</a>' : h?.fix?.commit ? ' by commit “' + esc(h.fix.commit.slice(0, 90)) + '”' : '';
function verdictLine(r) {
  const h = r.hit || r.candidates.find(c => c.n === r.match) || {};
  const via = r.via ? ' <span class="hint">(the closest report, ' + link(r.via) + ', was closed as a duplicate of it)</span>' : '';
  switch (r.verdict) {
    case 'fixed': return ['Same problem as ' + link(r.match) + ', fixed' + fixText(h) + ' on ' + day(h.closed) + '.' + via, 'Point the reporter to the fix. If they already run a build from after ' + day(h.closed) + ', it is a regression: reopen ' + link(r.match) + '.'];
    case 'regressed': return ['Looks like ' + link(r.match) + ' again. It was fixed' + fixText(h) + ' on ' + day(h.closed) + '.' + via, 'This report shows it on a newer build (master, CI or a sanitizer lane), so treat it as a regression: reopen ' + link(r.match) + ' or link the two.'];
    case 'known': return ['Same problem as ' + link(r.match) + ', open since ' + day(h.filed) + '.' + via, 'Link the report to ' + link(r.match) + ' and add any new detail there.'];
    case 'closed': return ['Same problem as ' + link(r.match) + ', closed without a fix on ' + day(h.closed) + '.' + via, 'Maintainers decided not to fix it then. Check that thread before reopening.'];
    case 'offtopic': return ['This does not read like a YugabyteDB report, so nothing was linked.', ''];
    case 'paused': return ['Live checking is paused: this demo\'s model budget is used up, so the recall agent made no verdict on this report.', r.candidates.length ? 'Below are the earlier issues Meko memory recalled for it: candidates from search only, not a verdict. The examples on this page are recorded runs.' : 'Meko memory recalled no earlier issue for it. The examples on this page are recorded runs.'];
    default:
      if (r.proposed && r.disputed) return ['No auto-link. A maintainer rejected ' + link(r.disputed) + ' for this or a similar report' + (r.disputed !== r.proposed.n ? ' (the recall agent picked ' + link(r.proposed.n) + ', which maintainers had closed as a duplicate of it)' : ', although the recall agent rated it ' + (r.confidence ?? 0).toFixed(2)) + '.', 'A maintainer should decide: confirm it, reject it again, or enter the right issue.'];
      if (r.proposed) return ['No confident match. Closest: ' + link(r.proposed.n) + ' at confidence ' + (r.confidence ?? 0).toFixed(2) + '; the desk links at ' + r.threshold + '.', 'A maintainer should decide: confirm it, reject it, or enter the right issue.'];
      return [r.candidates.length ? 'No earlier issue has the same symptom.' : 'Nothing like it in team memory.', 'Send it to a maintainer. If they know the original, saving it here teaches the desk.'];
  }
}
function renderTag(r) {
  current = r;
  const v = r.review === 'rejected' && r.verdict !== 'new' ? 'rejected' : r.verdict;
  const shown = r.match || r.proposed?.n;
  let [line, next] = verdictLine(r);
  if (r.review === 'rejected' && shown) { line = 'A maintainer said this is not the same problem as ' + link(shown) + '.'; next = 'Escalated to a maintainer. Rechecking this report will not link it to ' + link(shown) + ' again, and similar reports will not be auto-linked there.'; }
  const m = shown ? (r.hit && r.match ? r.hit : r.candidates.find(c => c.n === shown) || r.proposed) : null;
  const asOf = r.recorded && recordedOn(r) ? 'Recorded run, ' + day(recordedOn(r)) : r.example || r.query?.n ? 'as filed ' + day(r.asOf) : 'checked ' + day(r.asOf);
  const q = r.query || {};
  const facts = [
    q.n ? '<span>Report <b>' + link(q.n) + '</b></span>' : '',
    r.verdict === 'paused' ? '<span>Recall agent <b>did not run</b> <span class="hint">(model budget used up)</span></span>' : '<span>Recall agent confidence <b class="num">' + (r.confidence ?? 0).toFixed(2) + '</b> <span class="hint">(links at ' + r.threshold + ')</span></span>',
    (r.band ? '<span>Meko match quality <b>' + esc(r.band) + '</b></span>' : ''),
    r.tokens != null && r.verdict !== 'paused' ? '<span>LLM tokens <b class="num">' + r.tokens + '</b>' + (r.fast ? ' <span class="hint">(repeat fast path)</span>' : '') + '</span>' : '',
    r.conversation ? '<span>Meko conversation <b class="mono">' + esc(String(r.conversation).slice(0, 8)) + '</b></span>' : '',
  ].join('');
  let truth = '';
  if (r.example && r.groundTruth) {
    const g = r.groundTruth;
    const ok = g.orig ? (r.match && (g.accept.includes(r.match) || g.accept.includes(r.via))) : !r.match;
    truth = '<div class="truth ' + (ok ? 'ok' : 'miss') + '"><b>' + (ok ? 'Matches what maintainers did' : 'Differs from what maintainers did') + ':</b> ' +
      (g.orig ? 'a maintainer closed #' + q.n + ' as a duplicate of ' + link(g.orig) + (g.closed ? ' on ' + day(g.closed) : '') + (g.evidence ? ' (“' + esc(g.evidence) + '”)' : '') + '.' : 'nobody marked #' + q.n + ' as a repeat.') + '</div>';
  }
  const live = !r.example && r.ticket;
  const saved = live && r.cached ? '<p class="saved">Recorded run, ' + day(r.saved_at || r.asOf) + '. ' + (paused?.paused ? esc(paused.line.replace(/ The examples.*$/, '')) : '<button class="link" id="rerun" type="button">Run it again live</button>') + '</p>' : '';
  let actions = '';
  if (live && !r.review && r.verdict !== 'offtopic') {
    const target = r.match || r.proposed?.n;
    actions = '<div class="actions">' + (target ? '<button id="confirm">Confirm #' + target + ' as maintainer</button><button class="ghost" id="reject">Not the same problem</button>' : '') +
      '<form class="linkform" id="linkform"><label for="orig" class="hint">' + (target ? 'Or enter the right original' : 'Know the original? Teach the desk') + '</label><span class="row"><input id="orig" type="text" inputmode="numeric" placeholder="#33068" autocomplete="off"><button class="ghost" type="submit">Save link</button></span></form>' +
      '<p class="hint demo">Demo: you play the maintainer. Every review is logged with a time and can be undone; a real desk would sit behind the team\'s GitHub login.</p></div>';
  }
  const docs = r.kb?.length ? '<div class="docs"><h3>Docs Meko found</h3>' + r.kb.map(d => '<p>' + (d.url ? '<a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.title) + '</a>' : esc(d.title)) + (d.section ? ' <span class="hint">· ' + esc(d.section) + '</span>' : '') + '<br><span class="hint">' + esc(d.text.slice(0, 160)) + '…</span></p>').join('') + '</div>' : '';
  const cands = r.candidates.length ? '<div class="cands"><h3>' + (r.verdict === 'paused' ? 'Candidates Meko memory recalled (search only, not a verdict)' : 'Earlier issues Meko recalled') + '</h3>' + r.candidates.map(c =>
    '<div class="cand' + (c.n === shown || c.n === r.via ? ' pick' : '') + '"><a class="num" href="' + issueUrl(c.n) + '" target="_blank" rel="noopener">#' + c.n + '</a><span class="t" title="' + esc(c.title || c.text) + '">' + esc(c.title || c.text) + '</span><span class="chips">' + (c.confirmed ? '<span class="conf" title="A maintainer confirmed a report as a repeat of this issue; the curator saved that decision to Meko memory">confirmed link</span>' : '') + statusChip(c) + '</span></div>').join('') + '</div>' : '';
  const trace = '<div class="trace"><h3>What the desk did</h3><ol>' + r.trace.map(t =>
    '<li><span class="who">' + esc(t.agent) + '</span><span>' + esc(t.action) + (t.tool ? ' <span class="tool mono">' + esc(t.tool) + '</span>' : '') + (t.returned != null ? ' · ' + (t.band ? 'band <b>' + esc(t.band) + '</b>, ' : '') + 'kept ' + t.kept + ' of ' + t.returned + (t.dropped_future > 0 ? ' (' + t.dropped_future + ' filed later, dropped)' : '') + (t.kb ? ', ' + t.kb + ' doc' + (t.kb > 1 ? 's' : '') : '') + (t.rejected ? ', ' + t.rejected + ' maintainer rejection' + (t.rejected > 1 ? 's' : '') : '') : '') + (t.tokens ? ' · ' + t.tokens + ' tokens' : '') + '</span><span class="ms num">' + t.ms + ' ms</span></li>').join('') + '</ol></div>';
  const historyHtml = r.reviews?.length ? '<div class="history"><h3>Review log</h3><ul>' + r.reviews.map(x => '<li><span class="num">' + esc(String(x.at).slice(0, 16).replace('T', ' ')) + '</span> ' + esc(x.reviewer || 'visitor') + ': ' + esc(x.action) + (x.issue ? ' #' + x.issue : '') + '</li>').join('') + '</ul></div>' : '';
  $('#out').innerHTML = '<article class="tag' + (r.match && !r.review ? ' proposal' : '') + (r.review === 'confirmed' ? ' torn' : '') + (r.review === 'rejected' ? ' rejected' : '') + '" id="tag">' +
    '<div class="band ' + BANDCLASS[v] + '"><span>' + BAND[v] + '</span><span class="num">' + esc(asOf) + '</span></div>' +
    '<div class="tag-body">' + saved + '<p class="verdict-line">' + line + '</p>' + (m?.title && r.review !== 'rejected' ? '<p class="orig-title">' + esc(m.title) + '</p>' : '') +
    (next ? '<p class="next">' + next + '</p>' : '') +
    (r.why ? '<p class="why"><span class="hint">Recall agent:</span> ' + esc(r.why) + '</p>' : '') + '<div class="facts">' + facts + '</div>' + truth + actions +
    (r.example ? '<p class="hint" style="margin-top:14px">Recorded run' + (recordedOn(r) ? ', ' + day(recordedOn(r)) : '') + ': the desk\'s own answer, saved when it ran, for a real issue as of the day it was filed (' + day(r.asOf) + '). ' + (paused?.paused ? 'Live checking is paused, so this stored result is replayed as it was.' : 'Paste a new report to use the live desk and review links yourself.') + '</p>' : '') +
    '<div class="stamp" id="stamp">' + stampText(r) + '</div>' + docs + cands + trace + historyHtml + '</div></article>';
  if (live && !r.review) {
    $('#confirm') && ($('#confirm').onclick = () => doReview('confirm')); $('#reject') && ($('#reject').onclick = () => doReview('reject'));
    $('#linkform') && ($('#linkform').onsubmit = e => { e.preventDefault(); const v = $('#orig').value.trim(); if (!/\d/.test(v)) { $('#err').textContent = 'Enter the original issue number, like 33068.'; $('#orig').focus(); return; } doReview('link', v); });
  }
  $('#undo') && ($('#undo').onclick = () => doReview('undo'));
  $('#rerun') && ($('#rerun').onclick = () => run(current.query.n ? { ref: String(current.query.n), force: true } : { title: current.query.title, body: current._body || '', force: true }, 'Checking again'));
  if (live && history.replaceState) history.replaceState(null, '', '?t=' + r.ticket);
}
function stampText(r) {
  if (r.review === 'confirmed') return '<b>Saved to team memory.</b> The curator stored this maintainer decision in Meko' + (r.memory_id ? ' as <span class="mono">' + esc(String(r.memory_id).slice(0, 8)) + '</span>' : '') + '. The next report like this one finds it first; when Meko rates that match high, the recall agent only has to check that one link. <button class="link" id="undo" type="button">Undo</button>';
  if (r.review === 'rejected') return '<b>Rejection saved.</b> ' + (r.memory_id ? 'The curator stored “not the same problem” in Meko as <span class="mono">' + esc(String(r.memory_id).slice(0, 8)) + '</span>. Rechecking this report will not link it there, and similar reports carry the rejection as evidence. <button class="link" id="undo" type="button">Undo</button>' : 'Nothing was proposed, so nothing was stored.');
  return '';
}
async function doReview(action, issue) {
  document.querySelectorAll('#tag button').forEach(b => b.disabled = true); $('#err').textContent = '';
  try {
    const r = await post('/api/review', { ticket: current.ticket, action, issue });
    const fresh = await (await fetch('/api/ticket/' + current.ticket)).json();
    renderTag({ ...fresh, cached: false });
    loadActivity();
  } catch (e) { $('#err').textContent = e.message; document.querySelectorAll('#tag button').forEach(b => b.disabled = false); }
}
async function post(url, data) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  let j; try { j = await res.json(); } catch { throw new Error('The server did not answer. Try again in a moment.'); }
  if (!res.ok) throw new Error(j.error || 'Request failed.');
  return j;
}
function loading(label) {
  $('#out').innerHTML = '<article class="tag loading"><div class="band"><span>' + esc(label) + '</span><span class="pulse"></span></div><div class="tag-body"><p class="idle-copy">' + (paused?.paused ? 'Searching team memory in Meko. Live checking is paused (model budget used up), so you will get the candidates search found, not a verdict.' : 'Searching team memory in Meko, then the recall agent reads the candidates. Usually 6 to 15 seconds.') + '</p></div></article>';
}
async function run(payload, label) {
  if (busy) { $('#err').textContent = 'Still checking the previous report. Wait for its verdict, then send this one.'; return; }
  busy = true; $('#err').textContent = '';
  if (history.replaceState) history.replaceState(null, '', payload.example ? '?example=' + payload.example : location.pathname);
  document.querySelectorAll('button').forEach(b => b.disabled = true);
  loading(label);
  try { const res = await post('/api/triage', payload); res._body = payload.body; if (res.paused && !paused?.paused) { paused = { paused: true, line: 'Live checking is paused: this demo\'s model budget is used up. The examples below are recorded runs.' }; $('#paused').textContent = paused.line; $('#paused').hidden = false; } renderTag(res); if (matchMedia('(max-width:860px)').matches) $('#out').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  catch (e) { $('#err').textContent = e.message; $('#out').innerHTML = '<article class="tag"><div class="band idle"><span>No verdict</span></div><div class="tag-body"><p class="idle-copy">' + esc(e.message) + '</p></div></article>'; }
  finally { busy = false; document.querySelectorAll('button').forEach(b => b.disabled = false); }
}
$('#byRef').addEventListener('submit', e => { e.preventDefault(); const ref = $('#ref').value.trim(); if (!ref) { $('#err').textContent = 'Type an issue number, like 35783, or paste its link.'; $('#ref').focus(); return; } $('#title').value = ''; $('#body').value = ''; run({ ref }, 'Checking #' + ref.replace(/\D+/g, ' ').trim().split(' ').pop()); });
$('#byText').addEventListener('submit', e => { e.preventDefault(); const title = $('#title').value.trim(), body = $('#body').value.trim(); if (title.length < 8) { $('#err').textContent = 'Give the report a title of at least a few words.'; $('#title').focus(); return; } $('#ref').value = ''; run({ title, body }, 'Checking your report'); });

// is live checking possible? Says so above the forms when the demo's model budget is used up (no model call is made to find out)
fetch('/api/status').then(r => r.ok ? r.json() : null).then(s => { paused = s; if (s?.paused && $('#paused')) { $('#paused').textContent = s.line; $('#paused').hidden = false; } }).catch(() => {});

fetch('/examples.json').then(r => r.json()).then(list => {
  $('#examples').innerHTML = list.map(e => '<button class="ex" type="button" data-id="' + esc(e.id) + '"><span class="num">#' + e.result.query.n + '</span><span>' + esc(e.result.query.title) + '</span></button>').join('');
  $('#examples').querySelectorAll('button').forEach(b => b.onclick = () => run({ example: b.dataset.id }, 'Replaying #' + b.querySelector('.num').textContent.slice(1)));
  const want = new URLSearchParams(location.search).get('example');
  const tk = new URLSearchParams(location.search).get('t');
  if (tk && /^\d+$/.test(tk)) fetch('/api/ticket/' + tk).then(r => r.ok ? r.json() : Promise.reject()).then(t => { if (t.query?.n) $('#ref').value = t.query.n; else { $('#title').value = t.query?.title || ''; $('#body').value = t.body || ''; } renderTag({ ...t, cached: false }); }).catch(() => { $('#err').textContent = 'That saved check was not found.'; });
  if (want) { const bs = [...$('#examples').querySelectorAll('button')]; const b = bs.find(x => x.dataset.id === want || x.dataset.id === 'ex' + want) || bs[+want]; b && b.click(); }
}).catch(() => {});

function bars(N) {
  const rows = [['hit1', 'Right earlier issue ranked first by the search', N.n_repeats], ['caught', 'Repeats the agent linked to the right issue', N.n_repeats], ['false_alarm', 'New issues linked to something (lower is better)', N.n_new]];
  const W = 520, rowH = 26, gap = 6, left = 0, labelW = 132, plotW = W - labelW - 56;
  let y = 0, svg = '';
  for (const [k, title, n] of rows) {
    svg += '<text x="0" y="' + (y + 14) + '" class="ct">' + esc(title) + ' <tspan class="cn">(n=' + n + ')</tspan></text>'; y += 24;
    for (const s of ['meko', 'bm25', 'github']) {
      const v = N.systems[s][k]; const w = Math.max(2, v * plotW);
      svg += '<g class="bar" tabindex="0"><title>' + esc(SERIES[s].name) + ': ' + pct(v) + ' (' + N.systems[s][k + '_n'] + ' of ' + n + ')</title>' +
        '<text x="' + (labelW - 8) + '" y="' + (y + rowH / 2 + 4) + '" text-anchor="end" class="cl">' + esc(SERIES[s].short) + '</text>' +
        '<rect x="' + labelW + '" y="' + (y + 3) + '" width="' + w + '" height="' + (rowH - 6) + '" rx="4" fill="' + SERIES[s].color + '"/>' +
        '<text x="' + (labelW + w + 6) + '" y="' + (y + rowH / 2 + 4) + '" class="cv">' + pct(v) + '</text></g>';
      y += rowH + 2;
    }
    y += 18;
  }
  return '<svg viewBox="0 0 ' + W + ' ' + y + '" width="100%" role="img" aria-label="Replay results by system"><style>.ct{font:600 13px Archivo,sans-serif;fill:#1B1A17}.cn{font-weight:400;fill:#6B665B}.cl{font:13px Archivo,sans-serif;fill:#4A463D}.cv{font:12px "JetBrains Mono",monospace;fill:#1B1A17}.bar:focus{outline:none}.bar:focus rect,.bar:hover rect{opacity:.85}</style>' + svg + '</svg>';
}
fetch('/numbers.json').then(r => r.json()).then(N => {
  const s = N.systems;
  $('#headline').innerHTML = 'We replayed ' + N.n_repeats + ' reports that a human maintainer closed as duplicates between ' + day(N.query_start) + ' and ' + day(N.snapshot) + ', each searched only against issues filed before it. Meko memory ranked the right earlier issue first for <span class="num">' + pct(s.meko.hit1) + '</span>, keyword search for <span class="num">' + pct(s.bm25.hit1) + '</span>, GitHub search on the title for <span class="num">' + pct(s.github.hit1) + '</span>. With the same agent deciding, the desk linked <span class="num">' + pct(s.meko.caught) + '</span> correctly (keyword: ' + pct(s.bm25.caught) + ') and linked <span class="num">' + pct(s.meko.false_alarm) + '</span> of new issues to something (keyword: ' + pct(s.bm25.false_alarm) + ').';
  $('#chart').innerHTML = bars(N) + '<figcaption>Held-out test split. Ground truth is the maintainers\' own "Duplicate of #N" links on github.com/yugabyte/yugabyte-db. Hover a bar for counts.</figcaption>';
  const row = (k, label, f) => '<tr><th>' + label + '</th>' + ['meko', 'bm25', 'github'].map(x => '<td class="num">' + f(s[x], x) + '</td>').join('') + '</tr>';
  $('#table').innerHTML = '<tr><th></th><th>Already Solved</th><th>BM25 + agent</th><th>GitHub search</th></tr>' +
    row('caught', 'Right link, repeats', v => pct(v.caught)) +
    row('wrong', 'Wrong link, repeats', v => pct(v.wrong_link)) +
    row('fa', 'Any link, new issues', v => pct(v.false_alarm)) +
    row('h1', 'Right issue ranked first', v => pct(v.hit1)) +
    row('r5', 'Right issue in top 5', v => pct(v.recall5));
  $('#method').innerHTML = esc(N.method) + ' Measured ' + day(N.measured_at) + ' on commit <span class="mono">' + esc(N.commit) + '</span>.';
  $('#truth').innerHTML = N.truth_html;
  if (N.repeat) { const R = N.repeat, c = R.cold, w = R.warm, rowr = (l, a, b) => '<tr><th>' + l + '</th><td class="num">' + a + '</td><td class="num">' + b + '</td></tr>';
    $('#repeat').innerHTML = '<h3>First time vs repeat</h3><p>The first time a problem arrives, nobody has decided anything yet: maintainers took a median of <span class="num">' + (N.maintainer_hours?.median ?? '?') + ' hours</span> to call these reports duplicates (n=' + (N.maintainer_hours?.n ?? '?') + '). Once one maintainer decision is in Meko, the next report of the same problem is a repeat. We measured it on ' + R.n + ' real cases: the desk checked a reworded copy of each report before and after the curator stored the maintainer\'s real decision.</p>' +
      '<table class="t"><tr><th></th><th>First time</th><th>Repeat</th></tr>' + rowr('Linked to the right issue', c.correct + ' of ' + R.n, w.correct + ' of ' + R.n) + rowr('Sent to a maintainer', c.escalated, w.escalated) + rowr('Linked to a wrong issue', c.wrong, w.wrong) + rowr('Candidates the agent read (median)', c.median_read, w.median_read) + rowr('LLM tokens (median)', c.median_tokens.toLocaleString('en'), w.median_tokens.toLocaleString('en')) + rowr('Seconds (median)', c.median_seconds, w.median_seconds) + '</table>' +
      '<p class="hint" style="margin-top:8px">' + esc(R.what) + ' Same desk code, same threshold. Repeat runs took the fast path (one candidate) in ' + w.fast + ' of ' + R.n + ' cases.' + (R.examples?.length ? ' Open one: ' + R.examples.map(e => '<a href="/?t=' + e.cold_ticket + '">first time</a> / <a href="/?t=' + e.warm_ticket + '">repeat</a> (#' + e.n + ')').join(', ') + '.' : '') + '</p>'; }
  if (N.bot) { const B = N.bot, D = B.desk_on_bot_subset;
    $('#botcmp').innerHTML = '<h3>Against Yugabyte\'s own duplicate bot</h3><p>The tracker already has a bot (yb-agentk-dev) that comments with possible duplicates. On the test split it commented on <span class="num">' + B.repeat.commented + ' of ' + B.repeat.n + '</span> human-decided repeats. On those ' + D.n + ', the bot named the right original somewhere in its comment <span class="num">' + B.repeat.named_right + '</span> times (as its first suggestion ' + B.repeat.first_right + '). On the same ' + D.n + ', Meko ranked it first <span class="num">' + D.first_right + '</span> times and the desk linked it <span class="num">' + D.linked_right + '</span> times. Small sample; the bot reads the full thread later, the desk only the report as filed.</p>'; }
  if (N.learning) { const L = N.learning;
    $('#learn').innerHTML = '<h3>The learning loop, measured</h3><p>Meko\'s Self-learning log flags searches that came back with only a weak match. ' + L.n + ' of those were reports maintainers later marked as repeats. For each, the Curator stored the maintainer\'s link as a memory, then Meko replayed the same search: <span class="num">' + L.to_high + ' of ' + L.n + '</span> now reach the high band (average best score ' + L.avg_before.toFixed(2) + ' → ' + L.avg_after.toFixed(2) + '). This shows the team memory sticks for the same report; it is not part of the replay test above.</p>' +
      '<table class="t"><tr><th>Report</th><th>Confirmed original</th><th>Before</th><th>After</th></tr>' + L.runs.map(r => '<tr><td><a href="https://github.com/yugabyte/yugabyte-db/issues/' + r.report + '">#' + r.report + '</a> ' + esc(r.title.slice(0, 64)) + '</td><td><a href="https://github.com/yugabyte/yugabyte-db/issues/' + r.original + '">#' + r.original + '</a></td><td class="num">' + r.before + ' ' + r.before_score.toFixed(2) + '</td><td class="num">' + r.after + ' ' + r.after_score.toFixed(2) + '</td></tr>').join('') + '</table>'; }
  $('#foot').innerHTML = 'Built by Touko Ursin with AI agents (Claude). Issue data: public GitHub issues of <a href="https://github.com/yugabyte/yugabyte-db">yugabyte/yugabyte-db</a>, snapshot ' + day(N.snapshot) + '. Docs: <a href="https://github.com/yugabyte/yugabyte-db/tree/master/docs">YugabyteDB docs</a> (Apache-2.0).' + (N.repo ? ' Code: <a href="' + esc(N.repo) + '">' + esc(N.repo.replace('https://', '')) + '</a>.' : '');
  if (N.repo) $('#repoLink').href = N.repo;
}).catch(() => { $('#headline').textContent = 'Replay results are not available right now.'; });

function loadActivity() {
  fetch('/api/activity').then(r => r.json()).then(a => {
    if (!a.recent?.length) { $('#activity').innerHTML = '<li class="hint">No live reports yet. Paste one above.</li>'; return; }
    $('#activity').innerHTML = '<li class="hint">' + a.tickets + (a.tickets == 1 ? ' live report' : ' live reports') + ' checked, ' + a.confirmed + (a.confirmed == 1 ? ' link' : ' links') + ' confirmed by a maintainer.</li>' + a.recent.map(t =>
      '<li><span class="num">' + day(t.created_at) + '</span> ' + (t.issue_number ? link(t.issue_number) + ' ' + esc(String(t.title || '').slice(0, 60)) : '<span class="hint">a pasted report</span>') + ': <b>' + (t.match_number ? '#' + t.match_number : t.verdict === 'offtopic' ? 'not YugabyteDB' : 'new') + '</b>' + (t.review ? ' · ' + esc(t.review) : '') + '</li>').join('');
  }).catch(() => { $('#activity').innerHTML = '<li class="hint">Activity is unavailable right now.</li>'; });
}
loadActivity();

function loadLearning() {
  fetch('/api/learning').then(r => r.ok ? r.json() : Promise.reject()).then(L => {
    const q = L.quality || {}; if (!q.searches) return;
    const todo = (L.todo || []).find(t => t.id === 'add_context');
    $('#mekolive').innerHTML = '<h3>Meko Self-learning, read live</h3><p>Of the last <span class="num">' + q.searches + '</span> searches on this datapack (' + day(L.window?.from) + ' to today), <span class="num">' + q.high + '</span> found a strong match: context quality <span class="num">' + q.pct + '%</span>.' + (todo ? ' Meko\'s to-do list: ' + esc(todo.title.toLowerCase()) + '. A maintainer link from this desk is the context that fixes them.' : '') + ' <span class="hint">From selflearning_status, refreshed every 10 minutes.</span></p>';
  }).catch(() => {});
}
loadLearning();
