// Gap agent: act on Meko's self-learning loop. Reads the searches that found little (selflearning_shortfalls),
// adds the missing knowledge (YugabyteDB docs pages, Apache-2.0) and re-runs each search with selflearning_verify.
// node scripts/gap_agent.mjs list <out.json>        -> every shortfall with its query
// node scripts/gap_agent.mjs verify <in.json> <out.json>  -> selflearning_verify on each shortfall, before/after
import fs from 'node:fs';
import { call, DATAPACK } from '../lib/meko.mjs';
const [cmd, a, b] = process.argv.slice(2);
const conv = (await call('conversation_create', { agent_id: 'gap', datapack_id: DATAPACK, title: 'gap agent: ' + cmd + ' shortfalls' })).id;
const C = (n, x = {}) => call(n, { ...x, conversation_id: conv, datapack_id: DATAPACK });
if (cmd === 'list') {
  const st = await C('selflearning_status', {});
  const out = { at: new Date().toISOString(), status: { quality: st.quality, by_band: st.breakdown?.by_band, by_reason: st.breakdown?.by_reason }, items: [] };
  for (let page = 1; page < 30; page++) {
    const r = await C('selflearning_shortfalls', { todo_id: 'add_context', page });
    const items = r.items || r.searches || r.results || r.examples || [];
    if (page === 1) fs.writeFileSync(a + '.raw1.json', JSON.stringify(r, null, 1));
    if (!items.length) break;
    out.items.push(...items);
    if (!r.next_page && !r.has_more && items.length < 10) break;
  }
  fs.writeFileSync(a, JSON.stringify(out, null, 1));
  console.log('shortfalls', out.items.length);
}
if (cmd === 'verify') {
  const inp = JSON.parse(fs.readFileSync(a, 'utf8'));
  const res = [];
  for (const it of inp.items) {
    const id = it.log_id || it.id;
    let r = null;
    for (let t = 0; t < 4; t++) { try { r = await C('selflearning_verify', { log_id: id }); } catch (e) { r = { error: e.message.slice(0, 200) }; }
      if (r?.error === 'RATE_LIMITED') { await new Promise(s => setTimeout(s, 8000)); continue; } break; }
    res.push({ log_id: id, label: it.label || it.query, before: it.band || it.match_quality || null, r });
    await new Promise(s => setTimeout(s, 6500)); // Meko replays test prompts about 10 times a minute
  }
  fs.writeFileSync(b, JSON.stringify({ at: new Date().toISOString(), results: res }, null, 1));
  console.log('verified', res.length);
}
