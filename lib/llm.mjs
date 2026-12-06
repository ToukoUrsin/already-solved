// LLM calls go through the hackathon relay (OpenAI-compatible, model forced to the cheapest tier, hard $ cap).
const BASE = process.env.LLM_BASE_URL || 'https://hk-llm-relay.fly.dev/v1';
const KEYS = String(process.env.LLM_API_KEY || process.env.HK_RELAY_TOKEN_HACKEREARTH_CONTEXTCON_REMEMBER_EVERYTHING || '').split(','); let ki = 0; // several entry tokens rotate (batch runs)
export const usage = { calls: 0, input: 0, output: 0 };
const MIN_GAP = +(process.env.LLM_MIN_GAP_MS || 0); let last = 0, lastErr = '';
export async function chat(messages, { max_tokens = 400, json = false, temperature } = {}) {
  const body = { model: 'gpt-6-luna', messages, max_tokens };
  if (json) body.response_format = { type: 'json_object' };
  if (temperature !== undefined) body.temperature = temperature;
  if (process.env.LLM_REASONING) body.reasoning_effort = process.env.LLM_REASONING;
  for (let attempt = 0; attempt < 8; attempt++) {
    const wait = Math.max(0, last + MIN_GAP - Date.now()); last = Date.now() + wait; if (wait) await new Promise(s => setTimeout(s, wait));
    const r = await fetch(BASE + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEYS[ki++ % KEYS.length] }, body: JSON.stringify(body) });
    if (r.status === 429 || r.status >= 500) { lastErr = r.status + ' ' + (await r.text()).slice(0, 200); await new Promise(s => setTimeout(s, 4000 * (attempt + 1))); continue; }
    const d = await r.json();
    if (!r.ok) throw new Error('llm ' + r.status + ' ' + JSON.stringify(d).slice(0, 300));
    usage.calls++; usage.input += d.usage?.prompt_tokens || 0; usage.output += d.usage?.completion_tokens || 0;
    const text = d.choices?.[0]?.message?.content || '';
    return { text, usage: d.usage, model: d.model };
  }
  throw new Error('llm unavailable: ' + lastErr);
}
