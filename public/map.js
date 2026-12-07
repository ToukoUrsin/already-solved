// The memory map: two months of real yugabyte-db issues replayed as if live; one arc per call, drawn back to the original it named.
(() => {
  const sec = document.getElementById('map'); if (!sec) return;
  const cv = sec.querySelector('canvas'), ctx = cv.getContext('2d');
  const $ = id => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  const DUR = (+qs.get('mapdur') || 14) * 1000, ONLY = +qs.get('only') || null, FOCUS = +qs.get('focus') || ONLY, HL = qs.get('hl');
  if (qs.has('film')) document.documentElement.classList.add('film');
  const C = { confirmed: '#5FD38D', same: '#7FB2FF', related: '#8C948A', missed: '#F0A36B', wrong: '#FF5A5A' };
  const fmt = n => n.toLocaleString('en-US');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dstr = ms => { const d = new Date(ms); return MON[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear(); };
  let M = null, W = 0, H = 0, dpr = 1, t0 = null, hover = null, done = false, started = false;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W0, W1, M0, P0, P1, maxdx = 1;
  const geo = () => { const pad = W < 700 ? 14 : document.documentElement.classList.contains('film') ? 110 : 40; const split = W < 700 ? 0.42 : 0.55; return { x0: pad, xm: W * split, xw: W * split + (W < 700 ? 8 : 18), x1: W - pad, base: H * (W < 700 ? 0.66 : 0.64), band: H * 0.12, top: H * (W < 700 ? 0.27 : document.documentElement.classList.contains('film') ? 0.22 : 0.30) }; };
  const X = ms => { const g = geo(); if (ms >= W0) return g.xw + (ms - W0) / (W1 - W0) * (g.x1 - g.xw); if (ms < M0) return g.x0 - 4; return g.x0 + (ms - M0) / (W0 - M0) * (g.xm - g.x0); };
  const hash = n => { let x = n * 2654435761 % 4294967296; x ^= x >>> 13; return (x % 1000) / 1000; };
  function size() { const r = cv.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function arcPath(a) { const g = geo(); const x1 = X(W0 + a.t * 60000), x2 = X(Date.parse(a.of)); const dx = Math.abs(x1 - x2); const hgt = 18 + (g.base - g.top - 18) * Math.sqrt(dx / maxdx); return { x1, x2, y: g.base, cx: (x1 + x2) / 2, cy: g.base - hgt * 2 }; }
  function draw(now) {
    const g = geo(); ctx.clearRect(0, 0, W, H);
    maxdx = Math.max(1, ...M.arcs.filter(a => a.of).map(a => Math.abs(X(W0 + a.t * 60000) - X(Date.parse(a.of)))));
    const p = done ? 1 : Math.min(1, (now - t0) / DUR), cur = P0 + p * (P1 - P0), curMin = (cur - W0) / 60000;
    // memory histogram
    const wk = new Map(); for (const [d, c] of M.memory_days) { const k = Math.floor((Date.parse(d + 'T00:00:00Z') - M0) / 6048e5); wk.set(k, (wk.get(k) || 0) + c); }
    const maxc = Math.max(...wk.values()), bw = (X(M0 + 6048e5) - X(M0)) - 1.5;
    ctx.fillStyle = 'rgba(214,226,206,.16)';
    for (const [k, c] of wk) { const x = X(M0 + k * 6048e5); const hh = 3 + c / maxc * g.band; ctx.fillRect(x, g.base + 6, Math.max(1, bw), hh); }
    ctx.fillStyle = 'rgba(157,181,159,.85)'; ctx.font = (W < 700 ? 10 : 12) + 'px Archivo, sans-serif'; ctx.textAlign = 'center';
    const ticks = W < 700 ? [['2025-04-01', 'Apr 2025'], ['2026-01-01', '2026'], ['2026-10-01', 'Oct 1'], ['2026-11-01', 'Nov 1']] : [['2025-04-01', 'Apr 2025'], ['2025-10-01', 'Oct 2025'], ['2026-01-01', 'Jan 2026'], ['2026-04-01', 'Apr 2026'], ['2026-07-01', 'Jul 2026'], ['2026-10-01', 'Oct 1, 2026'], ['2026-11-01', 'Nov 1'], ['2026-11-30', 'Nov 30']];
    for (const [d, s] of ticks) { const x = X(Date.parse(d + 'T00:00:00Z')); ctx.fillText(s, Math.min(W - 30, Math.max(30, x)), g.base + g.band + 26); }
    // baseline + zone split
    ctx.strokeStyle = 'rgba(214,226,206,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(g.x0, g.base + .5); ctx.lineTo(g.xm, g.base + .5); ctx.moveTo(g.xw, g.base + .5); ctx.lineTo(g.x1, g.base + .5); ctx.stroke();
    // window issues falling in
    let shown = 0;
    for (const [n, t, k] of M.issues) { if (t > curMin) break; shown++; const x = X(W0 + t * 60000), y = g.base + 8 + hash(n) * g.band; const age = (curMin - t) / 1440;
      ctx.fillStyle = k === 1 ? C.confirmed : k === 2 ? 'rgba(127,178,255,.9)' : k === 3 ? 'rgba(140,148,138,.9)' : 'rgba(214,226,206,' + (age < 1.5 ? .9 : .38) + ')';
      ctx.fillRect(x - 1, y - 1, k && k < 4 ? 3 : 2, k && k < 4 ? 3 : 2); }
    // arcs
    let nl = 0, nc = 0;
    const showMissed = (done || p >= 1) && P1 === W1;
    const order = ['related', 'same', 'missed', 'confirmed'];
    for (const kk of order) for (const a of M.arcs) {
      if (a.k !== kk || a.t > curMin || !a.of || (ONLY && a.n !== ONLY)) continue;
      if (a.k === 'missed' && !showMissed) continue;
      if (a.k !== 'missed') { nl++; if (a.k === 'confirmed') nc++; }
      const q = arcPath(a); const fresh = Math.min(1, (curMin - a.t) / 1440 / 1.2);
      const dim = HL ? a.k !== HL : (FOCUS || hover) && (FOCUS || hover.n) !== a.n;
      const draw01 = a.k === 'missed' ? 1 : Math.min(1, (curMin - a.t) / (1440 * 0.9) + .05);
      ctx.save(); ctx.beginPath();
      const steps = 40; for (let i = 0; i <= steps * draw01; i++) { const s = i / steps, xx = (1 - s) * (1 - s) * q.x1 + 2 * s * (1 - s) * q.cx + s * s * q.x2, yy = (1 - s) * (1 - s) * q.y + 2 * s * (1 - s) * q.cy + s * s * q.y; i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
      if (a.k === 'missed') { ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(240,163,107,' + (dim ? .08 : HL === 'missed' ? .95 : .45) + ')'; ctx.lineWidth = HL === 'missed' ? 1.8 : 1; }
      else if (a.k === 'confirmed') { ctx.strokeStyle = C.confirmed; ctx.globalAlpha = dim ? .15 : 1; ctx.lineWidth = W < 700 ? 1.8 : 2.6; ctx.shadowColor = C.confirmed; ctx.shadowBlur = dim ? 0 : 10 + (1 - fresh) * 14; }
      else { ctx.strokeStyle = C[a.k]; ctx.globalAlpha = dim ? .06 : (a.k === 'same' ? .55 + (1 - fresh) * .4 : .4); ctx.lineWidth = a.k === 'same' ? 1.3 : 1; }
      ctx.stroke(); ctx.restore();
      if (a.k === 'missed') { ctx.strokeStyle = 'rgba(240,163,107,' + (dim ? .15 : .9) + ')'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(q.x1, g.base, 3.2, 0, 7); ctx.stroke(); }
      else { ctx.fillStyle = C[a.k]; ctx.globalAlpha = dim ? .2 : 1; ctx.beginPath(); ctx.arc(q.x1, g.base, a.k === 'confirmed' ? 3.6 : 2.4, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(q.x2, g.base, a.k === 'confirmed' ? 3 : 2, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
    }
    // cursor
    if (!done && p < 1) { const x = X(cur); ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, g.base - 18); ctx.lineTo(x, g.base + g.band + 14); ctx.stroke(); }
    $('mapDate').textContent = dstr(Math.min(cur, W1 - 1));
    $('mapChecked').textContent = fmt(shown); $('mapLinked').textContent = fmt(nl); $('mapConfirmed').textContent = fmt(nc);
    sec.classList.toggle('ended', p >= 1);
    const f = FOCUS || hover?.n; const fa = f && M.arcs.find(a => a.n === f);
    const tip = $('mapTip');
    if (fa && fa.t <= curMin) { const q = arcPath(fa); tip.hidden = false;
      const filed = W0 + fa.t * 60000;
      tip.innerHTML = '<b>#' + fa.n + '</b> filed ' + dstr(filed) + '<br><span>' + esc(cut(fa.title, 96)) + '</span><br>' + (fa.k === 'missed' ? 'The desk said new. A maintainer later closed it as a duplicate of ' : 'The desk linked it at filing to ') + '<b>#' + fa.o + '</b>, filed ' + dstr(Date.parse(fa.of)) + ' (' + fa.back_days + ' days earlier)' + (fa.k === 'confirmed' ? '. A maintainer closed it as that duplicate ' + (fa.lead_h < 24 ? fa.lead_h + ' h' : Math.round(fa.lead_h / 24 * 10) / 10 + ' days') + ' later.' : fa.k === 'same' ? '. Never closed; a blind model judged it the same problem.' : fa.k === 'related' ? '. A blind model judged it related, not the same.' : '.');
      const tx = Math.min(W - 330, Math.max(10, Math.min(q.x1, q.x2) + Math.abs(q.x1 - q.x2) / 2 - 160)); tip.style.left = tx + 'px'; const peak = (q.y + q.cy) / 2; tip.style.top = Math.max(ONLY ? 190 : 60, peak - tip.offsetHeight - 26) + 'px';
    } else tip.hidden = true;
    if (!done && p >= 1) { done = true; }
    if (!done) requestAnimationFrame(draw);
  }
  const cut = (s, n) => s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n)) + '…';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function start() { if (started) return; started = true; done = reduce; t0 = performance.now(); requestAnimationFrame(draw); }
  function redraw() { if (done) draw(performance.now()); }
  fetch('/map.json').then(r => r.json()).then(m => { M = m; W0 = Date.parse(m.window[0]); W1 = Date.parse(m.window[1]); M0 = Date.parse(m.memory_from);
    P0 = qs.get('mapfrom') ? Date.parse(qs.get('mapfrom')) : W0; P1 = qs.get('mapto') ? Date.parse(qs.get('mapto')) : W1;
    if (ONLY) sec.classList.add('only');
    $('mapMem').textContent = fmt(m.memory_before_window); $('mapIssues').textContent = fmt(m.counts.issues);
    for (const k of ['confirmed', 'same', 'related', 'missed']) { const e = $('mapN_' + k); if (e) e.textContent = m.counts[k]; }
    $('mapKw').textContent = m.counts.keyword_confirmed; $('mapWrong').textContent = m.counts.wrong;
    size(); addEventListener('resize', () => { size(); redraw(); });
    window.__mapStart = start; if (HL) sec.classList.add('hl-' + HL);
    if (qs.has('hold')) {} else if (qs.has('film') || reduce) start(); else new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { start(); o.disconnect(); } }, { threshold: .3 }).observe(sec);
  });
  $('mapReplay').onclick = () => { done = false; started = false; hover = null; start(); };
  cv.addEventListener('pointermove', e => { if (!M || !done) return; const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; const g = geo();
    let best = null, bd = 18; for (const a of M.arcs) { if (!a.of) continue; const q = arcPath(a); const d = Math.hypot(x - q.x1, y - g.base); if (d < bd) { bd = d; best = a; } }
    if ((best?.n || null) !== (hover?.n || null)) { hover = best; redraw(); } });
  cv.addEventListener('pointerleave', () => { if (hover) { hover = null; redraw(); } });
})();
