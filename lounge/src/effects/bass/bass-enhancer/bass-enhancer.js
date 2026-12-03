/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Bass Enhancer ("woofer sound without a woofer": psychoacoustic bass)
 * Category: Bass
 *
 *   in ─┬─ original ─ (deep sub < 40 Hz removed: car) ─ make room: bass under the cutoff down a little ─┐
 *       └─ bass band (30 Hz - 1.2 x cutoff) ─ harmonic engine ─ keep cutoff .. 4 x cutoff ─ Sub ──────────┴─ out
 *
 * Headroom (v0.10.0): the overtones are scaled so their peak is never above the bass they come from,
 * the Sub knob is gentle at the low end (it follows a curve, not a straight line), and as you turn it up
 * the real bass under the cutoff (which these speakers can't play anyway, it only makes them strain)
 * is turned down a little to make room. So turning Sub up adds bass you hear, not overdrive.
 *
 * Your ear "hears" a deep note from its overtones (the "missing fundamental"), so small speakers seem
 * to play bass they physically can't. The cutoff is where the speaker runs out of bass:
 *   tiny (phone, laptop) 180 Hz · small (car doors, Bluetooth) 120 Hz · medium (bookshelf, PC speakers) 80 Hz
 *   large (speakers with a woofer or a subwoofer) 55 Hz
 *
 * Harmonic engine:
 *   PRO   (AudioWorklet, bass-enhancer-worklet.js): level-following Chebyshev overtones 2x, 3x, 4x, 5x.
 *   BASIC (fallback): full-wave rectifier |x| (2x, 4x... only), as in v0.4.
 * It starts on BASIC and switches to PRO as soon as the worklet has loaded.
 */
(function (ML) {
  'use strict';
  const { gain, lr4, shaper, setParam, fadeExact } = ML.core.dsp;

  const SIZES = {
    tiny: { cutoff: 180, label: 'Tiny', hint: 'phone, laptop' },
    small: { cutoff: 120, label: 'Small', hint: 'car doors, Bluetooth' },
    medium: { cutoff: 80, label: 'Medium', hint: 'bookshelf or PC speakers' },
    large: { cutoff: 55, label: 'Large', hint: 'with a woofer or subwoofer' }
  };
  const WEIGHTS = [0.6, 0.45, 0.25, 0.12]; // overtones 2x, 3x, 4x, 5x: a falling series, like a real bass note
  const WORKLET = 'src/effects/bass/bass-enhancer/bass-enhancer-worklet.js';
  const WEIGHT_SUM = WEIGHTS.reduce((a, b) => a + b, 0); // the overtones' peak, before scaling
  const SUB_CURVE = 1.5;                   // Sub knob curve: fine steps at the low end
  const ROOM_DB = 6;                       // Sub 100%: bass under the cutoff turned down this much
  const BASIC_MATCH = 0.7;                 // makes the basic engine about as loud as the pro one

  /**
   * Sub amount (0..100 %) to the overtone level, relative to the bass peak (1 = as loud as the bass).
   * 10% -> 0.03, 30% -> 0.16, 50% -> 0.35, 100% -> 1.0. (Sub 100% = the v0.4 Car room.)
   */
  const subGain = (pct) => Math.pow(Math.min(1, Math.max(0, (Number(pct) || 0) / 100)), SUB_CURVE);

  /**
   * @param opts {cutoff (Hz, default 100), sub (0..100 %, default 50), cutDeep (remove < 40 Hz from the original),
   *              makeRoom (turn the bass under the cutoff down as Sub goes up, default true), pro (default true)}
   */
  function create(ctx, opts) {
    opts = Object.assign({ cutoff: 100, sub: 50, cutDeep: false, makeRoom: true, pro: true }, opts || {});
    const input = gain(ctx, 1);
    const out = gain(ctx, 1);

    // The original sound, with a low shelf that makes room for the overtones
    const room = ctx.createBiquadFilter(); room.type = 'lowshelf'; room.gain.value = 0;
    if (opts.cutDeep) lr4(ctx, 'highpass', 40, input).connect(room);
    else input.connect(room);
    room.connect(out);

    // The bass the speaker can't play
    const hp30 = lr4(ctx, 'highpass', 30, input);
    const bandLP1 = ctx.createBiquadFilter(), bandLP2 = ctx.createBiquadFilter();
    for (const f of [bandLP1, bandLP2]) { f.type = 'lowpass'; f.Q.value = 0.7071; }
    hp30.connect(bandLP1).connect(bandLP2);
    const bassBand = bandLP2;

    // Harmonic engine: basic first, pro when ready
    const genOut = gain(ctx, 1 / WEIGHT_SUM); // overtone peak = bass peak
    const drive = gain(ctx, 2);
    const rect = shaper(ctx, (x) => Math.abs(x));
    const basicG = gain(ctx, BASIC_MATCH);
    bassBand.connect(drive).connect(rect).connect(basicG).connect(genOut);

    // Keep only the overtones the speaker CAN play
    const hA = ctx.createBiquadFilter(), hB = ctx.createBiquadFilter(), lA = ctx.createBiquadFilter(), lB = ctx.createBiquadFilter();
    for (const f of [hA, hB]) { f.type = 'highpass'; f.Q.value = 0.7071; }
    for (const f of [lA, lB]) { f.type = 'lowpass'; f.Q.value = 0.7071; }
    const harmGain = gain(ctx, 0);
    genOut.connect(hA).connect(hB).connect(lA).connect(lB).connect(harmGain).connect(out);

    const api = {
      input, output: out, harmGain, room, mode: opts.pro ? 'loading' : 'basic', error: null, ready: null,
      /** @param p {cutoff (Hz), sub (0..100 %), on (true/false)} */
      set(p, instant) {
        if (p.cutoff !== undefined) {
          const c = p.cutoff;
          for (const f of [bandLP1, bandLP2]) setParam(ctx, f.frequency, c * 1.2, instant, 0.05);
          for (const f of [hA, hB]) setParam(ctx, f.frequency, c, instant, 0.05);
          for (const f of [lA, lB]) setParam(ctx, f.frequency, c * 4, instant, 0.05);
          setParam(ctx, room.frequency, c * 0.8, instant, 0.05);
        }
        if (p.sub !== undefined || p.on !== undefined) {
          const g = p.on === false ? 0 : subGain(p.sub !== undefined ? p.sub : api.sub);
          if (p.sub !== undefined) api.sub = p.sub;
          fadeExact(ctx, harmGain.gain, g, instant, 0.05);
          const pct = p.on === false ? 0 : Math.min(1, Math.max(0, (Number(api.sub) || 0) / 100));
          setParam(ctx, room.gain, opts.makeRoom ? -ROOM_DB * pct : 0, instant, 0.05);
        }
      },
      sub: opts.sub
    };
    api.set({ cutoff: opts.cutoff, sub: opts.sub }, true);

    if (!opts.pro) { api.ready = Promise.resolve('basic'); return api; }
    api.ready = ML.core.worklet.load(ctx, WORKLET).then(() => {
      const node = new AudioWorkletNode(ctx, 'ml-bass-harmonics', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers'
      });
      node.port.postMessage({ weights: WEIGHTS });
      const proG = gain(ctx, 0);
      bassBand.connect(node).connect(proG).connect(genOut);
      const instant = ctx.currentTime === 0;
      fadeExact(ctx, proG.gain, 1, instant, 0.05);
      fadeExact(ctx, basicG.gain, 0, instant, 0.05);
      const unplug = () => { try { bassBand.disconnect(drive); } catch (_) { /* already */ } };
      if (instant) unplug(); else setTimeout(unplug, 200);
      api.mode = 'pro';
      return 'pro';
    }).catch((err) => {
      api.mode = 'basic';
      api.error = String(err && err.message || err);
      if (typeof console !== 'undefined') console.warn('[Mastering Lounge] Pro bass engine not available, using the basic one:', api.error);
      return 'basic';
    });
    return api;
  }

  ML.effects.bassEnhancer = { create, SIZES, WEIGHTS, WORKLET, subGain };
  ML.BASS_SIZES = SIZES;
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
