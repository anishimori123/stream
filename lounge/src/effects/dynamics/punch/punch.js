/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Punch (parallel / "New York" compression)
 * Category: Dynamics
 *
 *   in ─┬─ 6 ms delay (lines up with the compressor) ─────────┬─ out
 *       └─ Compressor ─ make-up ─ Punch amount ───────────────┘
 *
 * The original stays untouched; a squeezed copy is added on top, so drums hit harder
 * without losing the original's dynamics.
 */
(function (ML) {
  'use strict';
  const { gain, setParam, COMPRESSOR_LOOKAHEAD } = ML.core.dsp;

  function create(ctx) {
    const input = gain(ctx, 1);
    const out = gain(ctx, 1);
    const dryDelay = ctx.createDelay(0.05);
    dryDelay.delayTime.value = COMPRESSOR_LOOKAHEAD;
    // Peak detector for fast drum hits; the 60 Hz sidechain high-pass stops sub bass from choking the punch.
    const comp = ML.effects.compressor.create(ctx, { knee: 0, scHpf: 60 });
    const wet = gain(ctx, 0);
    input.connect(dryDelay).connect(out);
    input.connect(comp.input);
    comp.output.connect(wet).connect(out);

    return {
      input,
      output: out,
      compressor: comp,
      get reduction() { return comp.reduction; },
      /**
       * @param p {threshold, ratio, attackMs, releaseMs, makeupDb, amount (0..1)}
       */
      set(p, instant) {
        comp.set({
          threshold: p.threshold, ratio: p.ratio,
          attack: p.attackMs / 1000, release: p.releaseMs / 1000,
          makeupDb: p.makeupDb
        }, instant, 0.03);
        setParam(ctx, wet.gain, p.amount, instant, 0.06);
      }
    };
  }

  ML.effects.punch = { create };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
