// Optional sound, off until asked for: engine, wind, brakes and a thud, all synthesized.
export class Sound {
  constructor() {
    this.on = false;
    this.ctx = null;
  }

  // Browsers allow sound only after a click, so everything is made on the first one: engine, wind and
  // brakes all run from then on and are only turned up and down.
  start() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return false;
    const ctx = (this.ctx = new Context());
    const out = (this.out = ctx.createGain());
    out.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    out.connect(limiter).connect(ctx.destination);
    const length = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const samples = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      samples[i] = Math.random() * 2 - 1;
    }
    this.noise = buf;
    const noise = () => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start();
      return s;
    };
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const lp = (this.engineFilter = ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    lp.Q.value = 0.8;
    // the engine: four tones at fixed ratios, softened by a filter that opens as the note rises
    this.engineVoices = [
      [1, 'sawtooth', 0.3],
      [0.5, 'sawtooth', 0.34],
      [1.5, 'square', 0.07],
      [0.25, 'triangle', 0.3],
    ].map(([k, t, v]) => {
      const o = ctx.createOscillator();
      const a = ctx.createGain();
      o.type = t;
      a.gain.value = v;
      o.connect(a).connect(lp);
      o.start();
      return [o, k];
    });
    lp.connect(this.engineGain).connect(out);
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.5;
    noise().connect(this.windFilter).connect(this.windGain).connect(out);
    this.brakeGain = ctx.createGain();
    this.brakeGain.gain.value = 0;
    const bf = ctx.createBiquadFilter();
    bf.type = 'highpass';
    bf.frequency.value = 2600;
    noise().connect(bf).connect(this.brakeGain).connect(out);
    return true;
  }

  // Returns whether sound is now on.
  toggle() {
    this.on = !this.on;
    if (this.on && !this.ctx && !this.start()) this.on = false;
    if (this.ctx) {
      if (this.on) this.ctx.resume();
      this.out.gain.setTargetAtTime(this.on ? 0.5 : 0, this.ctx.currentTime, 0.15);
    }
    return this.on;
  }

  // The demos: the note follows speed and gear, and drops in slow motion.
  tick(kmh, timeScale, braking) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime;
    const gears = [70, 115, 150, 185, 220, 255, 290, 345];
    const i = gears.findIndex(q => kmh < q);
    const lo = i > 0 ? gears[i - 1] : 0;
    const hi = gears[i < 0 ? 7 : i];
    const k = Math.min(1, Math.max(0, (kmh - lo) / (hi - lo)));
    const rpm = kmh < 3 ? 0 : 8200 + 3400 * k;
    const f = (rpm / 60) * 3 * Math.max(0.1, timeScale) ** 0.55;
    for (const [o, m] of this.engineVoices) {
      o.frequency.setTargetAtTime(Math.max(20, f * m), t, 0.06);
    }
    this.engineFilter.frequency.setTargetAtTime(350 + f * 2.2, t, 0.08);
    this.engineGain.gain.setTargetAtTime(kmh < 3 ? 0 : 0.085 * (braking ? 0.45 : 1), t, 0.12);
    this.windFilter.frequency.setTargetAtTime(260 + kmh * 3.2 * Math.max(0.25, timeScale), t, 0.1);
    this.windGain.gain.setTargetAtTime(0.2 * (kmh / 320) ** 1.8, t, 0.12);
    this.brakeGain.gain.setTargetAtTime(braking ? 0.05 : 0, t, 0.05);
  }

  // the pit stop: engine note on demand, air guns, jacks and the getaway
  engine(rpm, v) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime;
    const f = (rpm / 60) * 3;
    for (const [o, m] of this.engineVoices) {
      o.frequency.setTargetAtTime(Math.max(20, f * m), t, 0.04);
    }
    this.engineFilter.frequency.setTargetAtTime(300 + f * 1.9, t, 0.05);
    this.engineGain.gain.setTargetAtTime(
      rpm ? 0.02 + 0.06 * Math.min(1, Math.max(0, (rpm - 4600) / 6000)) : 0,
      t,
      0.07,
    );
    this.windFilter.frequency.setTargetAtTime(300 + v * 16, t, 0.08);
    this.windGain.gain.setTargetAtTime(0.09 * Math.min(1, v / 26) ** 1.4, t, 0.08);
    this.brakeGain.gain.setTargetAtTime(0, t, 0.05);
  }

  // A puff of filtered noise that slides from f0 to f1.
  burst(type, f0, f1, q, vol, dur, pan = 0, delay = 0) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    const b = c.createBiquadFilter();
    const g = c.createGain();
    const p = c.createStereoPanner ? c.createStereoPanner() : c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    b.type = type;
    b.Q.value = q;
    b.frequency.setValueAtTime(f0, t);
    b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.03, dur * 0.2));
    g.gain.setValueAtTime(vol, t + dur * 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (p.pan) p.pan.value = pan;
    s.connect(b).connect(g).connect(p).connect(this.out);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
    return p;
  }

  // A wheel gun: hiss of air, a rising whine and the rattle of the hammer. tight: doing the nut up, not undoing it.
  gun(pan, dur, tight) {
    if (!this.on || !this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const k = 0.94 + Math.random() * 0.12;
    const out = this.burst('bandpass', 2100 * k, 3300 * k, 1.1, 0.15, dur, pan);
    const o = c.createOscillator();
    const g = c.createGain();
    const h = c.createOscillator();
    const a = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime((tight ? 520 : 760) * k, t);
    o.frequency.exponentialRampToValueAtTime((tight ? 1050 : 1500) * k, t + dur * 0.55);
    if (tight) o.frequency.exponentialRampToValueAtTime(420 * k, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.042, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    h.type = 'square';
    h.frequency.value = 46 * k;
    a.gain.value = 0.016;
    h.connect(a).connect(g.gain);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
    h.start(t);
    h.stop(t + dur + 0.05);
  }

  // Metal on metal: four short, falling tones.
  clank(vol = 0.3) {
    if (!this.on || !this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    for (const [f, v, d] of [
      [96, 1, 0.16],
      [430, 0.55, 0.11],
      [1180, 0.26, 0.08],
      [2350, 0.1, 0.05],
    ]) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.6, t + d);
      g.gain.setValueAtTime(vol * v, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(this.out);
      o.start(t);
      o.stop(t + d + 0.02);
    }
  }

  // Tires biting, then the rush of air as the car leaves.
  launch() {
    if (!this.on || !this.ctx) return;
    this.burst('bandpass', 700, 1500, 3.5, 0.1, 0.55);
    this.burst('lowpass', 500, 2600, 0.6, 0.16, 1.5, -0.35, 0.12);
  }

  // The loose wheel hitting the halo.
  thud() {
    if (!this.on || !this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.5);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g).connect(this.out);
    o.start();
    o.stop(t + 1);
  }
}
