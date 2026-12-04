// Replay the tracker in time order: each query only sees issues filed before it (strict cutoff).
// node scripts/replay.mjs <eval.json> <corpus.json> <system: meko|bm25|github> <split: dev|test|all> <out.jsonl> [--no-verify]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { BM25, tokenize } from '../lib/bm25.mjs';
import { card } from '../lib/card.mjs';
import crypto from 'node:crypto';
import { verify } from '../lib/verify.mjs';
import { call, callSafe, DATAPACK } from '../lib/meko.mjs';
const [evalPath, corpusPath, system, split, out] = process.argv.slice(2);
const noVerify = process.argv.includes('--no-verify');
const ev = JSON.parse(fs.readFileSync(evalPath, 'utf8'));
const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8')); // [{n, filed, text}]
const byN = new Map(corpus.map(d => [d.n, d]));
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
// query text = title + cleaned report (same cleaning the live desk uses); corpus text stays as stored in memory
const raw = new Map(); for (const line of fs.readFileSync(process.env.ISSUES || '', 'utf8').split('\n')) { if (!line) continue; const d = JSON.parse(line); raw.set(d.number, d); }
for (const q of ev.queries) { const d = raw.get(q.n); if (d) q.text = card(d.title, d.body); }
const CACHE = out.replace(/\.jsonl$/, '') + '.search-cache.jsonl';
const cache = new Map(fs.existsSync(CACHE) ? fs.readFileSync(CACHE, 'utf8').trim().split('\n').filter(Boolean).map(l => { const o = JSON.parse(l); return [o.key, o.r]; }) : []);
const qs = ev.queries.filter(q => (split === 'all' || q.split === split) && !done.has(q.n));
console.error(system, split, 'todo', qs.length, 'done', done.size);
const bm = system === 'bm25' ? new BM25(corpus) : null;
let conv = null;
async function retrieve(q) {
  if (system === 'bm25') return bm.search(q.text, { before: q.filed, exclude: q.n, k: 10 });
  if (system === 'meko') {
    conv ||= (await call('conversation_create', { agent_id: 'replay', datapack_id: DATAPACK, title: 'replay ' + split })).id;
    const key = crypto.createHash('sha256').update(q.text.slice(0, 900)).digest('hex').slice(0, 24);
    let r = cache.get(key);
    if (!r) { r = await callSafe('context_search', { query: q.text.slice(0, 900), conversation_id: conv, agent_id: 'replay', datapack_id: DATAPACK, limit: 50, force_source: 'memory' }, 'query'); r = { results: { memory: (r.results?.memory || []).map(m => ({ id: m.id, memory: m.memory, metadata: m.metadata, score: m.score, raw_similarity_score: m.raw_similarity_score })) }, match_quality: r.match_quality, _defanged: r._defanged }; cache.set(key, r); fs.appendFileSync(CACHE, JSON.stringify({ key, n: q.n, r }) + '\n'); }
    const mem = r.results?.memory || [];
    const c = mem.map(m => ({ n: m.metadata?.issue, filed: m.metadata?.filed, text: m.memory, score: m.score, raw: m.raw_similarity_score }))
      .filter(c => c.n && c.filed < q.filed && c.n !== q.n);
    return Object.assign(c.slice(0, 10), { band: r.match_quality, returned: mem.length, kept: c.length, defanged: !!r._defanged });
  }
  if (system === 'github') {
    const date = q.filed.slice(0, 10);
    const title = q.title.replace(/\[[^\]]*\]/g, ' ').replace(/[^\w\s.-]/g, ' ').replace(/\s+/g, ' ').trim();
    const run = terms => { const s = 'repo:yugabyte/yugabyte-db is:issue created:<' + date + ' ' + terms;
      for (let a = 0; a < 5; a++) { try { return JSON.parse(execFileSync('gh', ['api', '-X', 'GET', 'search/issues', '-f', 'q=' + s, '-f', 'per_page=10'], { encoding: 'utf8' })).items || []; } catch (e) { execFileSync('sleep', [String(20 * (a + 1))]); } } return []; };
    let items = run(title); let mode = 'title';
    if (!items.length) { const toks = [...new Set(tokenize(title))]; items = run(toks.slice(0, 4).join(' ')); mode = 'title-4-terms'; }
    execFileSync('sleep', ['2.2']);
    const c = items.map(it => ({ n: it.number, filed: it.created_at, text: byN.get(it.number)?.text || (it.title + ' — ' + String(it.body || '').slice(0, 500)) })).filter(c => c.n !== q.n && c.filed < q.filed);
    return Object.assign(c, { mode });
  }
}
const CONC = system === 'meko' ? 3 : system === 'github' ? 1 : 3;
let i = 0;
async function worker() {
  while (i < qs.length) {
    const q = qs[i++];
    const t0 = Date.now();
    const cands = await retrieve(q);
    const ms = Date.now() - t0;
    const ok = new Set(q.accept);
    const rank = cands.findIndex(c => ok.has(c.n));
    let v = null;
    if (!noVerify) { try { v = await verify(q.text, cands); } catch (e) { console.error('verify failed', q.n, e.message.slice(0, 200)); continue; } }
    const row = { n: q.n, kind: q.kind, split: q.split, filed: q.filed, system, retrieve_ms: ms, top: cands.slice(0, 5).map(c => c.n), rank, band: cands.band, mode: cands.mode, returned: cands.returned, kept: cands.kept, defanged: cands.defanged,
      verdict: v && { match: v.match, confidence: v.confidence, why: v.why, correct: v.match != null && ok.has(v.match) }, tokens: v?.usage?.total_tokens || 0 };
    fs.appendFileSync(out, JSON.stringify(row) + '\n');
  }
}
await Promise.all(Array.from({ length: CONC }, worker));
console.error('done');
