// Optional sound, off until asked for: engine, wind, brakes and a thud, all synthesised.
export class Sound {
  constructor() { this.on = false; this.ctx = null; }
  start() {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return false; const c = this.ctx = new A(), g = this.out = c.createGain(); g.gain.value = 0; const lim = c.createDynamicsCompressor(); g.connect(lim).connect(c.destination);
    const n = c.sampleRate * 2, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; const noise = () => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    this.eg = c.createGain(); this.eg.gain.value = 0; const lp = this.lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = .8; this.osc = [[1, 'sawtooth', .30], [.5, 'sawtooth', .34], [1.5, 'square', .07], [.25, 'triangle', .30]].map(([k, t, v]) => { const o = c.createOscillator(), a = c.createGain(); o.type = t; a.gain.value = v; o.connect(a).connect(lp); o.start(); return [o, k]; }); lp.connect(this.eg).connect(g);
    this.wg = c.createGain(); this.wg.gain.value = 0; this.wf = c.createBiquadFilter(); this.wf.type = 'bandpass'; this.wf.Q.value = .5; noise().connect(this.wf).connect(this.wg).connect(g);
    this.bg = c.createGain(); this.bg.gain.value = 0; const bf = c.createBiquadFilter(); bf.type = 'highpass'; bf.frequency.value = 2600; noise().connect(bf).connect(this.bg).connect(g); return true;
  }
  toggle() { this.on = !this.on; if (this.on && !this.ctx && !this.start()) this.on = false; if (this.ctx) { if (this.on) this.ctx.resume(); this.out.gain.setTargetAtTime(this.on ? .5 : 0, this.ctx.currentTime, .15); } return this.on; }
  tick(v, slow, brake) {
    if (!this.on || !this.ctx) return; const t = this.ctx.currentTime, gears = [70, 115, 150, 185, 220, 255, 290, 345], i = gears.findIndex(q => v < q), lo = i > 0 ? gears[i - 1] : 0, hi = gears[i < 0 ? 7 : i], k = Math.min(1, Math.max(0, (v - lo) / (hi - lo))), rpm = (v < 3 ? 0 : 8200 + 3400 * k), f = rpm / 60 * 3 * Math.max(.10, slow) ** .55;
    for (const [o, m] of this.osc) o.frequency.setTargetAtTime(Math.max(20, f * m), t, .06); this.lp.frequency.setTargetAtTime(350 + f * 2.2, t, .08); this.eg.gain.setTargetAtTime(v < 3 ? 0 : .085 * (brake ? .45 : 1), t, .12); this.wf.frequency.setTargetAtTime(260 + v * 3.2 * Math.max(.25, slow), t, .1); this.wg.gain.setTargetAtTime(.20 * (v / 320) ** 1.8, t, .12); this.bg.gain.setTargetAtTime(brake ? .05 : 0, t, .05);
  }
  thud() { if (!this.on || !this.ctx) return; const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(32, t + .5); g.gain.setValueAtTime(.9, t); g.gain.exponentialRampToValueAtTime(.001, t + .9); o.connect(g).connect(this.out); o.start(); o.stop(t + 1); }
}
