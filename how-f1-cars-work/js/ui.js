// Words, controls and points on the car. Plain DOM over the canvas.
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x != null) e.textContent = x;
  return e;
};
const $ = id => document.getElementById(id);

// Numbers in the visitor's units, US or metric. Each function returns [number, unit].
export const makeFormatter = () => {
  let us = /^en-(US|LR)$/i.test(navigator.language || '');
  try {
    const k = localStorage.getItem('units');
    if (k) us = k === 'us';
  } catch {
    /* storage may be unavailable */
  }
  const number = (v, d = 0) =>
    (Object.is(v, -0) ? 0 : v).toLocaleString('en-US', {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    });
  return {
    get us() {
      return us;
    },
    flip() {
      us = !us;
      try {
        localStorage.setItem('units', us ? 'us' : 'metric');
      } catch {
        /* keep going */
      }
      return us;
    },
    speed: (k, d = 0) => (us ? [number(k * 0.621371, d), 'mph'] : [number(k, d), 'km/h']),
    mass: kg =>
      us
        ? [number(kg > 60 ? Math.round((kg * 2.20462) / 10) * 10 : kg * 2.20462), 'lb']
        : [number(kg > 60 ? Math.round(kg / 5) * 5 : kg), 'kg'],
    temp: c => (us ? [number(Math.round((c * 1.8 + 32) / 5) * 5), '°F'] : [number(c), '°C']),
    small: (v, d = 0, base = 'mm') =>
      us
        ? [number(v / (base === 'cm' ? 2.54 : 25.4), base === 'cm' ? 0 : 1), 'in']
        : [number(v, d), base],
  };
};

//   panel, spots, labels     the containers in index.html that this file fills
//   on                       what main.js wants to hear about: go(i), change(id, value), touch()
//   setters                  one function per control, to move it from code
//   mute                     true while a demo that is fading out still runs
export class UI {
  constructor(fmt) {
    this.fmt = fmt;
    this.cache = new Map();
    this.demo = null;
    this.panel = $('panel');
    this.spots = $('spots');
    this.labels = $('labels');
    this.on = {};
  }

  // A tab and a point on the car for every demo.
  build(demos) {
    this.demos = demos;
    const nav = $('parts');
    demos.forEach((d, i) => {
      const b = el('button', '', d.name);
      b.type = 'button';
      b.dataset.i = i;
      b.onclick = () => this.on.go(i);
      nav.append(b);
      d.tab = b;
      const s = el('button', 'spot');
      s.type = 'button';
      s.setAttribute('aria-label', `${d.title}: see it work`);
      s.append(el('i'), el('span', '', d.name));
      s.onclick = () => this.on.go(i);
      this.spots.append(s);
      d.spotEl = s;
      const lit = v => () => {
        s.classList.toggle('lit', v);
        this.on.touch?.();
      };
      b.onpointerenter = b.onfocus = lit(true);
      b.onpointerleave = b.onblur = lit(false);
    });
  }

  // Writes to the page only when something has changed, as this runs in every frame.
  set(node, prop, value) {
    const cached = (node._k ||= {});
    if (cached[prop] === value) return;
    cached[prop] = value;
    if (prop === 'text') {
      node.textContent = value;
    } else if (prop.startsWith('--')) {
      node.style.setProperty(prop, value);
    } else if (prop[0] === '.') {
      node.classList.toggle(prop.slice(1), value);
    } else {
      node.setAttribute(prop, value);
    }
  }

  // ---- the panel of one demonstration
  open(d) {
    this.demo = d;
    const p = this.panel;
    const f = this.fmt;
    p.replaceChildren();
    this.stats = {};
    this.setters = {};
    this.last = {};
    const say = el('div', 'say');
    const h = el('h2', '', d.title);
    const hd = el('div', 'head');
    const i = this.demos.indexOf(d);
    const n = this.demos.length;
    h.tabIndex = -1;
    hd.append(h);
    for (const [q, t] of [
      [(i + n - 1) % n, 'Previous'],
      [(i + 1) % n, 'Next'],
    ]) {
      const b = el('button', 'step ' + t.toLowerCase());
      b.type = 'button';
      b.setAttribute('aria-label', `${t}: ${this.demos[q].title}`);
      b.onclick = () => this.on.go(q);
      hd.append(b);
    }
    say.append(hd, el('p', 'text', typeof d.text === 'function' ? d.text(f) : d.text));
    const act = el('div', 'act');
    const st = el('div', 'stats n' + d.stats.length);
    for (const s of d.stats) {
      const b = el('div', 'stat');
      const v = el('div', 'val');
      const n = el('b');
      const u = el('span');
      const sub = el('div', 'sub');
      const m = el('div', 'meter');
      v.append(n, u);
      b.append(el('div', 'lab', s.label), v);
      m.append(el('i'));
      b.append(m, sub);
      m.hidden = true;
      st.append(b);
      this.stats[s.id] = { b, n, u, sub, m, t: 0 };
    }
    const cs = el('div', 'controls');
    for (const c of d.controls) {
      cs.append(this.control_(c));
    }
    this.noteEl = el('p', 'note');
    this.noteEl.setAttribute('aria-live', 'polite');
    act.append(cs, st);
    if (d.trace) {
      const w = el('figure', 'trace');
      const c = (this.traceCanvas = el('canvas'));
      w.append(el('figcaption', '', d.trace), c);
      act.append(w);
    }
    act.append(this.noteEl, el('p', 'law', d.law), el('p', 'pace', d.pace));
    p.append(say, act);
    p.scrollTop = 0;
    this.labels.replaceChildren();
    d.labs = d.labels.map(l => {
      const e = el('div', 'tag ' + l.dir);
      const s = el('span', '', l.text);
      e.append(el('i'), s);
      this.labels.append(e);
      return { l, e, s, a: 0 };
    });
  }

  // Makes one slider, toggle or hold button.
  control_(c) {
    const f = this.on.change;
    const id = 'c-' + c.id;
    if (c.type === 'range') {
      const w = el('div', 'range');
      const top = el('div', 'top');
      const l = el('label', '', c.label);
      const o = el('output');
      const r = el('input');
      r.type = 'range';
      r.id = id;
      l.htmlFor = id;
      Object.assign(r, { min: c.min, max: c.max, step: c.step });
      r.value = c.value;
      top.append(l, o);
      const show = () => {
        o.textContent = c.show(+r.value);
        r.style.setProperty('--p', ((r.value - c.min) / (c.max - c.min)) * 100 + '%');
        r.setAttribute('aria-valuetext', o.textContent);
      };
      r.oninput = () => {
        show();
        f(c.id, +r.value);
      };
      const row = el('div', 'row');
      if (c.play) {
        const b = el('button', 'play');
        b.type = 'button';
        b.onclick = () => {
          const v = b.getAttribute('aria-pressed') !== 'true';
          this.control('play', v);
          f('play', v);
        };
        row.append(b);
        this.setters.play = v => {
          b.setAttribute('aria-pressed', v);
          b.textContent = v ? 'Pause' : 'Play';
        };
        this.setters.play(true);
      }
      row.append(r);
      w.append(top, row);
      if (c.lo) {
        const e = el('div', 'ends');
        e.append(el('span', '', c.lo), el('span', '', c.hi));
        w.append(e);
      }
      show();
      this.setters[c.id] = v => {
        r.value = v;
        show();
      };
      return w;
    }
    const b = el('button', c.type === 'hold' ? 'big hold' : c.quiet ? 'big quiet' : 'big');
    b.type = 'button';
    b.id = id;
    if (c.type === 'toggle') {
      let v = c.value;
      const show = () => {
        b.textContent = v ? c.on : c.off;
        b.classList.toggle('is-on', v);
        b.setAttribute('aria-pressed', v);
      };
      b.onclick = () => {
        v = !v;
        show();
        f(c.id, v);
      };
      this.setters[c.id] = x => {
        v = x;
        show();
      };
      show();
    } else {
      b.textContent = c.label;
      const set = v => {
        b.classList.toggle('down', v);
        f(c.id, v);
      };
      b.onpointerdown = e => {
        try {
          b.setPointerCapture(e.pointerId);
        } catch {
          /* fine without */
        }
        set(true);
      };
      b.onpointerup =
        b.onpointercancel =
        b.onlostpointercapture =
          () => b.classList.contains('down') && set(false);
      b.oncontextmenu = e => e.preventDefault();
      b.onkeydown = e => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          set(true);
        }
      };
      b.onkeyup = b.onblur = () => b.classList.contains('down') && set(false);
    }
    return b;
  }

  // Moves a control from code, without reporting it as a change.
  control(id, v) {
    if (!this.mute) this.setters?.[id]?.(v);
  }

  // One number in the panel: value, unit, remark, bar (0 to 1) and state. It changes about ten times a
  // second at most, so that it can be read.
  stat(id, v, u, sub, meter, state) {
    const s = this.stats?.[id];
    const now = this.clock || 0;
    if (!s || this.mute) return;
    if (now - s.t < 0.09 && s.v !== undefined && now > s.t) return;
    s.t = now;
    s.v = v;
    this.set(s.n, 'text', v);
    this.set(s.u, 'text', u);
    if (sub != null) this.set(s.sub, 'text', sub);
    if (meter != null) {
      if (s.m.hidden) s.m.hidden = false;
      this.set(s.m, '--v', Math.round(Math.min(1, Math.max(0, meter)) * 100) + '%');
    }
    if (state !== undefined) this.set(s.b, '.bad', state === 'bad');
  }

  note(t) {
    if (!this.mute && this.noteEl && this.last.note !== t) {
      this.last.note = t;
      this.noteEl.textContent = t;
    }
  }

  // The small graph of tire load. The background is red where the tire is off the ground.
  trace(values, max) {
    const canvas = this.traceCanvas;
    if (this.mute || !canvas || !canvas.clientWidth) return;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * ratio);
    const h = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const y = v => h - 2 * ratio - (v / max) * (h - 6 * ratio);
    const x = i => (i / 169) * w;
    ctx.fillStyle = 'rgba(232,32,44,.30)';
    for (let i = 0; i < values.length; i++) {
      if (values[i] < 0.02) ctx.fillRect(x(i), 0, w / 169 + 0.6, h);
    }
    ctx.strokeStyle = 'rgba(243,245,248,.22)';
    ctx.lineWidth = ratio;
    ctx.beginPath();
    ctx.moveTo(0, y(0));
    ctx.lineTo(w, y(0));
    ctx.stroke();
    ctx.strokeStyle = '#1fdccb';
    ctx.lineWidth = 2 * ratio;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    values.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
    ctx.stroke();
  }

  // ---- things pinned to the car
  // Labels follow their point on the car and move further out when they would cover each other. free: the
  // part of the screen that is not under a panel.
  pin(project, width, height, free, show, dt) {
    const d = this.demo;
    if (!d?.labs) return;
    const small = width < 760;
    const used = [];
    let shown = 0;
    for (const label of d.labs) {
      const want = show && (!label.l.when || label.l.when()) && (!small || shown < 3);
      const point = project(label.l.at());
      const ok =
        want &&
        point.f &&
        point.x > free.x + 6 &&
        point.x < free.x + free.w - 6 &&
        point.y > free.y + 30 &&
        point.y < free.y + free.h - 10;
      if (ok) shown++;
      label.a += ((ok ? 1 : 0) - label.a) * Math.min(1, dt * 7);
      label.e.style.opacity = label.a.toFixed(2);
      if (label.a < 0.01) {
        label.e.style.visibility = 'hidden';
        continue;
      }
      label.e.style.visibility = 'visible';
      const sw = (label.sw ||= label.s.offsetWidth);
      const up = label.l.dir === 'up';
      let len = small ? 26 : 38;
      let sx = Math.max(
        free.x + 8 + sw / 2 - point.x,
        Math.min(free.x + free.w - 8 - sw / 2 - point.x, 0),
      );
      for (let t = 0; t < 5; t++) {
        const ty = point.y + (up ? -len - 24 : len);
        if (
          used.some(
            u => Math.abs(u[0] - (point.x + sx)) < (u[2] + sw) / 2 + 8 && Math.abs(u[1] - ty) < 25,
          )
        ) {
          len += 25;
        } else {
          break;
        }
      }
      used.push([point.x + sx, point.y + (up ? -len - 24 : len), sw]);
      label.len =
        label.len === undefined ? len : label.len + (len - label.len) * Math.min(1, dt * 8);
      label.e.style.transform = `translate(${point.x.toFixed(1)}px,${point.y.toFixed(1)}px)`;
      label.e.style.setProperty('--len', label.len.toFixed(0) + 'px');
      label.e.style.setProperty('--sx', sx.toFixed(0) + 'px');
    }
  }
}
