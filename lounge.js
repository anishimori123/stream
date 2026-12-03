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
  const plugged = new WeakSet();
  const okCache = new Map(); // url -> true/false (does the server allow Web Audio?)

  const supported = () => !!(ML && window.AudioContext);
  const isOn = () => supported() && load(KEY, true);

  function ensureEngine() {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: "playback" }); // "playback" = steadier sound, uses less battery
      bus = ctx.createGain();
      engine = new ML.LoungeEngine(ctx, bus, ctx.destination);
      engine.setSettings(Object.assign({}, ML.DEFAULT_SETTINGS, SETTINGS, { enabled: isOn() }));
      timer = setInterval(() => engine.tick(), 50); // meters + loudness match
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
    meters: () => (engine ? engine.getMeters() : null), // for testing: levels in and out of the engine
  };
})();
