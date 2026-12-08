// The record a run leaves behind (`src/jobs.js`): what produced each asset, and the step a resume
// starts from. The fixtures are projects `init` wrote and `plan` planned, the way
// `test/generate.test.js` builds them, filled by the mock backend - so a step's settings, seed and
// asset are the ones the tool really writes. A scene that fails, a run that is cancelled and a
// backend that falls over with an error it never named are states a real model reaches on a machine
// nobody runs a test on.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { BACKEND_METHODS, BackendError, CancelledError } from '../src/backends/index.js';
import { createMockBackend } from '../src/backends/mock.js';
import { settingsFor } from '../src/generate.js';
import { initProject } from '../src/init.js';
import {
  DEFAULT_JOB,
  JOB_DIRECTORY,
  JOB_ID,
  JOB_STATES,
  JobError,
  STEP_STATES,
  nextSteps,
  openJob,
  readJob,
  runJob,
  seedFor,
} from '../src/jobs.js';
import { planProject } from '../src/planner.js';
import { readProject } from '../src/project.js';
import { updateScene } from '../src/storyboard.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-jobs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** The three beats the brief below holds, in the order the file writes them. */
const BEATS = [
  'Meet a clearer way to organize your work.',
  'Find the details you need, right when you need them.',
  'Try it today.',
];

/** A brief a person filled in: the skeleton `init` writes, with the section the planner reads. */
const BRIEF = ['# Spring feature launch', '', '## What this is', '', BEATS.join(' '), ''].join('\n');

/**
 * A project `init` wrote and `plan` planned: `scene-01` and `scene-02` are `generated_video`, and
 * `scene-03` is the closing `title_card` - the scene a job must not hold a step for.
 */
function planned(t) {
  const dir = initProject({ name: 'spring-launch', cwd: workspace(t), template: 'product-ad' }).dir;
  writeFileSync(join(dir, 'brief.md'), BRIEF);
  // The template seeded a storyboard; the plan this test wants is the one that replaces it.
  planProject({ dir, overwrite: true });
  return dir;
}

/** One scene as the storyboard records it, by id. */
function sceneOf(dir, id) {
  const { storyboard } = readProject(dir);
  const found = storyboard.scenes.find((each) => each.id === id);
  assert.ok(found !== undefined, `the storyboard holds ${id}`);
  return found;
}

/** The settings a step records: what the project states, and the seed the job chose. */
function expectedSettings(project, scene, job) {
  const settings = {};
  for (const [key, value] of Object.entries(settingsFor(project, scene))) {
    if (value !== null) settings[key] = value;
  }
  settings.seed = seedFor(job, scene.id);
  return settings;
}

/** A backend that logs the calls a run makes, wrapping one that really answers them. */
function recorded(backend) {
  const calls = [];
  const proxy = { ...backend };

  for (const method of BACKEND_METHODS) {
    proxy[method] = async (...args) => {
      calls.push(method === 'run' ? `run ${args[0]?.scene?.id}` : method);
      return backend[method](...args);
    };
  }

  return { backend: proxy, calls };
}

/**
 * The mock, with one scene answering something other than an asset: the error to throw is whatever
 * the test staged, so a refusal and a stop are the same shape from the outside.
 */
function staged(options, { on = 'scene-02', fail }) {
  const mock = createMockBackend(options);

  return {
    ...mock,
    run: async (task, progress) => {
      if (task.scene.id === on) throw fail(task);
      return mock.run(task, progress);
    },
  };
}

test('the record lives under jobs/, and its two lists are closed', () => {
  assert.equal(JOB_DIRECTORY, 'jobs');
  assert.equal(DEFAULT_JOB, 'generate');
  assert.deepEqual(STEP_STATES, ['pending', 'done', 'failed'], 'the three states a resume reads');
  assert.deepEqual(JOB_STATES, ['running', 'complete', 'failed', 'cancelled']);

  for (const list of [STEP_STATES, JOB_STATES]) {
    assert.ok(Object.isFrozen(list), 'a caller cannot append a name to the list');
    assert.equal(new Set(list).size, list.length, 'no name is listed twice');
    for (const name of list) assert.match(name, /^[a-z][a-z0-9_]*$/, `${name} is snake_case`);
  }

  for (const name of ['generate', 'take-2', 'spring_launch']) assert.match(name, JOB_ID);
  for (const name of ['../escape', 'a/b', 'scene.01', '']) {
    assert.doesNotMatch(name, JOB_ID, `${JSON.stringify(name)} is not a file name`);
  }
});

test("the seed is the job's: the same job and scene always ask for the same asset", () => {
  assert.equal(seedFor('generate', 'scene-01'), seedFor('generate', 'scene-01'), 'a re-run asks for the same asset');

  for (const [job, id] of [['generate', 'scene-01'], ['generate', 'scene-02'], ['take-2', 'scene-01']]) {
    const seed = seedFor(job, id);
    assert.ok(
      Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff,
      `${job}/${id} is a 32-bit unsigned integer, not a float a backend cannot use`,
    );
  }

  assert.notEqual(seedFor('generate', 'scene-01'), seedFor('generate', 'scene-02'), 'a different scene is a different asset');
  assert.notEqual(seedFor('generate', 'scene-01'), seedFor('take-2', 'scene-01'), 'a second attempt is a second seed');
});

test('a run writes one step per scene a model makes, and each step names what produced its asset', async (t) => {
  const dir = planned(t);
  const { project } = readProject(dir);

  const run = await runJob({ dir, backend: createMockBackend({ dir }) });

  assert.equal(run.state, 'complete');
  assert.equal(run.resumed, false, 'nothing was there to resume');
  assert.equal(run.relative, 'jobs/generate.yaml');
  assert.equal(run.path, join(dir, 'jobs', 'generate.yaml'));
  assert.deepEqual(run.steps.map((step) => step.id), ['scene-01', 'scene-02'], 'the closing title card is not a step');

  const record = readJob({ dir, job: 'generate' });
  assert.equal(record.schema_version, 2);
  assert.equal(record.job, 'generate');
  assert.equal(record.state, 'complete');
  assert.deepEqual(record.steps, run.steps, 'the file reads back as the record the run reported');

  for (const step of record.steps) {
    const scene = sceneOf(dir, step.id);

    assert.equal(step.state, 'done');
    assert.equal(step.backend, 'mock');
    assert.equal(step.model, 'mock-video-1');
    assert.equal(step.software, 'unspecified', 'a backend with no version says so rather than inventing one');
    assert.equal(step.path, scene.visual.source, 'the record names the path the storyboard got');
    assert.ok(step.bytes > 0);
    assert.deepEqual(step.settings, expectedSettings(project, scene, 'generate'));
    assert.equal(step.reason, undefined, 'a step that made its asset has nothing to explain');
  }

  const written = readFileSync(join(dir, 'jobs', 'generate.yaml'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(written, /^  - id: scene-01$/m, 'the step is written where a person reads a list');
  assert.match(written, /^    state: done$/m);
  assert.match(written, new RegExp(`^      seed: ${seedFor('generate', 'scene-01')}$`, 'm'));
  assert.doesNotMatch(written, /null|undefined/, 'nothing absent is written as a word');
});

test('the seed a step records is the seed the backend was handed, so a second attempt is a different asset', async (t) => {
  const dir = planned(t);
  const asset = join(dir, 'assets', 'generated', 'scene-01.mp4');

  await runJob({ dir, backend: createMockBackend({ dir }) });
  const first = readFileSync(asset, 'utf8');

  assert.match(
    first,
    new RegExp(`^  seed: ${seedFor('generate', 'scene-01')}$`, 'm'),
    'the backend wrote the seed the job chose',
  );

  for (const id of ['scene-01', 'scene-02']) updateScene(dir, id, { 'visual.status': 'stale' });

  const second = await runJob({ dir, backend: createMockBackend({ dir }), job: 'take-2' });

  assert.equal(second.state, 'complete');
  assert.ok(existsSync(join(dir, 'jobs', 'take-2.yaml')), 'a second attempt is filed as its own job');
  assert.equal(readJob({ dir, job: 'generate' }).state, 'complete', 'the first record is left as it was');

  const after = readFileSync(asset, 'utf8');
  assert.notEqual(after, first, 'a different seed is a different asset');
  assert.match(after, new RegExp(`^  seed: ${seedFor('take-2', 'scene-01')}$`, 'm'));
});

test('a run hands its cost to the caller before it fills anything', async (t) => {
  const dir = planned(t);
  const { backend, calls } = recorded(createMockBackend({ dir }));
  const seen = [];

  const run = await runJob({ dir, backend, onCost: (cost) => seen.push({ cost, calls: [...calls] }) });

  assert.deepEqual(
    seen,
    [
      {
        cost: { duration_seconds: null, memory_mb: null, scenes: ['scene-01', 'scene-02'] },
        calls: ['inspect', 'estimate', 'estimate'],
      },
    ],
    'the total arrives before the model is loaded, before a step is filled and before a scene is touched',
  );
  assert.deepEqual(run.report.cost, seen[0].cost, 'and the report the caller prints carries the same numbers');
  assert.equal(run.state, 'complete', 'the run went on to fill the queue it had priced');
});

test('an interrupted run leaves the steps it finished, and a resume runs only the rest', async (t) => {
  const dir = planned(t);
  const asset = join(dir, 'assets', 'generated', 'scene-01.mp4');

  const fellOver = staged({ dir }, { fail: () => new TypeError('the runner fell over') });

  await assert.rejects(() => runJob({ dir, backend: fellOver }), /the runner fell over/);

  const interrupted = readJob({ dir, job: 'generate' });
  assert.equal(interrupted.state, 'running', 'a run that did not close its record says so');
  assert.deepEqual(
    interrupted.steps.map((step) => [step.id, step.state]),
    [
      ['scene-01', 'done'],
      ['scene-02', 'pending'],
    ],
    'the step that finished is on disk before the scene that did not',
  );
  assert.equal(interrupted.steps[0].path, 'assets/generated/scene-01.mp4');

  // A marker where the asset was: a resume that filled the scene again would overwrite it.
  writeFileSync(asset, 'a marker the resume must not overwrite');

  const { backend, calls } = recorded(createMockBackend({ dir }));
  const resumed = await runJob({ dir, backend });

  assert.equal(resumed.resumed, true);
  assert.deepEqual(calls.filter((call) => call.startsWith('run ')), ['run scene-02'], 'the finished scene is not made again');
  assert.equal(readFileSync(asset, 'utf8'), 'a marker the resume must not overwrite');
  assert.equal(resumed.state, 'complete');
  assert.deepEqual(resumed.steps.map((step) => step.state), ['done', 'done']);
});

test('a done step whose asset is gone is work again', async (t) => {
  const dir = planned(t);
  await runJob({ dir, backend: createMockBackend({ dir }) });

  const asset = join(dir, 'assets', 'generated', 'scene-02.mp4');
  rmSync(asset);

  const { backend, calls } = recorded(createMockBackend({ dir }));
  const resumed = await runJob({ dir, backend });

  assert.deepEqual(calls.filter((call) => call.startsWith('run ')), ['run scene-02'], 'only the scene whose file went');
  assert.ok(existsSync(asset), 'the asset is back');
  assert.equal(resumed.state, 'complete');
});

test('a cancelled run records the step it stopped on as pending, and the job as cancelled', async (t) => {
  const dir = planned(t);
  const stopped = staged({ dir }, { fail: () => new CancelledError('cancelled: scene-02 at 50% - nothing was written') });

  const run = await runJob({ dir, backend: stopped });

  assert.equal(run.state, 'cancelled');
  assert.equal(run.report.cancelled, true, 'a stop is reported rather than thrown');

  const record = readJob({ dir, job: 'generate' });
  assert.deepEqual(
    record.steps.map((step) => [step.id, step.state]),
    [
      ['scene-01', 'done'],
      ['scene-02', 'pending'],
    ],
    'nothing ran for the scene it stopped on, so nothing failed',
  );
  assert.equal(record.steps[1].path, undefined, 'a step nothing was written for names no asset');
});

test("a failed step records the backend's own reason, and a resume retries it", async (t) => {
  const dir = planned(t);
  const failing = staged({ dir }, { on: 'scene-01', fail: () => new BackendError('scene-01: the model ran out of memory') });

  const run = await runJob({ dir, backend: failing });

  assert.equal(run.state, 'failed');

  const record = readJob({ dir, job: 'generate' });
  const failed = record.steps.find((step) => step.id === 'scene-01');
  assert.equal(failed.state, 'failed');
  assert.equal(failed.reason, 'scene-01: the model ran out of memory', 'the reason is the backend\'s, not this module\'s');
  assert.equal(failed.path, undefined, 'a step that made nothing names no asset');
  assert.equal(
    record.steps.find((step) => step.id === 'scene-02').state,
    'done',
    'one refused scene does not lose the one the run went on to fill',
  );

  const resumed = await runJob({ dir, backend: createMockBackend({ dir }) });

  assert.equal(resumed.state, 'complete');
  assert.equal(
    readJob({ dir, job: 'generate' }).steps.find((step) => step.id === 'scene-01').state,
    'done',
    'a retried step is replaced, not appended',
  );
});

test('the steps still owed are the ones not done, and a done step whose file went is owed again', (t) => {
  const dir = workspace(t);
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'assets', 'made.mp4'), 'a placeholder, which is all this test needs it to be');

  const record = {
    job: 'generate',
    state: 'running',
    steps: [
      { id: 'scene-01', state: 'pending' },
      { id: 'scene-02', state: 'done', path: 'assets/made.mp4' },
      { id: 'scene-03', state: 'done', path: 'assets/gone.mp4' },
      { id: 'scene-04', state: 'failed', reason: 'the model said no' },
    ],
  };

  assert.deepEqual(nextSteps(record, dir).map((step) => step.id), ['scene-01', 'scene-03', 'scene-04'], 'in record order');
  assert.deepEqual(nextSteps({ steps: [] }, dir), [], 'a job that holds no step owes nothing');
});

test('a job refuses a storyboard nobody planned, a name that is not a file name, and a record that will not read', async (t) => {
  const unplanned = initProject({ name: 'no-plan', cwd: workspace(t) }).dir;

  assert.throws(
    () => openJob({ dir: unplanned }),
    (error) => error instanceof JobError && /storyboard\.yaml is not there/.test(error.message),
    'a job fills the scenes of a storyboard',
  );
  assert.equal(existsSync(join(unplanned, 'jobs')), false, 'a refusal writes no record');

  const dir = planned(t);
  await assert.rejects(() => runJob({ dir, job: '../escape', backend: createMockBackend({ dir }) }), TypeError);
  assert.throws(() => readJob({ dir, job: 'a/b' }), TypeError, 'a job name is a file name');
  assert.equal(readJob({ dir, job: 'never-ran' }), null, 'a project no run has filled has no record, and that is not a refusal');

  mkdirSync(join(dir, 'jobs'), { recursive: true });
  writeFileSync(join(dir, 'jobs', 'broken.yaml'), 'steps:\n');

  assert.throws(
    () => readJob({ dir, job: 'broken' }),
    (error) => error instanceof JobError && /^jobs\/broken\.yaml: line 1/.test(error.message),
    'a record that will not read is a refusal naming the file and the line',
  );
});

test('a project that states no settings records no invented ones', async (t) => {
  const dir = workspace(t);
  writeFileSync(join(dir, 'project.yaml'), 'schema_version: 1\ntitle: bare\n');
  writeFileSync(
    join(dir, 'storyboard.yaml'),
    [
      'schema_version: 1',
      'scenes:',
      '  - id: scene-01',
      '    duration_seconds: 5',
      '    visual:',
      '      type: generated_video',
      '      status: planned',
      '',
    ].join('\n'),
  );

  const run = await runJob({ dir, backend: createMockBackend({ dir }) });

  assert.equal(run.state, 'complete');
  const [step] = readJob({ dir, job: 'generate' }).steps;
  assert.deepEqual(
    step.settings,
    { duration_seconds: 5, seed: seedFor('generate', 'scene-01') },
    'no prompt, resolution, ratio, rate or profile nobody stated',
  );
});

test('a job with nothing to fill writes no record', async (t) => {
  const dir = workspace(t);
  writeFileSync(join(dir, 'project.yaml'), 'schema_version: 1\ntitle: cards\n');
  writeFileSync(
    join(dir, 'storyboard.yaml'),
    [
      'schema_version: 1',
      'scenes:',
      '  - id: scene-01',
      '    duration_seconds: 3',
      '    visual:',
      '      type: title_card',
      '      status: ready',
      '      source: assets/title.png',
      '',
    ].join('\n'),
  );

  const run = await runJob({ dir, backend: createMockBackend({ dir }) });

  assert.deepEqual(run.steps, [], 'a title card is placed, not generated');
  assert.equal(run.path, null);
  assert.equal(run.state, null, 'a record of nothing is not a record');
  assert.equal(existsSync(join(dir, 'jobs')), false, 'and the directory waits for the run that needs it');
});
