/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: User EQ (the 4 faders in the plug-in window)
 * Category: EQ
 *
 *   in ─ LF shelf 100 Hz ─ LMF bell 400 Hz ─ HMF bell 2.5 kHz ─ HF shelf 8 kHz ─ out
 *
 * Fixed frequencies (like Pro Tools EQ III's simple mode); the user sets gain, +/-12 dB.
 *
 * "Proportional Q" on the two bells (the trick behind classic console EQs): a small move is broad
 * and smooth, a big move gets more focused. So +2 dB Warmth gently lifts the whole low-mid area,
 * while -10 dB acts more like a targeted cut and does not hollow out the neighbouring sound.
 * (Web Audio shelves have a fixed, gentle slope, so the shelves need no Q.)
 */
(function (ML) {
  'use strict';
  const { biquad, setParam, clamp } = ML.core.dsp;

  const EQ_BANDS = [
    { key: 'eqLF', label: 'LF', type: 'lowshelf', freq: 100, q: 0.7, name: 'Bass' },
    { key: 'eqLMF', label: 'LMF', type: 'peaking', freq: 400, q: 0.7, name: 'Warmth' },
    { key: 'eqHMF', label: 'HMF', type: 'peaking', freq: 2500, q: 0.7, name: 'Presence' },
    { key: 'eqHF', label: 'HF', type: 'highshelf', freq: 8000, q: 0.7, name: 'Air' }
  ];
  const EQ_RANGE = 12; // dB, up or down
  const Q_GROW = 1.1;  // a bell's Q at full range = base Q + Q_GROW (0.7 -> 1.8)

  /** Q for a bell at this gain (proportional Q). */
  function bellQ(band, db) {
    return band.type === 'peaking' ? band.q + Q_GROW * Math.min(1, Math.abs(db) / EQ_RANGE) : band.q;
  }

  function create(ctx) {
    const filters = EQ_BANDS.map((b) => biquad(ctx, b.type, b.freq, b.q, 0));
    for (let i = 1; i < filters.length; i++) filters[i - 1].connect(filters[i]);
    return {
      input: filters[0],
      output: filters[filters.length - 1],
      /** @param s settings: eqOn, eqLF, eqLMF, eqHMF, eqHF */
      set(s, instant) {
        EQ_BANDS.forEach((b, i) => {
          const db = s.eqOn ? clamp(Number(s[b.key]) || 0, -EQ_RANGE, EQ_RANGE) : 0;
          setParam(ctx, filters[i].gain, db, instant, 0.03);
          if (b.type === 'peaking') setParam(ctx, filters[i].Q, bellQ(b, db), instant, 0.03);
        });
      },
      filters
    };
  }

  ML.effects.userEq = { create, bellQ, EQ_BANDS, EQ_RANGE };
  Object.assign(ML, { EQ_BANDS, EQ_RANGE });
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
