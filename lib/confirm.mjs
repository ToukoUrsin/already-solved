// Second check on a proposed link: the two full reports side by side. A link stands only if this also says duplicate.
import { chat } from './llm.mjs';
const SYS = `You check one proposed duplicate link on the YugabyteDB GitHub tracker. You see an EARLIER issue and a NEW issue in full.
Say "duplicate" only if a maintainer would close the NEW issue as "Duplicate of" the EARLIER one, losing nothing: the same failing test with the same kind of failure, or the same bug from the same trigger, so that fixing the EARLIER issue fixes the NEW one completely.
Say "not" when the NEW issue is a follow-up, sub-task or separate piece of the same work; a variant with another trigger, setting, statement, API, code path or configuration; a case the EARLIER issue or its fix leaves out; the same symptom with a different cause; a regression after a fix; or a different request. Say "not" when unsure.
Answer JSON only: {"verdict": "duplicate"|"not", "why": "<one sentence on what is the same or what differs>"}`;
const fmt = (t, x) => t + ' (filed ' + String(x.filed || '').slice(0, 10) + ')\nTitle: ' + (x.title || '') + '\n' + String(x.body || x.text || '').slice(0, 3000);
export async function confirm(earlier, next) {
  const r = await chat([{ role: 'system', content: SYS }, { role: 'user', content: fmt('EARLIER issue #' + earlier.n, earlier) + '\n\n-----\n\n' + fmt('NEW issue', next) }], { json: true, max_tokens: 200 });
  let o; try { o = JSON.parse(r.text); } catch { o = { verdict: 'not', why: 'unparseable' }; }
  return { duplicate: o.verdict === 'duplicate', why: String(o.why || '').slice(0, 300), usage: r.usage };
}
