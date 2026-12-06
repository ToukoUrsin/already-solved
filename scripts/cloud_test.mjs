// The live desk itself (Meko Cloud, lib/triage.mjs) on every maintainer duplicate of the test window, each as of its filing time.
// Meko Cloud Free caps searches, so this runs on the maintainer duplicates only; the full window (every issue) ran on Meko OSS.
// SYNC=0 node scripts/cloud_test.mjs <issues.jsonl> results/backfill/meko_l.jsonl results/cloud-test.jsonl
import fs from 'node:fs';
import readline from 'node:readline';
import { triage } from '../lib/triage.mjs';
import { pool } from '../lib/db.mjs';
const [src, rowsPath, outPath] = process.argv.slice(2);
const pos = fs.readFileSync(rowsPath, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.positive);
const want = new Map(pos.map(r => [r.n, r]));
const done = new Set(fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
const issues = new Map();
for await (const l of readline.createInterface({ input: fs.createReadStream(src) })) { if (!l) continue; const d = JSON.parse(l); if (want.has(d.number)) issues.set(d.number, d); }
const todo = pos.filter(r => !done.has(r.n));
console.error('todo', todo.length, 'of', pos.length);
let i = 0;
async function worker() {
  while (i < todo.length) {
    const p = todo[i++]; const d = issues.get(p.n);
    try {
      const r = await triage({ title: d.title, body: d.body || '', n: d.number, filed: d.createdAt, url: d.url, source: 'cloudtest' }, { force: true });
      const call = r.match ? (p.accept.includes(r.match) || p.accept.includes(r.via) ? 'right' : 'wrong') : r.possible ? (p.accept.includes(r.possible) ? 'possible_right' : 'possible_wrong') : 'missed';
      const top5 = (r.candidates || []).map(c => c.n);
      fs.appendFileSync(outPath, JSON.stringify({ n: p.n, filed: d.createdAt, accept: p.accept, verdict: r.verdict, match: r.match, via: r.via, possible: r.possible, confidence: r.confidence, call, retrieved_top5: top5.some(x => p.accept.includes(x)), tokens: r.tokens, ticket: r.ticket }) + '\n');
      console.error(p.n, call, r.match, r.possible);
    } catch (e) { console.error('fail', p.n, e.message.slice(0, 200)); }
  }
}
await Promise.all([worker(), worker(), worker()]);
await pool.end();
