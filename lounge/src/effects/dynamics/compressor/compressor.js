/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Compressor (shared by the room "glue", Punch, the Car room's bands and Auto Match)
 * Category: Dynamics
 *
 *   in ─ PRO compressor (AudioWorklet, compressor-worklet.js) ─ make-up ─ out
 *
 *   PRO: our own feed-forward compressor: smooth knee, sidechain high-pass (bass doesn't pump the mix),
 *        PEAK or RMS detector, optional auto release, no hidden make-up gain, 6 ms look-ahead.
 *   BASIC (fallback until PRO has loaded, or if a page blocks it): Chrome's DynamicsCompressor,
 *        with its hidden make-up gain taken back out.
 *
 * Both delay the sound by exactly COMPRESSOR_LOOKAHEAD (6 ms), so anything running next to a
 * compressor waits the same 6 ms and stays lined up, whichever one is running.
 */
(function (ML) {
  'use strict';
  const { gain, dbToGain, autoMakeupDb, setParam, fadeExact } = ML.core.dsp;
  const WORKLET = 'src/effects/dynamics/compressor/compressor-worklet.js';

  /** Resolves once the PRO compressor code is loaded for this audio context (or failed: then BASIC stays). */
  function ready(ctx) {
    return ML.core.worklet.load(ctx, WORKLET).then(() => 'pro', () => 'basic');
  }

  /**
   * @param opts {threshold, ratio, attack (s), release (s), knee, makeupDb,
   *              detector: 'peak' | 'rms' (default 'peak'), scHpf: sidechain high-pass Hz (default 0 = off),
   *              autoRelease: true/false, pro: true/false (default true)}
   */
  function create(ctx, opts) {
    opts = Object.assign({ detector: 'peak', scHpf: 0, autoRelease: false, pro: true }, opts || {});
    const input = gain(ctx, 1);
    const makeup = gain(ctx, 1);

    // BASIC: Chrome's compressor
    const node = ctx.createDynamicsCompressor();
    const trim = gain(ctx, 1);
    const basicG = gain(ctx, 1);
    input.connect(node).connect(trim).connect(basicG).connect(makeup);

    let pro = null; // the AudioWorkletNode, once loaded
    const params = { threshold: -24, ratio: 12, attack: 0.003, release: 0.25, knee: 30 }; // Chrome's defaults
    const api = {
      input,
      output: makeup,
      node,
      mode: opts.pro ? 'loading' : 'basic',
      grDb: 0,
      get reduction() { return api.mode === 'pro' ? api.grDb : node.reduction; },
      /** Any of: threshold, ratio, attack, release (seconds), knee, makeupDb. */
      set(p, instant, timeConstant) {
        const s = (param, v) => setParam(ctx, param, v, instant, timeConstant);
        for (const k of ['threshold', 'ratio', 'attack', 'release', 'knee']) {
          if (p[k] === undefined) continue;
          params[k] = p[k];
          s(node[k], p[k]);
          if (pro) s(pro.parameters.get(k), p[k]);
        }
        // Chrome's hidden make-up gain only exists in BASIC mode
        s(trim.gain, dbToGain(-autoMakeupDb(params.threshold, params.ratio)));
        if (p.makeupDb !== undefined) s(makeup.gain, dbToGain(p.makeupDb));
      },
      ready: null
    };
    if (opts.knee !== undefined) node.knee.value = opts.knee;
    if (opts.threshold !== undefined || opts.knee !== undefined) api.set(opts, true);

    if (!opts.pro) { api.ready = Promise.resolve('basic'); return api; }
    api.ready = ML.core.worklet.load(ctx, WORKLET).then(() => {
      pro = new AudioWorkletNode(ctx, 'ml-pro-compressor', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
        channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers'
      });
      for (const k of Object.keys(params)) pro.parameters.get(k).value = params[k];
      pro.parameters.get('scHpf').value = opts.scHpf || 0;
      pro.parameters.get('rms').value = opts.detector === 'rms' ? 1 : 0;
      pro.parameters.get('autoRelease').value = opts.autoRelease ? 1 : 0;
      pro.port.onmessage = (e) => { if (typeof e.data.grDb === 'number') api.grDb = e.data.grDb; };
      const proG = gain(ctx, 0);
      input.connect(pro).connect(proG).connect(makeup);
      const instant = ctx.currentTime === 0;
      fadeExact(ctx, proG.gain, 1, instant, 0.05);
      fadeExact(ctx, basicG.gain, 0, instant, 0.05);
      const unplug = () => { try { input.disconnect(node); } catch (_) { /* already */ } };
      if (instant) unplug(); else setTimeout(unplug, 200);
      api.mode = 'pro';
      api.proNode = pro;
      return 'pro';
    }).catch((err) => {
      api.mode = 'basic';
      api.error = String(err && err.message || err);
      return 'basic';
    });
    return api;
  }

  ML.effects.compressor = { create, ready, WORKLET };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
