// The prediction ledger: every yugabyte-db issue filed after START gets a call from the desk within hours of filing,
// committed to git with a timestamp, and is scored later against what the maintainers actually decide.
// Memory: Meko OSS (same binary family as Meko Cloud) restored from the tracker up to 2026-12-03 plus 382 dated
// maintainer decisions as promoted Learnings; each run adds the issues filed since and the decisions made since.
// usage: node watch/watch.mjs <updates.json from decisions.py>
import fs from 'node:fs';
import crypto from 'node:crypto';
process.env.MEKO_MCP_URL ||= 'http://127.0.0.1:7777/mcp';
const { call } = await import('../lib/meko.mjs');
const { card } = await import('../lib/card.mjs');
const { buildCandidates } = await import('../lib/recall.mjs');
const { verify } = await import('../lib/verify.mjs');
const { confirm } = await import('../lib/confirm.mjs');
const { BM25 } = await import('../lib/bm25.mjs');
const zlib = await import('node:zlib');
const START = process.env.WATCH_START || '2026-12-07T18:00:00Z';   // pre-registered in PREREG.md (override only for dry runs)
const SNAP_MAX = '2026-12-03T21:36:49Z'; // last issue in the base memory
const THRESHOLD = 0.9, K = 5, MAX_PER_RUN = +(process.env.MAX_PER_RUN || 80);
const L = 'ledger/';
const log = (...a) => console.log(new Date().toISOString(), ...a);
const method = crypto.createHash('sha256').update(['lib/recall.mjs', 'lib/verify.mjs', 'lib/confirm.mjs', 'lib/card.mjs', 'lib/bm25.mjs', 'watch/watch.mjs'].map(f => fs.readFileSync(f, 'utf8')).join('\n')).digest('hex').slice(0, 12);
const upd = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).issues;
const byN = new Map(upd.map(i => [i.n, i]));
const base = JSON.parse(fs.readFileSync('lib/learnings.all.json', 'utf8'));
const baseKey = new Set(base.map(l => l.dup + '>' + l.orig));
fs.mkdirSync(L, { recursive: true });

const dps = await call('datapack_list', {}); const DL = dps.datapacks || dps.results || dps;
const DP = DL[0]?.id || DL[0]?.datapack_id; log('datapack', DP, 'method', method);
// 1. memory: issues filed since the base snapshot (the archivist), dated
const aconv = (await call('conversation_create', { agent_id: 'archivist', datapack_id: DP, title: 'archivist: issues filed since 2026-12-03' })).id;
const fresh = upd.filter(i => i.filed > SNAP_MAX).sort((a, b) => a.filed < b.filed ? -1 : 1);
let k = 0; await Promise.all(Array.from({ length: 6 }, async () => { while (k < fresh.length) { const i = fresh[k++];
  try { await call('memory_add', { text: card(i.title, i.body), conversation_id: aconv, agent_id: 'archivist', datapack_id: DP, metadata: JSON.stringify({ issue: i.n, filed: i.filed }) }); } catch (e) { log('add fail', i.n, e.message.slice(0, 120)); } } }));
log('ingested', fresh.length);
// 2. Learnings: maintainer duplicate decisions made since the snapshot (the curator), promoted to institutional memory
async function titleOf(n) { if (byN.has(n)) return byN.get(n).title; try { const r = await fetch('https://api.github.com/repos/yugabyte/yugabyte-db/issues/' + n, { headers: process.env.GH_TOKEN ? { authorization: 'Bearer ' + process.env.GH_TOKEN } : {} }); return (await r.json()).title || ''; } catch { return ''; } }
const newDec = upd.filter(i => i.dup_of && !baseKey.has(i.n + '>' + i.dup_of));
const lconv = (await call('conversation_create', { agent_id: 'curator', datapack_id: DP, title: 'curator: maintainer decisions since 2026-12-03' })).id;
const lids = [], decisions = [];
for (const i of newDec) {
  const l = { dup: i.n, orig: i.dup_of, decided_at: i.decided_at, decider: i.decider, dup_title: i.title, orig_title: await titleOf(i.dup_of) };
  decisions.push(l);
  const text = 'Maintainer decision ' + l.decided_at + ' by @' + l.decider + ': #' + l.dup + ' is a duplicate of #' + l.orig + '. Report #' + l.dup + ': ' + l.dup_title + '. Original #' + l.orig + ': ' + l.orig_title + '.';
  try { const r = await call('memory_add', { text, conversation_id: lconv, agent_id: 'curator', datapack_id: DP, metadata: JSON.stringify({ issue: l.orig, dup: l.dup, decided_at: l.decided_at, decider: l.decider, learning: true, filed: l.decided_at }) }); lids.push(r.results?.[0]?.id || r.id); } catch (e) { log('learning fail', l.dup, e.message.slice(0, 120)); }
}
if (lids.filter(Boolean).length) { await new Promise(s => setTimeout(s, 4000)); try { await call('memory_promote', { memory_ids: lids.filter(Boolean), conversation_id: lconv, agent_id: 'curator', datapack_id: DP }); } catch (e) { log('promote fail', e.message.slice(0, 200)); } }
fs.writeFileSync(L + 'decisions.json', JSON.stringify(decisions.sort((a, b) => a.decided_at < b.decided_at ? -1 : 1), null, 1));
log('learnings since snapshot', decisions.length);
await new Promise(s => setTimeout(s, 5000));
// baseline arm: BM25 over the same issues plus the same dated maintainer decisions (strongest fair baseline in the replay), same recall agent
const corpus = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.env.CORPUS || '/tmp/corpus.json.gz')).toString());
// full texts of earlier issues for the second check (base snapshot bodies; fresh issues from the fetch)
const BODIES = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.env.BODIES || '/tmp/bodies.json.gz')).toString());
const bodyOf = n => byN.has(n) ? { title: byN.get(n).title, body: byN.get(n).body, filed: byN.get(n).filed } : BODIES[n] || null;
async function second(i, m) { if (m == null) return { match: null, why: null, tokens: 0 }; const a = bodyOf(m); if (!a) return { match: null, why: 'no text for #' + m, tokens: 0 };
  const c = await confirm({ n: m, ...a }, { title: i.title, body: i.body, filed: i.filed }); return { match: c.duplicate ? m : null, why: c.why, tokens: c.usage?.total_tokens || 0 }; }
const docs = [...corpus, ...fresh.map(i => ({ n: i.n, filed: i.filed, text: card(i.title, i.body) }))];
const allL = [...base, ...decisions];
const learnText = l => 'Maintainer decision ' + l.decided_at + ' by @' + l.decider + ': #' + l.dup + ' is a duplicate of #' + l.orig + '. Report #' + l.dup + ': ' + l.dup_title + '. Original #' + l.orig + ': ' + l.orig_title + '.';
const bm = new BM25(docs), bmL = new BM25(allL.map(l => ({ n: l.orig, filed: l.decided_at, text: learnText(l), l })));
function bmCands(q, text) {
  const byN = new Map(bm.search(text, { before: q.filed, exclude: q.n, k: 20 }).map(d => [d.n, { n: d.n, filed: d.filed, own: d.text, text: d.text, score: d.score, learnings: [] }]));
  for (const h of bmL.search(text, { before: q.filed, k: 10 })) { const l = h.l; if (l.dup === q.n || l.orig === q.n) continue;
    let c = byN.get(l.orig); if (!c) { c = { n: l.orig, filed: l.orig_filed || '', own: '', text: '', score: 0, learnings: [] }; byN.set(l.orig, c); }
    c.learnings.push(l); c.score = Math.max(c.score, h.score); }
  return [...byN.values()].map(c => c.learnings.length ? { ...c, confirmed: true, text: (c.own ? c.own.slice(0, 450) + '\n' : '#' + c.n + ' ' + c.learnings[0].orig_title + '\n') + c.learnings.slice(0, 2).map(l => '[Maintainer decision ' + l.decided_at.slice(0, 10) + ' by @' + l.decider + '] #' + l.dup + ' was closed as a duplicate of #' + l.orig + '. Report #' + l.dup + ': ' + l.dup_title).join('\n') } : c).sort((a, b) => b.score - a.score);
}
// 3. predictions: each issue filed after START, once, in filing order (the recall agent)
const PRED = L + 'predictions.jsonl';
const preds = fs.existsSync(PRED) ? fs.readFileSync(PRED, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const done = new Set(preds.map(p => p.n));
const todo = upd.filter(i => i.filed >= START && !done.has(i.n)).sort((a, b) => a.filed < b.filed ? -1 : 1).slice(0, MAX_PER_RUN);
const qconv = (await call('conversation_create', { agent_id: 'intake', datapack_id: DP, title: 'ledger run ' + new Date().toISOString() })).id;
for (const i of todo) {
  const text = card(i.title, i.body); const t0 = Date.now();
  try {
    const r = await call('context_search', { query: text.slice(0, 900), conversation_id: qconv, agent_id: 'intake', datapack_id: DP, limit: 50, force_source: 'memory' });
    const r2 = await call('context_search', { query: text.slice(0, 900), conversation_id: qconv, agent_id: 'intake', datapack_id: DP, limit: 10, force_source: 'knowledge_base' });
    const mem = (r.results?.memory || []).map(m => ({ ...m, metadata: typeof m.metadata === 'string' ? JSON.parse(m.metadata) : m.metadata }));
    const kb = (r2.results?.knowledge_base || r2.results?.knowledgebase || []).map(m => ({ ...m, metadata: typeof m.metadata === 'string' ? JSON.parse(m.metadata) : m.metadata }));
    const cs = buildCandidates({ mem, kb }, { asOf: i.filed, n: i.n, learnings: true });
    for (const c of cs) if (!c.own && c.confirmed && !c.text.startsWith('#')) c.text = '#' + c.n + ' ' + (await titleOf(c.n)) + '\n' + c.text;
    const v = await verify(text, cs, { k: K });
    const possible = v.match != null && v.confidence >= THRESHOLD ? v.match : null;
    const c2 = await second(i, possible); const linked = c2.match;
    const lc = linked ? cs.find(c => c.n === linked) : null;
    const bcs = bmCands(i, text); const bv = await verify(text, bcs, { k: K });
    const bpos = bv.match != null && bv.confidence >= THRESHOLD ? bv.match : null; const b2 = await second(i, bpos);
    const bm25 = { match: b2.match, possible: bpos, proposed: bv.match, conf: bv.confidence, top5: bcs.slice(0, K).map(c => c.n) };
    const p = { n: i.n, title: i.title, url: i.url, filed: i.filed, bot_filed: i.bot_filed, predicted_at: new Date().toISOString(),
      call: linked ? 'repeat' : possible ? 'possible' : 'new', match: linked, possible, confirm_why: c2.why, proposed: v.match, conf: v.confidence, why: v.why,
      via_learning: lc?.learnings?.length ? lc.learnings.map(l => ({ dup: l.dup, decided_at: l.decided_at, decider: l.decider })) : null,
      top5: cs.slice(0, K).map(c => ({ n: c.n, score: Math.round((c.score || 0) * 1000) / 1000, learning: !!c.confirmed })), learnings_seen: cs.learningsSeen ?? 0, bm25,
      decided_before: i.decided_at && i.decided_at < new Date().toISOString() ? i.decided_at : null, ms: Date.now() - t0, tokens: (v.usage?.total_tokens || 0) + c2.tokens, method, model: 'gpt-6-luna', threshold: THRESHOLD };
    fs.appendFileSync(PRED, JSON.stringify(p) + '\n'); preds.push(p);
    log('#' + i.n, p.call, p.match ?? '', p.conf);
  } catch (e) { log('predict fail', i.n, e.message.slice(0, 200)); }
}
// 4. score against what maintainers decided (all decisions known: base + since snapshot)
const parent = new Map(); const find = x => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x); return x; };
for (const l of [...base, ...decisions]) { const a = find(l.dup), b = find(l.orig); if (a !== b) parent.set(a, b); }
const decOf = new Map(upd.filter(i => i.dup_of).map(i => [i.n, i]));
const judge = (m, d) => d ? (m == null ? 'missed' : (find(m) === find(d.dup_of) ? 'right' : 'wrong')) : (m == null ? 'quiet' : 'open');
const rows = preds.map(p => { const d = decOf.get(p.n);
  const outcome = judge(p.match, d); const bm25_outcome = p.bm25 ? judge(p.bm25.match, d) : null; const possible_outcome = p.possible != null && p.match == null ? judge(p.possible, d) : null;
  const ahead = d && p.predicted_at < d.decided_at;
  return { ...p, outcome, bm25_outcome, possible_outcome, maintainer: d ? { dup_of: d.dup_of, decided_at: d.decided_at, decider: d.decider } : null, lead_h: ahead && outcome === 'right' ? Math.round((Date.parse(d.decided_at) - Date.parse(p.predicted_at)) / 36e5 * 10) / 10 : null,
    lag_h: Math.round((Date.parse(p.predicted_at) - Date.parse(p.filed)) / 36e5 * 10) / 10 }; });
const cnt = o => rows.filter(r => r.outcome === o).length;
const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const leads = rows.filter(r => r.lead_h != null).map(r => r.lead_h);
const score = { start: START, updated_at: new Date().toISOString(), method, threshold: THRESHOLD, issues: rows.length, repeats_called: rows.filter(r => r.match != null).length,
  maintainer_duplicates: rows.filter(r => r.maintainer).length, right: cnt('right'), wrong: cnt('wrong'), missed: cnt('missed'), open_calls: cnt('open'),
  possible_only: { called: rows.filter(r => r.possible_outcome).length, right: rows.filter(r => r.possible_outcome === 'right').length, wrong: rows.filter(r => r.possible_outcome === 'wrong').length, open: rows.filter(r => r.possible_outcome === 'open').length },
  bm25: { repeats_called: rows.filter(r => r.bm25?.match != null).length, right: rows.filter(r => r.bm25_outcome === 'right').length, wrong: rows.filter(r => r.bm25_outcome === 'wrong').length, missed: rows.filter(r => r.bm25_outcome === 'missed').length, open_calls: rows.filter(r => r.bm25_outcome === 'open').length },
  right_ahead_of_maintainer: leads.length, lead_h_median: med(leads), lag_h_median: med(rows.map(r => r.lag_h)), decided_before_call: rows.filter(r => r.decided_before).length };
fs.writeFileSync(L + 'score.json', JSON.stringify(score, null, 1));
fs.writeFileSync(L + 'ledger.json', JSON.stringify(rows.map(({ top5, why, ...r }) => ({ ...r, why: String(why || '').slice(0, 200) }))));
const esc = s => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const md = ['# Prediction ledger', '', 'Every yugabyte-db issue filed after ' + START + ' gets one call from the desk, committed here before maintainers decide. Method ' + method + ', threshold ' + THRESHOLD + ' (see PREREG.md). "repeat" = the recall agent linked it and the second check on both full reports agreed; "possibly" = only the recall agent linked it. Right, wrong and missed count repeats only.', '',
  '| issues called | repeats called | maintainer duplicates | right | wrong | missed | right ahead of maintainer | median lead (h) | median time to call (h) |', '|---|---|---|---|---|---|---|---|---|',
  '| ' + [score.issues, score.repeats_called, score.maintainer_duplicates, score.right, score.wrong, score.missed, score.right_ahead_of_maintainer, score.lead_h_median ?? '-', score.lag_h_median ?? '-'].join(' | ') + ' |', '',
  'Baseline arm (BM25 keyword search + the same maintainer decisions + the same recall agent): ' + score.bm25.repeats_called + ' repeats called, ' + score.bm25.right + ' right, ' + score.bm25.wrong + ' wrong, ' + score.bm25.missed + ' missed.', '',
  '| issue | filed | called | desk | maintainer | outcome |', '|---|---|---|---|---|---|',
  ...rows.slice().reverse().slice(0, 60).map(r => '| [#' + r.n + '](' + r.url + ') ' + esc(r.title).slice(0, 70) + ' | ' + r.filed.slice(0, 16).replace('T', ' ') + ' | ' + r.predicted_at.slice(0, 16).replace('T', ' ') + ' | ' + (r.match ? 'repeat of #' + r.match + ' (' + r.conf + ')' : r.possible ? 'possibly #' + r.possible : 'new') + ' | ' + (r.maintainer ? 'duplicate of #' + r.maintainer.dup_of : '') + ' | ' + r.outcome + ' |'), ''];
fs.writeFileSync(L + 'README.md', md.join('\n'));
log('score', JSON.stringify(score));
