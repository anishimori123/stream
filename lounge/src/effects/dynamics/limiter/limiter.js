/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Limiter (the safety net at the very end)
 * Category: Dynamics
 *
 * Two limiters live here:
 *
 *   PRO (v0.6, the default in the engine): our own true-peak look-ahead limiter,
 *   running on the audio thread. See limiter-worklet.js for how it works.
 *     in ─ 4x true-peak detector ─ 1.5 ms look-ahead ─ smooth gain ─ out      ceiling -1 dBTP
 *
 *   BASIC (the fallback, and what Car check uses): Chrome's built-in compressor plus a soft clipper.
 *     in ─ fast compressor (20:1) ─ undo hidden make-up ─ [soft clipper] ─ out   ceiling -1 dBFS
 *
 * create(ctx, { pro: true }) starts on BASIC and switches to PRO (with a short crossfade) as soon as
 * the worklet file has loaded. If the page or browser does not allow it, it simply stays on BASIC,
 * so the sound never stops. `mode` says which one is running: 'basic', 'loading' or 'pro'.
 */
(function (ML) {
  'use strict';
  const { gain, dbToGain, autoMakeupDb, fadeExact } = ML.core.dsp;

  const THRESHOLD = -2.5;             // basic limiter
  const CEILING_DB = -1;              // pro limiter, true peak
  const WORKLET = 'src/effects/dynamics/limiter/limiter-worklet.js';

  function makeClipCurve() {
    const n = 4096, curve = new Float32Array(n);
    const knee = 0.8, room = 0.091; // ceiling = 0.891 (-1.0 dBFS)
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      const ax = Math.abs(x);
      const y = ax <= knee ? ax : knee + room * Math.tanh((ax - knee) / room);
      curve[i] = Math.sign(x) * y;
    }
    return curve;
  }

  /** Chrome's compressor as a limiter, with an optional soft clipper. */
  function createBasic(ctx, opts) {
    opts = opts || {};
    const node = ctx.createDynamicsCompressor();
    node.threshold.value = THRESHOLD;
    node.knee.value = 0;
    node.ratio.value = 20;
    node.attack.value = 0.001;
    node.release.value = 0.12;
    const trim = gain(ctx, dbToGain(-autoMakeupDb(THRESHOLD, 20)));
    node.connect(trim);
    let output = trim;
    if (opts.clip !== false) {
      const clipper = ctx.createWaveShaper();
      clipper.curve = makeClipCurve();
      // No oversampling on purpose: its filters could overshoot past the ceiling.
      clipper.oversample = 'none';
      trim.connect(clipper);
      output = clipper;
    }
    return { input: node, output, node, mode: 'basic', latency: ML.core.dsp.COMPRESSOR_LOOKAHEAD,
      ready: Promise.resolve('basic'), get reduction() { return node.reduction; } };
  }

  /**
   * @param opts {pro: true to use the Pro Limiter when possible, clip: false to leave out the basic clipper}
   */
  function create(ctx, opts) {
    opts = opts || {};
    if (!opts.pro) return createBasic(ctx, opts);

    const input = gain(ctx, 1);
    const output = gain(ctx, 1);
    const basic = createBasic(ctx, opts);
    const basicGain = gain(ctx, 1);
    input.connect(basic.input);
    basic.output.connect(basicGain).connect(output);

    const api = {
      input, output, mode: 'loading', error: null, latency: basic.latency, proNode: null, grDb: 0,
      get reduction() { return api.mode === 'pro' ? api.grDb : basic.reduction; },
      ready: null
    };

    api.ready = ML.core.worklet.load(ctx, WORKLET).then(() => {
      const node = new AudioWorkletNode(ctx, 'ml-pro-limiter', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
        channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers'
      });
      node.port.onmessage = (e) => {
        // Meter ballistics: jump to any deeper reduction, then fall back over about 0.3 s, so short
        // catches are not missed between two looks of the plug-in window.
        if (typeof e.data.grDb === 'number') api.grDb = Math.min(e.data.grDb, api.grDb * 0.85);
        if (typeof e.data.latency === 'number') api.latency = e.data.latency / ctx.sampleRate;
      };
      node.port.postMessage({ ceilingDb: CEILING_DB });
      const proGain = gain(ctx, 0);
      input.connect(node).connect(proGain).connect(output);
      // Before the sound starts, switch at once; while playing, crossfade (no click).
      const instant = ctx.currentTime === 0;
      fadeExact(ctx, proGain.gain, 1, instant, 0.05);
      fadeExact(ctx, basicGain.gain, 0, instant, 0.05);
      const unplug = () => { try { input.disconnect(basic.input); } catch (_) { /* already */ } };
      if (instant) unplug(); else setTimeout(unplug, 200);
      api.proNode = node;
      api.mode = 'pro';
      return 'pro';
    }).catch((err) => {
      api.mode = 'basic';
      api.error = String(err && err.message || err);
      if (typeof console !== 'undefined') console.warn('[Mastering Lounge] Pro Limiter not available, using the basic limiter:', api.error);
      return 'basic';
    });
    return api;
  }

  ML.effects.limiter = { create, createBasic, makeClipCurve, THRESHOLD, CEILING_DB, WORKLET };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
