const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = s => s ? String(s).slice(0, 10) : '';
const issueUrl = n => 'https://github.com/yugabyte/yugabyte-db/issues/' + n;
const pct = x => (x * 100).toFixed(0) + '%';
const SERIES = { meko: { name: 'Already Solved (Meko memory + recall agent)', short: 'Already Solved', color: '#2D5DB0' }, bm25: { name: 'Keyword search (BM25) + the same recall agent', short: 'BM25 + agent', color: '#B25F8F' }, github: { name: 'GitHub issue search on the title', short: 'GitHub search', color: '#7F7F2C' } };
let busy = false, current = null;

const BAND = { fixed: 'Already fixed', known: 'Known problem, still open', new: 'New problem: escalate' };
function statusChip(c) {
  if (c.confirmed) return '<span class="chip confirmed">maintainer-confirmed</span>';
  if (!c.status) return '';
  const label = c.status === 'fixed' ? 'fixed ' + day(c.closed) : c.status === 'closed' ? 'closed ' + day(c.closed) : 'open';
  return '<span class="chip ' + c.status + '">' + esc(label) + '</span>';
}
function renderTag(r) {
  current = r;
  const v = r.verdict;
  const m = r.match ? r.candidates.find(c => c.n === r.match) : null;
  const asOf = r.example ? 'as filed ' + day(r.asOf) : 'checked ' + day(r.asOf);
  let line;
  if (v === 'fixed') line = 'Same problem as <a href="' + issueUrl(r.match) + '" target="_blank" rel="noopener">#' + r.match + '</a>, fixed' + (m?.fix?.pr ? ' by <a href="https://github.com/yugabyte/yugabyte-db/pull/' + m.fix.pr + '" target="_blank" rel="noopener">PR #' + m.fix.pr + '</a>' : '') + ' on ' + day(m?.closed) + '.';
  else if (v === 'known') line = 'Same problem as <a href="' + issueUrl(r.match) + '" target="_blank" rel="noopener">#' + r.match + '</a>, ' + (m?.status === 'closed' ? 'closed without a fix on ' + day(m.closed) : 'open since ' + day(m?.filed)) + '.';
  else line = r.candidates.length ? 'No earlier issue has the same symptom. Send it to a maintainer.' : 'Nothing like it in team memory. Send it to a maintainer.';
  const q = r.query || {};
  const facts = [
    q.n ? '<span>Report <b><a href="' + issueUrl(q.n) + '" target="_blank" rel="noopener">#' + q.n + '</a></b></span>' : '',
    '<span>Recall agent confidence <b class="num">' + (r.confidence ?? 0).toFixed(2) + '</b> <span class="hint">(links at ' + r.threshold + ')</span></span>',
    '<span>Meko match quality <b>' + esc(r.band || 'n/a') + '</b></span>',
  ].join('');
  let truth = '';
  if (r.example && r.groundTruth) {
    const g = r.groundTruth;
    const ok = g.orig ? (r.match && g.accept.includes(r.match)) : !r.match;
    truth = '<div class="truth ' + (ok ? 'ok' : 'miss') + '"><b>' + (ok ? 'Matches what maintainers did' : 'Differs from what maintainers did') + ':</b> ' +
      (g.orig ? 'they closed #' + q.n + ' as a duplicate of <a href="' + issueUrl(g.orig) + '" target="_blank" rel="noopener">#' + g.orig + '</a>' + (g.closed ? ' on ' + day(g.closed) : '') + '.' : 'nobody marked #' + q.n + ' as a repeat.') + '</div>';
  }
  const canReview = !r.example && r.match && r.ticket;
  const cands = r.candidates.length ? '<div class="cands"><h3>Earlier issues Meko recalled</h3>' + r.candidates.map(c =>
    '<div class="cand' + (c.n === r.match ? ' pick' : '') + '"><a class="num" href="' + issueUrl(c.n) + '" target="_blank" rel="noopener">#' + c.n + '</a><span class="t" title="' + esc(c.title || c.text) + '">' + esc(c.title || c.text) + '</span>' + (c.confirmed ? '<span class="conf" title="A maintainer confirmed a report as a repeat of this issue; the curator agent saved that link to Meko memory">confirmed link</span>' : '') + statusChip(c) + '</div>').join('') + '</div>' : '';
  const trace = '<div class="trace"><h3>What the agents did</h3><ol>' + r.trace.map(t =>
    '<li><span class="who">' + esc(t.agent) + '</span><span>' + esc(t.action) + (t.tool ? ' <span class="tool mono">' + esc(t.tool) + '</span>' : '') + (t.band ? ' · band <b>' + esc(t.band) + '</b>, kept ' + t.kept + ' of ' + t.returned + (t.dropped_future ? ' (' + t.dropped_future + ' filed later, dropped)' : '') : '') + '</span><span class="ms num">' + t.ms + ' ms</span></li>').join('') + '</ol></div>';
  $('#out').innerHTML = '<article class="tag' + (r.match ? ' proposal' : '') + '" id="tag">' +
    '<div class="band ' + v + '"><span>' + BAND[v] + '</span><span class="num">' + esc(asOf) + '</span></div>' +
    '<div class="tag-body"><p class="verdict-line">' + line + '</p>' + (m ? '<p class="orig-title">' + esc(m.title) + '</p>' : '') +
    (r.why ? '<p class="why">' + esc(r.why) + '</p>' : '') + '<div class="facts">' + facts + '</div>' + truth +
    (canReview ? '<div class="actions"><button id="confirm">Confirm link as maintainer</button><button class="ghost" id="reject">Not the same problem</button><span class="hint">Confirmed links become team memory the next search finds first.</span></div>' : '') +
    (r.example && r.match ? '<p class="hint" style="margin-top:14px">Recorded run. Paste a new report to see the live desk and confirm links yourself.</p>' : '') +
    '<div class="stamp" id="stamp"></div>' + cands + trace + '</div></article>';
  if (canReview) { $('#confirm').onclick = () => doReview('confirm'); $('#reject').onclick = () => doReview('reject'); }
}
async function doReview(action) {
  const b1 = $('#confirm'), b2 = $('#reject'); b1.disabled = b2.disabled = true;
  try {
    const r = await post('/api/review', { ticket: current.ticket, action });
    if (r.review === 'confirmed' || r.already && r.review === 'confirmed') {
      $('#tag').classList.add('torn'); $('#tag').classList.remove('proposal'); $('.actions')?.remove();
      $('#stamp').innerHTML = '<b>Confirmed.</b> Saved to team memory in Meko' + (r.memory_id ? ' as <span class="mono">' + esc(r.memory_id.slice(0, 8)) + '</span>' : '') + '. The next report like this one will find the confirmed link first.';
    } else {
      $('.actions').innerHTML = '<span class="hint">Marked as not the same. Nothing was written to team memory.</span>';
    }
    loadActivity();
  } catch (e) { $('#err').textContent = e.message; b1.disabled = b2.disabled = false; }
}
async function post(url, data) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  let j; try { j = await res.json(); } catch { throw new Error('The server did not answer. Try again in a moment.'); }
  if (!res.ok) throw new Error(j.error || 'Request failed.');
  return j;
}
function loading(label) {
  $('#out').innerHTML = '<article class="tag loading"><div class="band"><span>' + esc(label) + '</span><span class="pulse"></span></div><div class="tag-body"><p class="idle-copy">Intake agent is searching team memory in Meko, then the recall agent reads the candidates. Usually 3 to 8 seconds.</p></div></article>';
}
async function run(payload, label) {
  if (busy) return; busy = true; $('#err').textContent = '';
  document.querySelectorAll('button').forEach(b => b.disabled = true);
  loading(label);
  try { renderTag(await post('/api/triage', payload)); if (matchMedia('(max-width:860px)').matches) $('#out').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  catch (e) { $('#err').textContent = e.message; $('#out').innerHTML = '<article class="tag"><div class="band idle"><span>No verdict</span></div><div class="tag-body"><p class="idle-copy">' + esc(e.message) + '</p></div></article>'; }
  finally { busy = false; document.querySelectorAll('button').forEach(b => b.disabled = false); }
}
$('#byRef').addEventListener('submit', e => { e.preventDefault(); const ref = $('#ref').value.trim(); if (!ref) { $('#err').textContent = 'Type an issue number, like 25412, or paste its link.'; $('#ref').focus(); return; } run({ ref }, 'Checking #' + ref.replace(/\D+/g, ' ').trim().split(' ').pop()); });
$('#byText').addEventListener('submit', e => { e.preventDefault(); const title = $('#title').value.trim(), body = $('#body').value.trim(); if (title.length < 8) { $('#err').textContent = 'Give the report a title of at least a few words.'; $('#title').focus(); return; } run({ title, body }, 'Checking your report'); });

fetch('/examples.json').then(r => r.json()).then(list => {
  $('#examples').innerHTML = list.map(e => '<button class="ex" type="button" data-id="' + esc(e.id) + '"><span class="num">#' + e.result.query.n + '</span><span>' + esc(e.result.query.title) + '</span></button>').join('');
  $('#examples').querySelectorAll('button').forEach(b => b.onclick = () => run({ example: b.dataset.id }, 'Replaying #' + b.querySelector('.num').textContent.slice(1)));
  const want = new URLSearchParams(location.search).get('example');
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
  $('#headline').innerHTML = 'We replayed ' + N.n_repeats + ' repeat reports filed between ' + day(N.query_start) + ' and ' + day(N.snapshot) + ', each searched only against issues filed before it. Meko memory ranked the right earlier issue first for <span class="num">' + pct(s.meko.hit1) + '</span>, keyword search for <span class="num">' + pct(s.bm25.hit1) + '</span>, GitHub search on the title for <span class="num">' + pct(s.github.hit1) + '</span>. With the same agent deciding, the desk linked <span class="num">' + pct(s.meko.caught) + '</span> correctly (keyword: ' + pct(s.bm25.caught) + ', GitHub: ' + pct(s.github.caught) + ') and linked <span class="num">' + pct(s.meko.false_alarm) + '</span> of new issues to something (keyword: ' + pct(s.bm25.false_alarm) + ').';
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
  if (N.maintainer_hours && N.desk_seconds) $('#speed').innerHTML = 'First time vs repeat: maintainers took a median of <span class="num">' + N.maintainer_hours.median + ' hours</span> to mark these repeats as duplicates (n=' + N.maintainer_hours.n + '; a quarter took over ' + Math.round(N.maintainer_hours.p75 / 24) + ' days). The desk answers in a median of <span class="num">' + N.desk_seconds.median + ' s</span>, in ' + N.desk_steps + ' agent steps, using about ' + N.systems.meko.avg_tokens.toLocaleString('en') + ' LLM tokens per report.';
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
      '<li><span class="num">' + day(t.created_at) + '</span> ' + esc(t.title.slice(0, 70)) + ': <b>' + (t.verdict === 'new' ? 'new' : '#' + t.match_number) + '</b>' + (t.review ? ' · ' + esc(t.review) : '') + '</li>').join('');
  }).catch(() => { $('#activity').innerHTML = '<li class="hint">Activity is unavailable right now.</li>'; });
}
loadActivity();
