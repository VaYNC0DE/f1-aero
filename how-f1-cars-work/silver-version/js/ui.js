// Words, controls and points on the car. Plain DOM over the canvas.
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }, $ = id => document.getElementById(id);

export const makeFmt = () => { let us = /^en-(US|LR)$/i.test(navigator.language || ''); try { const k = localStorage.getItem('units'); if (k) us = k === 'us'; } catch { /* storage may be unavailable */ }
  const n = (v, d = 0) => (Object.is(v, -0) ? 0 : v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  return { get us() { return us; }, flip() { us = !us; try { localStorage.setItem('units', us ? 'us' : 'metric'); } catch { /* keep going */ } return us; },
    speed: (k, d = 0) => us ? [n(k * .621371, d), 'mph'] : [n(k, d), 'km/h'], mass: kg => us ? [n(kg > 60 ? Math.round(kg * 2.20462 / 10) * 10 : kg * 2.20462), 'lb'] : [n(kg > 60 ? Math.round(kg / 5) * 5 : kg), 'kg'], temp: c => us ? [n(Math.round((c * 1.8 + 32) / 5) * 5), '°F'] : [n(c), '°C'],
    small: (v, d = 0, base = 'mm') => us ? [n(v / (base === 'cm' ? 2.54 : 25.4), base === 'cm' ? 0 : 1), 'in'] : [n(v, d), base] }; };

export class UI {
  constructor(fmt) { this.fmt = fmt; this.cache = new Map(); this.demo = null; this.panel = $('panel'); this.spots = $('spots'); this.labels = $('labels'); this.on = {}; }
  build(demos) {
    this.demos = demos; const nav = $('parts');
    demos.forEach((d, i) => {
      const b = el('button', '', d.name); b.type = 'button'; b.dataset.i = i; b.onclick = () => this.on.go(i); nav.append(b); d.tab = b;
      const s = el('button', 'spot'); s.type = 'button'; s.setAttribute('aria-label', `${d.title}: see it work`); s.append(el('i'), el('span', '', d.name)); s.onclick = () => this.on.go(i); this.spots.append(s); d.spotEl = s; const lit = v => () => { s.classList.toggle('lit', v); this.on.touch?.(); }; b.onpointerenter = b.onfocus = lit(true); b.onpointerleave = b.onblur = lit(false);
    });
  }
  set(node, prop, v) { const k = node._k ||= {}; if (k[prop] === v) return; k[prop] = v; if (prop === 'text') node.textContent = v; else if (prop.startsWith('--')) node.style.setProperty(prop, v); else if (prop[0] === '.') node.classList.toggle(prop.slice(1), v); else node.setAttribute(prop, v); }
  // ---- the panel of one demonstration
  open(d) {
    this.demo = d; const p = this.panel, f = this.fmt; p.replaceChildren(); this.stats = {}; this.ctl = {}; this.last = {};
    const say = el('div', 'say'); const h = el('h2', '', d.title), hd = el('div', 'head'), i = this.demos.indexOf(d), n = this.demos.length; h.tabIndex = -1; hd.append(h); for (const [q, t] of [[(i + n - 1) % n, 'Previous'], [(i + 1) % n, 'Next']]) { const b = el('button', 'step ' + t.toLowerCase()); b.type = 'button'; b.setAttribute('aria-label', `${t}: ${this.demos[q].title}`); b.onclick = () => this.on.go(q); hd.append(b); } say.append(hd, el('p', 'text', typeof d.text === 'function' ? d.text(f) : d.text)); const act = el('div', 'act');
    const st = el('div', 'stats n' + d.stats.length); for (const s of d.stats) { const b = el('div', 'stat'), v = el('div', 'val'), n = el('b'), u = el('span'), sub = el('div', 'sub'), m = el('div', 'meter'); v.append(n, u); b.append(el('div', 'lab', s.label), v); m.append(el('i')); b.append(m, sub); m.hidden = true; st.append(b); this.stats[s.id] = { b, n, u, sub, m, t: 0 }; }
    const cs = el('div', 'controls'); for (const c of d.controls) cs.append(this.control_(c)); this.noteEl = el('p', 'note'); this.noteEl.setAttribute('aria-live', 'polite');
    act.append(cs, st); if (d.trace) { const w = el('figure', 'trace'), c = this.tc = el('canvas'); w.append(el('figcaption', '', d.trace), c); act.append(w); } act.append(this.noteEl, el('p', 'law', d.law), el('p', 'pace', d.pace)); p.append(say, act); p.scrollTop = 0;
    this.labels.replaceChildren(); d.labs = d.labels.map(l => { const e = el('div', 'tag ' + l.dir), s = el('span', '', l.text); e.append(el('i'), s); this.labels.append(e); return { l, e, s, a: 0 }; });
  }
  control_(c) {
    const f = this.on.change, id = 'c-' + c.id;
    if (c.type === 'range') { const w = el('div', 'range'), top = el('div', 'top'), l = el('label', '', c.label), o = el('output'), r = el('input'); r.type = 'range'; r.id = id; l.htmlFor = id; Object.assign(r, { min: c.min, max: c.max, step: c.step }); r.value = c.value; top.append(l, o);
      const show = () => { o.textContent = c.show(+r.value); r.style.setProperty('--p', (r.value - c.min) / (c.max - c.min) * 100 + '%'); r.setAttribute('aria-valuetext', o.textContent); }; r.oninput = () => { show(); f(c.id, +r.value); }; const row = el('div', 'row'); if (c.play) { const b = el('button', 'play'); b.type = 'button'; b.onclick = () => { const v = b.getAttribute('aria-pressed') !== 'true'; this.control('play', v); f('play', v); }; row.append(b); this.ctl.play = v => { b.setAttribute('aria-pressed', v); b.textContent = v ? 'Pause' : 'Play'; }; this.ctl.play(true); } row.append(r); w.append(top, row); if (c.lo) { const e = el('div', 'ends'); e.append(el('span', '', c.lo), el('span', '', c.hi)); w.append(e); } show(); this.ctl[c.id] = v => { r.value = v; show(); }; return w; }
    const b = el('button', c.type === 'hold' ? 'big hold' : c.quiet ? 'big quiet' : 'big'); b.type = 'button'; b.id = id;
    if (c.type === 'toggle') { let v = c.value; const show = () => { b.textContent = v ? c.on : c.off; b.classList.toggle('is-on', v); b.setAttribute('aria-pressed', v); }; b.onclick = () => { v = !v; show(); f(c.id, v); }; this.ctl[c.id] = x => { v = x; show(); }; show(); }
    else { b.textContent = c.label; const set = v => { b.classList.toggle('down', v); f(c.id, v); }; b.onpointerdown = e => { try { b.setPointerCapture(e.pointerId); } catch { /* fine without */ } set(true); }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => b.classList.contains('down') && set(false); b.oncontextmenu = e => e.preventDefault(); b.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); set(true); } }; b.onkeyup = b.onblur = () => b.classList.contains('down') && set(false); }
    return b;
  }
  control(id, v) { if (!this.mute) this.ctl?.[id]?.(v); }
  stat(id, v, u, sub, meter, state) { const s = this.stats?.[id], now = this.clock || 0; if (!s || this.mute) return; if (now - s.t < .09 && s.v !== undefined && now > s.t) return; s.t = now; s.v = v; this.set(s.n, 'text', v); this.set(s.u, 'text', u); if (sub != null) this.set(s.sub, 'text', sub); if (meter != null) { if (s.m.hidden) s.m.hidden = false; this.set(s.m, '--v', Math.round(Math.min(1, Math.max(0, meter)) * 100) + '%'); } if (state !== undefined) this.set(s.b, '.bad', state === 'bad'); }
  note(t) { if (!this.mute && this.noteEl && this.last.note !== t) { this.last.note = t; this.noteEl.textContent = t; } }
  trace(a, max) {
    const c = this.tc; if (this.mute || !c || !c.clientWidth) return; const r = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * r), h = Math.round(c.clientHeight * r); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d'); g.clearRect(0, 0, w, h); const y = v => h - 2 * r - v / max * (h - 6 * r), x = i => i / 169 * w;
    g.fillStyle = 'rgba(232,32,44,.30)'; for (let i = 0; i < a.length; i++) if (a[i] < .02) g.fillRect(x(i), 0, w / 169 + .6, h); g.strokeStyle = 'rgba(243,245,248,.22)'; g.lineWidth = r; g.beginPath(); g.moveTo(0, y(0)); g.lineTo(w, y(0)); g.stroke(); g.strokeStyle = '#1fdccb'; g.lineWidth = 2 * r; g.lineJoin = 'round'; g.beginPath(); a.forEach((v, i) => i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v))); g.stroke();
  }
  // ---- things pinned to the car
  pin(project, W, H, free, show, dt) {
    const d = this.demo; if (!d?.labs) return; const small = W < 760, used = []; let n = 0;
    for (const L of d.labs) { const want = show && (!L.l.when || L.l.when()) && (!small || n < 3); const q = project(L.l.at()); const ok = want && q.f && q.x > free.x + 6 && q.x < free.x + free.w - 6 && q.y > free.y + 30 && q.y < free.y + free.h - 10; if (ok) n++; L.a += ((ok ? 1 : 0) - L.a) * Math.min(1, dt * 7); L.e.style.opacity = L.a.toFixed(2); if (L.a < .01) { L.e.style.visibility = 'hidden'; continue; } L.e.style.visibility = 'visible';
      const sw = L.sw ||= L.s.offsetWidth, up = L.l.dir === 'up'; let len = small ? 26 : 38, sx = Math.max(free.x + 8 + sw / 2 - q.x, Math.min(free.x + free.w - 8 - sw / 2 - q.x, 0)); for (let t = 0; t < 5; t++) { const ty = q.y + (up ? -len - 24 : len); if (used.some(u => Math.abs(u[0] - (q.x + sx)) < (u[2] + sw) / 2 + 8 && Math.abs(u[1] - ty) < 25)) len += 25; else break; } used.push([q.x + sx, q.y + (up ? -len - 24 : len), sw]);
      L.len = L.len === undefined ? len : L.len + (len - L.len) * Math.min(1, dt * 8); L.e.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`; L.e.style.setProperty('--len', L.len.toFixed(0) + 'px'); L.e.style.setProperty('--sx', sx.toFixed(0) + 'px'); }
  }
}
