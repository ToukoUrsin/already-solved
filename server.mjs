import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
// heavy modules load after the server is listening, so a cold start shows the page fast
let T = null; const lib = () => (T ||= Promise.all([import('./lib/triage.mjs'), import('./lib/db.mjs')]).then(([t, d]) => ({ ...t, q: d.q })));
const PORT = process.env.PORT || 8080;
const PUB = path.join(import.meta.dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.mp4': 'video/mp4', '.webp': 'image/webp' };
const examples = JSON.parse(fs.readFileSync(path.join(PUB, 'examples.json'), 'utf8'));
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
const body = req => new Promise((ok, bad) => { let s = ''; req.on('data', c => { s += c; if (s.length > 100000) req.destroy(); }); req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { bad(Object.assign(new Error('Body must be JSON.'), { user: true })); } }); });
const inflight = new Map();
// Meko's Self-learning tab, read live (selflearning_status does not run a search); cached for 10 minutes
let learnCache = null, learnConv = null;
async function learning() {
  if (learnCache && Date.now() - learnCache.at < 600e3) return learnCache.v;
  const { call, DATAPACK } = await import('./lib/meko.mjs');
  learnConv ||= (await call('conversation_create', { agent_id: 'monitor', datapack_id: DATAPACK, title: 'desk: read Self-learning status' })).id;
  const r = await call('selflearning_status', { datapack_id: DATAPACK, conversation_id: learnConv });
  if (!r.quality) throw new Error('selflearning_status: ' + JSON.stringify(r).slice(0, 200));
  const todo = (r.todos || []).filter(t => t.state === 'todo').map(t => ({ id: t.id, title: t.title, searches: t.searches }));
  learnCache = { at: Date.now(), v: { quality: r.quality, window: r.window, todo, read_at: new Date().toISOString() } };
  return learnCache.v;
}
const hits = new Map();
function limited(ip) { const now = Date.now(); const a = (hits.get(ip) || []).filter(t => now - t < 3600e3); a.push(now); hits.set(ip, a); return a.length > 60; }

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    const { triage, review, fetchIssue, getTicket, q } = u.pathname.startsWith('/api/') ? await lib() : {};
    if (u.pathname === '/api/triage' && req.method === 'POST') {
      const b = await body(req);
      let input;
      const ex = b.example && examples.find(e => e.id === b.example);
      if (ex) {
        // recorded run of a real historical issue, replayed exactly as the desk answered it
        return send(res, 200, { ...ex.result, ticket: ex.ticket ?? null, cached: true, example: true });
      }
      const ref = String(b.ref || '').trim();
      const gh = ref.match(/github\.com\/([^/\s]+)\/([^/\s#?]+)\/(?:issues|pull)\/(\d+)/i);
      if (gh && (gh[1].toLowerCase() + '/' + gh[2].toLowerCase()) !== 'yugabyte/yugabyte-db') return send(res, 400, { error: 'That link is to ' + gh[1] + '/' + gh[2] + '. This desk only knows the yugabyte/yugabyte-db tracker.' });
      const pr = ref.match(/github\.com\/yugabyte\/yugabyte-db\/pull\/(\d+)/i);
      if (pr) return send(res, 400, { error: 'That is a pull request link (#' + pr[1] + '), not an issue. Give the issue it fixes, or paste the report below.' });
      // #123, 123, issue 123, issue #123, GH-123, yugabyte/yugabyte-db#123, issue links (any suffix), pull request links
      const num = gh ? [null, gh[3]] : ref.replace(/^(yugabyte\/)?yugabyte-db\s*/i, '').match(/^(?:issues?|gh|no\.?|number)?\s*[-#:]?\s*#?\s*(\d{1,9})\.?$/i);
      if (num) { input = { ...(await fetchIssue(+num[1])), source: 'github' }; if (input.filed < '2025-04-01') return send(res, 400, { error: '#' + input.n + ' was filed on ' + input.filed.slice(0, 10) + ', before team memory starts (issues filed since 2025-04-01), so there is nothing earlier to compare it with. Try a newer issue.' }); }
      else if (ref) return send(res, 400, { error: 'That is not a yugabyte-db issue number or link. Paste the title and description below instead.' });
      else {
        const title = String(b.title || '').trim(), text = String(b.body || '').trim();
        if (title.length < 8) return send(res, 400, { error: 'Give the issue a title of at least a few words.' });
        input = { title, body: text, source: 'paste' };
      }
      const ip = req.headers['fly-client-ip'] || req.socket.remoteAddress;
      const vid = /^[a-z0-9-]{8,40}$/i.test(String(b.visitor || '')) ? String(b.visitor) : null; // a random id the page keeps, so your own confirmations are remembered for you
      const key = JSON.stringify(input) + '|' + (vid || '');
      if (!inflight.has(key)) {
        if (limited(ip)) return send(res, 429, { error: 'Sixty checks an hour per visitor. Try again later.' });
        inflight.set(key, triage(input, { force: !!b.force, visitor: vid }).finally(() => setTimeout(() => inflight.delete(key), 1000)));
      }
      return send(res, 200, await inflight.get(key));
    }
    if (u.pathname === '/api/review' && req.method === 'POST') {
      const b = await body(req);
      if (!['confirm', 'reject', 'link', 'undo'].includes(b.action)) return send(res, 400, { error: 'action must be confirm, reject, link or undo' });
      const ip = req.headers['fly-client-ip'] || req.socket.remoteAddress;
      if (limited('r' + ip)) return send(res, 429, { error: 'Too many reviews from you this hour.' });
      return send(res, 200, await review(+b.ticket, b.action, { issue: b.issue, visitor: /^[a-z0-9-]{8,40}$/i.test(String(b.visitor || '')) ? String(b.visitor) : null }));
    }
    const tm = u.pathname.match(/^\/api\/ticket\/(\d+)$/);
    if (tm) return send(res, 200, await getTicket(+tm[1]));
    if (u.pathname === '/api/memory') { const { syncState, syncSoon } = await import('./lib/sync.mjs'); syncSoon(); return send(res, 200, (await syncState()) || {}); }
    if (u.pathname === '/api/activity') {
      const t = await q("select id, created_at, case when issue_number is not null then title end as title, issue_number, verdict, match_number, review, reviewed_at from tickets where source not like 'example%' and source not like 'experiment%' order by id desc limit 12");
      const c = await q("select count(*) filter (where review='confirmed')::int confirmed, count(*)::int tickets from tickets where source not like 'example%' and source not like 'experiment%'");
      return send(res, 200, { recent: t.rows, ...c.rows[0] });
    }
    if (u.pathname === '/api/learning') return send(res, 200, await learning());
    if (u.pathname === '/api/learnings') return send(res, 200, await (await import('./lib/live.mjs')).learnings());
    if (u.pathname === '/api/live') return send(res, 200, await (await import('./lib/live.mjs')).live(triage));
    if (u.pathname === '/healthz') return send(res, 200, { ok: true });
    if (u.pathname === '/video' || u.pathname === '/video.mp4') {
      const f = path.join(PUB, 'film.mp4'), size = fs.statSync(f).size;
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      const head = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=86400' };
      if (m && (m[1] || m[2])) {
        let start = m[1] ? +m[1] : size - +m[2], end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
        if (start >= size || start > end) { res.writeHead(416, { 'content-range': 'bytes */' + size }); return res.end(); }
        res.writeHead(206, { ...head, 'content-range': 'bytes ' + start + '-' + end + '/' + size, 'content-length': end - start + 1 });
        return fs.createReadStream(f, { start, end }).pipe(res);
      }
      res.writeHead(200, { ...head, 'content-length': size });
      return fs.createReadStream(f).pipe(res);
    }
    let p = path.normalize(path.join(PUB, u.pathname === '/' ? 'index.html' : u.pathname));
    if (!p.startsWith(PUB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(PUB, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': /\.(html|json|js|css)$/.test(p) ? 'no-cache' : 'public, max-age=86400' });
    fs.createReadStream(p).pipe(res);
  } catch (e) {
    if (e.user) return send(res, e.quota ? 503 : 400, { error: e.message });
    console.error(e);
    send(res, 502, { error: 'Something upstream failed (' + String(e.message).slice(0, 120) + '). Try again in a minute.' });
  }
}).listen(PORT, () => { console.log('listening', PORT); setTimeout(() => lib().catch(e => console.error('preload', e)), 50); });
