// A scene filled from a backend: the decisions around `src/backends/`, which only knows how to make
// one file.
//
// Five decisions hold the module together, and each is one a person would otherwise have to remember:
//
//   work is a state            `docs/formats.md` names `planned` and `stale` as the two states a
//                              `generate` run treats as work to do, and that is the filter: a
//                              `ready` scene is left alone unless it is named, which is what makes a
//                              whole-project run cheap and a one-scene rerun possible at all.
//   the scene is the record    every step of the lifecycle is one `updateScene` call, so
//                              `storyboard.yaml` says `queued`, `generating`, `ready` or `failed`
//                              where a person reads it, and every other byte of the file is printed
//                              back as it was found. There is no second state file to fall out of
//                              step with the first.
//   refuse before the queue    a backend that is not on this machine refuses the run with the reason
//                              `inspect` gave, before any scene moves. The alternative is twenty
//                              scenes each written `failed` for one missing model, which is the same
//                              fact twenty times and a worse thing to read.
//   the cost is asked first    `estimate` answers per scene without loading anything, so a run's total
//                              is a fold over the queue rather than a side effect of filling it:
//                              seconds summed, memory at its highest, and `null` where a backend
//                              states neither. The caller is handed that total before the first scene
//                              moves, and a backend that cannot answer stops the run with nothing
//                              queued - the run that most needs a cost is the one that should never
//                              have started. A caller that gave the run a budget is refused with
//                              `BudgetError` when the total is over it, so the number can stop a run
//                              rather than decorate one; a total nobody can state is never over a
//                              budget, because a `null` read as a zero would stop every run on a
//                              backend that does not know.
//   one failure, one scene     a `BackendError` marks that scene `failed` and the run carries on:
//                              five scenes should not lose four to one bad prompt. A cancel is not a
//                              failure - nothing ran, so the scenes it had taken go back to the state
//                              they were in - and a `TypeError` out of a backend is a caller's bug
//                              and is left to surface where it stopped.
//
// `settingsFor` is the merge a backend records: the scene's own prompt and duration, then the output
// a project settles for every scene, and - when the scene states one - the shot it is written as.
// A card is described by six leaves and a shot is not: it also says what it must not contain, how
// long it runs in seconds and in frames, the seed it is asked for with, and the picture it must
// stay. Left out, a driver guesses those, and a guessed shot is a lottery rather than a take. The
// five are added only where a shot is stated, so a scene that states a prompt still hands a backend
// exactly the object it handed back before. Where an asset's record is *saved* belongs to whoever
// owns the job record; this module hands the same settings to the backend and to nothing else.
//
// This module reads no flag and no `process.argv`. The caller names the directory and the backend;
// the CLI is one caller of it, and a future GUI is a second caller rather than a second pipeline.

import { BackendError, CancelledError, SCENE_ID, assertBackend } from './backends/index.js';
import { STORYBOARD_FILE, readProject, sceneLabel } from './project.js';
import { updateScene } from './storyboard.js';

/**
 * The two visual types a model makes, and the ones a run asks for.
 *
 * One fact with three copies: `MOCK_TYPES` and `LOCAL_TYPES` in `src/backends/` each name the same
 * two keys, and `test/generate.test.js` fails when they drift. The rest of `VISUAL_TYPES` is
 * footage, drawing or deliberate emptiness, which is placed rather than generated.
 */
export const GENERATED_TYPES = Object.freeze(['generated_video', 'generated_image']);

/** The states `docs/formats.md` calls the work a generate run has to do. */
export const WORK_STATES = Object.freeze(['planned', 'stale']);

/**
 * A run the project or the machine cannot have, and why.
 *
 * A refusal rather than a `TypeError`, for the split `src/backends/index.js` draws: an id a typo
 * misspelled, a storyboard nobody planned yet and a model that is not installed are all things the
 * person who owns the project can see and act on.
 */
export class GenerationError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'GenerationError';
  }
}

/**
 * A run whose queue costs more than the budget it was given.
 *
 * A refusal rather than a `TypeError`, because the numbers are both real and the person holding them
 * is the one who can change either: the queue is the project's and the budget is the invocation's.
 * Nothing has been asked of a machine and nothing has been written when this is thrown - it is
 * raised where the cost is folded, which is the last moment before the first scene is queued - so a
 * caller can print it and leave the tree alone.
 *
 * The two numbers travel on the error as well as in the sentence: a caller naming the budget to
 * raise is arithmetic rather than a second fold, and a GUI showing the refusal has the same two
 * numbers the message has. The message names the fact only - which flag carries the budget is the
 * caller's vocabulary, and this module reads no flag.
 */
export class BudgetError extends GenerationError {
  constructor({ duration_seconds, max_seconds }) {
    super(`generate: ${seconds(duration_seconds)} to fill, over the budget of ${max_seconds}s`);
    this.name = 'BudgetError';
    this.duration_seconds = duration_seconds;
    this.max_seconds = max_seconds;
  }
}

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** A setting a project states as a word, or `null` where it states none. */
const word = (value) => (typeof value === 'string' && value !== '' ? value : null);

/** A setting a project states as a number, or `null` where it states none. */
const count = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Seconds as a sentence shows them: milliseconds at most, the way the cost of a run is printed. */
const seconds = (value) => `${Math.round(value * 1000) / 1000}s`;

/**
 * The leaves a shot states and a card does not, in the order a driver reads them.
 *
 * One fact with two readers: `settingsFor` appends these to the settings a backend records, and the
 * paragraph `docs/formats.md` gives the task names them in this order, so a driver written from the
 * doc reads the block the engine writes.
 */
export const SHOT_LEAVES = Object.freeze(['negative', 'seconds', 'frames', 'seed', 'reference']);

/**
 * The leaves `visual.shot` states, or `null` where the scene states no shot.
 *
 * Read rather than invented, for the reason every other setting is: a shot that says nothing about
 * its `negative` is a shot nobody constrained, and an empty string sent in its place would be a
 * constraint nobody wrote. A `visual.shot` that is not a block is therefore no shot at all -
 * refusing its shape is `validate`'s sentence against the storyboard, and a second refusal here
 * would be two answers to one field.
 */
function shotFor(scene) {
  const shot = scene?.visual?.shot;
  if (shot === null || typeof shot !== 'object' || Array.isArray(shot)) return null;

  return {
    negative: word(shot.negative),
    seconds: count(shot.seconds),
    frames: count(shot.frames),
    seed: count(shot.seed),
    reference: word(shot.reference),
  };
}

/**
 * What a backend is asked for, as the settings it records.
 *
 * Built from `project.yaml` and the scene rather than from defaults, so a backend's record is what
 * the project asked for: the scene's prompt and duration, then the output shape and the profile
 * every scene shares, then - where the scene states one - the five leaves of its shot. A setting
 * the project does not state is `null`, which is this engine's spelling of absent - not an invented
 * default a later reader would mistake for a choice.
 */
export function settingsFor(project, scene) {
  const output = project?.output ?? {};
  const generation = project?.generation ?? {};

  const settings = {
    prompt: word(scene?.visual?.prompt),
    duration_seconds: count(scene?.duration_seconds),
    resolution: word(output.resolution),
    aspect_ratio: word(output.aspect_ratio),
    fps: count(output.fps),
    profile: word(generation.profile),
  };

  const shot = shotFor(scene);
  return shot === null ? settings : { ...settings, ...shot };
}

/**
 * The scenes a run takes, and the ones it passes over with the reason.
 *
 * `ids` names scenes. When it is `null` the run takes every scene that is in a work state and of a
 * type a model makes; when it is a list the run takes exactly those, in storyboard order, which is
 * how a `failed` or a `ready` scene is regenerated on its own.
 *
 * A scene that cannot be filled is reported in `skipped` rather than refused, because a storyboard
 * ends in a `title_card` and asking for the whole project to be generated is not a mistake. An id
 * the storyboard does not hold *is* refused: a run that quietly filled nothing would look like one
 * that worked.
 */
export function selectScenes({ storyboard, ids = null } = {}) {
  if (ids !== null && !Array.isArray(ids)) {
    throw new TypeError(`ids is a list of scene ids, not ${show(ids)}`);
  }

  const scenes = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];
  const held = scenes.map((scene, index) => sceneLabel(scene, index));

  if (ids !== null) {
    const unknown = ids.filter((id) => !held.includes(id));
    if (unknown.length > 0) {
      throw new GenerationError(
        `${STORYBOARD_FILE} has no scene ${unknown.map((id) => show(id)).join(', ')} - ` +
          `the scenes it holds are ${held.length === 0 ? 'none' : held.join(', ')}`,
      );
    }
  }

  const work = [];
  const skipped = [];

  scenes.forEach((scene, index) => {
    const label = sceneLabel(scene, index);
    if (ids !== null && !ids.includes(label)) return;

    if (typeof scene?.id !== 'string' || !SCENE_ID.test(scene.id)) {
      skipped.push({ id: label, reason: `${label} has no id an asset can be named after - "scene-01" is` });
      return;
    }

    const type = scene?.visual?.type;
    if (!GENERATED_TYPES.includes(type)) {
      skipped.push({
        id: label,
        reason:
          type === undefined
            ? `${label} has no visual.type`
            : `${label} is ${show(type)} - a run fills ${GENERATED_TYPES.join(' or ')}, and the rest is ` +
              'placed at assembly time',
      });
      return;
    }

    const status = scene?.visual?.status;
    if (ids === null && !WORK_STATES.includes(status)) {
      skipped.push({
        id: label,
        reason:
          status === undefined
            ? `${label} has no visual.status - a run does ${WORK_STATES.join(' and ')}`
            : `${label} is ${show(status)}, not ${WORK_STATES.join(' or ')} - name it to regenerate it anyway`,
      });
      return;
    }

    work.push(scene);
  });

  return { work, skipped };
}

/**
 * A cost a backend stated, or `null` where it stated nothing.
 *
 * `0` folds to `null` rather than to itself: `src/backends/local.js` spells "nothing has declared
 * what this model needs" as a memory of `0`, so a zero carried through would print as a measured
 * zero and a person would read a run that needs no memory. One meaning of absent beats two.
 */
const statedCost = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);

/**
 * What a run of `scenes` will cost, folded from what `backend` says about each one.
 *
 * One question per scene, asked before anything is queued: `estimate` is the one call that answers
 * without loading a model or writing a file, which is why `src/backends/index.js` puts it before
 * `load`. Seconds are summed where they are stated and memory is the highest one stated - a run's
 * second is spent in turn and its memory is held all at once, so the two fold differently and both
 * are the truth a person is deciding with.
 *
 * Returns `{ duration_seconds, memory_mb, scenes }`, the ids being the ones the total covers. A
 * backend that states neither number gets `null` for it, because a project whose cost nobody knows
 * is a fact a caller can print; `0` there would be the one number no one could act on. Throws what a
 * backend throws, so a machine that cannot run is refused before a scene moves rather than after
 * eleven of them.
 */
export async function costOf({ backend, project = null, scenes = [] } = {}) {
  const made = assertBackend(backend);
  if (!Array.isArray(scenes)) {
    throw new TypeError(`scenes is the list of scenes a run will fill, not ${show(scenes)}`);
  }

  const ids = [];
  let total = null;
  let memory = null;

  for (const [index, scene] of scenes.entries()) {
    const stated = await made.estimate({ scene, settings: settingsFor(project, scene) });
    ids.push(sceneLabel(scene, index));

    const spent = statedCost(stated?.duration_seconds);
    if (spent !== null) total = (total ?? 0) + spent;

    const held = statedCost(stated?.memory_mb);
    if (held !== null) memory = memory === null ? held : Math.max(memory, held);
  }

  return { duration_seconds: total, memory_mb: memory, scenes: ids };
}

/**
 * What a run of `scenes` will cost, and the refusal when the budget it was given is under it.
 *
 * `costOf` is the fold and this is the decision the fold is for: a total over `max_seconds` stops the
 * run before the first scene is queued, with `BudgetError` naming both numbers. One function rather
 * than a comparison at each call site, because a run is priced in two places - this module, for a
 * caller that hands its backend straight to `generateProject`, and `src/jobs.js`, which has to
 * refuse before it writes a record - and two copies of the rule would be two answers to one
 * question.
 *
 * `max_seconds` is a whole number of seconds, or `null` for no budget. A total nobody can state is
 * never over a budget: `costOf` reports absence as `null` rather than as a zero, and refusing on a
 * zero would stop every run on a backend that declares nothing. Anything else that is not a whole
 * number is this module's `TypeError`, the way a `scenes` that is not a list is.
 */
export async function priceRun({ backend, project = null, scenes = [], max_seconds = null } = {}) {
  if (max_seconds !== null && (!Number.isInteger(max_seconds) || max_seconds < 0)) {
    throw new TypeError(`max_seconds is a whole number of seconds, or null for no budget, not ${show(max_seconds)}`);
  }

  const cost = await costOf({ backend, project, scenes });
  if (max_seconds !== null && cost.duration_seconds !== null && cost.duration_seconds > max_seconds) {
    throw new BudgetError({ duration_seconds: cost.duration_seconds, max_seconds });
  }

  return cost;
}

/**
 * Fill the scenes of the project in `dir` from `backend`.
 *
 * Returns `{ dir, backend, model, cost, budget, scenes, skipped, cancelled, unloaded }`: what each
 * scene the run touched ended as, the scenes it passed over and why, and whether the stop was a
 * cancel. `cost` is `costOf`'s fold over the queue, folded before the first scene moved - `null` when
 * the run owed nothing, since a run that fills nothing costs nothing to know about. A caller prints
 * that rather than describing it, and exits non-zero when a scene came out `failed`.
 *
 * `ids` limits the run to the scenes named - `['scene-02']` is the rerun one scene needs - and the
 * cost is folded over exactly those, so a one-scene rerun is priced as one scene. `onProgress` is
 * handed to the backend as the progress ticks arrive, and `onCost` is handed the fold as it lands,
 * before any scene is queued: the point of knowing a cost is knowing it while the run can still be
 * called off.
 *
 * `max_seconds` is the budget the run was given, or `null` for none. A total over it is refused with
 * `BudgetError` by `priceRun`, at the fold, so the run that could not afford its queue leaves the
 * project as it found it. A run that proceeds reports what the budget did in `budget` -
 * `{ max_seconds, applied, reason }` - where `applied` is false and `reason` names the absence when
 * no scene stated a cost, because a budget held against nothing is not a budget met.
 *
 * A scene moves `planned|stale -> queued -> generating -> ready`, or to `failed` with the backend's
 * own reason in the report. Throws `GenerationError` for a project with no storyboard, an id the
 * storyboard does not hold and a backend that is not on this machine, `BudgetError` for a queue over
 * the budget, `TypeError` for a backend that is not one and a budget that is not whole seconds, and
 * `ProjectError` from `readProject` for a directory that is not a project.
 */
export async function generateProject({ dir, backend, ids = null, onProgress, onCost, max_seconds = null } = {}) {
  const made = assertBackend(backend);
  const loaded = readProject(dir);

  if (loaded.storyboard === null) {
    throw new GenerationError(`${STORYBOARD_FILE} is not there - there is nothing to fill yet; plan first`);
  }

  const { work, skipped } = selectScenes({ storyboard: loaded.storyboard, ids });
  const unloadAfter = loaded.project?.generation?.unload_model_after_job !== false;
  const report = {
    dir: loaded.dir,
    backend: null,
    model: null,
    cost: null,
    budget: null,
    scenes: [],
    skipped,
    cancelled: false,
    unloaded: false,
  };

  if (work.length === 0) return report;

  const state = await made.inspect();
  if (state?.available !== true) {
    throw new GenerationError(
      `${state?.backend ?? 'the backend'} cannot run here: ${state?.reason ?? 'inspect did not say why'} - ` +
        `${work.length} ${work.length === 1 ? 'scene is' : 'scenes are'} still as you left them`,
    );
  }

  report.backend = state.backend ?? null;
  report.model = state.model ?? null;

  // The last question asked before anything moves, and the one that can still be answered with no
  // consequence: `estimate` loads nothing, so a run whose cost cannot be folded - or whose total the
  // budget will not cover - has queued no scene and left nothing to put back.
  report.cost = await priceRun({ backend: made, project: loaded.project, scenes: work, max_seconds });
  report.budget =
    max_seconds === null
      ? null
      : {
          max_seconds,
          applied: report.cost.duration_seconds !== null,
          reason: report.cost.duration_seconds === null ? 'no scene stated a cost' : null,
        };
  if (typeof onCost === 'function') onCost(report.cost);

  /** Put these scenes back where the run found them, for a stop that filled none of them. */
  const restore = (scenes) => {
    for (const scene of scenes) updateScene(loaded.dir, scene.id, { 'visual.status': scene.visual.status });
  };

  for (const scene of work) updateScene(loaded.dir, scene.id, { 'visual.status': 'queued' });

  let warm = false;
  try {
    await made.load();
    warm = true;

    for (const [index, scene] of work.entries()) {
      updateScene(loaded.dir, scene.id, { 'visual.status': 'generating' });

      try {
        const asset = await made.run({ scene, settings: settingsFor(loaded.project, scene) }, { onProgress });

        updateScene(loaded.dir, scene.id, { 'visual.status': 'ready', 'visual.source': asset.path });
        report.scenes.push({ id: scene.id, status: 'ready', path: asset.path, bytes: asset.bytes, reason: null });
      } catch (error) {
        if (error instanceof CancelledError) {
          // Nothing ran, so nothing failed: the scene and everything behind it go back to the state
          // they were found in, and the run says it was cancelled rather than that it passed them.
          restore(work.slice(index));
          for (const rest of work.slice(index + 1)) {
            report.skipped.push({ id: rest.id, reason: 'the run was cancelled before this scene' });
          }
          report.cancelled = true;
          report.scenes.push({
            id: scene.id,
            status: scene.visual.status,
            path: null,
            bytes: null,
            reason: error.message,
          });
          break;
        }

        if (!(error instanceof BackendError)) throw error;

        updateScene(loaded.dir, scene.id, { 'visual.status': 'failed' });
        report.scenes.push({ id: scene.id, status: 'failed', path: null, bytes: null, reason: error.message });
      }
    }
  } catch (error) {
    // A load that never finished leaves every scene queued for a job that will not run, and `queued`
    // is not a work state: the project would have no way back to them but an explicit id.
    if (!warm) restore(work);
    throw error;
  } finally {
    if (warm && unloadAfter) {
      await made.unload();
      report.unloaded = true;
    }
  }

  return report;
}
