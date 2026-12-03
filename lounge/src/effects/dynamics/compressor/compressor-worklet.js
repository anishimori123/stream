/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - Pro Compressor (runs on the audio thread as an AudioWorklet)
 *
 * A feed-forward, stereo-linked compressor in the style of studio bus compressors, written from scratch:
 *
 *   in ─┬─ 6 ms look-ahead delay ───────────────────────────────────────── × gain ── out
 *       └─ sidechain high-pass ─ detector (peak or RMS) ─ gain computer ─ smoothing ─┘
 *
 *   - Gain computer in decibels with a smooth (quadratic) knee: no hard "click" into compression.
 *   - Sidechain high-pass (e.g. 90 Hz): deep bass doesn't make the whole mix pump.
 *   - Detector: PEAK (fast, for punch and bands) or RMS (smooth, for bus "glue").
 *   - Two-stage ("decoupled") smoothing in dB: hold with the release time, then glide with the attack
 *     time. The gain stays steady inside each wave, so the ratio is accurate; optional auto release.
 *   - No hidden make-up gain: it only turns things down; make-up is a separate, honest gain.
 *   - 6 ms look-ahead, the same delay as Chrome's own compressor, so it is a drop-in replacement
 *     and every dry path that waits COMPRESSOR_LOOKAHEAD still lines up exactly.
 *
 * Parameters are AudioParams (k-rate): threshold (dB), ratio, attack (s), release (s), knee (dB),
 * scHpf (Hz, 0 = off), rms (0 = peak, 1 = RMS), autoRelease (0/1).
 * Messages to the main thread: { grDb } about 20 times a second.
 */
/* global sampleRate, registerProcessor, AudioWorkletProcessor */

const LOOKAHEAD_S = 0.006;
const RMS_S = 0.02;   // RMS window for the smooth "glue" detector

class ProCompressor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -24, minValue: -100, maxValue: 0, automationRate: 'k-rate' },
      { name: 'ratio', defaultValue: 4, minValue: 1, maxValue: 50, automationRate: 'k-rate' },
      { name: 'attack', defaultValue: 0.01, minValue: 0.0001, maxValue: 1, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 0.15, minValue: 0.005, maxValue: 5, automationRate: 'k-rate' },
      { name: 'knee', defaultValue: 6, minValue: 0, maxValue: 40, automationRate: 'k-rate' },
      { name: 'scHpf', defaultValue: 0, minValue: 0, maxValue: 500, automationRate: 'k-rate' },
      { name: 'rms', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'autoRelease', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }
    ];
  }

  constructor() {
    super();
    // Look-ahead delay with linear interpolation (matches a DelayNode of exactly 6 ms at any sample rate).
    const d = LOOKAHEAD_S * sampleRate;
    this.d0 = Math.floor(d + 1e-9); this.frac = Math.max(0, d - this.d0); if (this.frac < 1e-9) this.frac = 0;
    this.dlen = this.d0 + 2;
    this.buf = [new Float32Array(this.dlen), new Float32Array(this.dlen)];
    this.pos = 0;
    // Sidechain high-pass (2nd-order Butterworth), one state per channel
    this.hpFreq = -1; this.hp = [[0, 0, 0, 0], [0, 0, 0, 0]];
    this.rmsCoef = Math.exp(-1 / (RMS_S * sampleRate));
    this.ms = [0, 0];
    this.g = 0;          // current gain reduction in dB (0 or below)
    this.hold = 0;       // held reduction (dB, 0 or above), stage 1 of the detector
    this.slowGr = 0;     // slow average for auto release
    this.minG = 0; this.count = 0;
  }

  setHp(f) {
    this.hpFreq = f;
    if (f <= 0) return;
    const w = 2 * Math.PI * f / sampleRate, cs = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2);
    const a0 = 1 + al;
    this.b0 = (1 + cs) / 2 / a0; this.b1 = -(1 + cs) / a0; this.b2 = this.b0;
    this.a1 = -2 * cs / a0; this.a2 = (1 - al) / a0;
  }

  hpf(ch, x) {
    const s = this.hp[ch];
    const y = this.b0 * x + this.b1 * s[0] + this.b2 * s[1] - this.a1 * s[2] - this.a2 * s[3];
    s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y;
    return y;
  }

  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0];
    const n = out[0].length;
    const L = inp[0] || null, R = inp[1] || inp[0] || null;
    const oL = out[0], oR = out[1] || out[0];
    const T = p.threshold[0], ratio = p.ratio[0], W = p.knee[0];
    const aA = Math.exp(-1 / (Math.max(1e-4, p.attack[0]) * sampleRate));
    const relS = Math.max(0.005, p.release[0]);
    const rms = p.rms[0] >= 0.5, auto = p.autoRelease[0] >= 0.5;
    const hpf = p.scHpf[0];
    if (hpf !== this.hpFreq) this.setHp(hpf);
    const slope = 1 / ratio - 1;
    const slowCoef = 1 - Math.exp(-1 / (0.5 * sampleRate));
    const { buf, d0, frac, dlen } = this;

    for (let i = 0; i < n; i++) {
      const xl = L ? L[i] : 0, xr = R ? R[i] : 0;
      // --- detector ---
      let sl = xl, sr = xr;
      if (hpf > 0) { sl = this.hpf(0, xl); sr = this.hpf(1, xr); }
      let level;
      if (rms) {
        this.ms[0] = this.rmsCoef * this.ms[0] + (1 - this.rmsCoef) * sl * sl;
        this.ms[1] = this.rmsCoef * this.ms[1] + (1 - this.rmsCoef) * sr * sr;
        level = Math.sqrt(Math.max(this.ms[0], this.ms[1]) * 2); // x2: a sine reads at its peak level
      } else {
        const al = sl < 0 ? -sl : sl, ar = sr < 0 ? -sr : sr;
        level = al > ar ? al : ar;
      }
      // --- gain computer (dB, quadratic soft knee) ---
      const xdb = level > 1e-6 ? 20 * Math.log10(level) : -120;
      const over = xdb - T;
      let gr;
      if (2 * over < -W) gr = 0;
      else if (W > 0 && 2 * Math.abs(over) <= W) { const k = over + W / 2; gr = slope * k * k / (2 * W); }
      else gr = slope * over;
      // --- smoothing, in two stages ("decoupled" detector) ---
      // 1) hold: jump to any deeper reduction at once, let go with the release time;
      // 2) attack: glide toward that held value with the attack time.
      // This keeps the gain steady inside each wave, so the ratio you set is the ratio you get.
      const c = -gr;
      // Auto release: after long, heavy compression, come back more slowly (less pumping).
      const rs = auto ? relS * (1 + Math.min(3, -this.slowGr / 4)) : relS;
      const aR = Math.exp(-1 / (rs * sampleRate));
      const decay = aR * this.hold + (1 - aR) * c;
      this.hold = c > decay ? c : decay;
      this.g = -(aA * -this.g + (1 - aA) * this.hold);
      this.slowGr += (this.g - this.slowGr) * slowCoef;
      const gain = this.g > -1e-7 ? 1 : Math.pow(10, this.g / 20);
      // --- delayed audio × gain ---
      const r0 = (this.pos - d0 + dlen) % dlen, r1 = (this.pos - d0 - 1 + dlen) % dlen;
      buf[0][this.pos] = xl; buf[1][this.pos] = xr;
      const dl = buf[0][r0] * (1 - frac) + buf[0][r1] * frac;
      const dr = buf[1][r0] * (1 - frac) + buf[1][r1] * frac;
      this.pos = (this.pos + 1) % dlen;
      oL[i] = dl * gain;
      if (oR !== oL) oR[i] = dr * gain;
      if (this.g < this.minG) this.minG = this.g;
    }
    if (++this.count * n >= sampleRate / 20) {
      this.port.postMessage({ grDb: this.minG });
      this.minG = this.g; this.count = 0;
    }
    return true;
  }
}

registerProcessor('ml-pro-compressor', ProCompressor);
