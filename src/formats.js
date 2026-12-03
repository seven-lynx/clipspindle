// The three files a project is made of, and the two closed lists they carry.
//
// `docs/formats.md` is the other half of this same fact: the prose a person reads, and the arrays a
// caller checks against. `test/formats.test.js` fails when the two disagree, in either direction, so
// neither one is the only copy.
//
// This module reads no file and no flag. `src/` is the engine, the CLI is one caller of it, and a
// future GUI is a second caller rather than a second pipeline.

/**
 * The version stamped into each of the three project files this release writes. A reader that
 * meets a higher number has met a project from a newer ClipSpindle and should say so rather than
 * guess at the missing fields.
 */
export const SCHEMA_VERSION = 1;

/**
 * What a scene's `visual.type` may be - every way a scene can be filled with something.
 *
 * Each one names media that lives under `assets/` by project-relative path, except `placeholder`:
 * that is the deliberately empty scene, which renders its on-screen text and carries no media yet.
 */
export const VISUAL_TYPES = Object.freeze([
  'generated_video',
  'generated_image',
  'source_video',
  'screen_recording',
  'title_card',
  'graphic',
  'placeholder',
]);

/**
 * What a scene's `visual.status` may be, in lifecycle order.
 *
 *   planned -> queued -> generating -> ready
 *                                 \-> failed
 *   needs_review sits beside ready: a file exists and a person has not approved it yet.
 *
 * `stale` is not the absence of an asset. The file is there, and the scene has moved since it was
 * made - a new prompt, a new duration, a new source - so there is work for a regeneration to do and
 * throwing the old file away would lose the thing that work is compared against.
 */
export const ASSET_STATES = Object.freeze([
  'planned',
  'queued',
  'generating',
  'ready',
  'stale',
  'failed',
  'needs_review',
]);
