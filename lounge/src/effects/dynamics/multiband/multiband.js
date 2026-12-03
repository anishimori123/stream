/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Multiband Compressor (3 bands)
 * Category: Dynamics
 *
 *   in ─┬─ LOW  (< 150 Hz)    ─ compressor ─ low
 *       └─ > 150 Hz ─┬─ MID  (150 Hz - 4 kHz) ─ compressor ─ mid
 *                    └─ HIGH (> 4 kHz)        ─ compressor ─ high
 *
 * Linkwitz-Riley crossovers, so the bands add back up flat.
 * Outputs stay separate (low / mid / high) so the next stage can treat them differently.
 */
(function (ML) {
  'use strict';
  const { gain, lr4 } = ML.core.dsp;

  const DEFAULT_BANDS = {
    lowSplit: 150, highSplit: 4000,
    low: { threshold: -20, ratio: 3, attack: 0.03, release: 0.12, knee: 6, makeupDb: 1.5 },
    mid: { threshold: -18, ratio: 2, attack: 0.015, release: 0.15, knee: 6, makeupDb: 0 },
    high: { threshold: -24, ratio: 2, attack: 0.005, release: 0.1, knee: 6, makeupDb: 0.5 }
  };

  function create(ctx, bands) {
    bands = bands || DEFAULT_BANDS;
    const input = gain(ctx, 1);
    const band = (from, p) => {
      const c = ML.effects.compressor.create(ctx, p);
      from.connect(c.input);
      return c;
    };
    const low = band(lr4(ctx, 'lowpass', bands.lowSplit, input), bands.low);
    const midHigh = lr4(ctx, 'highpass', bands.lowSplit, input);
    const mid = band(lr4(ctx, 'lowpass', bands.highSplit, midHigh), bands.mid);
    const high = band(lr4(ctx, 'highpass', bands.highSplit, midHigh), bands.high);
    return { input, low: low.output, mid: mid.output, high: high.output, compressors: { low, mid, high } };
  }

  ML.effects.multiband = { create, DEFAULT_BANDS };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
