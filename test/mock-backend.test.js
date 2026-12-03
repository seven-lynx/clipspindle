// The mock backend and the interface it answers: seven calls defined once, and one placeholder per
// scene whose bytes are a function of what the run was given.
//
// The fixtures are projects `init` wrote, the same way `test/init.test.js` builds them, so the
// directory the placeholder lands in is the one the tool really creates. Nothing here spawns the
// CLI: `src/backends/` has no verb of its own yet, and the seam this step ships is the engine's -
// an interface a second backend will answer to, and a caller that awaits it whatever it is.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import {
  BACKEND_METHODS,
  BackendError,
  CancelledError,
  assertBackend,
} from '../src/backends/index.js';
import {
  BACKEND_NAME,
  GENERATED_DIRECTORY,
  MOCK_TYPES,
  PROGRESS_TICKS,
  createMockBackend,
} from '../src/backends/mock.js';
import { initProject } from '../src/init.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-mock-backend-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A project `init` wrote, so the directory the mock writes into is the one the tool creates. */
const project = (t) => initProject({ name: 'spring-launch', cwd: workspace(t) }).dir;

/** What the project has generated, in the order a person listing the directory would see it. */
const generated = (dir) =>
  existsSync(join(dir, GENERATED_DIRECTORY)) ? readdirSync(join(dir, GENERATED_DIRECTORY)).sort() : [];

/** A backend that is loaded and ready: the state every run below is written for. */
async function loaded(t) {
  const dir = project(t);
  const backend = createMockBackend({ dir });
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

test('the interface is the seven calls a model lifecycle makes, in the order it makes them', () => {
  assert.deepEqual([...BACKEND_METHODS], ['inspect', 'estimate', 'load', 'run', 'progress', 'cancel', 'unload']);
  assert.ok(Object.isFrozen(BACKEND_METHODS), 'a caller cannot add a call the interface does not have');
  assert.equal(new Set(BACKEND_METHODS).size, BACKEND_METHODS.length, 'no call is listed twice');
});

test('every call answers a promise, so a caller written against the mock cannot come out synchronous', async (t) => {
  const { backend } = await loaded(t);

  for (const method of BACKEND_METHODS) {
    const answer = backend[method]({ scene: VIDEO, settings: SETTINGS });
    assert.equal(answered(answer), true, `${method} returns a promise`);
    await answer.catch(() => {});
  }
});

test('a backend is an object with those seven calls, and the mock passes its own check', async (t) => {
  const { backend } = await loaded(t);

  assert.equal(assertBackend(backend, 'the mock'), backend, 'assertBackend hands back what it checked');

  for (const method of BACKEND_METHODS) {
    const broken = { ...backend };
    delete broken[method];

    assert.throws(
      () => assertBackend(broken),
      (error) => {
        assert.ok(error instanceof TypeError, 'a caller broke the interface: that is a bug, not a refusal');
        assert.match(error.message, new RegExp(`\\bno ${method}\\b`), 'the missing call is named');
        assert.match(
          error.message,
          /inspect, estimate, load, run, progress, cancel, unload/,
          'and the refusal says what a backend has instead',
        );
        return true;
      },
    );
  }

  assert.throws(() => assertBackend({ ...backend, run: 'yes' }), /\bno run\b/, 'present but not a call is not there');
  assert.throws(() => assertBackend(null), TypeError);
  assert.throws(() => assertBackend('mock'), TypeError);
});

test('the mock is always available and needs no files, and loading twice says what loading said', async (t) => {
  const backend = createMockBackend({ dir: project(t), model: 'mock-video-2', software: '9.9.9' });

  assert.deepEqual(await backend.inspect(), {
    backend: BACKEND_NAME,
    model: 'mock-video-2',
    software: '9.9.9',
    available: true,
  });

  assert.deepEqual(await backend.load(), { backend: BACKEND_NAME, model: 'mock-video-2', loaded: true });
  assert.deepEqual(await backend.load(), await backend.load(), 'a second load is not a second answer');
  assert.deepEqual(await backend.unload(), { backend: BACKEND_NAME, model: 'mock-video-2', loaded: false });
  assert.deepEqual(await backend.unload(), await backend.unload());
});

test('a run before the model is loaded is refused, and nothing is written', async (t) => {
  const dir = project(t);
  const backend = createMockBackend({ dir });

  await assert.rejects(backend.run({ scene: VIDEO, settings: SETTINGS }), (error) => {
    assert.ok(error instanceof BackendError, 'a refusal, so a caller reports it rather than crashing');
    assert.match(error.message, /run before load/);
    return true;
  });

  assert.deepEqual(generated(dir), [], 'a job that never ran made no asset');
});

test('a scene a model does not make is refused, and nothing lands on disk', async (t) => {
  const { dir, backend } = await loaded(t);
  let refusals = 0;

  for (const type of ['source_video', 'screen_recording', 'title_card', 'graphic', 'placeholder', 'storyboard']) {
    await assert.rejects(backend.run({ scene: { ...VIDEO, visual: { type } }, settings: SETTINGS }), (error) => {
      refusals += 1;
      assert.ok(error instanceof BackendError);
      assert.match(error.message, /a mock makes generated_video and generated_image/, 'what it can make is named');
      assert.match(error.message, new RegExp(`not "${type}"`), 'and so is the type it was handed');
      return true;
    });
  }

  assert.equal(refusals, 6, 'every one of them was refused, not just the first');
  assert.deepEqual(generated(dir), []);
});

test('a scene with no id a file can carry is refused, because the placeholder is named after it', async (t) => {
  const { dir, backend } = await loaded(t);

  await assert.rejects(backend.run({ scene: { ...VIDEO, id: undefined }, settings: SETTINGS }), /needs an id/);

  for (const id of ['scene 01', 'scene/01', 'scene.01', 7, '']) {
    await assert.rejects(
      backend.run({ scene: { ...VIDEO, id }, settings: SETTINGS }),
      /is not an id a file can be named after/,
    );
  }

  assert.deepEqual(generated(dir), []);
});

test('one placeholder per scene, under assets/generated, named the way a real generation would be', async (t) => {
  const { dir, backend } = await loaded(t);

  const video = await backend.run({ scene: VIDEO, settings: SETTINGS });
  const image = await backend.run({ scene: IMAGE, settings: SETTINGS });

  assert.deepEqual(Object.keys(MOCK_TYPES), ['generated_video', 'generated_image']);
  assert.deepEqual(generated(dir), ['scene-01.mp4', 'scene-02.png'], 'the extension follows the type');

  assert.equal(video.path, 'assets/generated/scene-01.mp4', 'project-relative, in the doc example\'s spelling');
  assert.equal(image.path, 'assets/generated/scene-02.png');
  assert.doesNotMatch(video.path, /\\/, 'a storyboard records forward slashes, on every platform');
  assert.equal(resolve(dir, video.path), video.absolute, 'the path it reports is the file it wrote');
  assert.deepEqual(
    { scene: video.scene, type: video.type, bytes: video.bytes },
    { scene: 'scene-01', type: 'generated_video', bytes: readFileSync(video.absolute).length },
    'the result describes the scene it filled and the file it made',
  );
});

test('the same settings are the same bytes in any order, and a changed setting is a different asset', async (t) => {
  const { backend } = await loaded(t);

  const first = await backend.run({ scene: VIDEO, settings: SETTINGS });
  const bytes = readFileSync(first.absolute);

  await backend.run({ scene: VIDEO, settings: SETTINGS });
  assert.deepEqual(readFileSync(first.absolute), bytes, 'a second run is not a second answer');

  const reordered = Object.fromEntries(Object.entries(SETTINGS).reverse());
  assert.notDeepEqual(Object.keys(reordered), Object.keys(SETTINGS), 'the fixture really is in another order');
  await backend.run({ scene: VIDEO, settings: reordered });
  assert.deepEqual(readFileSync(first.absolute), bytes, 'the order the settings arrive in is not part of the asset');

  const changed = await backend.run({ scene: VIDEO, settings: { ...SETTINGS, prompt: 'A dark, cluttered room' } });
  assert.notDeepEqual(readFileSync(changed.absolute), bytes, 'a new prompt is a new asset');
});

test('the placeholder records the scene, the model and the settings it was given', async (t) => {
  const { dir, backend } = await loaded(t);

  const result = await backend.run({ scene: VIDEO, settings: SETTINGS });
  const text = readFileSync(result.absolute, 'utf8');

  assert.match(text, /^mock backend, version unspecified$/m, 'a build that does not know its version says so');
  assert.match(text, /^backend: mock$/m);
  assert.match(text, /^model: mock-video-1$/m);
  assert.match(text, /^scene: scene-01$/m);
  assert.match(text, /^type: generated_video$/m);
  assert.match(text, /^ {2}prompt: "A bright, uncluttered workspace, slow push in"$/m);
  assert.match(text, /^ {2}duration_seconds: 5$/m);
  assert.match(text, /^ {2}resolution: "720x1280"$/m);
  assert.match(text, /^ {2}fps: 24$/m);
  assert.doesNotMatch(text, /null/, 'a setting nobody set is not a line saying null');

  assert.deepEqual(result.settings, SETTINGS, 'the run hands back exactly the settings it was given');
  assert.equal(result.bytes, Buffer.byteLength(text, 'utf8'), 'the count it reports is the file it wrote');

  const versioned = createMockBackend({ dir: project(t), software: '1.2.3' });
  await versioned.load();
  const stamped = await versioned.run({ scene: IMAGE, settings: SETTINGS });
  assert.match(
    readFileSync(stamped.absolute, 'utf8'),
    /^mock backend, version 1\.2\.3$/m,
    'a version it was given is what it writes',
  );
});

test('an estimate says what the run will write, and asks for no memory it does not use', async (t) => {
  const dir = project(t);
  const backend = createMockBackend({ dir });

  const estimate = await backend.estimate({ scene: VIDEO, settings: SETTINGS });

  assert.equal(estimate.scene, 'scene-01');
  assert.equal(estimate.type, 'generated_video');
  assert.equal(estimate.memory_mb, 0, 'a mock holds no model, so it asks for none of what the profile schedules');

  await backend.load();
  const result = await backend.run({ scene: VIDEO, settings: SETTINGS });
  assert.equal(estimate.bytes, result.bytes, 'the estimate is the file the run then wrote');
  assert.equal(estimate.bytes, readFileSync(result.absolute).length);
});

test('progress climbs from nothing to done, and says what it last reported', async (t) => {
  const { backend } = await loaded(t);

  assert.deepEqual(await backend.progress(), { scene: null, fraction: 0 }, 'nothing has run yet');

  const seen = [];
  await backend.run({ scene: VIDEO, settings: SETTINGS }, { onProgress: (tick) => seen.push(tick) });

  assert.deepEqual(
    seen,
    PROGRESS_TICKS.map((fraction) => ({ scene: 'scene-01', fraction })),
    'start, halfway, done - in that order, and no further',
  );
  assert.deepEqual(await backend.progress(), { scene: 'scene-01', fraction: 1 });

  const again = [];
  await backend.run({ scene: VIDEO, settings: SETTINGS }, { onProgress: (tick) => again.push(tick.fraction) });
  assert.deepEqual(again, [...PROGRESS_TICKS], 'a second run starts again from zero');
});

test('a cancelled run stops, writes nothing, and leaves the backend able to run the next job', async (t) => {
  const { dir, backend } = await loaded(t);

  await assert.rejects(
    backend.run({ scene: VIDEO, settings: SETTINGS }, { onProgress: () => void backend.cancel() }),
    (error) => {
      assert.ok(error instanceof BackendError, 'a caller catches one family');
      assert.ok(error instanceof CancelledError);
      assert.equal(error.cancelled, true);
      assert.match(error.message, /^cancelled: scene-01 at 0% - nothing was written$/);
      return true;
    },
  );

  assert.deepEqual(generated(dir), [], 'no half-made asset for a resumed job to mistake for work already done');

  await backend.run({ scene: VIDEO, settings: SETTINGS });
  assert.deepEqual(generated(dir), ['scene-01.mp4'], 'the same backend runs the next job');
});

test('a cancel with nothing running says so, and does not poison the next run', async (t) => {
  const { dir, backend } = await loaded(t);

  assert.deepEqual(await backend.cancel(), { cancelled: false }, 'there was nothing to stop');
  assert.deepEqual(await backend.progress(), { scene: null, fraction: 0 });

  await backend.run({ scene: VIDEO, settings: SETTINGS });
  assert.deepEqual(generated(dir), ['scene-01.mp4'], 'the run after it was not stopped before it started');
});

test('the mock runs one task at a time, the way the low-memory profile schedules them', async (t) => {
  const { dir, backend } = await loaded(t);

  const running = backend.run({ scene: VIDEO, settings: SETTINGS });
  await assert.rejects(backend.run({ scene: IMAGE, settings: SETTINGS }), /scene-01 is already running/);
  await running;

  assert.deepEqual(generated(dir), ['scene-01.mp4'], 'the refused job left nothing behind');
});

test('a backend with no project directory, or a run without settings, is refused before anything is written', async (t) => {
  assert.throws(() => createMockBackend(), TypeError, 'the engine will not guess where the project is');
  assert.throws(() => createMockBackend({}), TypeError);
  assert.throws(() => createMockBackend({ dir: '' }), TypeError);

  const { dir, backend } = await loaded(t);

  for (const settings of [undefined, null, 'a prompt', ['prompt']]) {
    await assert.rejects(backend.run({ scene: VIDEO, settings }), /needs the settings it is recording/);
    await assert.rejects(backend.estimate({ scene: VIDEO, settings }), /needs the settings it is recording/);
  }

  assert.deepEqual(generated(dir), [], 'a run with no record to write made no file');
});
