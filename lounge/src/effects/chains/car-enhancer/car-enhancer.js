/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Chain: Car Enhancer (the Car room's "wow")
 * Category: Chain (built only from other effects, no DSP of its own)
 *
 *   in ─ Bass Enhancer ─ Multiband ─┬─ low ─ Mono ───────────────────────────────┐
 *                                   └─ mid + high ─┬─ Width 1.25 above 500 Hz ───┤ out
 *                                                  └─ Exciter ───────────────────┘
 *
 * Uses: bass/bass-enhancer, dynamics/multiband, spatial/stereo, saturation/exciter.
 * Adds one compressor look-ahead (6 ms) of delay.
 */
(function (ML) {
  'use strict';
  const { gain, COMPRESSOR_LOOKAHEAD } = ML.core.dsp;
  const E = ML.effects;

  function create(ctx) {
    const out = gain(ctx, 1);
    // Car door speakers: overtones from 100 Hz up, deep sub under 40 Hz removed (it only makes them distort).
    const bass = E.bassEnhancer.create(ctx, { cutoff: 100, sub: 100, cutDeep: true, makeRoom: false });
    const mb = E.multiband.create(ctx);
    bass.output.connect(mb.input);

    const mono = E.stereo.mono(ctx);
    mb.low.connect(mono.input);
    mono.output.connect(out);

    const mh = gain(ctx, 1);
    mb.mid.connect(mh); mb.high.connect(mh);
    const wide = E.stereo.width(ctx, 1.25, { from: 500 }); // wider above 500 Hz only; mono sum unchanged
    mh.connect(wide.input);
    wide.output.connect(out);

    const ex = E.exciter.create(ctx);
    mh.connect(ex.input);
    ex.output.connect(out);

    return { input: bass.input, output: out, latency: COMPRESSOR_LOOKAHEAD, ready: bass.ready, parts: { bass, mb, wide, ex } };
  }

  ML.effects.carEnhancer = { create };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
