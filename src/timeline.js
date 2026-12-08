// The timeline: the rough cut as rows a person reorders and retimes, written back into
// `edit/rough-cut.yaml` - the edit data `preview`, `export` and the interface all read.
//
// Six decisions hold the module together:
//
//   the file is the film      `src/render.js` walks `scenes` in file order and starts each scene at
//                             its own `start_frame`, so the order of those entries *is* the order
//                             of the film and that number *is* the frame the scene begins on. A
//                             reorder is the same ids in a new order and a retime is one number; both
//                             are written as the cut states them, and no second schedule is computed.
//   a start is a frame        a scene begins on a whole frame counted at the `fps` the cut states, so
//                             a reorder or a retime places an integer and the schedule is a sum of
//                             integers: there is no rounding at a join for two writers to disagree
//                             about. The seconds a page and a terminal read are `shownSeconds` of that
//                             grid - a reading, never the number the film is placed on - which is why a
//                             start read to the millisecond and written back is the same frame.
//   a scene is assembled      which scenes a cut holds is `src/assemble.js`'s decision - an asset
//                             that is on disk, a scene that states a length - so the timeline moves
//                             the scenes the cut was given and refuses one it does not hold. The
//                             scenes a cut left out are reported by id, and the reason for each is
//                             `assemble`'s report to give rather than a second opinion formed here.
//   length is the storyboard's `docs/formats.md` keeps a start frame and a transition in the cut and
//                             what a scene holds, and for how long, in the storyboard. Retiming is
//                             `start_frame` and never a length: a `frames` in the file is the
//                             storyboard's `duration_seconds` at the cut's rate, so a scene that should
//                             last longer is a storyboard edit and an `assemble`, while a scene stating
//                             no length at all is a row this module reports rather than one it invents
//                             a number for.
//   the author's blocks       every block the cut does not own - `audio`, `captions`, whatever a
//                             later step adds - is printed back untouched, the rule `assembleProject`
//                             keeps: the file is the person's edit data, and reordering a film is
//                             not rewriting the mix under it.
//   a write names what it read
//                             the cut carries a `revision`, a caller states the one it read, and a
//                             write naming another - or naming none once the file states one - is
//                             refused rather than laid on top. Two writers and one file is a person's
//                             own mistake, and it reads like one instead of like a drag that vanished.
//   a state, not a failure    a project with no cut reports no scene instead of throwing, because
//                             "nothing assembled yet" is a state the interface draws from data.
//                             Only an edit the cut cannot honour refuses, and that sentence names
//                             the file and the scene the way a `validate` finding does.
//
// This module reads no flag and no `process.argv`, for the reason `src/assemble.js` gives: the
// command line is one caller of the engine and the interface is another, not a second pipeline.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { CUT_TRANSITION, OPENING_TRANSITION, TRANSITIONS } from './assemble.js';
import { previewProject } from './export.js';
import {
  REVISION_KEY,
  SCHEMA_VERSION,
  bumpedRevision,
  framesOf,
  rateOf,
  revisionOf,
  revisionValue,
  sceneFrames,
  shownSeconds,
  startFrames,
} from './formats.js';
import { ROUGH_CUT_FILE, STORYBOARD_FILE, readProject, sceneLabel } from './project.js';
import { DEFAULT_RENDERER } from './render.js';
import { stringify } from './yaml.js';

/**
 * The keys this module writes. Every other block in the file is the author's and is printed back.
 *
 * The same `src/assemble.js` owns, and the revision and the rate with them: a number describing the
 * schedule this module just replaced is one it states for itself rather than carries forward, and a
 * grid is the project's rather than a value a cut may bring with it.
 */
const OWNED_KEYS = Object.freeze(['schema_version', REVISION_KEY, 'fps', 'storyboard', 'scenes']);

/**
 * A timeline the cut cannot be made to agree with, and why.
 *
 * A refusal rather than a `TypeError`, for the split `src/assemble.js` draws: an id the cut does
 * not hold and a start time no film can begin at are things the person who owns the project can see
 * and act on, while a list that is not a list is a caller's bug and stays a `TypeError`.
 */
export class TimelineError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'TimelineError';
  }
}

/**
 * A write naming a revision the cut has moved past.
 *
 * A `TimelineError`, for the reason that class gives: the file it would have replaced is one the
 * person who owns the project can look at. A class of its own because the interface answers it with
 * a 409 and the cut as it stands, where every other refusal here is a 400 and a sentence.
 */
export class RevisionError extends TimelineError {
  constructor(message, cause) {
    super(message, cause);
    this.name = 'RevisionError';
  }
}

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** Text a file states, or `null` when what it holds is not a word. */
function statedText(value) {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** A number of seconds a timeline can place, or `null` when what the file states is not one. */
function statedSeconds(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A scene length: a positive number of seconds, or `null` when the scene states none. */
function durationOf(scene) {
  const value = statedSeconds(scene?.duration_seconds);
  return value !== null && value > 0 ? value : null;
}

/** The rate the cut's frames are counted at, or `null` when neither file states one. */
function rateOfCut(loaded) {
  return rateOf(loaded.roughCut?.fps) ?? rateOf(loaded.project?.output?.fps);
}

/** The storyboard's scenes by the id a cut names them with. */
function scenesById(storyboard) {
  const scenes = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];
  return new Map(scenes.map((scene, index) => [sceneLabel(scene, index), scene]));
}

/** The scene entries the cut holds, in the order the film plays them. */
function scheduledScenes(roughCut) {
  return Array.isArray(roughCut?.scenes) ? roughCut.scenes : [];
}

/**
 * The transition a row joins with: the one the file states when the renderer can draw it, and
 * otherwise the one a cut opens or continues with.
 *
 * An entry naming a transition outside `TRANSITIONS` is not repaired here - assembling again
 * refuses it by name, which is the report the person editing the file needs.
 */
function transitionOf(entry, index) {
  const stated = statedText(entry?.transition_in);
  if (stated !== null && TRANSITIONS.includes(stated)) return stated;
  return index === 0 ? OPENING_TRANSITION : CUT_TRANSITION;
}

/**
 * The blocks of the file this module does not own: `audio`, `captions`, anything a later step added.
 *
 * Carried rather than dropped, because the file is the author's edit data and a reorder is a
 * refresh of the schedule, not a rewrite of the decisions around it. A key holding nothing is
 * skipped: `null` is how this engine spells absent, and the YAML subset writes no empty block.
 */
function carried(roughCut) {
  const blocks = {};

  for (const [key, value] of Object.entries(roughCut ?? {})) {
    if (OWNED_KEYS.includes(key)) continue;
    if (value === null || value === undefined) continue;
    if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) continue;
    blocks[key] = value;
  }

  return blocks;
}

/**
 * The timeline of the project in `dir`: the cut in film order, and what it does not hold.
 *
 * Returns `{ dir, relative, revision, fps, scenes, skipped, unplaced, duration_seconds }`. A row is
 * `{ id, start_frame, frames, start_seconds, duration_seconds, transition_in, type, path }`: the
 * scene's id as the cut names it, the frame it starts on and the frames it lasts, those two as the
 * seconds a person reads, how it joins the row before it, and the visual a person recognises it by.
 * `skipped` holds the entries this page cannot draw - a scene the storyboard no longer holds, an entry
 * with no start frame - each with the reason, and `unplaced` names the storyboard's scenes the cut does
 * not hold.
 *
 * `fps` is the rate the frames are counted at, which is the `fps` the cut states; a page draws a
 * gesture against it rather than against a rate of its own. `duration_seconds` is the milliseconds the
 * schedule reads as, not the film: a `fade` shortens one and a kit's end card lengthens it, and both
 * are `src/render.js`'s to count.
 *
 * `revision` is the number the file states, or `null` when it states none - a cut written before the
 * key existed, or one an `assemble` rebuilt. A caller holds it and states it back to `writeTimeline`,
 * which is how a write that never saw the current file is refused instead of laid on top of it.
 *
 * A project with no cut is a timeline of no scene rather than a failure, so the interface can draw
 * "nothing assembled yet" from the same answer it draws a film from.
 *
 * Throws `ProjectError` from `readProject` for a directory that is not a project or a file that
 * will not read, and `TypeError` for a dir that is not a path.
 */
export function timelineOf({ dir } = {}) {
  const loaded = readProject(dir);
  const byId = scenesById(loaded.storyboard);
  const scheduled = scheduledScenes(loaded.roughCut);
  const fps = rateOfCut(loaded);

  const scenes = [];
  const skipped = [];

  for (const entry of scheduled) {
    const id = statedText(entry?.id);
    const scene = id === null ? undefined : byId.get(id);

    if (id === null || scene === undefined) {
      skipped.push({
        id: id ?? 'scenes[]',
        reason:
          `${STORYBOARD_FILE}: ${id === null ? 'an entry of the cut' : id} is not a scene of the ` +
          'storyboard - assemble again to refresh the cut',
      });
      continue;
    }

    const start = startFrames(entry.start_frame);
    const frames = sceneFrames(entry.frames) ?? framesOf(durationOf(scene), fps);

    if (start === null || frames === null) {
      skipped.push({
        id,
        reason:
          start === null
            ? `${ROUGH_CUT_FILE}: ${id} states no start_frame - a timeline places a scene on a frame`
            : `${STORYBOARD_FILE}: ${id} states no positive duration_seconds - a row of no length ` +
              'has nothing to draw',
      });
      continue;
    }

    scenes.push({
      id,
      start_frame: start,
      frames,
      start_seconds: shownSeconds(start, fps),
      duration_seconds: shownSeconds(frames, fps),
      transition_in: transitionOf(entry, scenes.length),
      type: statedText(scene?.visual?.type),
      path: statedText(scene?.visual?.source),
    });
  }

  const held = new Set(scenes.map((scene) => scene.id));
  const last = scenes[scenes.length - 1];

  return {
    dir: loaded.dir,
    relative: ROUGH_CUT_FILE,
    revision: revisionOf(loaded.roughCut),
    fps,
    scenes,
    skipped,
    unplaced: [...byId.keys()].filter((id) => !held.has(id)),
    duration_seconds: last === undefined ? 0 : shownSeconds(last.start_frame + last.frames, fps),
  };
}

/**
 * The sentence a write naming a revision the cut has moved past earns.
 *
 * Both revisions and the count of entries the file holds now, because the person reading it has to
 * decide whether to read the cut again or to undo somebody else's edit, and the difference between
 * "you never named one" and "you named another" is the difference between an old caller and a stale
 * one.
 */
function staleRevision(named, held, count) {
  const scenes = count === 1 ? 'scene' : 'scenes';

  return named === null
    ? `${ROUGH_CUT_FILE}: this write states no revision and the file holds ${held} - a write names ` +
        `the revision it read, and the cut holds ${count} ${scenes} now`
    : `${ROUGH_CUT_FILE}: revision ${named} is not the revision the file holds (${held ?? 'none'}) - ` +
        `the cut holds ${count} ${scenes} now; read it again`;
}

/**
 * Move the cut's scenes: the list given becomes the film's order, and each entry its start time.
 *
 * `scenes` is `[{ id, start_frame, transition_in }]` in the order the film plays, and it is every
 * scene the cut holds - a timeline reorders a cut rather than choosing one. A caller may also name
 * `start_seconds`, which is what the command line and the page send: both are converted to the same
 * whole frame by one function, so a start typed in seconds and a start dragged onto a frame are the
 * same edit. A start an entry leaves out keeps the frame the file states. A transition one leaves out
 * is the join its new position asks for - a fade out of nothing for the first row, a cut for the rest -
 * because the transition belongs to a place in the film rather than to the scene that moved there.
 *
 * Returns the timeline as the file now reads, plus `path` and `dropped`: the ids a previous cut
 * named that the storyboard no longer holds, which `assemble` reports for the same reason.
 *
 * `revision` is the revision the caller read - `timelineOf` hands it back - and the write states one
 * past it in the file. A write naming a revision the file has moved past is refused rather than
 * applied, and so is a write naming none when the file states one: absence there is a caller written
 * before the key existed, not a caller with nothing to say. The first write of a file stating none is
 * not refused, because there is nothing to have moved on from.
 *
 * Throws `TimelineError` for a project with no cut, an id the storyboard or the cut does not hold, a
 * scene named twice, a scene of the cut left out, a start that is not a frame, and a transition the
 * renderer cannot draw; `RevisionError` - a `TimelineError` - for a write naming a revision the cut has
 * moved past; `ProjectError` from `readProject` for a directory that is not a project; and `TypeError`
 * for a `scenes` that is not a list.
 */
export function writeTimeline({ dir, scenes, revision } = {}) {
  if (!Array.isArray(scenes) || scenes.length === 0) {
    throw new TypeError("writeTimeline needs scenes: the cut's ids in the order the film plays them");
  }

  const loaded = readProject(dir);
  const current = scheduledScenes(loaded.roughCut);

  if (current.length === 0) {
    throw new TimelineError(
      `${ROUGH_CUT_FILE} holds no scene - a timeline reorders the cut it was given; assemble first`,
    );
  }

  const fps = rateOfCut(loaded);
  const byId = scenesById(loaded.storyboard);
  const held = new Map();
  const dropped = [];

  for (const entry of current) {
    const id = statedText(entry?.id);
    const scene = id === null ? undefined : byId.get(id);
    const frames = sceneFrames(entry?.frames) ?? framesOf(durationOf(scene), fps);

    if (id === null || scene === undefined || frames === null) {
      dropped.push(id ?? 'scenes[]');
      continue;
    }

    if (held.has(id)) continue;
    held.set(id, { start_frame: startFrames(entry.start_frame), frames });
  }

  if (held.size === 0) {
    throw new TimelineError(
      `${ROUGH_CUT_FILE} names no scene the storyboard holds - assemble again to place the film`,
    );
  }

  const written = [];
  const seen = new Set();
  let clock = 0;

  scenes.forEach((entry, index) => {
    const id = statedText(entry?.id);
    if (id === null) {
      throw new TimelineError(
        `${ROUGH_CUT_FILE}: the scene at position ${index + 1} names no id - a timeline is a list ` +
          "of the cut's scenes",
      );
    }

    if (seen.has(id)) {
      throw new TimelineError(
        `${ROUGH_CUT_FILE}: ${id} is on the timeline twice - a film plays a scene once`,
      );
    }
    seen.add(id);

    const was = held.get(id);
    if (was === undefined) {
      const reason = byId.has(id)
        ? 'is not in the cut - assembling places a scene whose asset is there'
        : 'is not a scene of this project - a timeline moves the scenes it has';
      throw new TimelineError(`${ROUGH_CUT_FILE}: ${id} ${reason}`);
    }

    // A caller may name the frame it already snapped to, or the seconds a page typed: both are read
    // through one pair of functions, so a start is a whole frame however it arrived, and a start that
    // is not one is refused rather than rounded into a different edit than the one that was asked for.
    const inFrames = entry.start_frame !== undefined;
    const stated = inFrames ? entry.start_frame : entry.start_seconds;
    const start =
      stated === undefined ? (was.start_frame ?? clock) : inFrames ? startFrames(stated) : framesOf(stated, fps);

    if (start === null) {
      throw new TimelineError(
        `${ROUGH_CUT_FILE}: ${id} ${inFrames ? 'start_frame' : 'start_seconds'} ${show(stated)} is not ` +
          'a frame a film can begin at',
      );
    }

    const join = written.length === 0 ? OPENING_TRANSITION : CUT_TRANSITION;
    const transition = entry.transition_in ?? join;
    if (!TRANSITIONS.includes(transition)) {
      throw new TimelineError(
        `${ROUGH_CUT_FILE}: ${id} transition_in ${show(entry.transition_in)} is not one of ` +
          `${TRANSITIONS.join(', ')} - a cut only joins two scenes the renderer can draw`,
      );
    }

    written.push({ id, start_frame: start, frames: was.frames, transition_in: transition });
    clock = start + was.frames;
  });

  const missing = [...held.keys()].filter((id) => !seen.has(id));
  if (missing.length > 0) {
    throw new TimelineError(
      `${ROUGH_CUT_FILE}: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} in the cut ` +
        'and not on this timeline - a timeline reorders the cut it was given',
    );
  }

  // The edit is sound; the question left is whether the file it is about to replace is still the one
  // the caller read. Asked here rather than first, so a list with a fault in it is answered by the
  // fault rather than by the revision.
  const carries = revisionOf(loaded.roughCut);
  const named = revisionValue(revision);
  if (named !== carries) throw new RevisionError(staleRevision(named, carries, current.length));

  const path = join(loaded.dir, ROUGH_CUT_FILE);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    stringify({
      schema_version: SCHEMA_VERSION,
      [REVISION_KEY]: bumpedRevision(loaded.roughCut),
      fps,
      storyboard: STORYBOARD_FILE,
      scenes: written,
      ...carried(loaded.roughCut),
    }),
  );

  // Read back rather than reported: the answer is what the file says, so a page that draws it and a
  // `preview` that draws it cannot disagree about the same film.
  return { ...timelineOf({ dir: loaded.dir }), path, dropped };
}

/**
 * Preview the cut of the project in `dir`: the whole film at preview size, written to
 * `edit/preview.mp4` and recorded nowhere.
 *
 * One line of delegation, on purpose: a preview of a timeline is the preview of the cut it just
 * wrote, and `src/export.js` owns what that is. The name exists so the interface calls one module
 * for the film on the timeline before it exports one.
 *
 * Throws everything `previewProject` throws - a project with no cut, an asset that is gone, a
 * caption that would be cropped, a program that is not on this machine, a program that failed.
 */
export function previewTimeline({ dir, renderer = DEFAULT_RENDERER } = {}) {
  return previewProject({ dir, renderer });
}
