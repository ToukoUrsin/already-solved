// Upload YugabyteDB troubleshooting docs (Apache-2.0, github.com/yugabyte/yugabyte-db/docs) into the Meko knowledge base.
// node scripts/kb_upload.mjs <file.md> ...
import fs from 'node:fs'; import crypto from 'node:crypto'; import path from 'node:path';
import { call, DATAPACK } from '../lib/meko.mjs';
const conv = (await call('conversation_create', { agent_id: 'archivist', datapack_id: DATAPACK, title: 'archivist: load YugabyteDB troubleshooting docs' })).id;
for (const f of process.argv.slice(2)) {
  const buf = fs.readFileSync(f);
  const r = await call('knowledgebase_upload_document', { filename: path.basename(f), size: buf.length, content_hash: crypto.createHash('sha256').update(buf).digest('hex'), conversation_id: conv, content_head_base64: buf.subarray(0, 3072).toString('base64'), datapack_id: DATAPACK, agent_id: 'archivist' });
  if (r.already_uploaded || !r.url) { console.log(f, 'already'); continue; }
  const fd = new FormData();
  for (const [k, v] of Object.entries(r.fields)) fd.append(k, v);
  fd.append('file', new Blob([buf]), path.basename(f));
  const up = await fetch(r.url, { method: 'POST', body: fd });
  console.log(f, up.status, r.key);
}
