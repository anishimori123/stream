/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - audio engine (the "patch bay")
 *
 * This file does no sound processing of its own. It only plugs the effects from
 * src/effects/ together, like cables on a patch bay, and runs the automatic helpers
 * (Loudness Match and Respect the Master). Each effect lives in its own folder with
 * its own README and CHANGELOG, so one effect can be upgraded without touching the others.
 *
 * Only Web Audio API here (no Chrome extension APIs), so it can be tested on any web page.
 *
 * Signal chain (think of it as Pro Tools inserts):
 *
 *   input ─┬──────────────────────────────────────────────────── bypass (true bypass) ──┐
 *          ├─ dry (delay-compensated) ─────────────────────────────────┐                │
 *          └─ [Auto Match] ─ Tone EQ ─ Glue Comp ─┬─ direct (or Car Enhancer) ────────┤                │
 *                                  └─ Room Reverb ─────────────────────┘                │
 *                                    Mix bus (dry/wet)                                  │
 *     ─ User EQ ─ Bass ─ Punch ─ Loudness Match ─ Limiter ──────────────────────────── Car Check ─ out
 *
 *   effects/mastering/auto-match  listens to the song, then gently fixes its tone, dynamics and level
 *   effects/eq/tone-eq            the room's colour
 *   effects/dynamics/compressor   the room's glue (and the building block of Punch / Multiband)
 *   effects/chains/car-enhancer   Car room only: bass enhancer, multiband, stereo, exciter
 *   effects/reverb/room-reverb    the room itself
 *   effects/eq/user-eq            your 4 faders
 *   effects/bass/bass-enhancer    "woofer without a woofer" (BASS tab; the Car room has its own)
 *   effects/dynamics/punch        parallel compression
 *   effects/dynamics/limiter      the safety net: Pro true-peak limiter, -1 dBTP (basic one as fallback)
 *   effects/monitor/car-check     hear it like car speakers (works in bypass too)
 *
 *   Meters read the input (before anything) and the signal before Loudness Match, so the engine can:
 *     - match loudness (effect on and off sound equally loud, a fair A/B)
 *     - "Respect the Master": use less room and punch on tracks that are already loud and dense.
 */
(function (ML) {
  'use strict';
  const { COMPRESSOR_LOOKAHEAD, clamp, dbToGain, gainToDb, gain, setParam, fadeExact } = ML.core.dsp;
  const { DEFAULT_SETTINGS, COMP_RANGES, MAX_BACKOFF } = ML.core.settings;
  const PRESETS = ML.core.presets;
  const { kWeight, makeStereoTap, readTap, LoudnessWindow, logBands } = ML.core.meter;
  const E = ML.effects;

  class LoungeEngine {
    /**
     * @param {BaseAudioContext} ctx
     * @param {AudioNode} input  what to process (e.g. a GainNode fed by the YouTube video)
     * @param {AudioNode} [destination]
     */
    constructor(ctx, input, destination) {
      this.ctx = ctx;
      this.settings = Object.assign({}, DEFAULT_SETTINGS);
      this.currentPreset = null;
      this.bassFull = null;  // how full the song's own bass is vs a good master (dB), see measureBass()
      this.backoff = 0;      // 0..1, how much "Respect the Master" is pulling the effect back
      this.matchDb = 0;      // current loudness-match gain in dB
      this.effectiveMix = 0; // 0..1 after back-off
      this.effectivePunch = 0;
      this.lastTick = 0;
      destination = destination || ctx.destination;

      // --- monitor (Car check): everything you hear goes through it, bypass included ---
      this.monitor = E.carCheck.create(ctx, destination);

      // --- bypass path (true bypass: input straight to the monitor) ---
      this.bypassGain = gain(ctx, 0);
      input.connect(this.bypassGain).connect(this.monitor.input);

      // --- Auto Match: fixes the source itself, before the room (off until you turn it on) ---
      this.autoMatch = E.autoMatch.create(ctx);
      input.connect(this.autoMatch.input);
      const source = this.autoMatch.output;

      // --- dry path (waits as long as the wet path's compressors look ahead) ---
      this.dryDelay = ctx.createDelay(0.05);
      this.dryDelay.delayTime.value = COMPRESSOR_LOOKAHEAD;
      this.dryGain = gain(ctx, 1);
      source.connect(this.dryDelay).connect(this.dryGain);

      // --- wet path: Tone EQ -> Glue Comp -> (straight | Car Enhancer) ---
      this.toneEq = E.toneEq.create(ctx);
      // Bus "glue": smooth RMS detector, and deep bass doesn't make it pump.
      this.glue = E.compressor.create(ctx, { detector: 'rms', scHpf: 90, autoRelease: true });
      source.connect(this.toneEq.input);
      this.toneEq.output.connect(this.glue.input);

      this.enhStraight = gain(ctx, 1);
      this.enhOn = gain(ctx, 0);
      this.postComp = gain(ctx, 1);
      this.glue.output.connect(this.enhStraight).connect(this.postComp);
      this.carEnhancer = E.carEnhancer.create(ctx);
      this.glue.output.connect(this.carEnhancer.input);
      this.carEnhancer.output.connect(this.enhOn).connect(this.postComp);

      // --- direct sound + room ---
      this.wetBus = gain(ctx, 1);
      this.postComp.connect(this.wetBus);
      this.reverb = E.roomReverb.create(ctx);
      this.postComp.connect(this.reverb.input);
      this.reverb.output.connect(this.wetBus);

      this.wetGain = gain(ctx, 0);
      this.wetBus.connect(this.wetGain);

      // --- mix bus -> User EQ -> Punch -> Loudness Match -> Limiter -> out ---
      this.mixBus = gain(ctx, 1);
      this.dryGain.connect(this.mixBus);
      this.wetGain.connect(this.mixBus);

      this.userEq = E.userEq.create(ctx);
      this.mixBus.connect(this.userEq.input);

      // Bass: "woofer without a woofer" (off until you turn it on in the BASS tab)
      this.bass = E.bassEnhancer.create(ctx, { sub: 0 });
      this.userEq.output.connect(this.bass.input);

      this.punch = E.punch.create(ctx);
      this.bass.output.connect(this.punch.input);
      this.punchBus = this.punch.output;

      this.matchGain = gain(ctx, 1);
      this.limiter = E.limiter.create(ctx, { pro: true });
      this.chainOut = gain(ctx, 1);
      // Auto Match's level lift sits after Loudness Match on purpose: it is meant to be heard.
      this.punchBus.connect(this.matchGain).connect(this.autoMatch.level).connect(this.limiter.input);
      this.limiter.output.connect(this.chainOut).connect(this.monitor.input);

      // --- meters ---
      const fft = 2048;
      this.tapInK = makeStereoTap(ctx, kWeight(ctx, input), fft);          // input loudness
      this.tapIn = makeStereoTap(ctx, input, fft);                         // input peak level
      this.tapMixK = makeStereoTap(ctx, kWeight(ctx, this.punchBus), fft); // loudness after effect + EQ + punch

      // Spectrum analysers for the before / after visualizer
      this.specIn = ctx.createAnalyser(); this.specIn.fftSize = 4096; this.specIn.smoothingTimeConstant = 0.8;
      this.specOut = ctx.createAnalyser(); this.specOut.fftSize = 4096; this.specOut.smoothingTimeConstant = 0.8;
      input.connect(this.specIn);
      this.chainOut.connect(this.specOut);
      this.specBufIn = new Float32Array(this.specIn.frequencyBinCount);
      this.specBufOut = new Float32Array(this.specOut.frequencyBinCount);
      this.volumeDb = 0; // the video's own volume slider, so we can measure the track itself
      this.tapOut = makeStereoTap(ctx, this.chainOut, fft);                // final output level
      this.tapHarm = makeStereoTap(ctx, this.bass.harmGain, fft);          // BASS: the added overtone layer
      // ~3 s of history when tick() runs every 50 ms
      this.winIn = new LoudnessWindow(60);
      this.winMix = new LoudnessWindow(60);
      this.inPeakDb = -Infinity;
      this.outPeakDb = -Infinity;

      this.applyPreset(this.settings.preset, true);
      this.applyGains(true);
      this.applyCarCheck(true);

      // Resolves when every effect that loads extra code (the Pro Limiter) is ready, or fell back.
      this.ready = Promise.all([this.limiter.ready, this.bass.ready, this.carEnhancer.ready, this.monitor.ready, E.compressor.ready(ctx)]);
    }

    applyCarCheck(instant) {
      this.monitor.set(this.settings, instant);
    }

    applyPreset(name, instant) {
      if (!PRESETS[name]) name = 'studio';
      if (name === this.currentPreset) return;
      const p = PRESETS[name];
      const set = (param, v) => setParam(this.ctx, param, v, instant, 0.05);

      this.toneEq.set(p.eq, instant);
      this.glue.set(p.comp, instant, 0.05);
      // The Car room adds the "wow" enhancer. Its band compressors look ahead another 6 ms,
      // so the dry path waits 6 ms longer to stay lined up.
      const enh = !!p.enhancer;
      set(this.enhOn.gain, enh ? 1 : 0);
      set(this.enhStraight.gain, enh ? 0 : 1);
      set(this.dryDelay.delayTime, COMPRESSOR_LOOKAHEAD + (enh ? this.carEnhancer.latency : 0));
      this.reverb.setRoom(name, p, instant);
      this.currentPreset = name;
    }

    applyGains(instant) {
      const s = this.settings;
      const set = (param, v, tc) => setParam(this.ctx, param, v, instant, tc);
      const keep = 1 - (s.respect ? this.backoff : 0);
      const m = clamp(s.mix / 100, 0, 1) * keep;
      this.effectiveMix = m;
      // Linear crossfade: dry and wet are almost the same signal, so this keeps level steady.
      set(this.dryGain.gain, 1 - m, 0.06);
      set(this.wetGain.gain, m, 0.06);
      // Bypass uses a short straight-line fade that lands exactly on 0 or 1,
      // so "bypassed" really is the untouched original (true bypass).
      fadeExact(this.ctx, this.bypassGain.gain, s.enabled ? 0 : 1, instant, 0.04);
      fadeExact(this.ctx, this.chainOut.gain, s.enabled ? 1 : 0, instant, 0.04);
      set(this.matchGain.gain, dbToGain(s.match ? this.matchDb : 0), 0.3);
      this.userEq.set(s, instant);
      const size = E.bassEnhancer.SIZES[s.bassSize] || E.bassEnhancer.SIZES.small;
      this.bass.set({ cutoff: size.cutoff, sub: s.bassSub, on: !!s.bassOn }, instant);
      this.autoMatch.set({ on: !!s.autoMatch, output: s.output }, instant);

      // Punch compressor. "Respect the Master" also gives loud, dense tracks less punch.
      const num = (k) => clamp(Number(s[k]), COMP_RANGES[k].min, COMP_RANGES[k].max);
      const amount = s.punchOn ? clamp(Number(s.punch) || 0, 0, 100) / 100 * keep : 0;
      this.effectivePunch = amount;
      this.punch.set({
        threshold: num('compThreshold'), ratio: num('compRatio'),
        attackMs: num('compAttack'), releaseMs: num('compRelease'),
        makeupDb: num('compMakeup'), amount
      }, instant);
    }

    /**
     * The video's volume (0..1) is applied BEFORE we get the sound. Telling the engine about it
     * lets "Respect the Master" judge the track itself, not your volume slider.
     */
    setInputVolume(v) {
      this.volumeDb = v > 0.001 ? 20 * Math.log10(v) : null;
    }

    setSettings(next) {
      this.settings = Object.assign({}, this.settings, next);
      this.settings.mix = clamp(Number(this.settings.mix) || 0, 0, 100);
      this.applyPreset(this.settings.preset, false);
      this.applyGains(false);
      this.applyCarCheck(false);
    }

    /**
     * Call about every 50 ms. Updates meters, back-off and loudness match.
     * @param {number} [dtOverride] seconds since the last call (used by the tests)
     */
    tick(dtOverride) {
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
      const dt = dtOverride || (this.lastTick ? clamp(now - this.lastTick, 0.01, 1) : 0.05);
      this.lastTick = now;

      const inK = readTap(this.tapInK);
      const inP = readTap(this.tapIn);
      const mixK = readTap(this.tapMixK);
      const outP = readTap(this.tapOut);

      this.inPeakDb = gainToDb(inP.peak);

      // BASS overtone layer: how loud it is compared with the song coming in (dB, about 0.3 s smoothing).
      const hm = readTap(this.tapHarm);
      const sm = 1 - Math.exp(-dt / 0.3);
      this.harmMs = (this.harmMs || 0) + (hm.ms - (this.harmMs || 0)) * sm;
      this.inMs = (this.inMs || 0) + (inP.ms - (this.inMs || 0)) * sm;
      this.bassLayerDb = this.settings.bassOn && this.inMs > 1e-7 ? 10 * Math.log10(this.harmMs / this.inMs + 1e-12) : null;
      this.outPeakDb = gainToDb(outP.peak);

      // Silence (paused video, ad gap...) should not drag the measurements around.
      const blockLufs = inK.ms > 0 ? -0.691 + 10 * Math.log10(inK.ms) : -Infinity;
      if (blockLufs > -60) {
        this.winIn.push(inK.ms, inP.peak);
        this.winMix.push(mixK.ms, 0);
      }

      // How full is the song's own bass? (Slow average of the untouched input, about 15 s memory,
      // compared with Auto Match's "good master" curve.) Used for the BASS hint in the popup.
      this.specIn.getFloatFrequencyData(this.specBufIn);
      if (blockLufs > -50) this.measureBass(this.specBufIn, dt);

      // Auto Match listens to the untouched input.
      if (this.settings.autoMatch) {
        this.autoMatch.update({
          bins: this.specBufIn, binHz: this.ctx.sampleRate / this.specIn.fftSize, gated: blockLufs > -50,
          kMs: inK.ms, peak: inP.peak, dt, volumeDb: this.volumeDb
        });
      }

      const lufsIn = this.winIn.lufs();
      const lufsMix = this.winMix.lufs();
      const plr = this.winIn.peakDb() - lufsIn; // peak-to-loudness ratio: low = dense, squashed
      const trackLufs = this.trackLufs();

      if (isFinite(lufsIn) && lufsIn > -50 && trackLufs !== null) {
        // Respect the Master: loud (> -16 LUFS) and dense (PLR < 13 dB) tracks get less effect.
        const loud = clamp((trackLufs - -16) / (-8 - -16), 0, 1);
        const dense = clamp((13 - plr) / (13 - 7), 0, 1);
        // Loudness is the gate (quiet tracks are never backed off); density decides how much.
        const target = MAX_BACKOFF * loud * (0.4 + 0.6 * dense);
        const a = 1 - Math.exp(-dt / 2.0); // ~2 s smoothing, no pumping
        this.backoff += (target - this.backoff) * a;

        if (isFinite(lufsMix) && lufsMix > -60) {
          const want = clamp(lufsIn - lufsMix, -9, 6);
          const b = 1 - Math.exp(-dt / 1.0);
          this.matchDb += (want - this.matchDb) * b;
        }
      }
      this.applyGains(false);
    }

    /** A new song started: Auto Match listens again. */
    resetAutoMatch() {
      this.autoMatch.reset();
      this.resetBass();
    }

    /**
     * Keeps a slow average of the input spectrum and works out how full the bass already is:
     * the 63 + 125 Hz octaves compared with Auto Match's "good master" curve (0 = like a good master,
     * below 0 = thinner, above 0 = more bass). null until about 4 s of music has been heard.
     */
    measureBass(bins, dt) {
      const n = bins.length;
      if (!this.bassPow || this.bassPow.length !== n) { this.bassPow = new Float64Array(n); this.bassSecs = 0; }
      this.bassSecs += dt;
      const w = this.bassSecs <= 4 ? dt / this.bassSecs : 1 - Math.exp(-dt / 15);
      for (let i = 0; i < n; i++) {
        const v = bins[i];
        this.bassPow[i] += ((isFinite(v) ? Math.pow(10, v / 10) : 0) - this.bassPow[i]) * w;
      }
      if (this.bassSecs < 4) { this.bassFull = null; return; }
      const d = E.autoMatch.analyse(this.bassPow, this.ctx.sampleRate / this.specIn.fftSize, 'speaker').deviation;
      this.bassFull = (d[63] + d[125]) / 2;
    }

    /** A new song: forget the bass measurement. */
    resetBass() { this.bassPow = null; this.bassSecs = 0; this.bassFull = null; }

    /** Loudness of the track itself (measured loudness with the video's volume slider undone). */
    trackLufs() {
      const l = this.winIn.lufs();
      if (!isFinite(l) || this.volumeDb === null) return null;
      return l - this.volumeDb;
    }

    /** Before/after spectrum in `bands` steps from 30 Hz to 16 kHz (log spaced), in dB. */
    getSpectrum(bands) {
      bands = bands || 48;
      this.specIn.getFloatFrequencyData(this.specBufIn);
      this.specOut.getFloatFrequencyData(this.specBufOut);
      const binHz = this.ctx.sampleRate / this.specIn.fftSize;
      return { before: logBands(this.specBufIn, binHz, bands), after: logBands(this.specBufOut, binHz, bands) };
    }

    getMeters() {
      const fin = (v) => (isFinite(v) ? Math.round(v * 10) / 10 : null);
      const lufsIn = this.winIn.lufs();
      const t = this.trackLufs();
      return {
        inPeakDb: fin(this.inPeakDb),
        outPeakDb: fin(this.outPeakDb),
        lufsIn: t === null ? null : fin(t),
        plr: fin(this.winIn.peakDb() - lufsIn),
        backoff: Math.round((this.settings.respect ? this.backoff : 0) * 100),
        matchDb: fin(this.settings.match ? this.matchDb : 0),
        limiterGr: fin(this.limiter.reduction),
        limiterMode: this.limiter.mode, // 'pro', 'basic' or 'loading'
        bassMode: this.bass.mode,
        compMode: this.glue.mode,
        autoMatch: this.autoMatch.report(),
        effectiveMix: Math.round(this.effectiveMix * 100),
        punchGr: fin(this.punch.reduction),
        effectivePunch: Math.round((this.effectivePunch || 0) * 100),
        bassLayerDb: this.bassLayerDb === null || this.bassLayerDb === undefined ? null : fin(this.bassLayerDb),
        bassFull: this.bassFull === null || this.bassFull === undefined ? null : fin(this.bassFull),
        signal: isFinite(this.inPeakDb) && this.inPeakDb > -60
      };
    }
  }

  ML.LoungeEngine = LoungeEngine;
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
