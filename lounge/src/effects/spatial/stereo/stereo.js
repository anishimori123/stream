/* Mastering Lounge - Copyright © 2026 Atsushi Alex Nishimori. All rights reserved. See LICENSE. */
/*
 * Effect: Stereo (width and mono)
 * Category: Spatial
 *
 *   width(w):  L' = a*L + b*R,  R' = a*R + b*L   with a = (1+w)/2, b = (1-w)/2
 *              w = 0 mono, 1 unchanged, > 1 wider
 *   width(w, { from: Hz }):  frequency-aware ("pro") width, in mid/side:
 *              M = (L+R)/2 ─────────────────────────────┐ L' = M + S'
 *              S = (L-R)/2 ─ high shelf at `from`, w x ─┘ R' = M - S'
 *              Only the side above `from` changes, so the bass and low mids keep their punch
 *              in the centre, and the mono sum (L'+R' = L+R) is exactly the same: nothing
 *              disappears when a phone, a club or a car plays it in mono.
 *   mono():    folds left and right into one centred channel
 */
(function (ML) {
  'use strict';
  const { gain } = ML.core.dsp;

  function width(ctx, w, opts) {
    if (opts && opts.from) return widthAbove(ctx, w, opts.from);
    const input = gain(ctx, 1);
    const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    const a = (1 + w) / 2, b = (1 - w) / 2;
    input.connect(split);
    const lL = gain(ctx, a), rL = gain(ctx, b), rR = gain(ctx, a), lR = gain(ctx, b);
    split.connect(lL, 0).connect(merge, 0, 0); split.connect(rL, 1).connect(merge, 0, 0);
    split.connect(rR, 1).connect(merge, 0, 1); split.connect(lR, 0).connect(merge, 0, 1);
    return { input, output: merge };
  }

  function widthAbove(ctx, w, from) {
    const input = gain(ctx, 1);
    const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    input.channelCount = 2; input.channelCountMode = 'explicit'; input.channelInterpretation = 'speakers';
    input.connect(split);
    const mid = gain(ctx, 1), side = gain(ctx, 1);
    split.connect(gain(ctx, 0.5), 0).connect(mid);
    split.connect(gain(ctx, 0.5), 1).connect(mid);
    split.connect(gain(ctx, 0.5), 0).connect(side);
    split.connect(gain(ctx, -0.5), 1).connect(side);
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf'; shelf.frequency.value = from; shelf.gain.value = 20 * Math.log10(Math.max(1e-3, w));
    side.connect(shelf);
    const neg = gain(ctx, -1);
    mid.connect(merge, 0, 0); shelf.connect(merge, 0, 0);
    mid.connect(merge, 0, 1); shelf.connect(neg).connect(merge, 0, 1);
    return { input, output: merge, shelf };
  }

  function mono(ctx) {
    const n = gain(ctx, 1);
    n.channelCount = 1; n.channelCountMode = 'explicit'; n.channelInterpretation = 'speakers';
    return { input: n, output: n };
  }

  ML.effects.stereo = { width, mono };
})((typeof window !== 'undefined' ? window : globalThis).MasteringLounge);
