// The local backend: a model on this machine, run by the program that owns it.
//
// `local` is the name `project.yaml` gives a job that never leaves the machine - `generation.
// video_backend` in `docs/formats.md`. It answers the same seven calls as the mock (`./index.js`);
// what differs is where the answer comes from. The mock invents a placeholder, and this backend asks
// a program the caller points at to write a real asset, then reports what that program did.
//
// Five decisions hold the module together:
//
//   presence is a fact       `inspect` answers whether the model file and the program that runs it
//                            are on this machine now, and names the one that is missing. A machine
//                            without a model is a state to report rather than an exception: nothing
//                            the person who asked was doing broke. The lookup behind that answer is
//                            exported, because `validate` has to report the same two facts and a
//                            second `PATH` walk there would disagree the first time either one
//                            learned about a platform.
//   a program, not a library a model arrives as weights plus something that can run them - a
//                            ComfyUI driver, a script, a wrapper around a local server. The contract
//                            is one JSON task file in `argv`, `{"fraction": n}` lines on stdout, and
//                            the asset at the path the task names. The paragraph above is that
//                            contract, and nothing outside `src/backends/` names a model.
//   a refusal, not a trace   a missing model, a program that will not start, a non-zero exit and an
//                            exit that wrote nothing are each a `BackendError` carrying the reason -
//                            including the program's own last line. A caller reports that; it never
//                            has to catch a stack trace coming out of a failed spawn.
//   nothing partial is kept  a stopped or failed run removes an output it started, because a file
//                            half the length of its scene is the one a resumed job mistakes for work
//                            already done. An asset from an earlier run is left where it is, so the
//                            thing a regeneration is compared against survives the attempt.
//   a program has a limit    a program that has not answered within `DEFAULT_CALL_LIMIT_MS` is stopped
//                            rather than waited out, and the call fails as a `BackendError` naming the
//                            scene, the limit and the lines the program did print. That is a failure
//                            rather than a stop: `retrying` spends the profile's `attempts` on it and
//                            the log names every try, while a person's cancel is honoured once and
//                            never retried. The value is an option because nothing here knows what a
//                            generator takes on the machine in front of it, and the hour is a default
//                            no scene of this engine's asks for more than.
//
// The module reads no flag and no `process.argv`: the caller names the project directory, the model
// and the program. Both are the project's now - `generation.local.model` and
// `generation.local.runtime` are `project.yaml` fields, given a section by `docs/formats.md`'s
// `## Backends` and read by `src/backends/select.js` - and an explicit option still wins over the
// file, which is the precedence that section states.

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter as pathDelimiter, dirname, join, relative as relativeTo, resolve } from 'node:path';

import { BackendError, CancelledError, SCENE_ID, assertBackend } from './index.js';

/** The name `inspect` reports, and the word `project.yaml` names this backend with. */
export const BACKEND_NAME = 'local';

/** Where a generated asset lands, at the path `docs/formats.md` gives `generated_video`. */
export const GENERATED_DIRECTORY = 'assets/generated';

/**
 * What a local model makes, and the extension each one is written with.
 *
 * The same two types the mock stands in for, for the same reason: the rest of `VISUAL_TYPES` is
 * footage, drawing or deliberate emptiness, which no model produces.
 */
export const LOCAL_TYPES = Object.freeze({ generated_video: 'mp4', generated_image: 'png' });

/** The one file a run hands the program: the task, as JSON. */
export const TASK_FILE = 'task.json';

/**
 * How long a call may go without an answer before this tree stops it: an hour.
 *
 * A generator writes a scene rather than a film, so an hour is generous by an order of magnitude -
 * and a program that has stopped answering never finishes at all, which would leave the run, the job
 * and `jobs/gpu.lock` waiting on a child no one is going to hear from. It is a default a caller may
 * name another value for, since what a model needs is the machine's answer rather than this tree's.
 */
export const DEFAULT_CALL_LIMIT_MS = 60 * 60 * 1000;

/**
 * The extensions a bare command may carry on this platform: `python` is `python.exe` here.
 *
 * Read once, from the environment, because it is a fact about the platform rather than about a run.
 */
const EXTENSIONS =
  process.platform === 'win32'
    ? (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((part) => part !== '')
    : [''];

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/**
 * What a `local` run would find missing on this machine, in the order a run touches it.
 *
 * Exported because `validate` reports the same two absences for a project that states no pair at all -
 * which is the state a project is in from `init` until somebody fills it in - and a second wording of
 * "no model file was named" there would be one fact said twice in two sentences that could drift.
 *
 * `model.file` resolves against `dir` the way every project path does; `runtime.command` goes as
 * written, because whether there is such a program is what `findCommand` answers.
 */
export function absenceFor({ dir, model, runtime }) {
  const file = typeof model?.file === 'string' && model.file !== '' ? resolve(dir, model.file) : null;
  const command = typeof runtime?.command === 'string' && runtime.command !== '' ? runtime.command : null;

  const said = {};
  const unset = [];

  if (file === null) {
    said.model = 'no model file was named';
    unset.push('model');
  } else if (!isFile(file)) {
    said.model = `the model ${show(file)} is not a file`;
  }

  if (command === null) {
    said.runtime = 'no runtime command was named';
    unset.push('runtime');
  } else if (findCommand(command, { cwd: dir }) === null) {
    said.runtime = `no program ${show(command)} is on this machine`;
  }

  return {
    missing: ['model', 'runtime'].filter((leaf) => leaf in said),
    said,
    unset,
    reason: [said.model, said.runtime].filter(Boolean).join(', and '),
  };
}

/**
 * Whether a path is a file that is really there.
 *
 * Exported beside `findCommand`, for the same reason: `src/validate.js` asks whether the model a
 * project names is on this machine, and a `statSync` of its own would be the second copy of this
 * answer rather than the one a run reads.
 */
export function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The path a command names, or null when this machine has no such program.
 *
 * A command carrying a separator is a path, and is resolved against `cwd` - the project directory,
 * because that is the `cwd` the program is started in: answered against the caller's own directory
 * instead, the presence check and the run would disagree about `runtime.command: "scripts/gen.py"`,
 * and one of the two would be wrong about a program that is there. A bare command is looked for on
 * `PATH` in the variable's order, with the extensions this platform appends to a name - which is
 * what `spawn` would do, except that a caller has to be able to ask "is it there" without starting
 * anything.
 *
 * Exported for the reason `isFile` is: `src/validate.js` reports a runtime this machine does not
 * have, and it has to ask this module rather than walk `PATH` a second time.
 */
export function findCommand(command, { cwd = process.cwd() } = {}) {
  if (command.includes('/') || command.includes('\\')) {
    const path = resolve(cwd, command);
    return isFile(path) ? path : null;
  }

  for (const entry of (process.env.PATH ?? '').split(pathDelimiter)) {
    if (entry === '') continue;
    for (const extension of EXTENSIONS) {
      const path = join(entry, `${command}${extension}`);
      if (isFile(path)) return path;
    }
  }

  return null;
}

/**
 * The scene and the settings a run was given, or the refusal that says which one is missing.
 *
 * Checked before anything is spawned, and checked by `estimate` too, so an estimate and the run it
 * estimates are never describing two different tasks.
 */
function readTask(task) {
  const scene = task?.scene;
  const id = scene?.id;

  if (typeof id !== 'string' || !SCENE_ID.test(id)) {
    throw new BackendError(
      id === undefined
        ? 'a scene needs an id - the asset is named after it, and a number moves when a scene does'
        : `${show(id)} is not an id a file can be named after; "scene-01" is`,
    );
  }

  const type = scene?.visual?.type;
  if (!Object.hasOwn(LOCAL_TYPES, type ?? '')) {
    throw new BackendError(
      `${id}: a local backend makes ${Object.keys(LOCAL_TYPES).join(' and ')}, not ${show(type)} - ` +
        'a screen recording, footage or a title card is placed by the assembler rather than generated',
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

/** The error a stop leaves behind: the program was stopped, and no partial asset was kept. */
function stopped(id, fraction) {
  return new CancelledError(
    `cancelled: ${id} at ${Math.round(fraction * 100)}% - the program was stopped and no partial asset was kept`,
  );
}

/** A limit as a person reads it: the option is milliseconds, and the sentence about it is prose. */
function limitWords(limitMs) {
  if (limitMs < 60_000) return `${limitMs} ms`;
  if (limitMs % 3_600_000 === 0) {
    const hours = limitMs / 3_600_000;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const minutes = Math.round(limitMs / 60_000);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/** A limit a caller names is a number of milliseconds, or it is the caller's own bug. */
function limitOf(limitMs) {
  if (typeof limitMs !== 'number' || !Number.isFinite(limitMs) || limitMs < 1) {
    throw new TypeError(`a call limit is a number of milliseconds, at least 1, not ${show(limitMs)}`);
  }
  return limitMs;
}

/**
 * The task a program is handed, as one JSON object.
 *
 * A file rather than stdin, because every local generator is a different program - a script, a
 * shell over a CLI, a wrapper around a server - and a path in `argv` is the one way to hand one a
 * structured task with no shell, no quoting rule and no encoding to get wrong. `output` is absolute
 * so the program can write it from any directory, and `path` is the project's own spelling of the
 * same file, so a line of its log names something a person can find.
 */
function taskPayload({ id, type, settings, output, path, model }) {
  return { backend: BACKEND_NAME, model, scene: id, type, output, path, settings };
}

/**
 * A local backend aimed at the model in `model`, run by the program in `runtime`.
 *
 * `dir` is the project directory and it is required, for the reason `createMockBackend` requires
 * its own: the engine resolves nothing against a working directory of its own, and a backend that
 * guessed where a project is would be a second pipeline.
 *
 * `model` is `{ name, file }` and `runtime` is `{ command, args }`. Neither one is required in the
 * sense of throwing: a machine that has not been set up yet is what `inspect` exists to describe, so
 * a missing model or program is reported as missing and a call that needs one is refused with the
 * reason. `memory_mb` is what a profile has declared this model needs, and 0 means nothing has.
 *
 * `limitMs` bounds one call: a program that has not answered within it is killed and the call fails
 * as a `BackendError`, which a profile retries the way it retries any other failure. It is the hour
 * `DEFAULT_CALL_LIMIT_MS` states, named here so a test can prove the bound in milliseconds.
 */
export function createLocalBackend({
  dir,
  runtime,
  model,
  software = 'unspecified',
  memory_mb = 0,
  limitMs = DEFAULT_CALL_LIMIT_MS,
} = {}) {
  if (typeof dir !== 'string' || dir === '') {
    throw new TypeError('createLocalBackend needs dir: the project directory its asset is written into');
  }

  const limit = limitOf(limitMs);

  const root = resolve(dir);
  const name = typeof model?.name === 'string' && model.name !== '' ? model.name : 'local-video-1';
  const weights = typeof model?.file === 'string' && model.file !== '' ? resolve(model.file) : null;
  const program = typeof runtime?.command === 'string' && runtime.command !== '' ? runtime.command : null;
  const programArgs = Array.isArray(runtime?.args) ? runtime.args.map(String) : [];

  let loaded = false;
  let inFlight = null;
  let stopping = false;
  let running = null;
  let last = { scene: null, fraction: 0 };

  /** A path as the project records it: relative to the project, spelled with `/`. */
  const projectPath = (absolute) => relativeTo(root, absolute).replaceAll('\\', '/');

  /**
   * What this machine is missing, in the order a run would touch it: the model, then the program.
   *
   * Asked afresh by every call rather than remembered: a model downloaded while the project was open
   * is present, and an answer from an hour ago would refuse a job that can run now.
   */
  const absence = () => absenceFor({ dir: root, model: { file: weights }, runtime: { command: program } });

  /** The refusal a call gets when this machine cannot run the job at all. */
  function refuseUnavailable(id, verb) {
    const { missing, reason } = absence();
    if (missing.length === 0) return;

    const doing = id === null ? `cannot ${verb}` : `${id} cannot ${verb}`;
    throw new BackendError(
      `${BACKEND_NAME}: ${doing} - ${reason} - a local job needs its model and the program that runs it`,
    );
  }

  async function inspect() {
    const { missing, reason } = absence();

    return {
      backend: BACKEND_NAME,
      model: name,
      software,
      available: missing.length === 0,
      missing,
      reason: missing.length === 0 ? null : reason,
    };
  }

  async function estimate(task) {
    const { id, type } = readTask(task);
    refuseUnavailable(id, 'estimate');

    const seconds = task?.scene?.duration_seconds;

    return {
      scene: id,
      type,
      duration_seconds: typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : null,
      memory_mb,
    };
  }

  async function load() {
    refuseUnavailable(null, 'load');
    loaded = true;
    return { backend: BACKEND_NAME, model: name, loaded };
  }

  async function unload() {
    loaded = false;
    return { backend: BACKEND_NAME, model: name, loaded };
  }

  async function progress() {
    return { scene: last.scene, fraction: last.fraction };
  }

  async function cancel() {
    if (running === null) return { cancelled: false };
    stopping = true;
    running.kill();
    return { cancelled: true };
  }

  /**
   * Run the program once, and settle when it exits - or stop it when it has had its hour.
   *
   * Progress arrives as JSON lines on stdout; every other line, from either stream, is kept as the
   * program's own words, so a non-zero exit can be quoted rather than reported as a number nobody can
   * act on. The streams are read as text because a generator writes sentences, and a fraction has to
   * survive the encoding that carried it.
   *
   * `limitMs` is the bound this call keeps: a program that has not answered is killed rather than
   * waited out, and the call fails naming the scene, the limit and the lines it did print. A stop a
   * person asked for outranks it - that is why `stopping` is read first - and the answer still comes
   * from `close`, so what the program said is read whole rather than cut in half by the clock.
   */
  function spawnProgram(path, taskFile, { id, onProgress, limitMs }) {
    return new Promise((settle, refuse) => {
      let said = '';
      let buffer = '';
      let gaveUp = false;

      /** The last handful of lines the program printed: what a refusal quotes. */
      const keep = (line) => {
        said = `${said}\n${line}`.split('\n').filter((part) => part !== '').slice(-5).join('\n');
      };

      const read = (line) => {
        const text = line.trim();
        if (text === '') return;

        let tick = null;
        try {
          tick = JSON.parse(text);
        } catch {
          tick = null; // a program may print a banner; only a fraction is progress
        }

        const fraction = tick?.fraction;
        if (typeof fraction !== 'number' || !Number.isFinite(fraction)) {
          keep(text);
          return;
        }

        last = { scene: id, fraction: Math.min(1, Math.max(0, fraction)) };
        if (typeof onProgress === 'function') onProgress(last);
      };

      const started = spawn(path, [...programArgs, taskFile], {
        cwd: root,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      running = started;

      started.stdout.setEncoding('utf8');
      started.stdout.on('data', (chunk) => {
        buffer += chunk;
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) read(line);
      });

      started.stderr.setEncoding('utf8');
      started.stderr.on('data', (chunk) => keep(chunk.trim()));

      // The clock the call is held to. Cleared wherever the call settles, because a timer still
      // pending would hold the run - and a test's process - open for the whole of a limit after the
      // answer was already known.
      const clock = setTimeout(() => {
        gaveUp = true;
        started.kill();
      }, limitMs);
      const stopClock = () => clearTimeout(clock);

      started.on('error', (error) => {
        stopClock();
        refuse(new BackendError(`${id}: the program would not start - ${error.message}`, error));
      });

      started.on('close', (code) => {
        stopClock();
        if (buffer.trim() !== '') read(buffer);

        if (stopping) {
          refuse(stopped(id, last.fraction));
          return;
        }

        // A program that finished as the clock fired is an asset rather than a timeout: the race is
        // real, and the file it wrote is the one that was asked for.
        if (gaveUp && code !== 0) {
          refuse(
            new BackendError(
              `${id}: the program did not answer within ${limitWords(limitMs)} - the run stopped it rather than hold the machine; ${said === '' ? 'it said nothing' : said}`,
            ),
          );
          return;
        }

        if (code !== 0) {
          const words = said === '' ? 'it said nothing' : said;
          refuse(new BackendError(`${id}: the program exited ${code} - ${words}`));
          return;
        }

        settle();
      });
    });
  }

  async function run(task, { onProgress } = {}) {
    // The machine is reported before the lifecycle: a project on a machine with no model is refused
    // for the thing a person can fix, and "run before load" is what a caller who has one to load
    // gets. The scene is named from the task as written, so a refusal says which scene it could not
    // run before the task is checked field by field.
    refuseUnavailable(typeof task?.scene?.id === 'string' ? task.scene.id : null, 'run');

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

    const absolute = join(root, GENERATED_DIRECTORY, `${id}.${LOCAL_TYPES[type]}`);
    const existedBefore = isFile(absolute);
    const work = mkdtempSync(join(tmpdir(), 'clipspindle-local-'));
    const taskFile = join(work, TASK_FILE);
    const payload = taskPayload({
      id,
      type,
      settings,
      output: absolute,
      path: projectPath(absolute),
      model: name,
    });

    writeFileSync(taskFile, `${JSON.stringify(payload, null, 2)}\n`);

    inFlight = id;
    last = { scene: id, fraction: 0 };

    try {
      mkdirSync(dirname(absolute), { recursive: true });
      await spawnProgram(findCommand(program, { cwd: root }), taskFile, { id, onProgress, limitMs: limit });

      if (!isFile(absolute)) {
        throw new BackendError(
          `${id}: the program exited 0 but wrote no file at ${show(projectPath(absolute))} - ` +
            'a run that made nothing is not a finished scene',
        );
      }

      return {
        scene: id,
        type,
        path: projectPath(absolute),
        absolute,
        bytes: statSync(absolute).size,
        settings,
      };
    } catch (error) {
      // An output this run started goes with it. An asset from an earlier run stays, because that is
      // what the next attempt is compared against.
      if (!existedBefore) rmSync(absolute, { force: true });
      throw error;
    } finally {
      inFlight = null;
      stopping = false;
      running = null;
      rmSync(work, { recursive: true, force: true });
    }
  }

  return assertBackend({ inspect, estimate, load, run, progress, cancel, unload });
}
