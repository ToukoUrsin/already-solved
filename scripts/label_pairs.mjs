// Blind pair labeler: sees two issue texts only (no system, no maintainer outcome). node label.mjs pairs.jsonl labels.jsonl
import fs from 'node:fs';
const [inp, outp] = process.argv.slice(2);
const done = new Set(fs.existsSync(outp) ? fs.readFileSync(outp, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).id) : []);
const todo = fs.readFileSync(inp, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(p => !done.has(p.id));
const SYS = `You are a senior maintainer of the YugabyteDB open-source database, triaging GitHub issues. You get an EARLIER issue A and a LATER issue B.
Decide whether B reports the same problem as A, i.e. whether a careful maintainer would close B as a duplicate of A.
Labels:
- "same": the same bug or the same failing test with the same failure (same symptom and evidently the same cause). For flaky/failing-test reports, the same test failing with the same error or the same kind of failure counts as same, even on a different build, platform or date.
- "related": same component, feature or test, but a different failure, symptom, cause or request; a maintainer would link them but not close B as a duplicate.
- "different": not the same problem.
Judge only from the texts. Do not guess from issue numbers or dates.
Answer with JSON only: {"label":"same|related|different","confidence":0.0-1.0,"why":"one short sentence"}`;
const fmt = (t, x) => t + ' (filed ' + x.filed + ')\nTitle: ' + x.title + '\n' + (x.body || '').slice(0, 4000);
async function one(p) {
  for (let a = 0; a < 5; a++) {
    try {
      const r = await fetch(process.env.ANTHROPIC_BASE_URL + '/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: process.env.MODEL || 'claude-opus-5-5', max_tokens: 3000, system: SYS, messages: [{ role: 'user', content: fmt('ISSUE A', p.a) + '\n\n-----\n\n' + fmt('ISSUE B', p.b) }] }) });
      if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 200));
      const j = await r.json(); const t = j.content.map(c => c.text || '').join('');
      const m = t.match(/\{[\s\S]*\}/); const o = JSON.parse(m[0]);
      return { id: p.id, label: o.label, confidence: o.confidence, why: o.why, model: j.model };
    } catch (e) { console.error(p.id, a, e.message.slice(0, 200)); await new Promise(s => setTimeout(s, 3000 * (a + 1))); }
  }
  return null;
}
const C = +(process.env.CONC || 6); let i = 0, n = 0;
await Promise.all(Array.from({ length: C }, async () => { while (i < todo.length) { const p = todo[i++]; const r = await one(p); if (r) { fs.appendFileSync(outp, JSON.stringify(r) + '\n'); if (++n % 25 === 0) console.error(new Date().toISOString(), n); } } }));
console.error('done', n, 'of', todo.length);
