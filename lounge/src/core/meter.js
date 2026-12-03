/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - meters (loudness, peaks, spectrum)
 */
(function (ML) {
  'use strict';
  const { gainToDb } = ML.core.dsp;

  // Rough K-weighting (the filter used by loudness meters / LUFS).
  function kWeight(ctx, input) {
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf'; shelf.frequency.value = 1500; shelf.gain.value = 4;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 38; hp.Q.value = 0.5;
    input.connect(shelf); shelf.connect(hp);
    return hp;
  }

  // Two analysers (left + right), so loudness is measured like a real meter.
  function makeStereoTap(ctx, input, fftSize) {
    const split = ctx.createChannelSplitter(2);
    input.connect(split);
    const L = ctx.createAnalyser(); L.fftSize = fftSize;
    const R = ctx.createAnalyser(); R.fftSize = fftSize;
    split.connect(L, 0); split.connect(R, 1);
    return { L, R, bufL: new Float32Array(fftSize), bufR: new Float32Array(fftSize) };
  }

  function readTap(tap) {
    tap.L.getFloatTimeDomainData(tap.bufL);
    tap.R.getFloatTimeDomainData(tap.bufR);
    let sum = 0, peak = 0;
    const n = tap.bufL.length;
    for (let i = 0; i < n; i++) {
      const l = tap.bufL[i], r = tap.bufR[i];
      sum += l * l + r * r; // LUFS adds the channels' energy together
      const p = Math.max(Math.abs(l), Math.abs(r));
      if (p > peak) peak = p;
    }
    return { ms: sum / n, peak };
  }

  // Keeps about the last 3 seconds of measurements ("short-term" loudness).
  class LoudnessWindow {
    constructor(size) { this.size = size; this.ms = []; this.peaks = []; }
    push(ms, peak) {
      this.ms.push(ms); this.peaks.push(peak);
      if (this.ms.length > this.size) { this.ms.shift(); this.peaks.shift(); }
    }
    lufs() {
      if (!this.ms.length) return -Infinity;
      let s = 0; for (const v of this.ms) s += v;
      const m = s / this.ms.length;
      return m > 0 ? -0.691 + 10 * Math.log10(m) : -Infinity;
    }
    peakDb() {
      let p = 0; for (const v of this.peaks) if (v > p) p = v;
      return gainToDb(p);
    }
    reset() { this.ms = []; this.peaks = []; }
  }

  /** Average an FFT (dB per bin) into `bands` log-spaced bands from 30 Hz to 16 kHz. */
  function logBands(buf, binHz, bands) {
    const lo = Math.log(30), hi = Math.log(16000);
    const out = [];
    for (let b = 0; b < bands; b++) {
      const f1 = Math.exp(lo + (hi - lo) * (b / bands));
      const f2 = Math.exp(lo + (hi - lo) * ((b + 1) / bands));
      const i1 = Math.max(1, Math.floor(f1 / binHz));
      const i2 = Math.max(i1 + 1, Math.ceil(f2 / binHz));
      let e = 0, n = 0;
      for (let i = i1; i < i2 && i < buf.length; i++) { e += Math.pow(10, buf[i] / 10); n++; }
      const db = n && e > 0 ? 10 * Math.log10(e / n) : -140;
      out.push(Math.round(Math.max(-140, db)));
    }
    return out;
  }

  ML.core.meter = { kWeight, makeStereoTap, readTap, LoudnessWindow, logBands };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
