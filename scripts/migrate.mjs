// Create the AMP Postgres tables (issues ledger, tickets, agent_events, reviews).
import { migrate, q, pool } from '../lib/db.mjs';
await migrate();
await q('alter table issues add column if not exists dup_at timestamptz');
await q('create table if not exists reviews (id bigserial primary key, at timestamptz default now(), ticket_id bigint, action text, issue int, memory_id uuid, reviewer text, note text)');
console.log('ok'); await pool.end();
