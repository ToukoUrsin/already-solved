// LLM calls go through the hackathon relay (OpenAI-compatible, model forced to the cheapest tier, hard $ cap).
// When this demo's model budget is used up (relay 402, or a 429 that says spend/quota/billing), chat() throws a
// ModelPaused error at once: a spent cap never lifts by retrying, so it is never retried, and for a while after one
// every call fails without touching the relay. LLM_PAUSED=1 (fly.toml) says the same up front, with no call at all.
const BASE = process.env.LLM_BASE_URL || 'https://hk-llm-relay.fly.dev/v1';
const KEYS = String(process.env.LLM_API_KEY || process.env.HK_RELAY_TOKEN_HACKEREARTH_CONTEXTCON_REMEMBER_EVERYTHING || '').split(','); let ki = 0; // several entry tokens rotate (batch runs)
export const usage = { calls: 0, input: 0, output: 0 };
const MIN_GAP = +(process.env.LLM_MIN_GAP_MS || 0); let last = 0;
const COOLDOWN = +(process.env.LLM_CAP_COOLDOWN_MS || 30 * 60e3); let pausedUntil = 0;
const PER_CALL = +(process.env.LLM_TIMEOUT_MS || 30e3);
export const PAUSED_LINE = 'Live checking is paused: this demo\'s model budget is used up.';
export class ModelPaused extends Error { constructor(detail) { super(PAUSED_LINE); this.paused = true; this.detail = detail; } }
export const modelPaused = () => /^(1|true|yes|budget)$/i.test(process.env.LLM_PAUSED || '') || Date.now() < pausedUntil;
const SPENT = /insufficient_quota|spend[ _]?limit|spend cap|budget|billing|quota|cap reached/i;
export async function chat(messages, { max_tokens = 400, json = false, temperature } = {}) {
  if (modelPaused()) throw new ModelPaused('paused');
  const body = { model: 'gpt-6-luna', messages, max_tokens };
  if (json) body.response_format = { type: 'json_object' };
  if (temperature !== undefined) body.temperature = temperature;
  if (process.env.LLM_REASONING) body.reasoning_effort = process.env.LLM_REASONING;
  let lastErr = '';
  // other failures (rate limit, 5xx, network) get two short retries, never a long wait
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = Math.max(0, last + MIN_GAP - Date.now()); last = Date.now() + wait; if (wait) await new Promise(s => setTimeout(s, wait));
    let r, t;
    try {
      r = await fetch(BASE + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEYS[ki++ % KEYS.length] }, body: JSON.stringify(body), signal: AbortSignal.timeout(PER_CALL) });
      t = await r.text();
    } catch (e) { lastErr = 'network ' + (e.name === 'TimeoutError' ? 'timeout' : e.message); if (attempt < 2) await new Promise(s => setTimeout(s, 1000 * (attempt + 1))); continue; }
    if (r.status === 402 || (r.status === 429 && SPENT.test(t))) { pausedUntil = Date.now() + COOLDOWN; console.error('llm budget used up:', r.status, t.slice(0, 300)); throw new ModelPaused(r.status + ' ' + t.slice(0, 200)); }
    if (r.status === 429 || r.status >= 500) { lastErr = r.status + ' ' + t.slice(0, 200); if (attempt < 2) await new Promise(s => setTimeout(s, 1000 * (attempt + 1))); continue; }
    let d; try { d = JSON.parse(t); } catch { throw new Error('llm ' + r.status + ' not JSON: ' + t.slice(0, 200)); }
    if (!r.ok) throw new Error('llm ' + r.status + ' ' + JSON.stringify(d).slice(0, 300));
    usage.calls++; usage.input += d.usage?.prompt_tokens || 0; usage.output += d.usage?.completion_tokens || 0;
    const text = d.choices?.[0]?.message?.content || '';
    return { text, usage: d.usage, model: d.model };
  }
  throw new Error('llm unavailable: ' + lastErr);
}
