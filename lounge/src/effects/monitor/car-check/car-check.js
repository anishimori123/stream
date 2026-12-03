/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Car Check (a monitor, like switching to the car speakers in a studio)
 * Category: Monitor
 *
 *   in ─┬─ (off) ───────────────────────────────────────────────────────────────────── out
 *       └─ (on) Width 0.55 ─ speaker/cabin EQ ─ driver's seat ─ -3 dB ─ Pro Limiter ─┬─ direct ─── out
 *                                                                              └─ tiny cabin ┘
 *   + optional road noise (engine rumble + tyre roar, made in code)
 *
 * v0.14.0:
 *   - Driver's seat: you sit about 40 cm closer to the left door speaker, so the right one arrives
 *     1.25 ms later and 2 dB quieter. That is what makes a real car sound uneven and a bit "phasey",
 *     and why some mixes fall apart in the car.
 *   - Its own Pro Limiter (true peak), instead of the basic one.
 *   - Road noise has two parts, like a real road: a low engine/body rumble and a tyre roar around 1 kHz.
 *
 * Sits after everything, so it also works while bypassed (car-test the original song).
 * When off, sound passes straight through untouched.
 */
(function (ML) {
  'use strict';
  const { gain, biquad, dbToGain, makeRandom, fadeExact } = ML.core.dsp;
  const E = ML.effects;

  function makeRoadNoise(ctx) {
    const len = ctx.sampleRate * 4;
    const nb = ctx.createBuffer(2, len, ctx.sampleRate);
    const rand = makeRandom(97);
    for (let ch = 0; ch < 2; ch++) {
      const d = nb.getChannelData(ch);
      // Rumble: very dark noise (engine and body). Tyre roar: a band of noise around 0.5-1.5 kHz, quieter.
      let b = 0, t1 = 0, t2 = 0;
      for (let i = 0; i < len; i++) {
        const w = rand();
        b = 0.995 * b + 0.05 * w;
        t1 += 0.15 * (w - t1); t2 += 0.06 * (t1 - t2);
        d[i] = b + 0.35 * (t1 - t2);
      }
      // crossfade the loop point so it doesn't click
      const xf = Math.floor(ctx.sampleRate * 0.05);
      for (let i = 0; i < xf; i++) { const t = i / xf; d[i] = d[i] * t + d[len - xf + i] * (1 - t); }
    }
    return nb;
  }

  const SEAT_DELAY = 0.00125; // s: about 43 cm farther to the right door speaker
  const SEAT_DB = -2;

  function create(ctx, destination) {
    const bus = gain(ctx, 1);
    const dry = gain(ctx, 1);
    const wet = gain(ctx, 0);
    bus.connect(dry).connect(destination);

    // Narrower stereo: the speakers are close together and you sit off to one side.
    const narrow = E.stereo.width(ctx, 0.55);
    bus.connect(narrow.input);

    const f = (type, freq, g, q) => biquad(ctx, type, freq, q || null, g || 0);
    const chain = [
      f('highpass', 30, 0, 0.7),     // small speakers stop here
      f('lowshelf', 70, 6),          // cabin gain: a closed car pushes up the deep bass
      f('peaking', 125, 3, 1.2),     // door-panel boom
      f('peaking', 500, -3, 0.9),    // hollow mids from the door speakers
      f('peaking', 3000, 2, 1.0),    // harsh-ish tweeter area
      f('highshelf', 9000, -5)       // tweeters point at your knees, seats soak up the top
    ];
    let node = narrow.output;
    for (const n of chain) { node.connect(n); node = n; }
    // Driver's seat (left-hand drive): the right speaker is farther away, so later and quieter.
    const seatSplit = ctx.createChannelSplitter(2), seatMerge = ctx.createChannelMerger(2);
    node.connect(seatSplit);
    seatSplit.connect(seatMerge, 0, 0);
    const farDelay = ctx.createDelay(0.01); farDelay.delayTime.value = SEAT_DELAY;
    seatSplit.connect(farDelay, 1).connect(gain(ctx, dbToGain(SEAT_DB))).connect(seatMerge, 0, 1);
    const level = gain(ctx, dbToGain(-3)); // leaves room for the extra bass
    seatMerge.connect(level);
    // Its own safety limiter (the Pro one), because the cabin bass boost comes after the main limiter.
    const lim = E.limiter.create(ctx, { pro: true });
    const carOut = gain(ctx, 1);
    level.connect(lim.input);
    lim.output.connect(carOut);

    // Tiny cabin: the glass is about a metre away.
    const cabin = ctx.createConvolver();
    cabin.buffer = E.roomReverb.makeImpulse(ctx, { seconds: 0.12, preDelay: 0, damping: 0.8, early: 12, earlySpread: 0.006, width: 0.4 }, 71);
    const cabinGain = gain(ctx, dbToGain(-12));
    carOut.connect(cabin).connect(cabinGain).connect(wet);
    carOut.connect(wet);
    wet.connect(destination);

    // Road noise: rumbly noise, made in code, looped.
    const noiseBuffer = makeRoadNoise(ctx);
    const noiseFilter = f('lowpass', 1800, 0, 0.7);
    const noiseGain = gain(ctx, 0);
    noiseFilter.connect(noiseGain).connect(destination);
    let noiseSrc = null;

    return {
      input: bus, limiter: lim, ready: lim.ready,
      /** @param s settings: carCheck, roadNoise */
      set(s, instant) {
        fadeExact(ctx, dry.gain, s.carCheck ? 0 : 1, instant, 0.05);
        fadeExact(ctx, wet.gain, s.carCheck ? 1 : 0, instant, 0.05);
        const wantNoise = !!(s.carCheck && s.roadNoise);
        if (wantNoise && !noiseSrc) {
          noiseSrc = ctx.createBufferSource();
          noiseSrc.buffer = noiseBuffer;
          noiseSrc.loop = true;
          noiseSrc.connect(noiseFilter);
          noiseSrc.start();
        }
        // About 30 dB under a normal YouTube song: you notice it, like on the highway.
        fadeExact(ctx, noiseGain.gain, wantNoise ? dbToGain(-24) : 0, instant, 0.05);
      }
    };
  }

  ML.effects.carCheck = { create, SEAT_DELAY, SEAT_DB };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
