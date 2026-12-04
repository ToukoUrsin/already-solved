// Record real historical issues through the live desk pipeline, as of the day each was filed.
// node scripts/make_examples.mjs <issues.jsonl> <eval.json> <n1,n2,...> > public/examples.json
import fs from 'node:fs';
import { triage } from '../lib/triage.mjs';
import { pool } from '../lib/db.mjs';
const [src, evalPath, list] = process.argv.slice(2);
const want = list.split(',').map(Number);
const ev = JSON.parse(fs.readFileSync(evalPath, 'utf8'));
const raw = new Map(); for (const l of fs.readFileSync(src, 'utf8').split('\n')) { if (!l) continue; const d = JSON.parse(l); if (want.includes(d.number)) raw.set(d.number, d); }
const out = [];
for (const n of want) {
  const d = raw.get(n); const q = ev.queries.find(x => x.n === n);
  const r = await triage({ title: d.title, body: d.body || '', n, filed: d.createdAt, url: d.url, source: 'example' });
  const dupComment = (d.comments?.nodes || []).find(c => /duplicate of/i.test(c.body || ''));
  r.groundTruth = { orig: q?.orig || null, accept: q?.accept || [], closed: q?.orig ? (dupComment?.createdAt || d.closedAt) : null, split: q?.split || null };
  out.push({ id: 'ex' + n, result: r });
  console.error(n, r.verdict, r.match, r.confidence, 'truth', q?.orig);
}
console.log(JSON.stringify(out, null, 1));
await pool.end();
