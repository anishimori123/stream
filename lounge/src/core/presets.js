/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Mastering Lounge - the rooms (presets)
 *
 * Each room is a recipe for the effects:
 *   eq       -> effects/eq/tone-eq        (the room's colour)
 *   comp     -> effects/dynamics/compressor (the room's "glue")
 *   ir, send, revHighpass, revLowpass -> effects/reverb/room-reverb
 *   enhancer -> effects/chains/car-enhancer (Car room only)
 */
(function (ML) {
  'use strict';

  const PRESETS = {
    studio: {
      label: 'Studio',
      blurb: 'A tight, treated room. Polish and a touch of air.',
      ir: { seconds: 0.9, preDelay: 0.008, damping: 0.35, early: 10, earlySpread: 0.035, width: 0.6 },
      send: 1.5, // reverb about 8 dB under the direct sound at 100% wet
      revHighpass: 250,
      revLowpass: 9000,
      eq: { lowFreq: 110, lowGain: 1.0, midFreq: 3200, midGain: 0.8, midQ: 0.8, highFreq: 11000, highGain: 1.5 },
      comp: { threshold: -20, ratio: 1.6, attack: 0.03, release: 0.25, knee: 10 }
    },
    club: {
      label: 'Club',
      blurb: 'Warm low end, a bit of room. Late night at the bar.',
      ir: { seconds: 1.5, preDelay: 0.015, damping: 0.55, early: 14, earlySpread: 0.06, width: 0.8 },
      send: 1.35, // about 7 dB under
      revHighpass: 180,
      revLowpass: 6500,
      eq: { lowFreq: 70, lowGain: 3.0, midFreq: 450, midGain: -1.2, midQ: 0.9, highFreq: 10000, highGain: 0.8 },
      comp: { threshold: -22, ratio: 2.0, attack: 0.02, release: 0.18, knee: 8 }
    },
    hall: {
      label: 'Hall',
      blurb: 'A big concert hall. Long, smooth, open.',
      ir: { seconds: 3.2, preDelay: 0.028, damping: 0.4, early: 18, earlySpread: 0.09, width: 1.0 },
      send: 1.15, // about 5 dB under: big and obvious
      revHighpass: 300,
      revLowpass: 7500,
      eq: { lowFreq: 120, lowGain: 0.0, midFreq: 2500, midGain: 0.5, midQ: 0.7, highFreq: 12000, highGain: 1.0 },
      comp: { threshold: -24, ratio: 1.4, attack: 0.04, release: 0.35, knee: 12 }
    },
    car: {
      label: 'Car',
      blurb: 'Makes small car speakers sound big: bass you feel, clear vocals, wide top.',
      ir: { seconds: 0.35, preDelay: 0.002, damping: 0.7, early: 16, earlySpread: 0.008, width: 0.45 },
      send: 0.9, // short, close cabin reflections (about 9 dB under the direct sound)
      revHighpass: 200,
      revLowpass: 5000,
      // Tight sub: clean up rumble under 28 Hz, boost 40-70 Hz, take mud out at 250 Hz, lift vocals at 3 kHz.
      eq: { hpFreq: 28, lowFreq: 65, lowGain: 5.0, midFreq: 250, midGain: -2.5, midQ: 1.0,
        mid2Freq: 3000, mid2Gain: 1.5, mid2Q: 0.9, highFreq: 10000, highGain: 0.5 },
      comp: { threshold: -22, ratio: 3, attack: 0.02, release: 0.15, knee: 6 },
      enhancer: true // bass harmonics, 3-band compression, exciter, mono bass + wider stereo
    }
  };

  ML.core.presets = PRESETS;
  ML.PRESETS = PRESETS;
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
