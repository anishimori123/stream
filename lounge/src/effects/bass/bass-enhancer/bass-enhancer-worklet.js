/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - Bass Enhancer harmonic engine (runs on the audio thread as an AudioWorklet)
 *
 * The "missing fundamental" trick behind psychoacoustic bass plug-ins: when your ear hears 100, 150,
 * 200 and 250 Hz together, the brain fills in the 50 Hz note, even when the speaker can't play it.
 *
 * How this engine makes those overtones (our own design):
 *   1. Envelope: the loudest point of the bass over the last 25 ms (one wave of a 40 Hz note), smoothed.
 *   2. Normalise: divide the bass by its envelope, so the wave always swings between -1 and +1.
 *   3. Chebyshev polynomials turn that unit wave into exact overtones:
 *        T2 -> 2x the note, T3 -> 3x, T4 -> 4x, T5 -> 5x  (for a pure note, nothing else)
 *      mixed as a falling series (2x loudest), like the natural overtones of a bass instrument.
 *   4. Multiply back by the envelope, so the overtones follow the original bass exactly:
 *      a soft kick stays soft, a hard 808 hits hard. Unlike a distortion, the recipe does not change
 *      with the level, so there is no extra "fizz" on loud notes.
 *
 * Input: the bass band only (mono). Output: overtones only (the original note is not in it).
 * Messages from the main thread: { weights: [h2, h3, h4, h5] }.
 */
/* global sampleRate, registerProcessor, AudioWorkletProcessor */

const WINDOW_S = 0.025;   // one wave of a 40 Hz note
const SMOOTH_S = 0.008;   // envelope smoothing
const FLOOR = 1e-6;       // below this the bass is silent: no overtones

class BassHarmonics extends AudioWorkletProcessor {
  constructor() {
    super();
    this.w = [0.6, 0.45, 0.25, 0.12];
    this.win = Math.max(2, Math.round(WINDOW_S * sampleRate));
    // Sliding maximum of |x| (monotonic queue in a ring buffer)
    this.qv = new Float32Array(this.win + 1); this.qt = new Int32Array(this.win + 1);
    this.qh = 0; this.qn = 0; this.t = 0;
    this.env = 0;
    this.smooth = 1 - Math.exp(-1 / (SMOOTH_S * sampleRate));
    this.port.onmessage = (e) => { if (e.data && Array.isArray(e.data.weights)) this.w = e.data.weights.slice(0, 4).map(Number); };
  }

  pushMax(v) {
    const cap = this.qv.length;
    while (this.qn > 0) {
      const last = (this.qh + this.qn - 1) % cap;
      if (this.qv[last] <= v) this.qn--; else break;
    }
    const at = (this.qh + this.qn) % cap;
    this.qv[at] = v; this.qt[at] = this.t; this.qn++;
    while (this.qt[this.qh] <= this.t - this.win) { this.qh = (this.qh + 1) % cap; this.qn--; }
    this.t++;
    return this.qv[this.qh];
  }

  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    const n = out[0].length;
    const a = inp[0] || null, b = inp[1] || null;
    const [w2, w3, w4, w5] = this.w;
    for (let i = 0; i < n; i++) {
      // Bass is mono: use the middle of left and right.
      const x = a ? (b ? 0.5 * (a[i] + b[i]) : a[i]) : 0;
      const peak = this.pushMax(x < 0 ? -x : x);
      // Rise at once with the peak (never under-estimate), fall smoothly.
      this.env = peak > this.env ? peak : this.env + (peak - this.env) * this.smooth;
      let y = 0;
      if (this.env > FLOOR) {
        let u = x / this.env;
        if (u > 1) u = 1; else if (u < -1) u = -1;
        const u2 = u * u;
        const t2 = 2 * u2 - 1;
        const t3 = u * (4 * u2 - 3);
        const t4 = 8 * u2 * u2 - 8 * u2 + 1;
        const t5 = u * (16 * u2 * u2 - 20 * u2 + 5);
        y = this.env * (w2 * t2 + w3 * t3 + w4 * t4 + w5 * t5);
      }
      for (let ch = 0; ch < out.length; ch++) out[ch][i] = y;
    }
    return true;
  }
}

registerProcessor('ml-bass-harmonics', BassHarmonics);
