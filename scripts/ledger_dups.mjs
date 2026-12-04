// Write strict duplicate decisions into the AMP ledger: issues.dup_of + dup_at (when the human closed it).
// node scripts/ledger_dups.mjs <dupat.json: [[dup, orig, closedAt], ...]>
import fs from 'node:fs';
import { q } from '../lib/db.mjs';
const rows = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
await q('alter table issues add column if not exists dup_at timestamptz');
await q('update issues set dup_of = null, dup_at = null');
let n = 0;
for (const [d, o, at] of rows) { const r = await q('update issues set dup_of=$2, dup_at=$3 where number=$1', [d, o, at]); n += r.rowCount; }
await q('create table if not exists reviews (id bigserial primary key, at timestamptz default now(), ticket_id bigint, action text, issue int, memory_id uuid, reviewer text, note text)');
console.log('updated', n, 'of', rows.length); process.exit(0);
