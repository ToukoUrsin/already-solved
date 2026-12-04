// First time vs repeat, measured on the live desk code.
// For each human-written repeat C of an original A in the test split (a maintainer really closed C as a duplicate of A):
//   C' = a paraphrase of C (synthetic: the same problem reported again by someone else, in other words; C itself is hidden)
//   cold: the desk checks C' with no stored decision     -> verdict, tokens, candidates read, time
//   the curator stores the maintainer's real decision on C (C is a repeat of A) as team memory, dated when it was made
//   warm: the desk checks C' again                         -> same measures
// node scripts/repeat_test.mjs <issues.jsonl> <eval.strict.json> <dupat.json> <out.jsonl>
import fs from 'node:fs';
import { triage } from '../lib/triage.mjs';
import { clean } from '../lib/card.mjs';
import { call, callSafe, DATAPACK } from '../lib/meko.mjs';
import { chat } from '../lib/llm.mjs';
import { pool } from '../lib/db.mjs';
const [src, evalPath, dupatPath, out] = process.argv.slice(2);
const ev = JSON.parse(fs.readFileSync(evalPath, 'utf8'));
const dupat = new Map(JSON.parse(fs.readFileSync(dupatPath, 'utf8')).map(([d, o, at]) => [d, at]));
const cases = ev.queries.filter(q => q.split === 'test' && q.kind === 'repeat' && !q.bot_filed && dupat.get(q.n));
const raw = new Map(); const want = new Set(cases.flatMap(q => [q.n, q.orig]));
for (const l of fs.readFileSync(src, 'utf8').split('\n')) { if (!l) continue; const d = JSON.parse(l); if (want.has(d.number)) raw.set(d.number, d); }
const prev = process.env.PREV && fs.existsSync(process.env.PREV) ? new Map(fs.readFileSync(process.env.PREV, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).map(r => [r.n, r])) : new Map();
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
const PARA = 'Rewrite this GitHub issue as if a different engineer hit the same problem and filed it fresh. Use your own words and a different structure; keep the technical facts (error text, function names, versions, steps) but you may shorten or reorder them. Do not mention any issue numbers, links or that it may be a duplicate. Answer JSON only: {"title": "...", "body": "..."} with a body under 120 words.';
const sum = r => r.trace.reduce((a, s) => a + s.ms, 0);
const pick = (r, q) => { const ok = new Set(q.accept); const linked = r.match != null; return { verdict: r.verdict, match: r.match, via: r.via, linked, correct: linked && (ok.has(r.match) || ok.has(r.via)), confidence: r.confidence, tokens: r.tokens, read: r.trace.find(s => s.agent === 'Recall agent')?.read ?? 0, fast: !!r.fast, ms: sum(r), band: r.band, ticket: r.ticket }; };
for (const q of cases) {
  if (done.has(q.n)) continue;
  const d = raw.get(q.n), o = raw.get(q.orig);
  const old = prev.get(q.n);
  const p = old ? { text: JSON.stringify(old.paraphrase) } : await chat([{ role: 'system', content: PARA }, { role: 'user', content: d.title + '\n\n' + String(d.body || '').slice(0, 2500) }], { json: true, max_tokens: 400 });
  let para; try { para = JSON.parse(p.text); } catch { console.error('bad paraphrase', q.n); continue; }
  const asOf = new Date(new Date(dupat.get(q.n)).getTime() + 60e3).toISOString();
  const input = { title: String(para.title).slice(0, 200), body: String(para.body).slice(0, 1500), filed: asOf, source: 'experiment' };
  const cold = await triage(input, { force: true, exclude: [q.n], }); // the decision is not stored yet
  const fact = 'Maintainer-confirmed repeat: report #' + q.n + ' "' + d.title + '" (' + clean(d.body).slice(0, 300) + ') is the same problem as #' + q.orig + ' "' + o.title + '".';
  const m = await callSafe('memory_add', { text: fact, agent_id: 'curator', datapack_id: DATAPACK, conversation_id: cold.conversation, metadata: JSON.stringify({ issue: q.orig, filed: o.createdAt, confirmed_link: true, confirmed_at: dupat.get(q.n), how: 'maintainer decision on #' + q.n + ' (from the GitHub thread)' }) }, 'text');
  await new Promise(s => setTimeout(s, 4000)); // let the memory index
  const warm = await triage(input, { force: true, exclude: [q.n] });
  const row = { n: q.n, orig: q.orig, accept: q.accept, asOf, paraphrase: input, memory_id: m.results?.[0]?.id || null, cold: pick(cold, q), warm: pick(warm, q) };
  fs.appendFileSync(out, JSON.stringify(row) + '\n');
  console.error(q.n, 'cold', row.cold.verdict, row.cold.correct, row.cold.tokens, '| warm', row.warm.verdict, row.warm.correct, row.warm.tokens, row.warm.fast);
}
await pool.end();
