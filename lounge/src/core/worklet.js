/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - AudioWorklet loader
 *
 * Some effects need their own code running on the audio thread (an "AudioWorklet"),
 * for example the Pro Limiter. This loads such a file once per audio context.
 *
 * Where files come from:
 *   - in the extension: chrome.runtime.getURL(path)  (the file must be in web_accessible_resources)
 *   - in tests: ML.core.worklet.files[path] (a blob: address made by the test runner)
 */
(function (ML) {
  'use strict';
  const loaded = new WeakMap(); // ctx -> { path: Promise }

  function url(path) {
    const w = ML.core.worklet;
    if (w.files[path]) return w.files[path];
    const rt = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL;
    return rt ? chrome.runtime.getURL(path) : path;
  }

  /** Resolves when the file is loaded; rejects if this page or browser does not allow it. */
  function load(ctx, path) {
    if (!ctx.audioWorklet) return Promise.reject(new Error('AudioWorklet not supported'));
    let m = loaded.get(ctx);
    if (!m) { m = {}; loaded.set(ctx, m); }
    if (!m[path]) m[path] = ctx.audioWorklet.addModule(url(path));
    return m[path];
  }

  ML.core.worklet = { files: {}, url, load };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
