// =====================================================================
//  SONS SYNTHETISES (aucun fichier à télécharger, fonctionne hors ligne)
//  sifflet, frappes, poteau, ambiance du public, clameur des buts
// =====================================================================

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.crowdGain = null;
    this.excite = 0;
  }

  // doit être appelé après un geste de l'utilisateur
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(this.ctx.destination);
    this.startCrowd();
  }

  noiseBuffer(seconds, brown = false) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  // ambiance continue du public
  startCrowd() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(4, true);
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 500;
    band.Q.value = 0.6;
    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0.35;
    this.crowdBand = band;
    src.connect(band).connect(this.crowdGain).connect(this.master);
    src.start();
  }

  // excitation du public (0..1) : volume et brillance
  setExcitement(v) {
    if (!this.ctx) return;
    this.excite += (v - this.excite) * 0.05;
    const t = this.ctx.currentTime;
    this.crowdGain.gain.setTargetAtTime(0.3 + this.excite * 0.9, t, 0.3);
    this.crowdBand.frequency.setTargetAtTime(450 + this.excite * 900, t, 0.3);
  }

  whistle(kind = 'short') {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const blasts = kind === 'triple' ? [0, 0.45, 0.9] : [0];
    const len = kind === 'short' ? 0.22 : 0.7;
    for (const start of blasts) {
      const t = ctx.currentTime + start;
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 2900;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 32;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 180;
      lfo.connect(lfoGain).connect(o.frequency);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 2900;
      f.Q.value = 4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.25, t + 0.02);
      g.gain.setValueAtTime(0.25, t + len - 0.05);
      g.gain.linearRampToValueAtTime(0, t + len);
      o.connect(f).connect(g).connect(this.master);
      o.start(t); lfo.start(t);
      o.stop(t + len + 0.05); lfo.stop(t + len + 0.05);
    }
  }

  kick(power = 0.5) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25 + power * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.18);
    // claquement
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer(0.05);
    const nf = ctx.createBiquadFilter();
    nf.type = 'lowpass';
    nf.frequency.value = 1800;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.15 + power * 0.3, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    n.connect(nf).connect(ng).connect(this.master);
    n.start(t);
  }

  post() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const [f, v] of [[880, 0.25], [2320, 0.12], [3900, 0.06]]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 1);
    }
    this.ooh();
  }

  // "Ohhh" du public sur une occasion manquée
  ooh() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer(1.6, true);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 3;
    f.frequency.setValueAtTime(700, t);
    f.frequency.linearRampToValueAtTime(380, t + 1.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1.6, t + 0.25);
    g.gain.linearRampToValueAtTime(0, t + 1.5);
    n.connect(f).connect(g).connect(this.master);
    n.start(t);
  }

  // clameur sur un but
  roar() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer(5, true);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900;
    f.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(2.6, t + 0.4);
    g.gain.linearRampToValueAtTime(1.4, t + 3);
    g.gain.linearRampToValueAtTime(0, t + 5);
    n.connect(f).connect(g).connect(this.master);
    n.start(t);
  }

  setMuted(m) {
    if (this.master) this.master.gain.value = m ? 0 : 0.7;
  }
}
