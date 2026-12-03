// Lounge sound: runs the player's sound through the Mastering Lounge engine (Car room)
// before it goes to the speakers or the car's Bluetooth.
//
// How it works, in short:
//   <audio> ─▶ Web Audio (the browser's built-in sound mixer) ─▶ Mastering Lounge engine ─▶ speakers / Bluetooth
//
// Two rules from the browser we must respect:
//   1. Once an <audio> is plugged into Web Audio, its sound ONLY comes out through Web Audio.
//   2. Web Audio may only touch sound from another website if that website allows it ("CORS").
//      If it doesn't, the browser hands us silence.
// So before plugging in a streamed episode, we ask its server first. Saved episodes and your own
// mixtape files are on the device, so they always work.
(() => {
  const ML = window.MasteringLounge;
  const KEY = "stream.lounge.on";
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  // The extension's Car room, plus Auto Match aimed at car speakers (podcasts are mixed very differently).
  const SETTINGS = { preset: "car", autoMatch: true, output: "car" };

  // Worklets (code that runs on the audio thread) live under lounge/ in this app.
  if (ML) {
    for (const p of [
      "src/effects/bass/bass-enhancer/bass-enhancer-worklet.js",
      "src/effects/dynamics/compressor/compressor-worklet.js",
      "src/effects/dynamics/limiter/limiter-worklet.js",
    ]) ML.core.worklet.files[p] = "lounge/" + p;
  }

  let ctx = null, bus = null, engine = null, timer = null;

  // Phones get the LIGHT engine. The full Mastering Lounge engine uses about 25% of a fast PC's
  // processor just for sound; a phone can't keep up, so the sound gets choppy.
  const isPhone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const LIGHT = isPhone || load("stream.lounge.light", false);

  /**
   * Light Car room: the same recipe as Mastering Lounge's Car room, built only from the browser's
   * own fast building blocks (no add-on audio code, no reverb, no meters). About 1/20 of the work.
   *
   *   in ─┬─ bypass (OFF) ─────────────────────────────────────────────────────────────────┐
   *       └─ cut rumble <28 Hz ─ bass +4.5 dB @65 ─ mud -2.5 dB @250 ─ voice +1.5 dB @3k ─ air ─┤
   *            └─ bass overtones (so small speakers "play" deep bass) ──────────────────┘ glue comp ─ limiter ─ out
   */
  function lightEngine(ctx, input, dest) {
    const f = (type, freq, gainDb = 0, Q = 0.707) => {
      const n = ctx.createBiquadFilter();
      n.type = type; n.frequency.value = freq; n.gain.value = gainDb; n.Q.value = Q;
      return n;
    };
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    const bypass = g(0), wet = g(1);
    input.connect(bypass).connect(dest);

    const eq = [f("highpass", 28), f("lowshelf", 65, 4.5), f("peaking", 250, -2.5, 1.0), f("peaking", 3000, 1.5, 0.9), f("highshelf", 10000, 1.5)];
    input.connect(eq[0]);
    for (let i = 1; i < eq.length; i++) eq[i - 1].connect(eq[i]);

    // Bass overtones: take the bass, gently distort it, keep only the new higher tones.
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const x = (i / 511.5) - 1; curve[i] = Math.tanh(2.5 * x) / Math.tanh(2.5); }
    shaper.curve = curve;
    const bassIn = f("lowpass", 110), bassOut = f("bandpass", 180, 0, 0.8), bassAmt = g(0.35);
    input.connect(bassIn).connect(shaper).connect(bassOut).connect(bassAmt);

    // Glue: the Car room's compressor (3:1), then make-up gain.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22; comp.ratio.value = 3; comp.attack.value = 0.02; comp.release.value = 0.15; comp.knee.value = 6;
    eq[eq.length - 1].connect(comp);
    bassAmt.connect(comp);
    const makeup = g(Math.pow(10, 3 / 20));

    // Safety limiter: fast and hard, a little under full scale so Bluetooth never clips.
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -2; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1; lim.knee.value = 0;
    comp.connect(makeup).connect(lim).connect(g(0.89)).connect(wet).connect(dest); // 0.89 = -1 dB of headroom

    const fade = (param, v) => { const t = ctx.currentTime; param.cancelScheduledValues(t); param.setValueAtTime(param.value, t); param.linearRampToValueAtTime(v, t + 0.04); };
    return {
      light: true,
      setSettings(s) { if ("enabled" in s) { fade(bypass.gain, s.enabled ? 0 : 1); fade(wet.gain, s.enabled ? 1 : 0); } },
      getMeters: () => ({ light: true, compGr: comp.reduction, limiterGr: lim.reduction }),
    };
  }
  const plugged = new WeakSet();
  const okCache = new Map(); // url -> true/false (does the server allow Web Audio?)

  const supported = () => !!(ML && window.AudioContext);
  const isOn = () => supported() && load(KEY, true);

  function ensureEngine() {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: "playback" }); // "playback" = steadier sound, uses less battery
      bus = ctx.createGain();
      if (LIGHT) {
        engine = lightEngine(ctx, bus, ctx.destination);
        engine.setSettings({ enabled: isOn() });
      } else {
        engine = new ML.LoungeEngine(ctx, bus, ctx.destination);
        engine.setSettings(Object.assign({}, ML.DEFAULT_SETTINGS, SETTINGS, { enabled: isOn() }));
        timer = setInterval(() => engine.tick(), 50); // meters + loudness match
      }
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
  }

  // Ask the episode's server if Web Audio may touch it (reads only the first 2 bytes).
  async function serverAllows(url) {
    if (okCache.has(url)) return okCache.get(url);
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 5000);
    let ok = false;
    try {
      const res = await fetch(url, { mode: "cors", headers: { Range: "bytes=0-1" }, signal: ac.signal, cache: "no-store" });
      ok = res.ok || res.status === 206;
      ac.abort(); // we only needed the answer, not the file
    } catch { ok = false; }
    clearTimeout(t);
    okCache.set(url, ok);
    return ok;
  }

  // A brand-new, un-plugged copy of the player (used when a stream can't go through Web Audio).
  function freshCopy(el) {
    const n = el.cloneNode(false);
    n.removeAttribute("src");
    n.removeAttribute("crossorigin");
    el.pause();
    el.removeAttribute("src");
    el.load();
    el.replaceWith(n);
    return n;
  }

  /**
   * Called right before the player gets a new source.
   * Returns { el, lounge } where el is the <audio> to use (it may be a new one) and
   * lounge is true / false / "blocked" (this show's server doesn't allow it).
   */
  async function prepare(el, src) {
    const local = /^blob:/.test(src);
    const want = isOn();
    const allowed = local || (want && navigator.onLine && (await serverAllows(src)));

    if (plugged.has(el) && !allowed) {
      // Plugged players can't play this source (it would be silent), so use a fresh one.
      el = freshCopy(el);
    }
    if (allowed && (want || plugged.has(el))) {
      if (!local) el.crossOrigin = "anonymous"; else el.removeAttribute("crossorigin");
      if (!plugged.has(el)) {
        try {
          ensureEngine();
          ctx.createMediaElementSource(el).connect(bus);
          plugged.add(el);
        } catch (err) {
          console.warn("[Lounge] could not plug in", err);
        }
      } else ensureEngine();
    } else {
      el.removeAttribute("crossorigin");
    }
    const lounge = !want ? false : plugged.has(el) ? true : "blocked";
    return { el, lounge };
  }

  /** Flip ON/OFF. Returns true if the current player needs a restart to apply it. */
  function setOn(on, el) {
    save(KEY, !!on);
    if (engine) engine.setSettings({ enabled: !!on }); // true bypass when OFF, no gap in the sound
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return !!on && el && !plugged.has(el) && !!el.currentSrc;
  }

  // Keep the sound engine awake when you tap play again (Chrome pauses it after a while).
  document.addEventListener("play", () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);

  window.Lounge = {
    supported, isOn, setOn, prepare,
    isPlugged: (el) => plugged.has(el),
    isLight: () => LIGHT,
    _lightEngine: lightEngine, // for testing
    meters: () => (engine ? engine.getMeters() : null), // for testing: levels in and out of the engine
  };
})();
