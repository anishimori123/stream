/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - settings (what the popup saves, what the engine reads)
 */
(function (ML) {
  'use strict';

  const SETTINGS_VERSION = 5;
  const DEFAULT_SETTINGS = {
    version: SETTINGS_VERSION,
    enabled: true, preset: 'studio', mix: 50, match: true, respect: true,
    eqOn: true, eqLF: 0, eqLMF: 0, eqHMF: 0, eqHF: 0,
    // Punch: a parallel ("New York") compressor. The original stays, a squeezed copy is added on top.
    punchOn: true, punch: 30,
    compThreshold: -24, compRatio: 4, compAttack: 25, compRelease: 150, compMakeup: 0,
    // Car check: hear the sound the way car speakers in a closed cabin play it.
    carCheck: false, roadNoise: false,
    // Bass ("woofer without a woofer"): overtones so small speakers seem to play deep bass.
    bassOn: false, bassSub: 50, bassSize: 'small',
    // Auto Match: listens to the song and gently fixes tone, dynamics and level. Output: 'speaker' or 'car'.
    autoMatch: false, output: 'speaker'
  };

  // Ranges for the Punch compressor controls (used by the popup sliders too).
  const COMP_RANGES = {
    compThreshold: { min: -48, max: 0, step: 1, unit: 'dB', label: 'Threshold' },
    compRatio: { min: 1, max: 20, step: 0.5, unit: ':1', label: 'Ratio' },
    compAttack: { min: 1, max: 100, step: 1, unit: 'ms', label: 'Attack' },
    compRelease: { min: 30, max: 1000, step: 10, unit: 'ms', label: 'Release' },
    compMakeup: { min: -6, max: 12, step: 0.5, unit: 'dB', label: 'Makeup' }
  };

  // "Respect the Master" never takes away more than half of the effect, so the room is always audible.
  const MAX_BACKOFF = 0.5;

  /** Fill in missing settings; settings saved by v0.1 get the stronger default mix once. */
  function migrateSettings(stored) {
    const out = Object.assign({}, DEFAULT_SETTINGS, stored || {});
    let changed = false;
    if (!stored || stored.version !== SETTINGS_VERSION) {
      if (!stored || !stored.version || stored.version < 2) out.mix = DEFAULT_SETTINGS.mix;
      out.version = SETTINGS_VERSION;
      changed = true;
    }
    return { settings: out, changed };
  }

  ML.core.settings = { SETTINGS_VERSION, DEFAULT_SETTINGS, COMP_RANGES, MAX_BACKOFF, migrateSettings };
  Object.assign(ML, { DEFAULT_SETTINGS, COMP_RANGES, MAX_BACKOFF, migrateSettings });
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
