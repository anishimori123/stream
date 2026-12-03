/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Auto Match (listens to the song, then gently fixes what is clearly off)
 * Category: Mastering
 *
 *   in ─┬─ (off) ───────────────────────────────────────────────────────────── out
 *       └─ (on)  Bass shelf ─ Mud bell ─ Presence bell ─ Air shelf ─ Comp ──── out
 *   + Level (a separate gain the engine puts just before the limiter)
 *
 * 1. LISTEN (4 seconds of music): the song's tone balance in octave bands, where the top end stops
 *    (old or low-quality uploads are cut off at 11-15 kHz), how dynamic it is (PLR) and how loud.
 * 2. COMPARE with a "good master" target curve (a little different for SPEAKER and CAR output).
 * 3. FIX GENTLY: only differences bigger than 1.5 dB count, only 60% of the rest is corrected, and never
 *    more than 4 dB. A well-mastered song gets (almost) nothing. A cut-off top end gets at most +1.5 dB air
 *    (boosting where there is no music only adds hiss). A very uneven song gets up to 2:1 compression.
 *    A quiet song is lifted toward -14 LUFS (YouTube's normal loudness), at most +6 dB, never turned down.
 * 4. KEEP LISTENING slowly (15 s memory), and start over when a new video loads.
 */
(function (ML) {
  'use strict';
  const { gain, biquad, setParam, fadeExact, clamp, dbToGain } = ML.core.dsp;

  const LISTEN_S = 4;          // music needed before the first correction
  const MEMORY_S = 15;         // after that, slow updates
  const CENTERS = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  // "Good master" balance per octave band (dB, relative). A starting point to tune by ear.
  const TARGET = { 63: 0, 125: 0, 250: -2.5, 500: -4.5, 1000: -6.5, 2000: -8.5, 4000: -10.5, 8000: -13.5, 16000: -19 };
  const OUTPUTS = {
    // Laptop, Bluetooth speakers, headphones: the plain target.
    speaker: { label: 'Speaker', delta: {} },
    // Car: the closed cabin already pushes up the deep bass, and the seats soak up the top.
    car: { label: 'Car', delta: { 63: -2, 125: -1.5, 8000: 1, 16000: 1.5 } }
  };
  const DEADBAND = 1.5, STRENGTH = 0.6, MAX_EQ = 4, LIMITED_AIR = 1.5;
  const LEVEL_TARGET = -14, LEVEL_MAX = 6;
  const BAND_NAMES = ['low', 'mud', 'presence', 'air'];

  function correction(d) {
    const over = Math.max(0, Math.abs(d) - DEADBAND);
    return clamp(-Math.sign(d) * over * STRENGTH, -MAX_EQ, MAX_EQ);
  }

  function target(output) {
    const delta = (OUTPUTS[output] || OUTPUTS.speaker).delta;
    const t = {};
    for (const c of CENTERS) t[c] = TARGET[c] + (delta[c] || 0);
    return t;
  }

  /**
   * Works out the corrections from a long-term average spectrum (linear power per FFT bin).
   * Pure maths, no audio: easy to test.
   */
  function analyse(pow, binHz, output) {
    const nyq = binHz * pow.length;
    const energy = (lo, hi) => {
      let e = 0;
      const i1 = Math.max(1, Math.floor(lo / binHz)), i2 = Math.min(pow.length - 1, Math.ceil(hi / binHz));
      for (let i = i1; i < i2; i++) e += pow[i];
      return e;
    };
    // Where does the top end stop? Highest frequency still within 50 dB of the 4-8 kHz level.
    const meanPow = (lo, hi) => { const i1 = Math.floor(lo / binHz), i2 = Math.ceil(hi / binHz); return energy(lo, hi) / Math.max(1, i2 - i1); };
    const refDb = 10 * Math.log10(meanPow(4000, 8000) + 1e-30);
    let cutoffHz = 8000;
    const top = Math.min(20000, nyq * 0.95);
    for (let i = Math.floor(top / binHz); i * binHz > 8000; i--) {
      let e = 0; for (let k = -3; k <= 3; k++) e += pow[i + k] || 0;
      if (10 * Math.log10(e / 7 + 1e-30) > refDb - 50) { cutoffHz = i * binHz; break; }
    }
    const limited = cutoffHz < 15000;

    const t = target(output);
    const dev = {};
    for (const c of CENTERS) {
      const hi = Math.min(c * Math.SQRT2, top);
      dev[c] = 10 * Math.log10(energy(c / Math.SQRT2, hi) + 1e-30) - t[c];
    }
    const ref = (dev[500] + dev[1000] + dev[2000]) / 3;
    const d = {}; for (const c of CENTERS) d[c] = dev[c] - ref;
    const airDev = cutoffHz > 13000 ? (d[8000] + d[16000]) / 2 : d[8000];
    const eq = {
      low: correction((d[63] + d[125]) / 2),
      mud: correction(d[250]),
      presence: correction(d[4000]),
      air: correction(airDev)
    };
    if (limited) eq.air = Math.min(eq.air, LIMITED_AIR);
    return { eq, cutoffHz: Math.round(cutoffHz), limited, deviation: d };
  }

  function create(ctx) {
    const input = gain(ctx, 1);
    const output = gain(ctx, 1);
    const offG = gain(ctx, 1), onG = gain(ctx, 0);
    input.connect(offG).connect(output);

    const filters = {
      low: biquad(ctx, 'lowshelf', 100, 0.7, 0),
      mud: biquad(ctx, 'peaking', 300, 0.9, 0),
      presence: biquad(ctx, 'peaking', 3000, 0.8, 0),
      air: biquad(ctx, 'highshelf', 9000, 0.7, 0)
    };
    const comp = ML.effects.compressor.create(ctx, { threshold: 0, ratio: 1, attack: 0.02, release: 0.25, knee: 8, detector: 'rms', scHpf: 60, autoRelease: true });
    input.connect(filters.low).connect(filters.mud).connect(filters.presence).connect(filters.air).connect(comp.input);
    comp.output.connect(onG).connect(output);
    const level = gain(ctx, 1);

    // Measurements
    let pow = null, seconds = 0, kSum = 0, kN = 0, peak = 0;
    let state = 'off', enabled = false, out = 'speaker', result = null;
    const applied = { low: 0, mud: 0, presence: 0, air: 0, ratio: 1, threshold: 0, levelDb: 0 };

    function reset() {
      pow = null; seconds = 0; kSum = 0; kN = 0; peak = 0; result = null;
      state = enabled ? 'listening' : 'off';
      applyNow(false, true);
    }

    function applyNow(instant, zero) {
      const tc = 1.0; // corrections glide in over about a second
      for (const k of BAND_NAMES) {
        const v = zero || !result ? 0 : result.eq[k];
        applied[k] = v;
        setParam(ctx, filters[k].gain, v, instant, tc);
      }
      const ratio = zero || !result ? 1 : result.ratio;
      const thr = zero || !result ? 0 : result.threshold;
      applied.ratio = ratio; applied.threshold = thr;
      comp.set({ threshold: thr, ratio }, instant, tc);
      const lv = zero || !result ? 0 : result.levelDb;
      applied.levelDb = lv;
      setParam(ctx, level.gain, dbToGain(lv), instant, tc);
    }

    const api = {
      input, output, level, filters, comp,
      /** Turn on/off and choose the output. */
      set(p, instant) {
        if (p.output && OUTPUTS[p.output] && p.output !== out) {
          out = p.output;
          if (result && pow) { Object.assign(result, analyse(pow, result.binHz, out)); applyNow(instant); }
        }
        const on = !!p.on;
        if (on !== enabled) {
          enabled = on;
          fadeExact(ctx, onG.gain, on ? 1 : 0, instant, 0.08);
          fadeExact(ctx, offG.gain, on ? 0 : 1, instant, 0.08);
          if (on) { state = result ? 'matched' : 'listening'; applyNow(instant, !result); }
          else { state = 'off'; applyNow(instant, true); }
        }
      },
      /** New song: forget the old measurements and listen again. */
      reset,
      /**
       * Called by the engine about every 50 ms.
       * @param m {bins (dB per FFT bin), binHz, gated (music is playing), kMs (K-weighted power), peak, dt, volumeDb}
       */
      update(m) {
        if (!enabled || !m.gated) return;
        const n = m.bins.length;
        if (!pow || pow.length !== n) pow = new Float64Array(n);
        seconds += m.dt;
        // First LISTEN_S seconds: plain average. After that: slow moving average.
        const w = seconds <= LISTEN_S ? m.dt / seconds : 1 - Math.exp(-m.dt / MEMORY_S);
        for (let i = 0; i < n; i++) {
          const v = m.bins[i];
          const p = isFinite(v) ? Math.pow(10, v / 10) : 0;
          pow[i] += (p - pow[i]) * w;
        }
        kSum += (m.kMs - kSum) * w; kN++;
        peak = Math.max(m.peak, peak * Math.exp(-m.dt / 30)); // loudest peak, slowly forgotten
        if (seconds < LISTEN_S) return;

        const a = analyse(pow, m.binHz, out);
        const lufs = -0.691 + 10 * Math.log10(kSum + 1e-30);       // in the input's own level
        const plr = 20 * Math.log10(peak + 1e-30) - lufs;
        // Very uneven (old, very dynamic) recordings: gentle compression, up to 2:1.
        const ratio = 1 + clamp((plr - 14) / 6, 0, 1);
        const trackLufs = m.volumeDb === null || m.volumeDb === undefined ? null : lufs - m.volumeDb;
        const levelDb = trackLufs === null ? 0 : clamp(LEVEL_TARGET - trackLufs, 0, LEVEL_MAX);
        result = Object.assign(a, { binHz: m.binHz, plr, lufs: trackLufs, ratio, threshold: lufs + 4, levelDb });
        state = 'matched';
        applyNow(false);
      },
      report() {
        return {
          state, output: out,
          progress: Math.min(1, seconds / LISTEN_S),
          eq: { low: applied.low, mud: applied.mud, presence: applied.presence, air: applied.air },
          ratio: applied.ratio, levelDb: applied.levelDb,
          cutoffHz: result ? result.cutoffHz : null, limited: result ? result.limited : false,
          plr: result ? result.plr : null, lufs: result ? result.lufs : null
        };
      },
      get state() { return state; }
    };
    return api;
  }

  ML.effects.autoMatch = { create, analyse, target, correction, OUTPUTS, CENTERS, LISTEN_S };
  ML.OUTPUTS = OUTPUTS;
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
