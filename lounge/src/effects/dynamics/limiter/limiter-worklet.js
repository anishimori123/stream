/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - Pro Limiter (runs on the audio thread as an AudioWorklet)
 *
 * A true-peak, look-ahead brickwall limiter, written from scratch in the style of mastering limiters:
 *
 *   1. True-peak detection: the input is up-sampled 8x (256-tap polyphase filter, flat to about 18 kHz; the ITU-R BS.1770
 *      meter uses 4x, which can under-read bright peaks by up to 0.7 dB), so peaks BETWEEN samples are found too. Those are
 *      the ones that turn into distortion in MP3/AAC files, cheap converters and car stereos.
 *   2. Look-ahead (1.5 ms): the audio is delayed, so the gain is already down when the peak arrives.
 *      No overshoot, no clipping.
 *   3. Smooth attack: the gain moves down along a short ramp (moving average), not in a jump,
 *      so the limiting does not click or crackle.
 *   4. Hold, then program-dependent release: the gain stays still for 20 ms (so it does not wobble
 *      inside slow bass waves, which sounds like distortion), then a short release for single peaks, longer release when the music
 *      is pushed hard all the time (less pumping and less bass distortion).
 *   5. Stereo-linked: both channels get the same gain, so the stereo image does not wobble.
 *
 * Below the ceiling it does nothing at all: the gain is exactly 1.0 (bit-transparent, only delayed).
 *
 * This file runs in the AudioWorklet scope, so it cannot see the rest of the extension.
 * Messages from the main thread: { ceilingDb }. Messages to the main thread: { grDb } about 20 times a second.
 */
/* global sampleRate, registerProcessor, AudioWorkletProcessor */

const OS = 8;            // oversampling factor for peak detection (8x: catches even very bright peaks)
const TAPS_PER_PHASE = 32;
const FIR_DELAY = 16;    // the detector's own delay, in samples (half its length)
const LOOKAHEAD_S = 0.003;
const HOLD_S = 0.02;      // keep the gain still this long before releasing (longer than half a 25 Hz wave)
const RELEASE_FAST_S = 0.06;
const RELEASE_SLOW_S = 0.5;
const SAFETY_DB = 0.3;   // aim a little under the ceiling: very heavy, fast limiting can still add tiny peaks between samples

// Windowed-sinc interpolation filter, split into 4 phases.
// Phase p estimates the signal at (n - FIR_DELAY + p/4).
function makePhases() {
  const n = OS * TAPS_PER_PHASE, c = n / 2;
  const phases = [];
  for (let p = 0; p < OS; p++) {
    const h = new Float32Array(TAPS_PER_PHASE);
    let sum = 0;
    for (let j = 0; j < TAPS_PER_PHASE; j++) {
      const i = p + OS * j;
      const x = (i - c) / OS;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      // Hann window over a long (256-tap) filter: flat up to about 18 kHz, so bright peaks are not under-read
      const w = (k) => 0.5 - 0.5 * Math.cos(2 * Math.PI * k / n);
      h[j] = sinc * w(i);
      sum += h[j];
    }
    for (let j = 0; j < TAPS_PER_PHASE; j++) h[j] /= sum; // each phase passes DC at exactly 1
    phases.push(h);
  }
  return phases;
}

class ProLimiter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phases = makePhases();
    this.win = Math.max(2, Math.round(LOOKAHEAD_S * sampleRate)); // look-ahead window, in samples
    this.latency = this.win - 1 + FIR_DELAY;                       // total delay of the audio
    this.setCeiling(-1);

    // Detector history (last TAPS_PER_PHASE input samples per channel)
    this.hist = [new Float32Array(TAPS_PER_PHASE), new Float32Array(TAPS_PER_PHASE)];
    this.hpos = 0;
    // Audio delay line
    this.dlen = this.latency; // reading before writing gives exactly `latency` samples of delay
    this.delay = [new Float32Array(this.dlen), new Float32Array(this.dlen)];
    this.dpos = 0;
    // Sliding minimum over the look-ahead window (monotonic queue in a ring buffer)
    this.qv = new Float32Array(this.win + 1); this.qt = new Int32Array(this.win + 1);
    this.qh = 0; this.qn = 0; this.t = 0;
    // Moving average over the window (smooth attack)
    this.avg = new Float32Array(this.win).fill(1); this.apos = 0; this.asum = this.win;
    this.env = 1;        // gain after release
    this.hold = 0; this.holdLen = Math.round(HOLD_S * sampleRate);
    this.load = 0;       // slow average of gain reduction (dB), picks the release time
    this.relFast = Math.exp(-1 / (RELEASE_FAST_S * sampleRate));
    this.relSlow = Math.exp(-1 / (RELEASE_SLOW_S * sampleRate));
    this.loadCoef = 1 - Math.exp(-1 / (0.5 * sampleRate));
    this.minGain = 1; this.blocks = 0;

    this.port.onmessage = (e) => { if (e.data && typeof e.data.ceilingDb === 'number') this.setCeiling(e.data.ceilingDb); };
    this.port.postMessage({ latency: this.latency });
  }

  setCeiling(db) {
    this.ceiling = Math.pow(10, (Math.min(0, db) - SAFETY_DB) / 20);
    this.clamp = Math.pow(10, Math.min(0, db) / 20);
  }

  // Sliding minimum: push a value, drop values that left the window, return the window's minimum.
  pushMin(v) {
    const cap = this.qv.length;
    while (this.qn > 0) {
      const last = (this.qh + this.qn - 1) % cap;
      if (this.qv[last] >= v) this.qn--; else break;
    }
    const at = (this.qh + this.qn) % cap;
    this.qv[at] = v; this.qt[at] = this.t; this.qn++;
    while (this.qt[this.qh] <= this.t - this.win) { this.qh = (this.qh + 1) % cap; this.qn--; }
    this.t++;
    return this.qv[this.qh];
  }

  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    const n = output[0].length;
    const inL = input[0] || null, inR = input[1] || input[0] || null;
    const outL = output[0], outR = output[1] || output[0];
    const { phases, hist, delay } = this;
    const T = TAPS_PER_PHASE;

    for (let i = 0; i < n; i++) {
      const xl = inL ? inL[i] : 0, xr = inR ? inR[i] : 0;

      // 1) true-peak detection on the 4x up-sampled signal
      hist[0][this.hpos] = xl; hist[1][this.hpos] = xr;
      let peak = 0;
      for (let ch = 0; ch < 2; ch++) {
        const h = hist[ch];
        for (let p = 0; p < OS; p++) {
          const c = phases[p];
          let y = 0, k = this.hpos;
          for (let j = 0; j < T; j++) { y += c[j] * h[k]; k = k === 0 ? T - 1 : k - 1; }
          const a = y < 0 ? -y : y;
          if (a > peak) peak = a;
        }
      }
      this.hpos = (this.hpos + 1) % T;

      // 2) gain needed for this moment, then the lowest gain in the look-ahead window
      const need = peak > this.ceiling ? this.ceiling / peak : 1;
      const held = this.pushMin(need);

      // 3) release: down instantly (the look-ahead already prepared it), up slowly
      if (held < this.env) { this.env = held; this.hold = this.holdLen; }
      else if (this.hold > 0) this.hold--;
      else if (this.env < 1) {
        const slow = Math.min(1, this.load / 6); // pushed hard for a while: slower, calmer release
        const coef = this.relFast + (this.relSlow - this.relFast) * slow;
        this.env = held + (this.env - held) * coef;
      }
      if (this.env < 1 || this.load > 1e-9) this.load += (-20 * Math.log10(this.env) - this.load) * this.loadCoef;

      // 4) smooth attack: average the gain over the window
      this.asum += this.env - this.avg[this.apos];
      this.avg[this.apos] = this.env;
      this.apos = (this.apos + 1) % this.win;
      let g = this.asum / this.win;
      if (g > 1 - 1e-7) g = 1; // exactly transparent when nothing is being limited

      // 5) apply the gain to the delayed audio
      const dl = delay[0][this.dpos], dr = delay[1][this.dpos];
      delay[0][this.dpos] = xl; delay[1][this.dpos] = xr;
      this.dpos = (this.dpos + 1) % this.dlen;
      let yl = dl * g, yr = dr * g;
      // Last-resort sample clamp at the ceiling (should never be needed)
      const lim = this.clamp;
      if (yl > lim) yl = lim; else if (yl < -lim) yl = -lim;
      if (yr > lim) yr = lim; else if (yr < -lim) yr = -lim;
      outL[i] = yl;
      if (outR !== outL) outR[i] = yr;
      if (g < this.minGain) this.minGain = g;
    }

    // Report gain reduction about 20 times a second
    if (++this.blocks * n >= sampleRate / 20) {
      this.port.postMessage({ grDb: this.minGain < 1 ? 20 * Math.log10(this.minGain) : 0 });
      this.minGain = 1; this.blocks = 0;
    }
    return true;
  }
}

registerProcessor('ml-pro-limiter', ProLimiter);
