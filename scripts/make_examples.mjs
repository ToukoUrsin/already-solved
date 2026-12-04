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
  const r = await triage({ title: d.title, body: d.body || '', n, filed: d.createdAt, url: d.url, source: 'example' }, { force: true });
  // the human statement behind the ground truth (bots never count), quoted on the card
  const human = (d.comments?.nodes || []).filter(c => !/^(yugabyte-ci|yb-agentk-dev)$|\[bot\]$/.test(c.author?.login || '')).find(c => new RegExp('dup(licate|e)?\\s+(of|to)\\s+\\S*' + q?.orig + '\\b', 'i').test(c.body || ''));
  const quote = human ? String(human.body).replace(/\s+/g, ' ').match(new RegExp('[^.]*dup(licate|e)?\\s+(of|to)\\s+\\S*' + q.orig + '[^.]{0,40}', 'i'))?.[0].trim().replace(/https:\/\/github\.com\/yugabyte\/yugabyte-db\/issues\//g, '#') : null;
  r.groundTruth = { orig: q?.orig || null, accept: q?.accept || [], closed: q?.orig ? d.closedAt : null, evidence: quote ? quote.replace(/@[\w-]+\s*/g, '').replace(/^(Hi|Hello|Hey)\b[\s,]*/i, '').slice(0, 120) : null, split: q?.split || null };
  out.push({ id: 'ex' + n, result: r });
  console.error(n, r.verdict, r.match, r.confidence, 'truth', q?.orig);
}
console.log(JSON.stringify(out, null, 1));
await pool.end();
