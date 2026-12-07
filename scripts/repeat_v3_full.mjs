// Never solve it twice, v3, the live condition: the decided report C in Meko as an ordinary issue, the ledger, AND the maintainer's decision stored as a Learning (written by repeat_v3.mjs).
// Compared with repeat_v3_base.mjs (same, minus the Learning). Method fixed before the run: results/repeat-v3/METHOD.md "Live-condition arm".
// node scripts/repeat_v3_full.mjs results/repeat_test.v1.jsonl results/repeat-v3/full.jsonl
import fs from 'node:fs';
import { triage } from '../lib/triage.mjs';
import { dupTarget } from '../lib/live.mjs';
import { pool } from '../lib/db.mjs';
const [inPath, out] = process.argv.slice(2);
const rows = fs.readFileSync(inPath, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
const sum = r => r.trace.reduce((a, s) => a + (s.ms || 0), 0);
const pick = (r, ok) => ({ verdict: r.verdict, match: r.match, via: r.via, possible: r.possible, correct: r.match != null && (ok.has(r.match) || ok.has(r.via)), possible_right: r.match == null && r.possible != null && ok.has(r.possible), wrong: r.match != null && !(ok.has(r.match) || ok.has(r.via)), confidence: r.confidence, tokens: r.trace.reduce((a, s) => a + (s.tokens || 0), 0), read: r.trace.filter(s => s.agent === 'Recall agent' || s.agent === 'Remembered decision').reduce((a, s) => a + (s.read || 0), 0), second_check: r.trace.some(s => s.agent === 'Second check'), ms: sum(r), remembered: r.remembered ? { kind: r.remembered.kind, n: r.remembered.n, dup: r.remembered.dup, held: r.remembered.held } : null, ticket: r.ticket });
for (const row of rows) {
  if (done.has(row.n)) continue;
  const ok = new Set(row.accept), C = row.n;
  const t = await dupTarget(C);
  const decided_at = t?.decided_at || row.asOf;
  const asOf = new Date(Math.max(Date.parse(row.asOf), Date.parse(decided_at) + 60e3)).toISOString();
  const input = { title: row.paraphrase.title, body: row.paraphrase.body, filed: asOf, source: 'experiment' };
  const plain = await triage(input, { force: true });
  const r = { n: C, orig: row.orig, accept: row.accept, asOf, full: pick(plain, ok) };
  fs.appendFileSync(out, JSON.stringify(r) + '\n');
  console.error(C, 'full', r.full.verdict, r.full.correct, r.full.tokens, r.full.read, r.full.match, r.full.remembered?.held);
}
await pool.end();
