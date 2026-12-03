import { call, DATAPACK } from '../lib/meko.mjs';
const conv = await call('conversation_create', { agent_id: 'intake', datapack_id: DATAPACK, title: 'smoke test' });
console.log(JSON.stringify(conv).slice(0,400));
const cid = conv.conversation_id || conv.id;
const t0 = Date.now();
const res = await Promise.all([1,2,3,4,5,6].map(i => call('memory_get_all', { conversation_id: cid, datapack_id: DATAPACK, limit: 1 }).then(r => 'ok').catch(e => e.message.slice(0,200))));
console.log(res, Date.now()-t0);
