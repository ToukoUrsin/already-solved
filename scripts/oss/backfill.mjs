// Meko OSS backfill: ingest the tracker as Meko memory, real maintainer decisions as promoted Learnings, then search every window issue.
import fs from 'node:fs';
const OUT = 'out/';
const log = (...a) => { const s = new Date().toISOString() + ' ' + a.join(' '); console.log(s); fs.appendFileSync(OUT + 'log.txt', s + '\n'); };
process.env.MEKO_MCP_URL = 'http://127.0.0.1:7777/mcp';
const { call } = await import('./lib/meko.mjs');
const dps = await call('datapack_list', {});
log('datapacks', JSON.stringify(dps).slice(0, 400));
let DP = (dps.datapacks || dps.results || dps)[0]?.id || (dps.datapacks || dps.results || dps)[0]?.datapack_id;
if (!DP) { const c = await call('datapack_create', { name: 'yugabyte-db issues' }); DP = c.id || c.datapack_id; }
log('datapack', DP);
const conv = (await call('conversation_create', { agent_id: 'archivist', datapack_id: DP, title: 'archivist: ingest yugabyte-db issues' })).id;
const { card } = await import('./lib/card.mjs');
const corpus = JSON.parse(fs.readFileSync('eval.corpus.json', 'utf8'));
const learnings = JSON.parse(fs.readFileSync('learnings.json', 'utf8'));
const queries = JSON.parse(fs.readFileSync('queries.json', 'utf8'));
async function pool(items, conc, fn) { let i = 0; await Promise.all(Array.from({ length: conc }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }
let t0 = Date.now(), ok = 0;
await pool(corpus, 8, async d => {
  try { await call('memory_add', { text: d.text, conversation_id: conv, agent_id: 'archivist', datapack_id: DP, metadata: JSON.stringify({ issue: d.n, filed: d.filed }) }); ok++; } catch (e) { log('add fail', d.n, e.message.slice(0, 150)); }
  if (ok % 500 === 0) log('ingest', ok, Math.round((Date.now() - t0) / 1000) + 's');
});
log('ingest done', ok, 'of', corpus.length, Math.round((Date.now() - t0) / 1000) + 's');
// Learnings: one per real maintainer duplicate decision, dated; promoted into collective memory
const lconv = (await call('conversation_create', { agent_id: 'curator', datapack_id: DP, title: 'curator: maintainer duplicate decisions' })).id;
const lids = [];
for (const l of learnings) {
  const text = 'Maintainer decision ' + l.decided_at + ' by @' + l.decider + ': #' + l.dup + ' is a duplicate of #' + l.orig + '. Report #' + l.dup + ': ' + l.dup_title + '. Original #' + l.orig + ': ' + l.orig_title + '.';
  try { const r = await call('memory_add', { text, conversation_id: lconv, agent_id: 'curator', datapack_id: DP, metadata: JSON.stringify({ issue: l.orig, dup: l.dup, decided_at: l.decided_at, decider: l.decider, learning: true, filed: l.decided_at }) });
    const id = r.results?.[0]?.id || r.id; lids.push(id); } catch (e) { log('learning add fail', l.dup, e.message.slice(0, 150)); }
}
log('learnings added', lids.length);
await new Promise(s => setTimeout(s, 5000));
let promoted = null;
try { promoted = await call('memory_promote', { memory_ids: lids.filter(Boolean), conversation_id: lconv, agent_id: 'curator', datapack_id: DP }); log('promote', JSON.stringify(promoted).slice(0, 400)); } catch (e) { log('promote fail', e.message.slice(0, 300)); }
await new Promise(s => setTimeout(s, 10000));
// probe: does a promoted learning come back, with its metadata? and how long does each source take?
const probe = {};
for (const src of ['memory', 'knowledge_base', 'auto']) { const s0 = Date.now(); try { probe[src] = await call('context_search', { query: learnings[learnings.length - 1].dup_title, conversation_id: lconv, agent_id: 'probe', datapack_id: DP, limit: 5, force_source: src }); } catch (e) { probe[src] = 'ERR ' + e.message; } log('probe', src, Date.now() - s0, 'ms', JSON.stringify(probe[src]).slice(0, 300)); }
fs.writeFileSync(OUT + 'probe.json', JSON.stringify(probe, null, 1));
// search every window issue, as the desk would at filing time
const qconv = (await call('conversation_create', { agent_id: 'intake', datapack_id: DP, title: 'backfill Oct-Nov 2026' })).id;
const done = new Set(fs.existsSync(OUT + 'search.jsonl') ? fs.readFileSync(OUT + 'search.jsonl', 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
t0 = Date.now(); let k = 0;
const slim = m => ({ id: m.id, text: String(m.memory || m.chunk_text || m.content || m.text || '').slice(0, 900), metadata: m.metadata || null, score: m.score ?? m.rerank_score ?? null, raw: m.raw_similarity_score ?? null });
await pool(queries.filter(q => !done.has(q.n)), 4, async q => {
  const text = card(q.title, q.body);
  const s0 = Date.now();
  try {
    const r = await call('context_search', { query: text.slice(0, 900), conversation_id: qconv, agent_id: 'intake', datapack_id: DP, limit: 50, force_source: 'memory' });
    const r2 = await call('context_search', { query: text.slice(0, 900), conversation_id: qconv, agent_id: 'intake', datapack_id: DP, limit: 10, force_source: 'knowledge_base' });
    const kb = r2.results?.knowledge_base || r2.results?.knowledgebase || [];
    fs.appendFileSync(OUT + 'search.jsonl', JSON.stringify({ n: q.n, filed: q.filed, ms: Date.now() - s0, band: r.match_quality ?? null, savings: r.token_savings ?? null, mem: (r.results?.memory || []).map(slim), kb: kb.map(slim), keys: Object.keys(r.results || {}) }) + '\n');
  } catch (e) { log('search fail', q.n, e.message.slice(0, 200)); }
  if (++k % 100 === 0 || k <= 5) log('search', k, Math.round((Date.now() - t0) / 1000) + 's');
});
log('search done', k);
