/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - shared namespace
 *
 * Every file adds itself to one global object, so files can be loaded one after another
 * (content script list in manifest.json, popup <script> tags, tests) without a build step.
 *
 *   MasteringLounge.core     shared helpers (DSP math, settings, presets, meters)
 *   MasteringLounge.effects  one entry per effect folder in src/effects/
 */
(function (global) {
  'use strict';
  const ML = global.MasteringLounge || (global.MasteringLounge = {});
  ML.core = ML.core || {};
  ML.effects = ML.effects || {};
})(typeof window !== 'undefined' ? window : globalThis);
