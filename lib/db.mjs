// Meko AMP Postgres: the status ledger (issues as-of any date), tickets and agent events.
import pg from 'pg';
export const pool = new pg.Pool({
  host: process.env.AMP_PG_HOST || 'ep-ba4111d5.db.mekodata.ai', port: +(process.env.AMP_PG_PORT || 20016),
  user: process.env.AMP_PG_USER || 'admin', password: process.env.AMP_PG_PASSWORD, database: 'postgres',
  ssl: { rejectUnauthorized: false }, max: 4, connectionTimeoutMillis: 8000, idleTimeoutMillis: 20000,
});
pool.on('error', () => {});
export const q = (text, params) => pool.query(text, params);
export async function migrate() {
  await q(`create table if not exists issues (
    number int primary key, title text not null, body text, url text, author_assoc text, labels text[],
    created_at timestamptz not null, closed_at timestamptz, state_reason text,
    closer_kind text, closer_number int, closer_title text, closer_merged_at timestamptz,
    dup_of int, memory_id uuid)`);
  await q(`create index if not exists issues_created on issues(created_at)`);
  await q(`create table if not exists tickets (
    id bigserial primary key, created_at timestamptz default now(), source text, issue_number int,
    title text, body text, verdict text, match_number int, confidence real, band text,
    candidates jsonb, trace jsonb, meko_conversation text, review text, reviewed_at timestamptz, memory_id uuid, promoted boolean default false)`);
  await q(`create table if not exists agent_events (
    id bigserial primary key, at timestamptz default now(), ticket_id bigint, agent text, action text, detail jsonb)`);
}
