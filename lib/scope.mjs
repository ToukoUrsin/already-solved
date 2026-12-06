// Screen for pasted reports, before any Meko search: is it about YugabyteDB, and is there enough in it to match?
import { chat } from './llm.mjs';
const SYS = `You screen pasted reports for an issue desk that only knows the yugabyte-db GitHub tracker. Classify the report (it may be in any language):
- "yugabyte": about YugabyteDB or its parts and tools (YSQL, YCQL, DocDB, tserver/yb-tserver, master/yb-master, xCluster, CDC, PITR, backups, YugabyteDB Anywhere/YBA, yugabyted, ysqlsh, ycqlsh, yb-voyager, YugabyteDB drivers, its tests and builds), or a PostgreSQL- or Cassandra-style problem that does not say it happens on another product.
- "other": the report says the problem happens on another product and not on YugabyteDB (for example stock or vanilla PostgreSQL, CockroachDB, MySQL, TiDB, MongoDB, Apache Cassandra itself), or it is not about software at all.
- "vague": about YugabyteDB but with nothing specific to match on: no error text, no specific behaviour of a named feature, no steps, no version (for example "tserver keeps crashing", "db is slow", "help").
Answer JSON only: {"kind": "yugabyte"|"other"|"vague", "product": "<the other product, or null>", "missing": "<for vague: what to add, a few words>"}`;
export async function scope(title, body) {
  const text = (String(title) + '\n' + String(body || '')).slice(0, 1200);
  const words = text.split(/\s+/).filter(Boolean).length;
  try {
    const r = await chat([{ role: 'system', content: SYS }, { role: 'user', content: text }], { json: true, max_tokens: process.env.LLM_REASONING ? 600 : 80 });
    const o = JSON.parse(r.text);
    // "vague" only for short reports: a long report always has something to match on
    if (o.kind === 'vague' && words > 25) o.kind = 'yugabyte';
    return { kind: ['yugabyte', 'other', 'vague'].includes(o.kind) ? o.kind : 'yugabyte', product: o.product || null, missing: o.missing || null, usage: r.usage };
  } catch { return { kind: 'yugabyte', product: null, missing: null }; }
}
