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
 *
 * `2` is the version that put the cut on the frame grid. The edit data states a start and a length as
 * whole frames, counted at a rate it states beside them, where version `1` stated a start in seconds
 * and left every length to the storyboard. A value that was seconds and became a frame count re-times
 * a project by the rate on the way in, so the difference between the two versions is a reading rather
 * than a field - which is why `convertCut` below exists, and why nothing else does.
 */
export const SCHEMA_VERSION = 2;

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
 * The block a scene carries beside `visual.status: ready`: what the approval was given for.
 *
 * A review is the one fact a person asserts rather than a program produces, so it has to name its
 * object or it is a word about a scene rather than about a film - the gap `docs/formats.md` states
 * under `## Asset states`. Two numbers hold it: the `digest` of the file the scene named, written
 * `sha256:<hex>` so the algorithm travels with the value, and the `bytes` it had. A file whose digest
 * or size differs is not the file that was approved.
 *
 * The check that reads them against a disk is `approvalFor` in `src/project.js`, because this module
 * reads no file: the shape of a stated value is here, and the bytes are there.
 */
export const APPROVAL_KEY = 'approval';

/**
 * An approval as one reading of it: the digest and the size, or `null` for anything else.
 *
 * An approval a person typed by hand and got half right is no approval - a `digest` with no `bytes`
 * could not be held against a file, and a size that is not a whole number of bytes names nothing.
 */
export function approvalValue(value) {
  const digest = value?.digest;
  const bytes = value?.bytes;
  if (typeof digest !== 'string' || digest === '') return null;
  if (!Number.isInteger(bytes) || bytes < 0) return null;
  return { digest, bytes };
}

// The unit the cut is measured in: whole frames, counted at the rate `project.yaml` states.
//
// A cut is placed on a grid, not on a clock. The film is drawn at `output.fps`, every edge handed to
// the encoder is a frame, and a start time held to three decimals is a number no frame sits on: a
// scene of `2.567` seconds is `61.6` frames at `24`, so the length the cut claimed and the length the
// encoder drew were already different, and the caption file written from the cut inherited the
// difference at every join.
//
// So the cut states a whole `start_frame` and a `frames` per scene, both counted at the `fps` it states
// beside them, and the sum that places scene *n* is a sum of integers - which is the whole argument:
// there is nothing left to round at a join. The two functions below are the only places a time and a
// frame count meet, and they meet in one direction each.
//
// `convertCut` is the one conversion allowed, and it is a version's rather than a reader's: a cut at
// `1` stated seconds and no length of its own, so it is given frames once, on the way in.

/** The decimals a report holds a frame time to: milliseconds, which is how a person reads a time. */
const SHOWN_PRECISION = 1000;

/** A frame rate as a reading of a stated value: a positive number, or `null` for anything else. */
export function rateOf(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** A scene's start as the cut states it: a whole number of frames from zero, or `null`. */
export function startFrames(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

/** A scene's length as the cut states it: a whole number of frames above zero, or `null`. */
export function sceneFrames(value) {
  return Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * A time in seconds as whole frames, rounded once.
 *
 * The one place a length or a start becomes an integer, so a project whose durations do not land on
 * the grid loses at most half a frame, here, and never a sliver at each of the joins after it.
 * `null` for a time or a rate that is not one, because a caller with nothing to convert has a
 * finding to report rather than a number to invent.
 */
export function framesOf(seconds, fps) {
  const rate = rateOf(fps);
  if (rate === null) return null;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return null;
  return Math.round(seconds * rate);
}

/** The time a whole number of frames lasts, exactly: `frames / fps`, with nothing rounded. */
export function secondsOf(frames, fps) {
  const rate = rateOf(fps);
  const whole = startFrames(frames);
  if (rate === null || whole === null) return null;
  return whole / rate;
}

/**
 * That time as a report shows it: held to the millisecond, so a reading is not a float tail.
 *
 * A display rather than a measurement - what places a scene is `start_frame`, and what this rounds is
 * only what a person reads and a page sends back. The round trip is lossless at every rate the
 * project can state: a millisecond off a frame time is a fraction of a frame, so writing the shown
 * number back gives the same frame.
 */
export function shownSeconds(frames, fps) {
  const value = secondsOf(frames, fps);
  return value === null ? null : Math.round(value * SHOWN_PRECISION) / SHOWN_PRECISION;
}

/** The rate the cut says its frames are counted at, or `null` when it states none. */
export function cutRate(cut) {
  return rateOf(cut?.fps);
}

/** A scene of `storyboard` by the id a cut names it with, as a length in frames at `fps`. */
function storyboardFrames(storyboard, id, fps) {
  const scenes = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];

  for (const [index, scene] of scenes.entries()) {
    const label = typeof scene?.id === 'string' && scene.id !== '' ? scene.id : `scenes[${index}]`;
    if (label !== id) continue;

    const duration = scene?.duration_seconds;
    const positive = typeof duration === 'number' && Number.isFinite(duration) && duration > 0;
    return positive ? framesOf(duration, fps) : null;
  }

  return null;
}

/**
 * The cut as this build reads it: frames, whatever version wrote the file.
 *
 * A cut at `2` is already frames and comes back as it stands. A cut at `1` - or one a person typed
 * with no version at all - stated `start_seconds` and no length of its own, because a scene's length
 * was the storyboard's to say; it is converted here, once, at the rate the project states, with each
 * scene's `frames` read from the storyboard that file names. A scene the storyboard no longer holds
 * converts its start and no length, which is the skip its readers already report.
 *
 * The conversion is the read's rather than a reader's, and it is why every caller of `readProject`
 * sees one shape: a page, a render and a `validate` report about the same cut cannot disagree about
 * which grid it is on.
 */
export function convertCut({ cut, storyboard, fps } = {}) {
  if (cut === null || cut === undefined) return cut ?? null;
  if (cutRate(cut) !== null) return cut;

  const scenes = Array.isArray(cut.scenes) ? cut.scenes : [];

  return {
    ...cut,
    fps,
    scenes: scenes.map((entry) => {
      const scene = {};
      for (const [key, value] of Object.entries(entry ?? {})) {
        if (key === 'start_seconds') continue;
        scene[key] = value;
      }

      const id = typeof entry?.id === 'string' && entry.id !== '' ? entry.id : null;
      const start = framesOf(entry?.start_seconds, fps);
      const frames = id === null ? null : storyboardFrames(storyboard, id, fps);

      if (start !== null) scene.start_frame = start;
      if (frames !== null) scene.frames = frames;

      return scene;
    }),
  };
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
 * A `ready` scene is one whose approval names the bytes on disk - `APPROVAL_KEY` above - and a `ready`
 * line that carries no approval reads `needs_review`, because a word a person typed is not a fact
 * about a file. Approval is not a fifth state: a file the approval no longer matches is `stale`.
 *
 * `stale` is not the absence of an asset. The file is there, and the scene has moved since it was
 * made - a new prompt, a new duration, a new source, or a file that is not the one the approval named
 * - so there is work for a regeneration to do and throwing the old file away would lose the thing
 * that work is compared against.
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
