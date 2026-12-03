/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Tone EQ (the room's colour)
 * Category: EQ
 *
 *   in ─ high-pass ─ low shelf ─ mid bell ─ mid bell 2 ─ high shelf ─ out
 *
 * Settings come from a room preset's `eq` (see src/core/presets.js).
 * hpFreq and mid2 are optional: 10 Hz high-pass and a 0 dB bell mean "off".
 */
(function (ML) {
  'use strict';
  const { biquad, setParam } = ML.core.dsp;

  function create(ctx) {
    const hp = biquad(ctx, 'highpass', 10, 0.7);
    const low = biquad(ctx, 'lowshelf', 100);
    const mid = biquad(ctx, 'peaking', 1000);
    const mid2 = biquad(ctx, 'peaking', 1000);
    const high = biquad(ctx, 'highshelf', 10000);
    hp.connect(low).connect(mid).connect(mid2).connect(high);

    return {
      input: hp,
      output: high,
      /** @param eq a preset's eq object */
      set(eq, instant) {
        const s = (param, v) => setParam(ctx, param, v, instant, 0.05);
        s(low.frequency, eq.lowFreq); s(low.gain, eq.lowGain);
        s(mid.frequency, eq.midFreq); s(mid.gain, eq.midGain); s(mid.Q, eq.midQ);
        s(high.frequency, eq.highFreq); s(high.gain, eq.highGain);
        s(hp.frequency, eq.hpFreq || 10);
        s(mid2.frequency, eq.mid2Freq || 1000); s(mid2.Q, eq.mid2Q || 1);
        s(mid2.gain, eq.mid2Gain || 0);
      },
      nodes: { hp, low, mid, mid2, high }
    };
  }

  ML.effects.toneEq = { create };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
