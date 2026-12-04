// Every number on the site comes from here: node scripts/numbers.mjs <eval.json> <results-dir> <threshold> > public/numbers.json
import fs from 'node:fs';
import { execSync } from 'node:child_process';
const [evalPath, dir, thr] = process.argv.slice(2);
const T = +thr;
const ev = JSON.parse(fs.readFileSync(evalPath, 'utf8'));
const load = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const wilson = (k, n) => { if (!n) return [0, 0]; const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - h) / d, (c + h) / d]; };
const systems = {};
let nRep = 0, nNew = 0;
for (const s of ['meko', 'bm25', 'github']) {
  const rows = load(dir + '/final-' + s + '-all.jsonl').filter(r => r.split === 'test');
  const pos = rows.filter(r => r.kind === 'repeat'), neg = rows.filter(r => r.kind === 'new');
  const linked = r => r.verdict && r.verdict.match != null && r.verdict.confidence >= T;
  const caught = pos.filter(r => linked(r) && r.verdict.correct).length;
  const wrong = pos.filter(r => linked(r) && !r.verdict.correct).length;
  const fa = neg.filter(linked).length;
  nRep = Math.max(nRep, pos.length); nNew = Math.max(nNew, neg.length);
  systems[s] = { n_repeats: pos.length, n_new: neg.length, caught: caught / pos.length, caught_n: caught, caught_ci95: wilson(caught, pos.length),
    wrong_link: wrong / pos.length, wrong_link_n: wrong, false_alarm: fa / neg.length, false_alarm_n: fa, false_alarm_ci95: wilson(fa, neg.length),
    hit1: pos.filter(r => r.rank === 0).length / pos.length, hit1_n: pos.filter(r => r.rank === 0).length, hit1_ci95: wilson(pos.filter(r => r.rank === 0).length, pos.length), recall5: pos.filter(r => r.rank >= 0 && r.rank < 5).length / pos.length,
    avg_tokens: Math.round(rows.reduce((a, r) => a + (r.tokens || 0), 0) / rows.length), median_retrieve_ms: rows.map(r => r.retrieve_ms).sort((a, b) => a - b)[Math.floor(rows.length / 2)] };
}
let commit = 'uncommitted'; try { commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch {}
const out = {
  measured_at: new Date().toISOString(), commit, threshold: T, repo: process.env.REPO_URL || null,
  snapshot: ev.snapshot, corpus_start: ev.corpus_start, query_start: ev.query_start, corpus_size: ev.corpus_size, total_issues: ev.total_issues,
  total_pairs: ev.total_pairs, excluded_original_before_corpus: ev.excluded_original_before_corpus,
  n_repeats: nRep, n_new: nNew, systems,
  method: 'Test split of ' + nRep + ' maintainer-confirmed repeats and ' + nNew + ' randomly sampled issues nobody marked as a repeat, all filed between ' + ev.query_start.slice(0, 10) + ' and ' + ev.snapshot.slice(0, 10) + '. Each report is searched only against the ' + ev.corpus_size + ' issues in memory that were filed before it (corpus from ' + ev.corpus_start + '). A link counts as right if it points to the original or to an earlier report of the same problem. The recall agent and its threshold (' + T + ', chosen on a separate dev split) are identical for all three systems; only the search differs.',
};
// first-time vs repeat: how long maintainers took to mark each test repeat, vs how long the desk takes to answer
if (process.env.ISSUES) {
  const want = new Set(ev.queries.filter(q => q.split === 'test' && q.orig).map(q => q.n)); const hrs = [];
  for (const l of fs.readFileSync(process.env.ISSUES, 'utf8').split('\n')) { if (!l) continue; const d = JSON.parse(l); if (!want.has(d.number)) continue;
    const c = (d.comments?.nodes || []).find(c => /duplicate of/i.test(c.body || '')); const e = (d.timelineItems?.nodes || []).find(x => x.__typename === 'MarkedAsDuplicateEvent');
    const t = [c?.createdAt, e?.createdAt, d.stateReason === 'DUPLICATE' ? d.closedAt : null].filter(Boolean).sort()[0]; if (t) hrs.push((new Date(t) - new Date(d.createdAt)) / 3600e3); }
  hrs.sort((a, b) => a - b); const q = f => +hrs[Math.floor(hrs.length * f)].toFixed(1);
  out.maintainer_hours = { n: hrs.length, median: q(0.5), p25: q(0.25), p75: q(0.75), what: 'hours from filing to the maintainer marking the report as a duplicate (comment, duplicate event or close as duplicate)' };
}
const exf = 'public/examples.json';
if (fs.existsSync(exf)) { const secs = JSON.parse(fs.readFileSync(exf, 'utf8')).map(e => e.result.trace.reduce((a, s) => a + s.ms, 0) / 1000).sort((a, b) => a - b);
  out.desk_seconds = { n: secs.length, median: +secs[Math.floor(secs.length / 2)].toFixed(1), max: +secs[secs.length - 1].toFixed(1), what: 'seconds for one full desk run (Meko search, ledger, recall agent, Meko log), recorded examples' };
  out.desk_steps = 5; }
const lf = dir + '/learning.json';
if (fs.existsSync(lf)) {
  const L = JSON.parse(fs.readFileSync(lf, 'utf8'));
  const runs = L.runs.filter(r => r.before && r.after);
  out.learning = { at: L.at, n: runs.length, to_high: runs.filter(r => r.after.band === 'high').length, improved: runs.filter(r => r.after.best_score > r.before.best_score + 0.005).length,
    top_is_confirmed_link: runs.filter(r => r.top_is_confirmed_link).length,
    avg_before: +(runs.reduce((a, r) => a + r.before.best_score, 0) / runs.length).toFixed(3), avg_after: +(runs.reduce((a, r) => a + r.after.best_score, 0) / runs.length).toFixed(3),
    runs: runs.map(r => ({ report: r.report, original: r.original, title: r.title, before: r.before.band, before_score: r.before.best_score, after: r.after.band, after_score: r.after.best_score })) };
}
out.truth_html = '<h3>What is real, what is not</h3><p><b>Real:</b> every issue, title, date, status and fix PR comes from the public GitHub tracker of yugabyte/yugabyte-db (' + ev.total_issues.toLocaleString('en') + ' issues, snapshot ' + ev.snapshot.slice(0, 10) + '). Ground truth is the ' + ev.total_pairs + ' "Duplicate of #N" links maintainers wrote. Meko memory holds the ' + ev.corpus_size.toLocaleString('en') + ' issues filed since ' + ev.corpus_start + '; repeats of older issues (' + ev.excluded_original_before_corpus + ') are left out of the test.</p><p><b>Not real:</b> nobody at Yugabyte uses this desk. "Confirm link as maintainer" is you playing the maintainer; confirmed links do go into the live Meko memory.</p><p><b>Limits:</b> issue text is as it reads today (authors can edit it later). Maintainers do not mark every repeat, so some "wrong links" on new issues may be real repeats. Live checks run on the Meko free tier, so they are capped; recorded examples replay saved runs.</p>';
console.log(JSON.stringify(out, null, 1));
