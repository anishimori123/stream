/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Exciter (presence and sparkle)
 * Category: Saturation
 *
 *   in ─ high-pass 3 kHz ─ drive ─ warm saturation (4x oversampled) ─ high-pass 3 kHz ─ level ─ out
 *
 * Adds a little new high harmonic content. Meant to be mixed in parallel, quietly.
 *
 * v0.12.0:
 *   - 4x oversampling: the saturation runs at 4 times the sample rate, so its new overtones above
 *     the top of hearing don't "fold back" as harsh, out-of-tune whistles (aliasing).
 *   - A slightly uneven ("tube style") curve: besides the odd overtones (3x, 5x) it makes a soft 2x,
 *     which sounds sweeter and less buzzy.
 */
(function (ML) {
  'use strict';
  const { gain, lr4, shaper, dbToGain } = ML.core.dsp;

  const BIAS = 0.3;  // how uneven the curve is (0 = only odd overtones)
  const TB = Math.tanh(BIAS), NORM = 1 / (1 - TB * TB); // same gain for quiet sounds as before

  /** @param opts {freq (3000), drive (2), levelDb (-18)} */
  function create(ctx, opts) {
    opts = opts || {};
    const freq = opts.freq || 3000;
    const input = gain(ctx, 1);
    const drive = gain(ctx, opts.drive || 2);
    lr4(ctx, 'highpass', freq, input).connect(drive);
    const sat = shaper(ctx, (x) => NORM * (Math.tanh(3 * x + BIAS) - TB), 4096);
    sat.oversample = '4x';
    drive.connect(sat);
    const level = gain(ctx, dbToGain(opts.levelDb !== undefined ? opts.levelDb : -18));
    lr4(ctx, 'highpass', freq, sat).connect(level);
    return { input, output: level };
  }

  ML.effects.exciter = { create };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
