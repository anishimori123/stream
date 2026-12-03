/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - shared DSP helpers (small building blocks every effect can use)
 */
(function (ML) {
  'use strict';

  // Chrome's DynamicsCompressorNode looks ahead by a fixed 6 ms.
  // Paths that skip a compressor wait the same 6 ms, so everything stays lined up (no comb filtering).
  const COMPRESSOR_LOOKAHEAD = 0.006;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const dbToGain = (db) => Math.pow(10, db / 20);
  const gainToDb = (g) => (g > 0 ? 20 * Math.log10(g) : -Infinity);

  // Deterministic random numbers, so generated sounds are the same every time.
  function makeRandom(seed) {
    let s = seed >>> 0;
    return function () {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return (s / 4294967296) * 2 - 1;
    };
  }

  // Chrome adds hidden "make-up gain" to every compressor: (1 / gain at 0 dBFS) ^ 0.6.
  // This works it out (hard-knee estimate) so we can take it back out.
  function autoMakeupDb(threshold, ratio) {
    const t = Math.min(0, threshold);
    return 0.6 * (-t) * (1 - 1 / Math.max(1, ratio));
  }

  const gain = (ctx, v) => { const n = ctx.createGain(); n.gain.value = v; return n; };

  function biquad(ctx, type, freq, q, gainDb) {
    const n = ctx.createBiquadFilter();
    n.type = type; n.frequency.value = freq;
    if (q !== undefined && q !== null) n.Q.value = q;
    if (gainDb) n.gain.value = gainDb;
    return n;
  }

  // Linkwitz-Riley (4th order) crossover filter: two Butterworth filters in a row.
  // A low-pass and high-pass at the same frequency add back up flat.
  function lr4(ctx, type, freq, from) {
    const a = biquad(ctx, type, freq, 0.7071), b = biquad(ctx, type, freq, 0.7071);
    from.connect(a).connect(b);
    return b;
  }

  // A WaveShaper from any curve function y = fn(x) for x in [-1, 1].
  function shaper(ctx, fn, points) {
    const n = points || 2048, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = fn(x); }
    const w = ctx.createWaveShaper(); w.curve = c; return w;
  }

  // Change an AudioParam smoothly (or instantly when building).
  function setParam(ctx, param, value, instant, timeConstant) {
    if (instant) param.value = value;
    else param.setTargetAtTime(value, ctx.currentTime, timeConstant || 0.03);
  }

  // A short straight-line fade that lands EXACTLY on the value (used for true bypass switches).
  function fadeExact(ctx, param, value, instant, seconds) {
    if (instant) { param.value = value; return; }
    if (param.value === value) return;
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + (seconds || 0.04));
  }

  ML.core.dsp = {
    COMPRESSOR_LOOKAHEAD, clamp, dbToGain, gainToDb, makeRandom, autoMakeupDb,
    gain, biquad, lr4, shaper, setParam, fadeExact
  };
  // Kept at the top level for older code and the popup.
  ML.COMPRESSOR_LOOKAHEAD = COMPRESSOR_LOOKAHEAD;
  ML.autoMakeupDb = autoMakeupDb;
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
