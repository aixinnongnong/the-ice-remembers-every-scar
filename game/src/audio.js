// audio.js — procedural sound engine for "The Ice Remembers Every Scar".
//
// Everything is synthesised with WebAudio: filtered noise for ice, brushes
// and crowd air; short pitched bursts for stone collisions; small
// pentatonic figures for scoring. No audio assets, imports or network, so
// the module also imports cleanly in Node, where it simply stays silent.
//
// The AudioContext is created lazily in unlock() (call it from the first
// user gesture, per autoplay policy). Every method no-ops safely before
// unlock(), while muted, or while the context is suspended. Continuous
// sounds build their node graph once and then only adjust parameters.

/** Build a mono white-noise buffer (looped sources / one-shot slices). */
export function makeNoiseBuffer(ctx, seconds = 2) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Clamp a strength/intensity argument into [0, 1], tolerating junk. */
const unit = (v) => (Number.isFinite(Number(v)) ? clamp(Number(v), 0, 1) : 0);

export class SoundEngine {
  constructor() {
    this.ctx = null; // AudioContext, created by unlock() only
    this.master = null; // master gain -> destination
    this.muted = false;
    this._noise = null; // shared noise buffer
    this._ambient = null; // room-tone nodes
    this._slide = null; // continuous sliding-stone graph
  }

  // ---- Lifecycle -------------------------------------------------------

  /** Create the context + master chain. Safe to call repeatedly. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
    } catch (err) {
      this.ctx = null;
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(this.ctx.destination);
    this._noise = makeNoiseBuffer(this.ctx, 2);
    this._startAmbient();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  /** Mute/unmute by ramping master gain (click-free); works pre-unlock. */
  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, now, 0.03);
    if (this.muted) this._fadeSlide(0.02);
  }

  /** Very quiet room tone: lowpassed noise, gain ~0.015, slow LFO breath. */
  _startAmbient() {
    try {
      const ctx = this.ctx;
      const source = ctx.createBufferSource();
      source.buffer = this._noise;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 380;
      const gain = ctx.createGain();
      gain.gain.value = 0.015;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.005;
      lfo.connect(lfoDepth);
      lfoDepth.connect(gain.gain);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      source.start();
      lfo.start();
      this._ambient = { source, filter, gain, lfo };
    } catch (err) {
      this._ambient = null; // ambience is a garnish, never fatal
    }
  }

  // ---- Internal helpers ------------------------------------------------

  /** True only when sounds can actually be heard right now. */
  _ready() {
    return Boolean(this.ctx && this.master && !this.muted
      && this.ctx.state === 'running');
  }

  /** Filtered noise burst with attack/decay envelope; random buffer slice
   *  so repeated bursts never sound like identical samples. */
  _noiseBurst({ type = 'bandpass', freqFrom = 1000, freqTo = null, q = 0.8,
    gain = 0.1, duration = 0.2, attack = 0.01, when = 0 } = {}) {
    const ctx = this.ctx;
    const start = ctx.currentTime + when;
    const source = ctx.createBufferSource();
    source.buffer = this._noise;
    source.loop = true;
    const offset = Math.random() * Math.max(0, this._noise.duration - duration);
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqFrom, start);
    if (freqTo !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqTo), start + duration);
    }
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(gain, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    source.start(start, offset);
    source.stop(start + duration + 0.05);
  }

  /** Pitched tone with exponential decay (optional pitch glide). */
  _tone({ type = 'sine', freqFrom = 440, freqTo = null, gain = 0.1,
    duration = 0.3, when = 0 } = {}) {
    const ctx = this.ctx;
    const start = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqFrom, start);
    if (freqTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), start + duration);
    }
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, start);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(env);
    env.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  // ---- Continuous stone slide ------------------------------------------

  /** Build the reusable slide graph: low rumble + high hiss layers. */
  _buildSlide() {
    const ctx = this.ctx;
    const layer = (filterType, freq, q, rate) => {
      const src = ctx.createBufferSource();
      src.buffer = this._noise;
      src.loop = true;
      src.playbackRate.value = rate;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start();
      return { src, filter, gain };
    };
    this._slide = {
      rumble: layer('lowpass', 300, 0.6, 1),
      hiss: layer('bandpass', 3200, 0.7, 1.31), // rate decorrelates layers
    };
  }

  _fadeSlide(seconds = 0.08) {
    if (!this.ctx || !this._slide) return;
    const now = this.ctx.currentTime;
    this._slide.rumble.gain.gain.setTargetAtTime(0, now, seconds);
    this._slide.hiss.gain.gain.setTargetAtTime(0, now, seconds);
  }

  /** Stone-on-ice rumble; call every frame. Speed in m/s (0..8);
   *  speed <= 0.02 fades out. Sweeping adds a hiss layer. */
  slide(speed, sweeping = false) {
    if (!this.ctx || !this.master) return;
    const v = clamp(Number(speed) || 0, 0, 8);
    if (!this._ready() || v <= 0.02) {
      this._fadeSlide();
      return;
    }
    if (!this._slide) this._buildSlide();
    const now = this.ctx.currentTime;
    const t = v / 8; // normalised speed
    // Rumble grows superlinearly: slow stones hushed, deliveries roar.
    this._slide.rumble.gain.gain.setTargetAtTime(0.02 + 0.30 * t * Math.sqrt(t), now, 0.05);
    this._slide.rumble.filter.frequency.setTargetAtTime(160 + 900 * t, now, 0.05);
    const hiss = 0.012 * t + (sweeping ? 0.055 + 0.05 * t : 0);
    this._slide.hiss.gain.gain.setTargetAtTime(hiss, now, 0.04);
    this._slide.hiss.filter.frequency.setTargetAtTime(
      sweeping ? 4200 : 2600 + 1400 * t, now, 0.05);
  }

  // ---- One-shot ice / stone sounds -------------------------------------

  /** Brush-on-ice swish (game should throttle calls). Intensity 0..1. */
  sweepSwish(intensity = 0.5) {
    if (!this._ready()) return;
    const k = unit(intensity);
    if (k <= 0.01) return;
    this._noiseBurst({ freqFrom: 1100 + 700 * k, freqTo: 2600 + 900 * k,
      q: 1.1, gain: 0.05 + 0.16 * k, duration: 0.16 + 0.08 * k, attack: 0.03 });
  }

  /** Stone-stone collision: resonant knock (~1800-2600 Hz pitch drop,
   *  upper partial, noise click). Strength 0..1. */
  clack(strength = 0.5) {
    if (!this._ready()) return;
    const k = unit(strength);
    if (k <= 0.01) return;
    const base = 1900 + 650 * k + Math.random() * 120;
    this._tone({ type: 'triangle', freqFrom: base, freqTo: base * 0.72,
      gain: 0.08 + 0.42 * k, duration: 0.10 + 0.14 * k });
    this._tone({ freqFrom: base * 1.83, freqTo: base * 1.45,
      gain: 0.03 + 0.13 * k, duration: 0.06 + 0.08 * k });
    this._noiseBurst({ type: 'highpass', freqFrom: 3200, q: 0.7,
      gain: 0.05 + 0.20 * k, duration: 0.035, attack: 0.002 });
  }

  /** Dull thud: boards, or a stone stopping dead in a deep scar. */
  thud(strength = 0.5) {
    if (!this._ready()) return;
    const k = unit(strength);
    if (k <= 0.01) return;
    this._tone({ freqFrom: 130 + 40 * k, freqTo: 52,
      gain: 0.10 + 0.34 * k, duration: 0.22 + 0.16 * k });
    this._noiseBurst({ type: 'lowpass', freqFrom: 420, freqTo: 140, q: 0.5,
      gain: 0.05 + 0.16 * k, duration: 0.16, attack: 0.004 });
  }

  /** Gritty low scrape as a stone digs its groove. Depth 0..1. */
  carve(depth = 0.5) {
    if (!this._ready()) return;
    const k = unit(depth);
    if (k <= 0.01) return;
    this._noiseBurst({ type: 'lowpass', freqFrom: 900 - 450 * k,
      freqTo: 320 - 140 * k, q: 1.4, gain: 0.04 + 0.20 * k,
      duration: 0.20 + 0.25 * k, attack: 0.02 });
    if (k > 0.45) { // faint resonant groan under the deepest cuts
      this._tone({ type: 'triangle', freqFrom: 96, freqTo: 64,
        gain: 0.05 * k, duration: 0.30 });
    }
  }

  /** Soft whoosh as the stone leaves the hand at delivery. */
  release() {
    if (!this._ready()) return;
    this._noiseBurst({ freqFrom: 420, freqTo: 1350, q: 1.6, gain: 0.13,
      duration: 0.38, attack: 0.09 });
  }

  /** Soft crowd "ooh" swell for a great shot. */
  crowdOoh() {
    if (!this._ready()) return;
    this._noiseBurst({ freqFrom: 520, freqTo: 880, q: 1.8, gain: 0.10,
      duration: 1.25, attack: 0.35 });
    for (const freq of [196, 247, 294]) { // detuned vowel-ish undertones
      this._tone({ freqFrom: freq, freqTo: freq * 1.06, gain: 0.018,
        duration: 1.1, when: 0.08 });
    }
  }

  // ---- UI and scoring ----------------------------------------------------

  uiClick() {
    if (!this._ready()) return;
    this._tone({ type: 'triangle', freqFrom: 880, freqTo: 660,
      gain: 0.07, duration: 0.07 });
  }

  /** Barely-there hover tick; very quiet on purpose. */
  uiHover() {
    if (!this._ready()) return;
    this._tone({ freqFrom: 1320, gain: 0.015, duration: 0.045 });
  }

  /** Pentatonic arpeggio; more points (1..8) = more climbing notes. */
  scoreChime(points = 1) {
    if (!this._ready()) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
    const count = clamp(Math.round(Number(points) || 1), 1, scale.length);
    for (let i = 0; i < count; i += 1) {
      this._tone({ freqFrom: scale[i], gain: 0.11, duration: 0.55, when: i * 0.11 });
      this._tone({ freqFrom: scale[i] * 2, gain: 0.025, duration: 0.35, when: i * 0.11 });
    }
  }

  /** Flat, empty tone for a blank end — nobody scores. */
  blankTone() {
    if (!this._ready()) return;
    this._tone({ freqFrom: 392, gain: 0.09, duration: 0.28 });
    this._tone({ freqFrom: 329.63, gain: 0.09, duration: 0.42, when: 0.20 });
  }

  /** Short major-key fanfare (+ crowd) for winning the match. */
  winFanfare() {
    if (!this._ready()) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this._tone({ type: 'triangle', freqFrom: freq, gain: 0.13,
        duration: i === notes.length - 1 ? 0.9 : 0.4, when: i * 0.14 });
    });
    for (const freq of notes.slice(0, 3)) { // final chord bloom
      this._tone({ freqFrom: freq, gain: 0.05, duration: 0.95, when: 0.42 });
    }
    this.crowdOoh();
  }

  /** Gentle descending minor figure for losing — sad, not harsh. */
  loseTone() {
    if (!this._ready()) return;
    const notes = [440, 392, 349.23, 293.66];
    notes.forEach((freq, i) => {
      this._tone({ type: 'triangle', freqFrom: freq, gain: 0.10,
        duration: i === notes.length - 1 ? 0.85 : 0.38, when: i * 0.22 });
    });
  }
}
