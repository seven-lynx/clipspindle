// The local backend, driven the way a project drives it: a model file on this machine, and a program
// that turns one task into an asset.
//
// Nothing here needs a GPU, a checkpoint or a download. The program is a script the test writes into
// the temporary project and runs with `process.execPath`, so a run is a real child process - spawned,
// reported on, stopped - on every platform CI has, and what it writes is the task it was handed. The
// fixtures are projects `init` wrote, the same way `test/mock-backend.test.js` builds them, so the
// directory an asset lands in is the one the tool really creates.
//
// The contract being tested is the one in the module header: one JSON task file in `argv`,
// `{"fraction": n}` lines on stdout, and the asset at the path the task names. A program that does
// any of that differently is refused, and the refusal is what several of these tests are about.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { BACKEND_METHODS, BackendError, CancelledError, assertBackend } from '../src/backends/index.js';
import {
  BACKEND_NAME,
  DEFAULT_CALL_LIMIT_MS,
  GENERATED_DIRECTORY,
  LOCAL_TYPES,
  TASK_FILE,
  createLocalBackend,
  findCommand,
  isFile,
} from '../src/backends/local.js';
import { initProject } from '../src/init.js';
import { openLog, readLog } from '../src/logs.js';
import { resolveProfile, retrying } from '../src/profiles.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-local-backend-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A project `init` wrote, so the directory the asset lands in is the one the tool creates. */
const project = (t) => initProject({ name: 'spring-launch', cwd: workspace(t) }).dir;

/** What the project has generated, in the order a person listing the directory would see it. */
const generated = (dir) =>
  existsSync(join(dir, GENERATED_DIRECTORY)) ? readdirSync(join(dir, GENERATED_DIRECTORY)).sort() : [];

/** Weights this machine has: a file the test makes, because a model file is a file and nothing more. */
function weights(dir, name = 'local-video-1') {
  const file = join(dir, 'models', `video-${name}.ckpt`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, 'weights');
  return { name, file };
}

/** What every fixture program imports: a script that reads a task and writes a file. */
const PREAMBLE = [
  "import { existsSync, readFileSync, writeFileSync } from 'node:fs';",
  "import { basename } from 'node:path';",
  '',
  'const task = JSON.parse(readFileSync(process.argv[2], "utf8"));',
  '',
].join('\n');

/** The program a working machine has: it writes the asset, and says how far it has got. */
const WRITES = `${PREAMBLE}
writeFileSync(task.output, JSON.stringify({ ...task, file: basename(process.argv[2]) }));
console.log("clipspindle fixture: weights loaded");
for (const fraction of [0, 0.5, 1]) console.log(JSON.stringify({ fraction }));
`;

/** A program that fails the way a model does: a line of its own, and an exit code. */
const FAILS = `${PREAMBLE}
process.stderr.write("the model refused the prompt\\n");
process.exit(3);
`;

/** A program that claims success and writes nothing: worse than a failure, because it looks like one. */
const SILENT = `${PREAMBLE}
console.log(JSON.stringify({ fraction: 1 }));
`;

/** A program that writes its asset and then waits, until the flag the test owns is gone. */
const HANGS = (flag) => `${PREAMBLE}
writeFileSync(task.output, JSON.stringify({ ...task, file: basename(process.argv[2]) }));
console.log(JSON.stringify({ fraction: 0 }));
if (existsSync(${JSON.stringify(flag)})) {
  setInterval(() => {}, 1000);
} else {
  console.log(JSON.stringify({ fraction: 1 }));
}
`;

/**
 * A program that loads, says so, and then never answers: a generator that has stopped being alive.
 *
 * Nothing in it is broken - it starts, it prints what it loaded - which is what makes it the state
 * the old code could not leave, because the only thing a call waited on was a `close` it never sent.
 */
const NEVER_ANSWERS = `${PREAMBLE}
writeFileSync(1, "clipspindle fixture: weights loaded\\n");
setInterval(() => {}, 1000);
`;

let programs = 0;

/**
 * A program the backend can run: a script written into the project, and the node that runs it.
 *
 * The command is `process.execPath` rather than a name on `PATH`, so the presence check has a real
 * file to find on every platform rather than a lookup that depends on how CI was installed.
 */
function program(dir, body) {
  programs += 1;
  const script = join(dir, `generator-${programs}.mjs`);
  writeFileSync(script, body);
  return { command: process.execPath, args: [script] };
}

/** A backend a run can use: a model, a program, and the model loaded. */
async function ready(t, { software, memory_mb } = {}) {
  const dir = project(t);
  const backend = createLocalBackend({
    dir,
    model: weights(dir),
    runtime: program(dir, WRITES),
    ...(software === undefined ? {} : { software }),
    ...(memory_mb === undefined ? {} : { memory_mb }),
  });
  await backend.load();
  return { dir, backend };
}

/** The scene from the storyboard example, which is the one a backend is really asked for. */
const VIDEO = Object.freeze({
  id: 'scene-01',
  duration_seconds: 5,
  purpose: 'Opening hook',
  narration: 'Meet a clearer way to organize your work.',
  visual: Object.freeze({
    type: 'generated_video',
    prompt: 'A bright, uncluttered workspace, slow push in',
    status: 'planned',
  }),
});

/** A still, to show the extension follows the type rather than the backend. */
const IMAGE = Object.freeze({
  id: 'scene-02',
  duration_seconds: 4,
  visual: Object.freeze({ type: 'generated_image', prompt: 'A title frame in the brand colours', status: 'planned' }),
});

/** What a caller hands a run: the merged view it built from `project.yaml` and the scene. */
const SETTINGS = Object.freeze({
  prompt: VIDEO.visual.prompt,
  duration_seconds: 5,
  resolution: '720x1280',
  fps: 24,
  profile: 'low-memory',
});

/** Every call answers a promise, and hands back one value a caller can read. */
const answered = (value) => value !== null && typeof value === 'object' && typeof value.then === 'function';

test('the local backend is a backend: the seven calls, and every one of them a promise', async (t) => {
  const { backend } = await ready(t);

  assert.equal(assertBackend(backend, 'the local backend'), backend, 'assertBackend hands back what it checked');

  for (const method of BACKEND_METHODS) {
    const answer = backend[method]({ scene: VIDEO, settings: SETTINGS });
    assert.equal(answered(answer), true, `${method} returns a promise`);
    await answer.catch(() => {});
  }
});

test('a machine with no model and no program says so, and names both', async (t) => {
  const backend = createLocalBackend({ dir: project(t) });

  assert.deepEqual(await backend.inspect(), {
    backend: BACKEND_NAME,
    model: 'local-video-1',
    software: 'unspecified',
    available: false,
    missing: ['model', 'runtime'],
    reason: 'no model file was named, and no runtime command was named',
  });
});

test('a model and a program this machine has are present, and the report says which', async (t) => {
  const { backend } = await ready(t, { software: '2024.12' });

  assert.deepEqual(await backend.inspect(), {
    backend: BACKEND_NAME,
    model: 'local-video-1',
    software: '2024.12',
    available: true,
    missing: [],
    reason: null,
  });
});

test('a model that is not a file and a program that is not installed are reported, not thrown', async (t) => {
  const dir = project(t);

  const noModel = createLocalBackend({
    dir,
    runtime: program(dir, WRITES),
    model: { name: 'video-1', file: join(dir, 'nowhere.ckpt') },
  });
  const noProgram = createLocalBackend({ dir, model: weights(dir), runtime: { command: 'clipspindle-no-such-program' } });

  const withoutModel = await noModel.inspect();
  assert.equal(withoutModel.available, false);
  assert.deepEqual(withoutModel.missing, ['model']);
  assert.match(withoutModel.reason, /the model ".*nowhere\.ckpt" is not a file/, 'the path a person has to fix');

  const withoutProgram = await noProgram.inspect();
  assert.deepEqual(withoutProgram.missing, ['runtime']);
  assert.match(withoutProgram.reason, /no program "clipspindle-no-such-program" is on this machine/);

  await assert.rejects(noProgram.load(), (error) => {
    assert.ok(error instanceof BackendError, 'a refusal, so a caller reports it rather than crashing');
    assert.match(error.message, /^local: cannot load - /);
    assert.match(error.message, /is on this machine - a local job needs its model and the program that runs it$/);
    return true;
  });
});

test('a run before the model is loaded is refused, and nothing is written', async (t) => {
  const dir = project(t);
  const backend = createLocalBackend({ dir, model: weights(dir), runtime: program(dir, WRITES) });

  await assert.rejects(backend.run({ scene: VIDEO, settings: SETTINGS }), (error) => {
    assert.ok(error instanceof BackendError);
    assert.match(error.message, /run before load/);
    return true;
  });

  assert.deepEqual(generated(dir), [], 'a job that never ran made no asset');
});

test('a job this machine cannot run is refused with the reason rather than a stack trace', async (t) => {
  const dir = project(t);
  const backend = createLocalBackend({ dir });

  for (const call of [
    () => backend.estimate({ scene: VIDEO, settings: SETTINGS }),
    () => backend.run({ scene: VIDEO, settings: SETTINGS }),
    () => backend.load(),
  ]) {
    await assert.rejects(call(), (error) => {
      assert.ok(error instanceof BackendError, 'not a TypeError, and not a failed spawn surfacing raw');
      assert.match(error.message, /^local: /);
      assert.match(error.message, /no model file was named, and no runtime command was named/);
      assert.match(error.message, /a local job needs its model and the program that runs it$/);
      return true;
    });
  }

  await assert.rejects(backend.run({ scene: VIDEO, settings: SETTINGS }), /scene-01 cannot run - /);
  assert.deepEqual(generated(dir), []);
});

test('a scene a model does not make is refused, and nothing lands on disk', async (t) => {
  const { dir, backend } = await ready(t);
  let refusals = 0;

  for (const type of ['source_video', 'screen_recording', 'title_card', 'graphic', 'placeholder', 'storyboard']) {
    await assert.rejects(backend.run({ scene: { ...VIDEO, visual: { type } }, settings: SETTINGS }), (error) => {
      refusals += 1;
      assert.ok(error instanceof BackendError);
      assert.match(error.message, /a local backend makes generated_video and generated_image/, 'what it can make');
      assert.match(error.message, new RegExp(`not "${type}"`), 'and the type it was handed');
      return true;
    });
  }

  assert.equal(refusals, 6, 'every one of them was refused, not just the first');
  assert.deepEqual(generated(dir), []);
});

test('a scene with no id a file can carry, or no settings to record, is refused before anything runs', async (t) => {
  const { dir, backend } = await ready(t);

  await assert.rejects(backend.run({ scene: { ...VIDEO, id: undefined }, settings: SETTINGS }), /needs an id/);

  for (const id of ['scene 01', 'scene/01', '..', 'scene.01', 7, '']) {
    await assert.rejects(
      backend.run({ scene: { ...VIDEO, id }, settings: SETTINGS }),
      /is not an id a file can be named after/,
    );
  }

  for (const settings of [undefined, null, 'a prompt', ['prompt']]) {
    await assert.rejects(backend.run({ scene: VIDEO, settings }), /needs the settings it is recording/);
    await assert.rejects(backend.estimate({ scene: VIDEO, settings }), /needs the settings it is recording/);
  }

  assert.deepEqual(generated(dir), [], 'a run that was refused made no file');
});

test('the program is handed the task the run built, and the asset lands under assets/generated', async (t) => {
  const { dir, backend } = await ready(t);

  const video = await backend.run({ scene: VIDEO, settings: SETTINGS });
  const image = await backend.run({ scene: IMAGE, settings: SETTINGS });

  assert.deepEqual(Object.keys(LOCAL_TYPES), ['generated_video', 'generated_image']);
  assert.deepEqual(generated(dir), ['scene-01.mp4', 'scene-02.png'], 'the extension follows the type');

  assert.equal(video.path, 'assets/generated/scene-01.mp4', "project-relative, in the doc example's spelling");
  assert.equal(image.path, 'assets/generated/scene-02.png');
  assert.doesNotMatch(video.path, /\\/, 'a storyboard records forward slashes, on every platform');
  assert.equal(resolve(dir, video.path), video.absolute, 'the path it reports is the file it wrote');
  assert.equal(video.bytes, readFileSync(video.absolute).length, 'the count it reports is the file it wrote');

  const task = JSON.parse(readFileSync(video.absolute, 'utf8'));

  assert.equal(task.backend, BACKEND_NAME);
  assert.equal(task.model, 'local-video-1');
  assert.equal(task.scene, 'scene-01');
  assert.equal(task.type, 'generated_video');
  assert.equal(task.output, video.absolute, 'the program is told where to write, in the one spelling a path has');
  assert.equal(task.path, video.path, 'and the project spelling of it, so a line of its log is findable');
  assert.equal(task.file, TASK_FILE, 'the task is one file, at the name the module header gives');
  assert.deepEqual(task.settings, SETTINGS, 'and it carries the settings the run was given');
  assert.deepEqual(video.settings, SETTINGS, 'the result hands back exactly the settings it was given');
});

test('progress is the fractions the program printed, and a line that is not progress is ignored', async (t) => {
  const { backend } = await ready(t);

  assert.deepEqual(await backend.progress(), { scene: null, fraction: 0 }, 'nothing has run yet');

  const seen = [];
  await backend.run({ scene: VIDEO, settings: SETTINGS }, { onProgress: (tick) => seen.push(tick) });

  assert.deepEqual(
    seen,
    [0, 0.5, 1].map((fraction) => ({ scene: 'scene-01', fraction })),
    'the fixture prints a banner between the first two, and a banner is not a fraction',
  );
  assert.deepEqual(await backend.progress(), { scene: 'scene-01', fraction: 1 });

  const again = [];
  await backend.run({ scene: VIDEO, settings: SETTINGS }, { onProgress: (tick) => again.push(tick.fraction) });
  assert.deepEqual(again, [0, 0.5, 1], 'a second run starts again from zero');
});

test('a program that exits non-zero is a refusal naming its code and quoting its own last line', async (t) => {
  const dir = project(t);
  const backend = createLocalBackend({ dir, model: weights(dir), runtime: program(dir, FAILS) });
  await backend.load();

  await assert.rejects(backend.run({ scene: VIDEO, settings: SETTINGS }), (error) => {
    assert.ok(error instanceof BackendError, 'a refusal rather than a stack trace from a spawn');
    assert.match(error.message, /^scene-01: the program exited 3 - /);
    assert.match(error.message, /the model refused the prompt/, 'the program says why, in its own words');
    return true;
  });

  assert.deepEqual(generated(dir), [], 'a failed run leaves no asset behind');
});

test('a program that exits 0 and writes nothing is refused, because that is not a finished scene', async (t) => {
  const dir = project(t);
  const backend = createLocalBackend({ dir, model: weights(dir), runtime: program(dir, SILENT) });
  await backend.load();

  await assert.rejects(
    backend.run({ scene: VIDEO, settings: SETTINGS }),
    /scene-01: the program exited 0 but wrote no file at "assets\/generated\/scene-01\.mp4"/,
  );

  assert.deepEqual(generated(dir), []);
});

test('a cancelled run stops the program, keeps no partial asset, and leaves the backend able to run', async (t) => {
  const dir = project(t);
  const flag = join(dir, 'hang');
  writeFileSync(flag, '');

  const backend = createLocalBackend({ dir, model: weights(dir), runtime: program(dir, HANGS(flag)) });
  await backend.load();

  let ticked;
  const first = new Promise((settle) => {
    ticked = settle;
  });
  const running = backend.run({ scene: VIDEO, settings: SETTINGS }, { onProgress: () => ticked() });

  await first;
  assert.deepEqual(generated(dir), ['scene-01.mp4'], 'the program wrote its asset before it was stopped');

  const stoppedRun = assert.rejects(running, (error) => {
    assert.ok(error instanceof BackendError, 'a caller catches one family');
    assert.ok(error instanceof CancelledError);
    assert.equal(error.cancelled, true);
    assert.match(error.message, /^cancelled: scene-01 at 0% - /);
    return true;
  });

  assert.deepEqual(await backend.cancel(), { cancelled: true });
  await stoppedRun;

  assert.deepEqual(generated(dir), [], 'the asset this run started went with it');

  rmSync(flag);
  const again = await backend.run({ scene: VIDEO, settings: SETTINGS });
  assert.deepEqual(generated(dir), ['scene-01.mp4'], 'the same backend runs the next job');
  assert.equal(again.path, 'assets/generated/scene-01.mp4', 'and names the file it replaced');
});

test('a cancel with nothing running says so, and a second job is refused while one is in flight', async (t) => {
  const dir = project(t);
  const flag = join(dir, 'hang');
  writeFileSync(flag, '');

  const backend = createLocalBackend({ dir, model: weights(dir), runtime: program(dir, HANGS(flag)) });
  await backend.load();

  assert.deepEqual(await backend.cancel(), { cancelled: false }, 'there was nothing to stop');

  let ticked;
  const first = new Promise((settle) => {
    ticked = settle;
  });
  const running = backend.run({ scene: VIDEO, settings: SETTINGS }, { onProgress: () => ticked() });
  await first;

  const stoppedRun = assert.rejects(running, CancelledError);
  await assert.rejects(backend.run({ scene: IMAGE, settings: SETTINGS }), /scene-01 is already running/);
  await backend.cancel();
  await stoppedRun;

  assert.deepEqual(generated(dir), [], 'the job that was refused left nothing behind');
});

test('a program that never answers is a call that fails, and the call names what it waited for', async (t) => {
  assert.equal(DEFAULT_CALL_LIMIT_MS, 60 * 60_000, 'an hour: past a scene that is being made, short of forever');

  const dir = project(t);
  // Three quarters of a second: long enough that the program's first line lands before the clock
  // does, which is what the quoting below is about, and short enough to sit in a suite.
  const backend = createLocalBackend({ dir, model: weights(dir), runtime: program(dir, NEVER_ANSWERS), limitMs: 750 });
  await backend.load();

  const started = Date.now();
  await assert.rejects(backend.run({ scene: VIDEO, settings: SETTINGS }), (error) => {
    assert.ok(error instanceof BackendError, 'a caller catches one family');
    assert.equal(error.cancelled, false, 'a limit is not a person asking the run to stop');
    assert.match(
      error.message,
      /^scene-01: the program did not answer within 750 ms - the run stopped it rather than hold the machine; /,
      'the scene and the limit are both in the sentence',
    );
    assert.match(error.message, /weights loaded/, 'and the last line the program printed');
    return true;
  });

  assert.ok(Date.now() - started < 30_000, 'the call ended on its own limit rather than on the program exiting');
  assert.deepEqual(generated(dir), [], 'the scene the call gave up on left no asset');

  // The machine is free again: the run that gave up let go of what it held, so the next job is not
  // refused for a scene that is no longer running.
  await assert.rejects(backend.run({ scene: VIDEO, settings: SETTINGS }), (error) => {
    assert.doesNotMatch(error.message, /already running/);
    assert.match(error.message, /did not answer within/);
    return true;
  });
});

test('a call that ran out of time is retried as far as the profile says, and the log names every try', async (t) => {
  const dir = project(t);
  const backend = createLocalBackend({ dir, model: weights(dir), runtime: program(dir, NEVER_ANSWERS), limitMs: 100 });
  await backend.load();

  const log = openLog({ dir, job: 'generate' });
  const profiled = retrying(backend, { profile: resolveProfile('low-memory'), log });

  await assert.rejects(profiled.run({ scene: VIDEO, settings: SETTINGS }), BackendError);

  const retries = readLog({ dir, job: 'generate' }).filter((entry) => entry.event === 'retried');
  assert.equal(retries.length, 1, 'low-memory tries twice, so it retries once');
  assert.equal(retries[0].subject, 'scene-01');
  assert.match(
    retries[0].detail,
    /^attempt 1 of 2: scene-01: the program did not answer within 100 ms/,
    'the log says which try it was, and why it ended',
  );
  assert.deepEqual(generated(dir), []);
});

test('a limit that is not a number of milliseconds is the caller\'s bug, not the machine\'s', (t) => {
  const dir = project(t);

  for (const limitMs of [0, -1, Number.NaN, '200', Infinity]) {
    assert.throws(
      () => createLocalBackend({ dir, model: weights(dir), runtime: program(dir, WRITES), limitMs }),
      (error) => error instanceof TypeError && /a call limit is a number of milliseconds/.test(error.message),
      `${String(limitMs)} is not a limit`,
    );
  }
});

test('an estimate refuses what a run would refuse, and otherwise describes the job it estimates', async (t) => {
  const dir = project(t);
  const unavailable = createLocalBackend({ dir });

  await assert.rejects(unavailable.estimate({ scene: VIDEO, settings: SETTINGS }), (error) => {
    assert.ok(error instanceof BackendError);
    assert.match(error.message, /^local: scene-01 cannot estimate - /);
    return true;
  });

  const backend = createLocalBackend({
    dir,
    model: weights(dir),
    runtime: program(dir, WRITES),
    memory_mb: 6144,
  });
  const estimate = await backend.estimate({ scene: VIDEO, settings: SETTINGS });

  assert.deepEqual(estimate, {
    scene: 'scene-01',
    type: 'generated_video',
    duration_seconds: 5,
    memory_mb: 6144,
  });
  assert.deepEqual(generated(dir), [], 'an estimate is not a run');
});

test('a backend with no project directory is refused before anything is written', () => {
  assert.throws(() => createLocalBackend(), TypeError, 'the engine will not guess where the project is');
  assert.throws(() => createLocalBackend({}), TypeError);
  assert.throws(() => createLocalBackend({ dir: '' }), TypeError);
});

test('the lookup presence is answered with is exported, and finds a program the way a run starts it', async (t) => {
  const dir = project(t);

  assert.equal(isFile(process.execPath), true, 'a file that is there');
  assert.equal(isFile(join(dir, 'nowhere.ckpt')), false, 'and a path that is not');
  assert.equal(findCommand(process.execPath), resolve(process.execPath), 'a path is taken as written');
  assert.equal(findCommand('clipspindle-no-such-program'), null, 'a name no directory on PATH holds is null');

  // A command carrying a separator is a path, and the path it names is the project's own - that is
  // the `cwd` the program is started in, so the presence check and the run cannot disagree about a
  // project that names its generator at a path inside itself.
  const relative = 'scripts/generator-under-test.mjs';
  const script = join(dir, ...relative.split('/'));
  mkdirSync(dirname(script), { recursive: true });
  writeFileSync(script, WRITES);

  assert.equal(findCommand(relative, { cwd: dir }), script);
  assert.equal(findCommand(relative), null, 'and it is not answered against whatever directory asked');

  const backend = createLocalBackend({
    dir,
    model: weights(dir),
    runtime: { command: relative },
  });
  const report = await backend.inspect();

  assert.deepEqual(report.missing, [], 'the backend asks the same question, so it cannot disagree with validate');
  assert.equal(report.available, true);
});



