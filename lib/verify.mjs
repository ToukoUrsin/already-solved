// Recall agent: given a new report and retrieved candidates, decide if one is the same underlying problem.
import { chat } from './llm.mjs';
const SYS = 'You triage GitHub issues for YugabyteDB. Decide whether the NEW report describes the same underlying problem as one of the EARLIER issues (same bug, same failing test, same missing feature), so a maintainer could close it as "Duplicate of #N". Similar area is not enough: the symptom and cause must match. Answer JSON only: {"match": <issue number or null>, "confidence": <0..1>, "why": "<one sentence citing the shared symptom>"}.';
export async function verify(newText, candidates, { k = 5 } = {}) {
  const cands = candidates.slice(0, k);
  if (!cands.length) return { match: null, confidence: 0, why: 'No earlier issue retrieved.', usage: null };
  const list = cands.map(c => '#' + c.n + ' (filed ' + String(c.filed).slice(0, 10) + '): ' + String(c.text).slice(0, 600)).join('\n\n');
  const msg = 'NEW report:\n' + String(newText).slice(0, 1500) + '\n\nEARLIER issues:\n' + list;
  const r = await chat([{ role: 'system', content: SYS }, { role: 'user', content: msg }], { json: true, max_tokens: 200 });
  let o; try { o = JSON.parse(r.text); } catch { o = { match: null, confidence: 0, why: 'unparseable' }; }
  const m = o.match == null ? null : parseInt(String(o.match).replace('#', ''), 10);
  const valid = cands.some(c => c.n === m);
  return { match: valid ? m : null, confidence: valid ? Number(o.confidence) || 0 : 0, why: String(o.why || '').slice(0, 300), usage: r.usage };
}
