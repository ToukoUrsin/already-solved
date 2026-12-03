import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const PORT = process.env.PORT || 8080; const PUB = path.join(import.meta.dirname, 'public');
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/egress') { try { const r = await fetch('https://api64.ipify.org?format=json'); const r4 = await fetch('https://api.ipify.org?format=json'); res.end(JSON.stringify({any: await r.json(), v4: await r4.json()})); } catch (e) { res.end(String(e)); } return; }
  let p = path.join(PUB, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!p.startsWith(PUB) || !fs.existsSync(p)) p = path.join(PUB, 'index.html');
  res.end(fs.readFileSync(p));
}).listen(PORT, () => console.log('listening', PORT));
