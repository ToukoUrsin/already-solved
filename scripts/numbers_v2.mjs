// Every number on the v2 site: node scripts/numbers_v2.mjs > public/numbers.json
// Keeps the first replay's numbers (measured on its own commit, see replay_*), adds the as-if-live backfill, the dev-window tuning,
// Cloud/OSS parity, the gap agent, Learnings and the prediction ledger, all from files in results/, lib/ and ledger/.
import fs from 'node:fs';
import { execSync, execFileSync } from 'node:child_process';
const J = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const has = f => fs.existsSync(f);
const N = J('results/replay-numbers.json'); // the first replay (v1), measured on its own commit
for (const k of ['measured_at', 'commit']) if (N[k] && !N['replay_' + k]) N['replay_' + k] = N[k];
const B = 'results/backfill/';
N.backfill = JSON.parse(execFileSync('python3', ['-I', 'scripts/backfill_numbers.py', B, 'meko_l,meko,bm25_l,bm25', B + 'labels.jsonl', B + 'truth-window.json', B + 'queries-window.json'], { encoding: 'utf8' }));
// examples: right calls with the maintainer's later decision, and judged repeats maintainers never closed
const rows = fs.readFileSync(B + 'meko_l.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l));
const truth = new Map(J(B + 'truth-window.json').issues.map(t => [t.n, t]));
const titles = new Map(J(B + 'queries-window.json').map(q => [q.n, q.title]));
const labels = new Map(fs.readFileSync(B + 'labels.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(l => [l.n + '>' + l.o, l]));
const origFiled = new Map((has(B + 'originals.json') ? J(B + 'originals.json') : []).map(o => [o.n, o.filed]));
const h = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 36e5 * 10) / 10;
N.backfill.catches = rows.filter(r => r.correct).map(r => { const t = truth.get(r.n); return { n: r.n, title: titles.get(r.n), filed: r.filed, orig: r.linked, orig_title: truth.get(r.linked)?.title || null, orig_filed: origFiled.get(r.linked) || truth.get(r.linked)?.filed || null, decided_at: t?.decided_at, decider: t?.decider, lead_hours: t?.decided_at ? h(r.filed, t.decided_at) : null, conf: r.conf, why: r.why }; }).sort((a, b) => (b.lead_hours ?? 0) - (a.lead_hours ?? 0));
N.backfill.unclosed = rows.filter(r => r.linked != null && !r.positive && labels.get(r.n + '>' + r.linked)?.label === 'same').map(r => ({ n: r.n, title: titles.get(r.n), orig: r.linked, orig_title: truth.get(r.linked)?.title || null, why: labels.get(r.n + '>' + r.linked).why }));
N.backfill.wrong = rows.filter(r => r.linked != null && r.positive && !r.correct).map(r => ({ n: r.n, title: titles.get(r.n), linked: r.linked, accept: r.accept }));
// dev window: the recall prompt and the second check were chosen here, never on the test window
const lab = (r, o) => r.positive ? (r.accept.includes(o) ? 'same' : 'wrong') : (labels.get(r.n + '>' + o)?.label || 'unlabeled');
const dev = f => fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const conf = new Map(dev(B + 'dev/confirm.jsonl').map(c => [c.n + '>' + c.o, c.duplicate]));
const devArm = (rs, withConfirm) => { const t = { links: 0, same: 0, labeled: 0, maintainer_right: 0 }; for (const r of rs) { if (r.linked == null) continue; if (withConfirm && conf.get(r.n + '>' + r.linked) !== true) continue; t.links++; const x = lab(r, r.linked); if (x !== 'unlabeled') t.labeled++; if (x === 'same') t.same++; if (r.correct) t.maintainer_right++; } t.precision_judged = t.labeled ? Math.round(t.same / t.labeled * 1000) / 1000 : null; return t; };
const p1 = dev(B + 'dev/prompt1.jsonl'), p2 = dev(B + 'dev/prompt2.jsonl');
N.dev = { window: { from: p1[0].filed.slice(0, 10), to: p1[p1.length - 1].filed.slice(0, 10) }, issues: p1.length, maintainer_duplicates: p1.filter(r => r.positive).length,
  prompt1: devArm(p1, false), prompt2: devArm(p2, false), prompt2_second_check: devArm(p2, true) };
// Cloud vs OSS parity, gap agent, Learnings
if (has('results/parity.json')) { const p = J('results/parity.json'); N.parity = { n: p.n, top1_same: p.top1_same, avg_overlap5: p.avg_overlap5 }; }
if (has('results/gap/verify.json')) { const v = J('results/gap/verify.json').results, sf = J('results/gap/shortfalls.json'), pk = J('results/gap/picks.json');
  const o = k => v.filter(r => r.r?.outcome === k).length;
  N.gap = { shortfalls: sf.items.length, kb_pages: Object.keys(J('lib/docs.json')).length, verified: o('improved') + o('no_change') + o('worse'), improved: o('improved'), unchanged: o('no_change'), worse: o('worse'), not_rerun: v.filter(r => !r.r?.outcome).length, not_rerun_reason: 'Meko Free datapack limit on saved test prompts' }; }
N.learnings = { ...(N.learnings || {}), decisions_total: J('lib/learnings.all.json').length, promoted_cloud: has('results/learnings-cloud-promote.json') ? (J('results/learnings-cloud-promote.json').result?.inserted_ids || []).length : null };
// the live desk itself on Meko Cloud, on every maintainer duplicate of the test window (scripts/cloud_test.mjs)
if (has('results/cloud-test.jsonl')) {
  const cr = fs.readFileSync('results/cloud-test.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const bm = new Map(fs.readFileSync(B + 'bm25_l.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.positive).map(r => [r.n, r]));
  const c = k => cr.filter(r => r.call === k).length; const tk = cr.map(r => r.tokens).sort((a, b) => a - b);
  N.cloud = { n: cr.length, right: c('right'), wrong: c('wrong'), possible_right: c('possible_right'), possible_wrong: c('possible_wrong'), missed: c('missed'), retrieved_top5: cr.filter(r => r.retrieved_top5).length,
    tokens_median: tk[Math.floor(tk.length / 2)], bm25_right: cr.filter(r => bm.get(r.n)?.correct).length,
    only_cloud: cr.filter(r => r.call === 'right' && !bm.get(r.n)?.correct).map(r => r.n), only_bm25: cr.filter(r => r.call !== 'right' && bm.get(r.n)?.correct).map(r => r.n) };
}
// never solve it twice on this desk (scripts/repeat_v2.mjs, method in results/repeat-v2/METHOD.md, fixed before the run)
if (has('results/repeat-v2/runs.jsonl')) {
  const rr = fs.readFileSync('results/repeat-v2/runs.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const med = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const arm = k => ({ linked_right: rr.filter(r => r[k].correct).length, linked_wrong: rr.filter(r => r[k].wrong).length, possible_right: rr.filter(r => r[k].possible_right).length,
    right_named: rr.filter(r => r[k].correct || r[k].possible_right).length, unlinked: rr.filter(r => r[k].match == null).length,
    median_tokens: med(rr.map(r => r[k].tokens)), median_read: med(rr.map(r => r[k].read)), median_seconds: Math.round(med(rr.map(r => r[k].ms)) / 100) / 10,
    learning_recalled: rr.filter(r => r[k].learnings_seen > 0).length, learning_on_linked: rr.filter(r => r[k].learning_on_match).length });
  const sig = r => JSON.stringify([r.match, r.possible]);
  N.repeat_v2 = { n: rr.length, cold: arm('cold'), warm: arm('warm'), learnings_added: rr.filter(r => r.learning_added).length,
    changed: rr.filter(r => sig(r.cold) !== sig(r.warm)).map(r => ({ n: r.n, orig: r.orig, cold: { verdict: r.cold.verdict, match: r.cold.match, possible: r.cold.possible, ticket: r.cold.ticket }, warm: { verdict: r.warm.verdict, match: r.warm.match, possible: r.warm.possible, ticket: r.warm.ticket }, better: (r.warm.correct || r.warm.possible_right) && !(r.cold.correct || r.cold.possible_right) || (r.cold.wrong && !r.warm.wrong), worse: (r.cold.correct || r.cold.possible_right) && !(r.warm.correct || r.warm.possible_right) })),
    what: 'The 34 reworded repeat reports of the first version\'s repeat test, unchanged. Cold: the report itself hidden and the Learning recording its maintainer decision ignored. Warm: the same check with that Learning in Meko. Same as-of time (one minute after the maintainer decision), same code, no re-runs.' };
}
// never solve it twice, v3: remembered decisions checked first (scripts/repeat_v3.mjs, method in results/repeat-v3/METHOD.md, fixed before the run)
if (has('results/repeat-v3/runs.jsonl')) {
  const rr = fs.readFileSync('results/repeat-v3/runs.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)); const keep0 = [...rr];
  const med = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const arm = k => ({ linked_right: rr.filter(r => r[k].correct).length, linked_wrong: rr.filter(r => r[k].wrong).length, possible_right: rr.filter(r => r[k].possible_right).length,
    right_named: rr.filter(r => r[k].correct || r[k].possible_right).length, unlinked: rr.filter(r => r[k].match == null).length,
    median_tokens: med(rr.map(r => r[k].tokens)), median_read: med(rr.map(r => r[k].read)), median_seconds: Math.round(med(rr.map(r => r[k].ms)) / 100) / 10,
    second_checks: rr.filter(r => r[k].second_check).length, recalled: rr.filter(r => r[k].remembered).length, recalled_own: rr.filter(r => r[k].remembered && r[k].remembered.dup === r.n).length, held: rr.filter(r => r[k].remembered?.held).length,
    held_right: rr.filter(r => r[k].remembered?.held && r[k].correct).length });
  const other = (f, k) => { const br = fs.readFileSync('results/repeat-v3/' + f, 'utf8').trim().split('\n').map(l => JSON.parse(l)); rr.length = 0; rr.push(...br); const a = arm(k); a.n = br.length; rr.length = 0; rr.push(...keep0); return a; };
  const sig = r => JSON.stringify([r.match, r.possible]);
  N.repeat_v3 = { n: rr.length, cold: arm('cold'), warm: arm('warm'),
    plain: has('results/repeat-v3/base.jsonl') ? other('base.jsonl', 'plain') : null, full: has('results/repeat-v3/full.jsonl') ? other('full.jsonl', 'full') : null,
    plain_vs_full: (() => { if (!has('results/repeat-v3/full.jsonl') || !has('results/repeat-v3/base.jsonl')) return null; const rd = f => new Map(fs.readFileSync('results/repeat-v3/' + f, 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(r => [r.n, r])); const b = rd('base.jsonl'), f = rd('full.jsonl'); const ok = x => x.correct || x.possible_right;
      return [...f.values()].filter(r => b.get(r.n) && JSON.stringify([b.get(r.n).plain.match, b.get(r.n).plain.possible]) !== JSON.stringify([r.full.match, r.full.possible])).map(r => { const p = b.get(r.n).plain, x = r.full; return { n: r.n, orig: r.orig, plain: { verdict: p.verdict, match: p.match, possible: p.possible, ticket: p.ticket }, full: { verdict: x.verdict, match: x.match, possible: x.possible, ticket: x.ticket }, better: ok(x) && !ok(p) || (p.wrong && !x.wrong), worse: ok(p) && !ok(x) || (x.correct === false && p.correct) }; }); })(),
    changed: rr.filter(r => sig(r.cold) !== sig(r.warm)).map(r => ({ n: r.n, orig: r.orig, cold: { verdict: r.cold.verdict, match: r.cold.match, possible: r.cold.possible, ticket: r.cold.ticket }, warm: { verdict: r.warm.verdict, match: r.warm.match, possible: r.warm.possible, ticket: r.warm.ticket, held: !!r.warm.remembered?.held }, better: (r.warm.correct || r.warm.possible_right) && !(r.cold.correct || r.cold.possible_right) || (r.cold.wrong && !r.warm.wrong), worse: (r.cold.correct || r.cold.possible_right) && !(r.warm.correct || r.warm.possible_right) })),
    what: 'The 34 reworded repeat reports of the earlier repeat tests, unchanged. Decision hidden: the report itself hidden and every Learning about it ignored. Decision in Meko: the curator stored the maintainer\'s real decision with the decided report\'s own words, then the same check ran again. Same as-of time (one minute after the maintainer decision), same code, one run. Plain memory: the decided report in Meko as an ordinary issue and the ledger knowing how it was closed, Learnings ignored (the strongest fair baseline). Live desk: the same plus the decision as a Learning.' };
}
// prediction ledger (pre-registered, PREREG.md)
if (has('ledger/score.json')) N.ledger = J('ledger/score.json');
N.ledger_prereg = { start: (fs.readFileSync('PREREG.md', 'utf8').match(/on or after \*\*([0-9TZ:-]+)\*\*/) || [])[1] || null };
// what is real, what is not (v2)
{ const b = N.backfill, m = b.systems.meko_l, k = b.systems.bm25_l, L = b.labeler, f = x => x.toLocaleString('en');
  N.truth_html = '<h3>What is real, what is not</h3><p><b>Real:</b> every issue, title, date, status and fix PR comes from the public GitHub tracker of yugabyte/yugabyte-db (' + f(N.total_issues) + ' issues, snapshot ' + N.snapshot.slice(0, 10) + '). Ground truth is the ' + N.total_pairs_strict + ' duplicate decisions human maintainers made (a human closed the report and stated "duplicate of #N"; bot suggestions, questions and hedges are left out). The test replays all ' + f(b.issues) + ' issues filed ' + b.window.from + ' to ' + b.window.to + ' in filing order; each call sees only issues filed and decisions made before that issue. The recall prompt and the second check were tuned only on the earlier ' + N.dev.window.from.slice(0, 7) + ' to ' + N.dev.window.to.slice(0, 7) + ' window.</p>' +
  '<p><b>Judged links:</b> maintainers do not mark every repeat. Links they never marked were labeled blind by a separate model (' + L.model + ') that sees only the two issue texts, not which system made the link. On the ' + L.maintainer_confirmed + ' links maintainers did confirm, it said "same" ' + L.confirmed_judged_same + ' times. These labels are a model\'s opinion, not maintainer decisions, and are shown apart from them.</p>' +
  '<p><b>Not real:</b> nobody at Yugabyte uses this desk and it never posts on GitHub. Visitor reviews are private proposals and are never promoted to Meko memory; only real maintainers\' decisions are.</p>' +
  '<p><b>Limits:</b> ' + b.positives + ' maintainer duplicates is a small sample (Meko caught ' + m.correct + ', keyword search ' + k.correct + '). Issue text is as it read on ' + N.snapshot.slice(0, 10) + '. The test ran on Meko OSS because Meko Cloud Free allows 1,000 searches in total; live checks here use Meko Cloud, which ranks differently (same top issue in ' + N.parity.top1_same + ' of ' + N.parity.n + ' shared searches), so the test numbers describe the OSS run. Learnings made no measurable difference in this window.</p>'; }
let commit = 'uncommitted'; try { commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch {}
N.v2_measured_at = new Date().toISOString(); N.v2_commit = commit;
process.stdout.write(JSON.stringify(N, null, 1));
