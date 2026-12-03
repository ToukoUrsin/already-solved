// Archivist agent: write every corpus issue (as known at filing time) into Meko memory; status ledger into AMP Postgres.
// node scripts/ingest.mjs <issues.jsonl> <corpus.json> <memory_ids.jsonl> [--db-only|--mem-only]
import fs from 'node:fs';
import readline from 'node:readline';
import { call, DATAPACK } from '../lib/meko.mjs';
import { q, migrate, pool } from '../lib/db.mjs';
const [src, corpusPath, idsPath] = process.argv.slice(2);
const dbOnly = process.argv.includes('--db-only'), memOnly = process.argv.includes('--mem-only');
if (!memOnly) {
  await migrate();
  const RX = /(?:duplicate|dup|dupe)\s+(?:of|to)\s+(?:issue\s+)?(?:https:\/\/github\.com\/yugabyte\/yugabyte-db\/issues\/|#)(\d+)/i;
  let batch = [];
  const flush = async () => {
    if (!batch.length) return;
    const cols = 13; const vals = []; const ph = batch.map((r, i) => '(' + Array.from({ length: cols }, (_, j) => '$' + (i * cols + j + 1)).join(',') + ')').join(',');
    for (const r of batch) vals.push(...r);
    await q('insert into issues (number,title,body,url,author_assoc,labels,created_at,closed_at,state_reason,closer_kind,closer_number,closer_title,dup_of) values ' + ph +
      ' on conflict (number) do update set title=excluded.title, closed_at=excluded.closed_at, state_reason=excluded.state_reason, closer_kind=excluded.closer_kind, closer_number=excluded.closer_number, closer_title=excluded.closer_title, dup_of=excluded.dup_of', vals);
    batch = [];
  };
  let n = 0;
  for await (const line of readline.createInterface({ input: fs.createReadStream(src) })) {
    const d = JSON.parse(line);
    let closer = null; for (const ev of d.timelineItems?.nodes || []) if (ev.__typename === 'ClosedEvent' && ev.closer) closer = ev.closer;
    let dup = null; for (const c of d.comments?.nodes || []) { const m = RX.exec(c.body || ''); if (m) dup = +m[1]; }
    batch.push([d.number, d.title, String(d.body || '').slice(0, 4000), d.url, d.authorAssociation, (d.labels?.nodes || []).map(l => l.name), d.createdAt, d.closedAt, d.stateReason,
      closer?.__typename || null, closer?.number || null, closer?.title || closer?.messageHeadline || null, dup]);
    if (batch.length >= 300) { await flush(); n += 300; }
  }
  await flush();
  console.error('db rows ok', (await q('select count(*) from issues')).rows[0]);
}
if (!dbOnly) {
  const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
  const done = new Set(fs.existsSync(idsPath) ? fs.readFileSync(idsPath, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
  const todo = corpus.filter(d => !done.has(d.n));
  console.error('memory todo', todo.length, 'done', done.size);
  const conv = (await call('conversation_create', { agent_id: 'archivist', datapack_id: DATAPACK, title: 'archivist: ingest yugabyte-db issues' })).id;
  let i = 0, ok = 0, fail = 0; const t0 = Date.now();
  async function worker() {
    while (i < todo.length) {
      const d = todo[i++];
      try {
        const r = await call('memory_add', { text: d.text, conversation_id: conv, agent_id: 'archivist', datapack_id: DATAPACK, metadata: JSON.stringify({ issue: d.n, filed: d.filed }) });
        const id = r.results?.[0]?.id || null;
        fs.appendFileSync(idsPath, JSON.stringify({ n: d.n, id, event: r.results?.[0]?.event || null }) + '\n'); ok++;
      } catch (e) { fail++; console.error('fail', d.n, e.message.slice(0, 200)); if (/limit|quota|402|429/i.test(e.message)) { await new Promise(s => setTimeout(s, 30000)); } }
      if ((ok + fail) % 200 === 0) console.error('progress', ok, fail, Math.round((Date.now() - t0) / 1000) + 's');
    }
  }
  await Promise.all(Array.from({ length: +(process.env.CONC || 6) }, worker));
  console.error('memory done', ok, 'fail', fail);
}
await pool.end();
