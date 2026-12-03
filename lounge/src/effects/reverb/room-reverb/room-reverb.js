/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Room Reverb (Studio, Club, Hall, Car rooms)
 * Category: Reverb
 *
 *   in ─ pre-delay ─ convolution (room made in code) ─ high-pass ─ low-pass ─ send ─ out
 *
 * The "impulse response" (the sound of the room) is generated from scratch:
 * early reflections (a different pattern per side) + a 4-band tail where lows ring longest and highs
 * die first, building up over a few milliseconds like a real room. No recorded files.
 */
(function (ML) {
  'use strict';
  const { clamp, makeRandom, gain, biquad } = ML.core.dsp;

  const SEEDS = { studio: 11, club: 23, hall: 37, car: 53 };

  // The tail is built in 4 bands, each fading at its own speed (lows ring longest, air dies first),
  // like a real room where the air and the furnishings soak up the highs.
  const SPLITS = [250, 2500, 8000];   // Hz: low | mid | high | air
  const ORDER = 4;                    // one-pole stages per split (about 24 dB per octave)
  function bandDecays(ir) {
    const d = clamp(ir.damping, 0, 1);
    return [1.0, 0.85, 1 - 1.0 * d, 1 - 1.3 * d].map((k) => Math.max(0.08, k)); // fraction of ir.seconds
  }

  /**
   * Generates a room's impulse response (the sound of the room after one click).
   * @param ir {seconds, preDelay, damping, early, earlySpread, width}
   */
  function makeImpulse(ctx, ir, seed) {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * ir.seconds));
    const buf = ctx.createBuffer(2, len, sr);
    const rand = makeRandom(seed || 1);
    const decays = bandDecays(ir);
    // Band splits: each is a low-pass made of ORDER one-pole stages (steep enough that a slow band
    // does not leak into the next one). The bands are differences of these, so they add back up exactly.
    const lpA = SPLITS.map((f) => 1 - Math.exp(-2 * Math.PI * f / sr));
    // The diffuse tail builds up over a few milliseconds instead of starting at full strength.
    const build = 0.004 + 0.25 * ir.earlySpread;

    const noiseA = new Float32Array(len), noiseB = new Float32Array(len);
    for (let i = 0; i < len; i++) { noiseA[i] = rand(); noiseB[i] = rand(); }

    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      const lp = [0, 0, 0], st = SPLITS.map(() => new Float64Array(ORDER));
      for (let i = 0; i < len; i++) {
        const t = i / sr, tn = i / len;
        // Stereo width: right channel blends its own noise with the left channel's.
        const n = ch === 0 ? noiseA[i] : ir.width * noiseB[i] + (1 - ir.width) * noiseA[i];
        for (let b = 0; b < 3; b++) {
          let x = n; const sb = st[b];
          for (let k = 0; k < ORDER; k++) { sb[k] += lpA[b] * (x - sb[k]); x = sb[k]; }
          lp[b] = x;
        }
        const bands = [lp[0], lp[1] - lp[0], lp[2] - lp[1], n - lp[2]];
        let y = 0;
        for (let b = 0; b < 4; b++) {
          // -60 dB after (decay x seconds): exp(-6.9 t / RT)
          y += bands[b] * Math.exp(-6.9 * t / (decays[b] * ir.seconds));
        }
        // Soft fade over the last 15% only (no cut-off click; the decay itself does the rest),
        // and the build-up at the start.
        const endFade = tn > 0.85 ? 0.5 + 0.5 * Math.cos(Math.PI * (tn - 0.85) / 0.15) : 1;
        out[i] = y * endFade * (1 - Math.exp(-t / build));
      }
      // Early reflections: distinct echoes off nearby walls. Each side gets its own pattern
      // (the walls are at different distances), later ones are quieter and a little duller.
      for (let k = 0; k < ir.early; k++) {
        const when = Math.floor(sr * (0.002 + Math.abs(rand()) * ir.earlySpread));
        const amp = 0.9 * (1 - k / (ir.early + 1)) * (rand() > 0 ? 1 : -1);
        const dull = Math.min(0.45, k / ir.early * 0.45); // spread over 3 samples = gentle high cut
        if (when + 1 < len) {
          out[when] += amp * (1 - 2 * dull);
          out[when - 1 >= 0 ? when - 1 : when] += amp * dull;
          out[when + 1] += amp * dull;
        }
      }
      // Short fade-in so the very first sample is not a hard click.
      const fade = Math.min(len, Math.floor(sr * 0.001));
      for (let i = 0; i < fade; i++) out[i] *= i / fade;
    }
    return buf;
  }

  function create(ctx) {
    const preDelay = ctx.createDelay(0.2);
    const conv = ctx.createConvolver();
    conv.normalize = true;
    const hp = biquad(ctx, 'highpass', 350, 0.7);
    const lp = biquad(ctx, 'lowpass', 350, 0.5);
    const send = gain(ctx, 0);
    preDelay.connect(conv).connect(hp).connect(lp).connect(send);
    const cache = {};
    const impulse = (name, preset) => {
      if (!cache[name]) cache[name] = makeImpulse(ctx, preset.ir, SEEDS[name] || 5);
      return cache[name];
    };

    return {
      input: preDelay,
      output: send,
      /** Switch room. When not instant, the reverb ducks out, swaps, and fades back (no click). */
      setRoom(name, preset, instant) {
        const now = ctx.currentTime;
        const s = (param, v) => { if (instant) param.value = v; else param.setTargetAtTime(v, now, 0.05); };
        s(hp.frequency, preset.revHighpass); s(lp.frequency, preset.revLowpass);
        s(preDelay.delayTime, preset.ir.preDelay);
        if (instant) {
          conv.buffer = impulse(name, preset);
          send.gain.value = preset.send;
        } else {
          send.gain.setTargetAtTime(0, now, 0.02);
          setTimeout(() => {
            conv.buffer = impulse(name, preset);
            send.gain.setTargetAtTime(preset.send, ctx.currentTime, 0.08);
          }, 120);
        }
      },
      nodes: { preDelay, conv, hp, lp, send }
    };
  }

  ML.effects.roomReverb = { create, makeImpulse, bandDecays, SEEDS };
  ML.makeImpulse = makeImpulse;
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
