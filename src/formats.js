// The three files a project is made of, and the two closed lists they carry.
//
// `docs/formats.md` is the other half of this same fact: the prose a person reads, and the arrays a
// caller checks against. `test/formats.test.js` fails when the two disagree, in either direction, so
// neither one is the only copy.
//
// This module reads no file and no flag. `src/` is the engine, the CLI is one caller of it, and a
// future GUI is a second caller rather than a second pipeline.

/**
 * The version stamped into each of the three project files this release writes.
 *
 * `readProject` compares it, and `docs/formats.md` states the rule beside the number: a file stating
 * a higher version is refused, because a project from a newer ClipSpindle is one to open with that
 * build rather than to rewrite with this build's understanding of the fields it has never seen.
 */
export const SCHEMA_VERSION = 1;

/**
 * The `schema_version` a file states when it is one this build does not read, or `null`.
 *
 * Two cases are not a refusal. A file stating no version at all is a file a person typed, and every
 * writer here stamps one, so it is read as the version this build writes. A version below this
 * build's is read and filled forward, which is only sound while filling is additive.
 *
 * A value that is not a whole number - a word, a fraction - is no version a comparison can hold, so
 * it is read as none stated: the rule `src/status.js` already keeps for the same field, where a
 * version that is not a number is reported as unset rather than printed as the file spells it.
 */
export function unsupportedVersion(data) {
  const stated = data?.schema_version;
  return Number.isInteger(stated) && stated > SCHEMA_VERSION ? stated : null;
}

/**
 * The key a rewritten file uses to say which writing of itself it replaced.
 *
 * One bump per write, from `1`: a caller reads the number, states it back, and a write naming one the
 * file has moved past is refused rather than laid on top. Each file's section of `docs/formats.md`
 * states what bumps it and what a refusal means, and `test/timeline.test.js` holds the two writers
 * to it.
 */
export const REVISION_KEY = 'revision';

/** A revision as one reading of it: a whole number from `1`, or `null` for anything else. */
export function revisionValue(value) {
  return Number.isInteger(value) && value >= 1 ? value : null;
}

/**
 * The revision a file states, or `null` when it states none.
 *
 * Absence is not a fault: it is a file written before the key existed, or one a person typed, or a
 * cut an `assemble` rebuilt from the assets, which is a schedule no reader has held.
 */
export function revisionOf(data) {
  return revisionValue(data?.[REVISION_KEY]);
}

/** The revision a write stamps: one past the one the file holds, or the first of a file holding none. */
export function bumpedRevision(data) {
  return (revisionOf(data) ?? 0) + 1;
}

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
