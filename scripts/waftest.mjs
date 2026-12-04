import { call, DATAPACK } from '../lib/meko.mjs';
import { defangLevels } from '../lib/defang.mjs';
import fs from 'node:fs';
const items = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const conv = (await call('conversation_create', { agent_id: 'archivist', datapack_id: DATAPACK, title: 'archivist: retry firewall-blocked issues' })).id;
const stats = [0, 0, 0, 0];
for (const d of items) {
  let ok = false;
  for (let lvl = 0; lvl < defangLevels.length && !ok; lvl++) {
    const text = defangLevels[lvl](d.text);
    try {
      const r = await call('memory_add', { text, conversation_id: conv, agent_id: 'archivist', datapack_id: DATAPACK, metadata: JSON.stringify({ issue: d.n, filed: d.filed, defanged: lvl + 1 }) });
      fs.appendFileSync(process.argv[3], JSON.stringify({ n: d.n, id: r.results?.[0]?.id, event: r.results?.[0]?.event, defanged: lvl + 1 }) + '\n'); ok = true; stats[lvl]++;
    } catch (e) { if (!/403/.test(e.message)) { console.error(d.n, e.message.slice(0, 100)); break; } }
  }
  if (!ok) stats[3]++;
}
console.log('levels ok', stats);
