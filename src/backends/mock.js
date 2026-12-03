// The mock backend: a model that is not a model, so the orchestration around one can be built and
// tested before a real model is chosen.
//
// It answers the same seven calls as any other backend (`./index.js`), and what it produces is a
// placeholder: one file per scene under `assets/generated/`, named the way a real generation would
// name it - `<scene>.mp4` for a `generated_video`, `<scene>.png` for a `generated_image` - so a
// later backend replaces one file rather than editing a storyboard. A placeholder is not a playable
// clip, and this backend is not what assembly is tested against; it is what proves the pipeline
// without a GPU.
//
// Four decisions hold the module together:
//
//   deterministic            the file's bytes are a rendering of the scene and the settings it was
//                            given, with their keys sorted. The same project generates the same
//                            file, byte for byte, and one changed setting generates a different
//                            one - which is what makes a mock usable as a fixture: a test can say
//                            "this prompt produced that file" with no model in the loop.
//   the settings are its own a run returns the settings exactly as it was handed them, and writes
//                            them into the file, so the record survives the process. Where asset
//                            metadata is *saved* belongs to whoever owns the job record; this
//                            backend does not invent a second file shape for it.
//   nothing is written early the file lands after the last progress tick, so a cancelled run
//                            leaves no half-made asset for a resumed job to mistake for work
//                            already done.
//   one task at a time       a second run while one is in flight is refused rather than
//                            interleaved, because `max_parallel_jobs: 1` is the promise the
//                            low-memory profile makes and this backend is what has to keep it.
//
// This module reads no file of its own choosing and no flag. The caller names the project
// directory, the CLI is one caller of it, and a future GUI is a second caller rather than a second
// pipeline.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative as relativeTo, resolve } from 'node:path';

import { BackendError, CancelledError, assertBackend } from './index.js';

/** The name `inspect` reports, and the word the placeholder opens with. */
export const BACKEND_NAME = 'mock';

/** Where a generated asset lands, at the path `docs/formats.md` gives `generated_video`. */
export const GENERATED_DIRECTORY = 'assets/generated';

/**
 * What a mock can make, and the extension each one is written with.
 *
 * `generated_video` and `generated_image` are the two types a model is asked for; the rest of
 * `VISUAL_TYPES` is footage, drawing or deliberate emptiness, which no backend produces.
 */
export const MOCK_TYPES = Object.freeze({ generated_video: 'mp4', generated_image: 'png' });

/**
 * The fractions a run reports.
 *
 * A fixed list rather than a timer: progress that depended on a clock could not be compared between
 * two runs, and the tick after the last one is also the last chance a cancel has to stop the write.
 */
export const PROGRESS_TICKS = Object.freeze([0, 0.5, 1]);

/**
 * A scene id as this backend uses it: a file name.
 *
 * The bare word the YAML subset writes an unquoted key as, for the same reason - an id that needed
 * quoting is one a path, a shell or a URL would each spell differently. A numeric id is refused as
 * well: numbers move when a scene is reordered, which is why a scene carries an id.
 */
const ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** A value as a line shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/**
 * The leaves of a settings block, keyed by dotted path and sorted: `{ output: { fps: 24 } }` is
 * `output.fps`.
 *
 * Sorting is what makes the placeholder deterministic: `{ fps, prompt }` and `{ prompt, fps }` are
 * the same settings, so they have to write the same bytes. `null` is skipped, because `null` is how
 * this engine spells "absent", and a line reading `prompt: null` would be a setting nobody set.
 */
function leaves(values, prefix = '', found = []) {
  for (const [key, value] of Object.entries(values)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (value === null || value === undefined) continue;
    if (typeof value === 'object' && !Array.isArray(value)) {
      leaves(value, path, found);
      continue;
    }
    found.push([path, value]);
  }

  return found.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
}

/** The one text a scene's placeholder holds: what it is, and what it was made from. */
function placeholderText({ id, type, settings, model, software }) {
  return [
    `${BACKEND_NAME} backend, version ${software}`,
    'A placeholder, not a playable clip: the mock writes it so the pipeline can be built without',
    'a model, and a real backend replaces the file it names.',
    '',
    `backend: ${BACKEND_NAME}`,
    `model: ${model}`,
    `scene: ${id}`,
    `type: ${type}`,
    '',
    'settings',
    ...leaves(settings).map(([path, value]) => `  ${path}: ${show(value)}`),
    '',
  ].join('\n');
}

/**
 * The scene and the settings a run was given, or the refusal that says which one is missing.
 *
 * Checked before anything is written, and checked by `estimate` too, so an estimate and the run it
 * estimates are never describing two different tasks.
 */
function readTask(task) {
  const scene = task?.scene;
  const id = scene?.id;

  if (typeof id !== 'string' || !ID.test(id)) {
    throw new BackendError(
      id === undefined
        ? 'a scene needs an id - the placeholder takes its file name from the scene, and a number takes a new one when a scene is reordered'
        : `${show(id)} is not an id a file can be named after; "scene-01" is`,
    );
  }

  const type = scene?.visual?.type;
  if (!Object.hasOwn(MOCK_TYPES, type ?? '')) {
    throw new BackendError(
      `${id}: a mock makes ${Object.keys(MOCK_TYPES).join(' and ')}, not ${show(type)} - the rest of the visual types are footage, drawing or a deliberate blank`,
    );
  }

  const settings = task?.settings;
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new BackendError(
      `${id}: a run needs the settings it is recording, as an object - the asset's record is the settings it was given`,
    );
  }

  return { id, type, settings };
}

/** The error a stop leaves behind: the run ended, and it ended before it wrote anything. */
function stopped(id, fraction) {
  return new CancelledError(`cancelled: ${id} at ${Math.round(fraction * 100)}% - nothing was written`);
}

/**
 * A mock backend writing into `dir`.
 *
 * `dir` is the project directory and it is required, for the reason `initProject` requires its
 * `cwd`: the engine resolves nothing against a working directory of its own, and a backend that
 * guessed where a project is would be a second pipeline.
 *
 * `model` and `software` are what an asset's record names. This backend does not read
 * `package.json` for a version, so a caller that knows which build it is passes one, and a caller
 * that does not gets `unspecified` rather than an invented number.
 */
export function createMockBackend({ dir, model = 'mock-video-1', software = 'unspecified' } = {}) {
  if (typeof dir !== 'string' || dir === '') {
    throw new TypeError('createMockBackend needs dir: the project directory its placeholder is written into');
  }

  const root = resolve(dir);

  let loaded = false;
  let inFlight = null;
  let stopping = false;
  let last = { scene: null, fraction: 0 };

  /** A path as the project records it: relative to the project, spelled with `/`. */
  const projectPath = (absolute) => relativeTo(root, absolute).replaceAll('\\', '/');

  async function inspect() {
    return { backend: BACKEND_NAME, model, software, available: true };
  }

  async function estimate(task) {
    const { id, type, settings } = readTask(task);
    const text = placeholderText({ id, type, settings, model, software });

    return { scene: id, type, bytes: Buffer.byteLength(text, 'utf8'), memory_mb: 0 };
  }

  async function load() {
    loaded = true;
    return { backend: BACKEND_NAME, model, loaded };
  }

  async function unload() {
    loaded = false;
    return { backend: BACKEND_NAME, model, loaded };
  }

  async function progress() {
    return { scene: last.scene, fraction: last.fraction };
  }

  async function cancel() {
    if (inFlight === null) return { cancelled: false };
    stopping = true;
    return { cancelled: true };
  }

  async function run(task, { onProgress } = {}) {
    if (!loaded) {
      throw new BackendError(
        'run before load - a model-backed job loads first, and unloading after it is the other half of the same decision',
      );
    }

    const { id, type, settings } = readTask(task);
    if (inFlight !== null) {
      throw new BackendError(
        `${inFlight} is already running - one task at a time, which is what the low-memory profile promises`,
      );
    }

    const text = placeholderText({ id, type, settings, model, software });
    const absolute = join(root, GENERATED_DIRECTORY, `${id}.${MOCK_TYPES[type]}`);

    inFlight = id;
    try {
      for (const fraction of PROGRESS_TICKS) {
        if (stopping) throw stopped(id, fraction);
        last = { scene: id, fraction };
        if (typeof onProgress === 'function') onProgress({ scene: id, fraction });
        if (stopping) throw stopped(id, fraction);
        // One turn of the event loop between ticks, so a stop can arrive from a caller that is not
        // the progress callback - a person watching a GUI, or a signal handler.
        await null;
      }

      if (stopping) throw stopped(id, PROGRESS_TICKS.at(-1));

      mkdirSync(dirname(absolute), { recursive: true });
      writeFileSync(absolute, text);

      return {
        scene: id,
        type,
        path: projectPath(absolute),
        absolute,
        bytes: Buffer.byteLength(text, 'utf8'),
        settings,
      };
    } finally {
      inFlight = null;
      stopping = false;
    }
  }

  return assertBackend({ inspect, estimate, load, run, progress, cancel, unload });
}
