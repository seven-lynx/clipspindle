// Filling a scene: from a backend (`src/generate.js`), or from a file the user already has
// (`src/import.js`). One file, because the two are one promise - a scene ends `ready` naming a
// project-relative path, and every other byte of `storyboard.yaml` stays where the author put it.
//
// The fixtures are projects `init` wrote and `plan` planned, the way `test/planner.test.js` builds
// them, so the scenes a run fills are the ones the tool really makes: two a model can make and a
// closing `title_card`. The backends are the mock and a staged one answering the same seven calls,
// because a machine with no model, a scene that fails and a run that is cancelled are states a real
// backend reaches only on hardware nobody runs a test on.
//
// The third is the `local` backend for real, and it is the one a staged backend cannot stand in for:
// the pair a run needs - the weights and the program that runs them - is stated in `project.yaml` and
// nowhere else, so the fixture names it in the file and lets the run find it, and the program is a
// stub the test writes and this machine's own Node spawns.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { BACKEND_METHODS, BackendError, CancelledError } from '../src/backends/index.js';
import { LOCAL_TYPES } from '../src/backends/local.js';
import { MOCK_TYPES, createMockBackend } from '../src/backends/mock.js';
import { backendFor } from '../src/backends/select.js';
import {
  BudgetError,
  GENERATED_TYPES,
  GenerationError,
  SHOT_LEAVES,
  WORK_STATES,
  costOf,
  generateProject,
  selectScenes,
  settingsFor,
} from '../src/generate.js';
import { IMPORT_TYPES, ImportError, SOURCE_DIRECTORY, importScene } from '../src/import.js';
import { initProject } from '../src/init.js';
import { readJob, runJob } from '../src/jobs.js';
import { planProject } from '../src/planner.js';
import { readProject, validateProject } from '../src/project.js';
import { updateScene } from '../src/storyboard.js';
import { parse, stringify, toValue } from '../src/yaml.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-generate-'));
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
 * `scene-03` is the closing `title_card` - the scene a run must pass over rather than fail on.
 */
function planned(t) {
  const dir = initProject({ name: 'spring-launch', cwd: workspace(t), template: 'product-ad' }).dir;
  writeFileSync(join(dir, 'brief.md'), BRIEF);
  // The template seeded a storyboard; the plan this test wants is the one that replaces it.
  planProject({ dir, overwrite: true });
  return dir;
}

/** What every fixture program reads first: the task the backend wrote, as JSON. */
const PREAMBLE = [
  "import { readFileSync, writeFileSync } from 'node:fs';",
  '',
  'const task = JSON.parse(readFileSync(process.argv[2], "utf8"));',
  '',
].join('\n');

/**
 * A program a `local` run can fill a scene with: the contract the backend documents, with the model
 * it was handed written into what it makes, so a test can see the name reach the program itself.
 */
const FILLS = `${PREAMBLE}
if (typeof task.model !== "string") {
  process.stderr.write("the task named no model\\n");
  process.exit(2);
}

for (const fraction of [0, 0.5, 1]) console.log(JSON.stringify({ fraction }));

writeFileSync(task.output, Buffer.from("the frames of " + task.scene + ", drawn by " + task.model));
`;

/** A program that fails the way a model does: a line of its own, and an exit code. */
const REFUSES = `${PREAMBLE}
process.stderr.write("the model refused to draw this scene\\n");
process.exit(3);
`;

/**
 * The pair a `local` run needs, as `project.yaml` states it: the weights by project path, and the
 * program by name on `PATH` or by path - here this machine's own node, which is what makes the same
 * fixture run on every platform with no shell and no shebang.
 */
const PAIR = {
  model: { name: 'wan-2.1-1.3b', file: 'models/local.ckpt' },
  runtime: { command: process.execPath, args: ['scripts/stub.mjs'] },
};

/**
 * A project that names `local`: the weights and the program written into it, and `generation.local`
 * stating both. The file is the only thing that tells the run which model to ask for, which is the
 * claim these tests are here to keep.
 */
function localProject(t, { program = FILLS } = {}) {
  const dir = planned(t);
  mkdirSync(join(dir, 'models'), { recursive: true });
  writeFileSync(join(dir, 'models/local.ckpt'), 'weights');
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'scripts/stub.mjs'), program);

  const path = join(dir, 'project.yaml');
  const stated = toValue(parse(readFileSync(path, 'utf8')));
  writeFileSync(path, stringify({ ...stated, generation: { ...stated.generation, local: PAIR } }));
  return dir;
}

/** `storyboard.yaml` as text, with the one line ending this project's own files are written with. */
const storyboardText = (dir) => readFileSync(join(dir, 'storyboard.yaml'), 'utf8').replace(/\r\n/g, '\n');

/** One scene's block as text: from its `- id:` line to the line before the next scene. */
function block(text, id) {
  const found = text.split(/(?=^ {2}- id: )/m).find((part) => part.startsWith(`  - id: ${id}\n`));
  assert.ok(found !== undefined, `the storyboard holds ${id}`);
  return found;
}

/** One scene as the storyboard data records it, by id. */
function scene(dir, id) {
  const { storyboard } = readProject(dir);
  const found = storyboard.scenes.find((each) => each.id === id);
  assert.ok(found !== undefined, `the storyboard holds ${id}`);
  return found;
}

/** A backend that logs the calls a run makes, wrapped around one that really answers them. */
function recorded(backend) {
  const calls = [];
  const proxy = {};

  for (const method of BACKEND_METHODS) {
    proxy[method] = async (...args) => {
      calls.push(method);
      return backend[method](...args);
    };
  }

  return { backend: proxy, calls };
}

/**
 * A backend a test stages: the seven calls, a machine that says whether it is there, and a `run`
 * that does what the test wrote - reject to stage a failure, or answer the asset to stage a success.
 * `estimate` answers `{memory_mb: 0}` - a model that has declared nothing, which is what the two real
 * backends say - unless the test stages an answer of its own.
 */
function staged({ available = true, reason = null, run = null, estimate = null } = {}) {
  const calls = [];
  const log = (name) => calls.push(name);

  const answered = (task) => ({
    scene: task.scene.id,
    type: task.scene.visual.type,
    path: `assets/generated/${task.scene.id}.mp4`,
    bytes: 0,
    settings: task.settings,
  });

  const backend = {
    async inspect() {
      log('inspect');
      return { backend: 'staged', model: 'staged-1', software: 'test', available, reason };
    },
    async estimate(task) {
      log('estimate');
      return estimate === null ? { memory_mb: 0 } : estimate(task);
    },
    async load() {
      log('load');
      return { loaded: true };
    },
    async unload() {
      log('unload');
      return { loaded: false };
    },
    async progress() {
      log('progress');
      return { fraction: 0 };
    },
    async cancel() {
      log('cancel');
      return { cancelled: true };
    },
    async run(task) {
      log(`run ${task.scene.id}`);
      return run === null ? answered(task) : run(task);
    },
  };

  return { backend, calls };
}

test('the types a run fills are the two a model makes, and the work states are the doc\'s', () => {
  assert.deepEqual(GENERATED_TYPES, ['generated_video', 'generated_image']);
  assert.deepEqual(Object.keys(MOCK_TYPES), GENERATED_TYPES, 'the mock makes the same two');
  assert.deepEqual(Object.keys(LOCAL_TYPES), GENERATED_TYPES, 'and so does the local backend');
  assert.deepEqual(WORK_STATES, ['planned', 'stale'], 'the states a generate run treats as work');
});

test('a scene the run cannot fill is skipped with its reason, not failed', () => {
  const storyboard = {
    scenes: [
      { id: 'scene-01', visual: { type: 'generated_video', status: 'planned' } },
      { id: 'scene-02', visual: { type: 'generated_video', status: 'ready' } },
      { id: 'scene-03', visual: { type: 'title_card', status: 'planned' } },
      { visual: { type: 'generated_image', status: 'planned' } },
      { id: 'scene-05', visual: { type: 'generated_image', status: 'stale' } },
    ],
  };

  const { work, skipped } = selectScenes({ storyboard });

  assert.deepEqual(work.map((each) => each.id), ['scene-01', 'scene-05'], 'planned and stale are the work');
  assert.deepEqual(skipped.map((each) => each.id), ['scene-02', 'scene-03', 'scenes[3]']);
  assert.match(skipped[0].reason, /"ready"/, 'a finished scene is named, so a rerun is one flag away');
  assert.match(skipped[1].reason, /title_card/, 'the closing card is placed, not generated');
  assert.match(skipped[2].reason, /no id an asset can be named after/, 'and a scene with no id cannot be a file');
});

test('a planned scene is filled, and the asset lands where the scene says it is', async (t) => {
  const dir = planned(t);
  const { backend, calls } = recorded(createMockBackend({ dir }));

  const report = await generateProject({ dir, backend });

  assert.deepEqual(
    report.scenes.map((each) => [each.id, each.status]),
    [
      ['scene-01', 'ready'],
      ['scene-02', 'ready'],
    ],
    'the two scenes a model makes, in storyboard order',
  );
  assert.equal(report.cancelled, false);
  assert.equal(report.unloaded, true, 'the default project unloads after the job');
  assert.deepEqual(report.skipped.map((each) => each.id), ['scene-03']);
  assert.match(report.skipped[0].reason, /title_card/);

  for (const id of ['scene-01', 'scene-02']) {
    const { visual } = scene(dir, id);
    assert.equal(visual.status, 'ready');
    assert.equal(visual.source, `assets/generated/${id}.mp4`);
    assert.ok(existsSync(join(dir, visual.source)), `${id}'s asset is on disk`);
  }

  assert.deepEqual(validateProject(readProject(dir)), [], 'every path the storyboard names is a file');
  assert.deepEqual(
    calls,
    ['inspect', 'estimate', 'estimate', 'load', 'run', 'run', 'unload'],
    'the machine is asked, then the cost of both scenes, then one load, one run per scene, one unload',
  );
});

test('a run states what it will cost before the first scene moves', async (t) => {
  const dir = planned(t);
  const { storyboard } = readProject(dir);
  const asked = [];
  const { backend, calls } = staged({
    estimate: (task) => {
      asked.push(task.scene.id);
      return {
        duration_seconds: task.scene.duration_seconds,
        memory_mb: task.scene.id === 'scene-02' ? 2048 : 512,
      };
    },
  });

  // The moment each total arrived, and how much of the run had happened by then.
  const seen = [];
  const report = await generateProject({ dir, backend, onCost: (cost) => seen.push({ cost, calls: [...calls] }) });

  const [first, second] = storyboard.scenes;
  assert.deepEqual(
    report.cost,
    {
      duration_seconds: first.duration_seconds + second.duration_seconds,
      memory_mb: 2048,
      scenes: ['scene-01', 'scene-02'],
    },
    'seconds are spent in turn so they add up; memory is held all at once so it is the highest stated',
  );
  assert.deepEqual(asked, ['scene-01', 'scene-02'], 'one question per scene, in the order it will run');
  assert.deepEqual(
    seen,
    [{ cost: report.cost, calls: ['inspect', 'estimate', 'estimate'] }],
    'the total arrived with no model loaded and no scene queued',
  );
  assert.equal(calls.indexOf('load'), 3, 'the load waits behind the estimate, and then the run starts');
  assert.deepEqual(report.scenes.map((each) => each.status), ['ready', 'ready'], 'and the run went on to fill both');
});

test('a cost can be asked for on its own, and asking writes nothing', async (t) => {
  const dir = planned(t);
  const { project, storyboard } = readProject(dir);
  const before = storyboardText(dir);
  const { work } = selectScenes({ storyboard });
  const backend = createMockBackend({ dir });

  assert.deepEqual(
    await costOf({ backend, project, scenes: work }),
    { duration_seconds: null, memory_mb: null, scenes: ['scene-01', 'scene-02'] },
    'the mock makes a placeholder: it states no time, and nothing has declared its memory',
  );
  assert.deepEqual(
    await costOf({ backend, project, scenes: [] }),
    { duration_seconds: null, memory_mb: null, scenes: [] },
    'and a run with no scene has no cost to state rather than a zero',
  );
  assert.equal(storyboardText(dir), before, 'asking a question is not queueing a scene');

  await assert.rejects(
    () => costOf({ backend: { estimate: 'no' }, scenes: work }),
    TypeError,
    'a backend missing a call is a bug here too, not a refusal',
  );
});

test('a run whose backend states no cost reports the absence, not a zero', async (t) => {
  const dir = planned(t);
  // The closing card becomes a third scene a model makes, so the fold covers three of them.
  updateScene(dir, 'scene-03', { 'visual.type': 'generated_image' });

  const report = await generateProject({ dir, backend: createMockBackend({ dir }) });

  assert.deepEqual(report.scenes.map((each) => each.status), ['ready', 'ready', 'ready'], 'all three were filled');
  assert.deepEqual(
    report.cost,
    { duration_seconds: null, memory_mb: null, scenes: ['scene-01', 'scene-02', 'scene-03'] },
    'the ids are known and the numbers are not: the run says which scenes and states no total',
  );

  updateScene(dir, 'scene-01', { 'visual.status': 'stale' });
  const declared = await generateProject({ dir, backend: staged().backend, ids: ['scene-01'] });
  assert.deepEqual(
    declared.cost,
    { duration_seconds: null, memory_mb: null, scenes: ['scene-01'] },
    'a stated zero is "nothing declared", never a measurement a reader would act on',
  );

  updateScene(dir, 'scene-01', { 'visual.status': 'stale' });
  const silent = await generateProject({ dir, backend: staged({ estimate: () => ({}) }).backend, ids: ['scene-01'] });
  assert.deepEqual(
    silent.cost,
    { duration_seconds: null, memory_mb: null, scenes: ['scene-01'] },
    'and a backend that answers nothing says nothing, rather than answering zero',
  );
});

test('a backend that cannot state a cost stops the run before a scene is queued', async (t) => {
  const dir = planned(t);
  const before = storyboardText(dir);
  const { backend, calls } = staged({
    estimate: () => {
      throw new BackendError('staged cannot estimate scene-01 - the model needs 9 GB and this machine has 8');
    },
  });

  await assert.rejects(
    () => generateProject({ dir, backend }),
    (error) => {
      assert.ok(error instanceof BackendError, 'the backend\'s refusal, not a crash');
      assert.match(error.message, /needs 9 GB/, 'and its own words reach the caller');
      return true;
    },
  );

  assert.deepEqual(calls, ['inspect', 'estimate'], 'the refusal came before the first scene moved');
  assert.equal(storyboardText(dir), before, 'no scene was queued, so there was nothing to put back');
  assert.equal(existsSync(join(dir, 'assets', 'generated', 'scene-01.mp4')), false, 'and nothing was written');
});

/** The seconds the two scenes a run fills would spend, which is the total a budget is held against. */
function spentBy(dir) {
  const [one, two] = readProject(dir).storyboard.scenes;
  return one.duration_seconds + two.duration_seconds;
}

test('a queue over the budget it was given is refused before the first scene moves', async (t) => {
  const dir = planned(t);
  const before = storyboardText(dir);
  const spent = spentBy(dir);
  const { backend, calls } = staged({ estimate: (task) => ({ duration_seconds: task.scene.duration_seconds }) });

  await assert.rejects(
    () => generateProject({ dir, backend, max_seconds: spent - 1 }),
    (error) => {
      assert.ok(error instanceof BudgetError, 'a refusal carrying the two numbers, not a crash');
      assert.equal(
        error.message,
        `generate: ${spent}s to fill, over the budget of ${spent - 1}s`,
        'the fact and both numbers, in the engine\'s own words - the flag is the caller\'s',
      );
      assert.equal(error.duration_seconds, spent, 'the total the fold found travels on the error');
      assert.equal(error.max_seconds, spent - 1, 'and so does the budget it was held against');
      return true;
    },
  );

  assert.deepEqual(calls, ['inspect', 'estimate', 'estimate'], 'both scenes priced, nothing loaded and nothing run');
  assert.equal(storyboardText(dir), before, 'no scene was queued');
  assert.equal(existsSync(join(dir, 'assets', 'generated', 'scene-01.mp4')), false, 'and nothing was written');
});

test('a queue at its budget proceeds, and the report names the budget it was held to', async (t) => {
  const dir = planned(t);
  const spent = spentBy(dir);
  const { backend } = staged({ estimate: (task) => ({ duration_seconds: task.scene.duration_seconds }) });

  const report = await generateProject({ dir, backend, max_seconds: spent });

  assert.deepEqual(report.scenes.map((each) => each.status), ['ready', 'ready'], 'the last second is still a budget');
  assert.equal(report.cost.duration_seconds, spent, 'and the total it was held against is the fold\'s');
  assert.deepEqual(
    report.budget,
    { max_seconds: spent, applied: true, reason: null },
    'the report says the budget applied, rather than leaving a caller to infer it',
  );
});

test('a queue nobody can price is not refused, and the report says why no budget applied', async (t) => {
  const dir = planned(t);
  // A backend that answers nothing: neither a duration nor a memory, which is this engine's `null`.
  const { backend } = staged({ estimate: () => ({}) });

  const report = await generateProject({ dir, backend, max_seconds: 0 });

  assert.deepEqual(
    report.scenes.map((each) => each.status),
    ['ready', 'ready'],
    'a budget of nothing admits a queue nobody priced - a null read as a zero would refuse every run',
  );
  assert.deepEqual(
    report.budget,
    { max_seconds: 0, applied: false, reason: 'no scene stated a cost' },
    'and the report says the budget was not applied, and why',
  );
  assert.equal(report.cost.duration_seconds, null, 'the absence stays an absence');
});

test('a run with no budget says so, and a budget that is not whole seconds is a bug here', async (t) => {
  const dir = planned(t);
  const unbudgeted = await generateProject({ dir, backend: staged().backend, ids: ['scene-01'] });

  assert.equal(unbudgeted.budget, null, 'no flag, no budget: the report does not invent one');

  updateScene(dir, 'scene-02', { 'visual.status': 'stale' });
  await assert.rejects(
    () => generateProject({ dir, backend: staged().backend, max_seconds: 2.5 }),
    TypeError,
    'a fraction is a caller\'s bug, the way a scenes list that is not a list is',
  );
});

test('a run limited to one scene leaves every other scene where the author put it', async (t) => {
  const dir = planned(t);
  const before = storyboardText(dir);
  const { backend } = recorded(createMockBackend({ dir }));

  const report = await generateProject({ dir, backend, ids: ['scene-01'] });

  const after = storyboardText(dir);
  for (const id of ['scene-02', 'scene-03']) {
    assert.equal(block(after, id), block(before, id), `${id} is byte for byte what it was`);
  }
  assert.notEqual(block(after, 'scene-01'), block(before, 'scene-01'), 'the scene that ran did change');
  assert.deepEqual(report.scenes.map((each) => each.id), ['scene-01']);
  assert.deepEqual(
    report.cost.scenes,
    ['scene-01'],
    'and the cost covers the scene that was asked for, not the queue it was taken from',
  );
});

test('ready is not work, stale is, and a named scene runs in whatever state it is in', async (t) => {
  const dir = planned(t);
  const backend = createMockBackend({ dir });
  await generateProject({ dir, backend });

  const quiet = await generateProject({ dir, backend });
  assert.deepEqual(quiet.scenes, [], 'a project with nothing to do runs nothing');
  assert.equal(quiet.cost, null, 'and states no cost: there is nothing to price');
  assert.deepEqual(quiet.skipped.map((each) => each.id), ['scene-01', 'scene-02', 'scene-03']);
  assert.match(quiet.skipped[0].reason, /"ready"/);

  updateScene(dir, 'scene-01', { 'visual.status': 'stale' });
  const stale = await generateProject({ dir, backend });
  assert.deepEqual(stale.scenes.map((each) => [each.id, each.status]), [['scene-01', 'ready']], 'stale is work');

  updateScene(dir, 'scene-02', { 'visual.status': 'failed' });
  const named = await generateProject({ dir, backend, ids: ['scene-02'] });
  assert.deepEqual(
    named.scenes.map((each) => [each.id, each.status]),
    [['scene-02', 'ready']],
    'a failed scene is retried on its own',
  );
  assert.equal(scene(dir, 'scene-01').visual.status, 'ready', 'and its neighbour is untouched');
});

test('a backend that cannot run refuses the whole run before a scene moves', async (t) => {
  const dir = planned(t);
  const before = storyboardText(dir);
  const { backend, calls } = staged({ available: false, reason: 'the model "/models/v1.gguf" is not a file' });

  await assert.rejects(
    () => generateProject({ dir, backend }),
    (error) => {
      assert.ok(error instanceof GenerationError, 'a refusal, not a crash');
      assert.match(error.message, /^staged cannot run here: the model/);
      assert.match(error.message, /2 scenes are still as you left them/);
      return true;
    },
  );

  assert.equal(storyboardText(dir), before, 'no scene was queued, generated or failed');
  assert.deepEqual(calls, ['inspect'], 'the machine was asked, and nothing was loaded');
});

test('a scene the backend refuses is failed, and the run fills the one after it', async (t) => {
  const dir = planned(t);
  const { backend } = staged({
    run: (task) => {
      if (task.scene.id === 'scene-01') throw new BackendError('scene-01: the program exited 3 - out of memory');
      return {
        scene: task.scene.id,
        type: task.scene.visual.type,
        path: `assets/generated/${task.scene.id}.mp4`,
        bytes: 0,
        settings: task.settings,
      };
    },
  });

  const report = await generateProject({ dir, backend });

  assert.deepEqual(
    report.scenes.map((each) => [each.id, each.status]),
    [
      ['scene-01', 'failed'],
      ['scene-02', 'ready'],
    ],
    'one bad scene does not take the batch with it',
  );
  assert.match(report.scenes[0].reason, /out of memory/, 'the backend\'s own words reach the caller');
  assert.equal(scene(dir, 'scene-01').visual.status, 'failed');
  assert.equal(scene(dir, 'scene-01').visual.source, undefined, 'a failed scene names no asset');
  assert.equal(scene(dir, 'scene-02').visual.source, 'assets/generated/scene-02.mp4', 'the run carried on');
});

test('a cancel puts every scene back where it was, and stops the run', async (t) => {
  const dir = planned(t);
  updateScene(dir, 'scene-01', { 'visual.status': 'stale' });
  const before = storyboardText(dir);
  const { backend } = staged({
    run: (task) => {
      throw new CancelledError(`cancelled: ${task.scene.id} at 50% - nothing was written`);
    },
  });

  const report = await generateProject({ dir, backend });

  assert.equal(report.cancelled, true);
  assert.deepEqual(
    report.scenes.map((each) => [each.id, each.status]),
    [['scene-01', 'stale']],
    'a cancel is not a failure: nothing ran, so the scene is back in the state it was found in',
  );
  assert.match(report.skipped.find((each) => each.id === 'scene-02').reason, /cancelled before this scene/);
  assert.equal(
    storyboardText(dir).replace(/^revision: \d+$/m, 'revision: -'),
    before.replace(/^revision: \d+$/m, 'revision: -'),
    'every line but the revision is what it was: the scenes went back, the file was written',
  );
});

test('the model is unloaded after the run unless the project asks to keep it', async (t) => {
  const dir = planned(t);
  const first = recorded(createMockBackend({ dir }));
  await generateProject({ dir, backend: first.backend, ids: ['scene-01'] });
  assert.equal(first.calls.at(-1), 'unload');

  const path = join(dir, 'project.yaml');
  const text = readFileSync(path, 'utf8');
  writeFileSync(path, text.replace('unload_model_after_job: true', 'unload_model_after_job: false'));

  const kept = recorded(createMockBackend({ dir }));
  const report = await generateProject({ dir, backend: kept.backend, ids: ['scene-02'] });

  assert.equal(kept.calls.includes('unload'), false, 'keeping a model warm is a decision, not a mistake');
  assert.equal(report.unloaded, false);
});

test('a backend is handed the scene and the settings the project asked for', async (t) => {
  const dir = planned(t);
  const seen = [];
  const { backend } = staged({
    run: (task) => {
      seen.push(task);
      return {
        scene: task.scene.id,
        type: task.scene.visual.type,
        path: `assets/generated/${task.scene.id}.mp4`,
        bytes: 0,
        settings: task.settings,
      };
    },
  });

  await generateProject({ dir, backend, ids: ['scene-01'] });

  const { project } = readProject(dir);
  const [{ scene: asked, settings }] = seen;

  assert.equal(asked.id, 'scene-01', 'the scene itself, so a backend reads its prompt and duration');
  assert.deepEqual(
    settings,
    {
      prompt: scene(dir, 'scene-01').visual.prompt,
      duration_seconds: scene(dir, 'scene-01').duration_seconds,
      resolution: project.output.resolution,
      aspect_ratio: project.output.aspect_ratio,
      fps: project.output.fps,
      profile: project.generation.profile,
    },
    'the scene\'s own settings, then the output the project settles for every scene',
  );

  assert.deepEqual(
    settingsFor(null, { id: 'scene-01' }),
    { prompt: null, duration_seconds: null, resolution: null, aspect_ratio: null, fps: null, profile: null },
    'a project that states nothing records nothing - no invented default',
  );
});

/**
 * A shot, as a storyboard states it: the leaves a card has no use for, under the scene's `visual`.
 *
 * Written as the file rather than patched onto a scene in memory, because the spelling is the claim:
 * a person writes this block into `storyboard.yaml`, and what a driver is handed is what the file
 * said rather than what this suite handed the engine.
 */
const SHOT = ['      shot:', '        negative: "text, watermark, blurred limbs"', '        seconds: 4', '        frames: 64', '        seed: 2205112432', '        reference: "assets/source/hound.png"'];

/** A project stating two scenes: one shot through a stated shot, one a card the way it always was. */
function shotStoryboard(t) {
  const dir = workspace(t);

  writeFileSync(
    join(dir, 'project.yaml'),
    [
      'schema_version: 2',
      'title: "Baton"',
      'output:',
      '  resolution: "832x480"',
      '  aspect_ratio: "16:9"',
      '  fps: 16',
      'generation:',
      '  video_backend: mock',
      '  profile: low-memory',
      '',
    ].join('\n'),
  );

  writeFileSync(
    join(dir, 'storyboard.yaml'),
    [
      'schema_version: 2',
      'title: "Baton"',
      'scenes:',
      '  - id: scene-01',
      '    duration_seconds: 4',
      '    visual:',
      '      type: generated_video',
      '      prompt: "a robot walks through a doorway, slow push in"',
      '      status: planned',
      ...SHOT,
      '  - id: scene-02',
      '    duration_seconds: 4',
      '    visual:',
      '      type: generated_video',
      '      prompt: "a doorway at dusk"',
      '      status: planned',
      '',
    ].join('\n'),
  );

  return dir;
}

test('a scene that states a shot hands a backend the leaves a shot needs', async (t) => {
  const dir = shotStoryboard(t);
  const { project, storyboard } = readProject(dir);
  const [shot, card] = storyboard.scenes;

  const asked = settingsFor(project, shot);

  assert.deepEqual(
    asked,
    {
      prompt: 'a robot walks through a doorway, slow push in',
      duration_seconds: 4,
      resolution: '832x480',
      aspect_ratio: '16:9',
      fps: 16,
      profile: 'low-memory',
      negative: 'text, watermark, blurred limbs',
      seconds: 4,
      frames: 64,
      seed: 2205112432,
      reference: 'assets/source/hound.png',
    },
    'the six leaves a card is described by, then the five a shot adds',
  );
  assert.deepEqual(Object.keys(asked).slice(6), [...SHOT_LEAVES], 'and the block is the one the doc states');

  assert.deepEqual(
    settingsFor(project, card),
    {
      prompt: 'a doorway at dusk',
      duration_seconds: 4,
      resolution: '832x480',
      aspect_ratio: '16:9',
      fps: 16,
      profile: 'low-memory',
    },
    'a scene that states no shot is the object it was, leaf for leaf',
  );

  const seen = [];
  const { backend } = staged({
    run: (task) => {
      seen.push(task.settings);
      return {
        scene: task.scene.id,
        type: task.scene.visual.type,
        path: `assets/generated/${task.scene.id}.mp4`,
        bytes: 0,
        settings: task.settings,
      };
    },
  });

  await generateProject({ dir, backend, ids: ['scene-01'] });

  assert.deepEqual(seen, [asked], 'the backend is handed the shot rather than a summary of it');
  assert.deepEqual(
    scene(dir, 'scene-01').visual.shot,
    {
      negative: 'text, watermark, blurred limbs',
      seconds: 4,
      frames: 64,
      seed: 2205112432,
      reference: 'assets/source/hound.png',
    },
    'and the write a run makes keeps the shot it did not touch',
  );
});

test('a leaf a shot does not state is null rather than a default, and a shot that is not a block is no shot', () => {
  const settings = settingsFor(
    { output: { resolution: '832x480' } },
    { id: 'scene-01', duration_seconds: 4, visual: { type: 'generated_video', prompt: 'a doorway', shot: { seconds: 4 } } },
  );

  assert.deepEqual(settings, {
    prompt: 'a doorway',
    duration_seconds: 4,
    resolution: '832x480',
    aspect_ratio: null,
    fps: null,
    profile: null,
    negative: null,
    seconds: 4,
    frames: null,
    seed: null,
    reference: null,
  });

  for (const shot of ['a robot walks through a doorway', 64, ['negative'], true]) {
    assert.deepEqual(
      settingsFor({}, { id: 'scene-01', visual: { type: 'generated_video', prompt: 'a doorway', shot } }),
      { prompt: 'a doorway', duration_seconds: null, resolution: null, aspect_ratio: null, fps: null, profile: null },
      `${String(shot)} is not a shot, so the task carries none of its leaves`,
    );
  }
});

test('an unknown scene, a project with no storyboard and a broken backend each refuse', async (t) => {
  const dir = planned(t);
  const before = storyboardText(dir);
  const { backend } = recorded(createMockBackend({ dir }));

  await assert.rejects(
    () => generateProject({ dir, backend, ids: ['scene-09'] }),
    (error) => {
      assert.ok(error instanceof GenerationError);
      assert.match(error.message, /no scene "scene-09"/);
      assert.match(error.message, /scene-01, scene-02, scene-03/, 'the ids the file does hold are named');
      return true;
    },
  );

  const planning = initProject({ name: 'spring-launch', cwd: workspace(t) }).dir;
  await assert.rejects(
    () => generateProject({ dir: planning, backend }),
    (error) => {
      assert.ok(error instanceof GenerationError);
      assert.match(error.message, /storyboard\.yaml is not there/);
      return true;
    },
  );

  await assert.rejects(
    () => generateProject({ dir, backend: { run: async () => null } }),
    TypeError,
    'a backend missing a call is a bug, not a refusal',
  );

  assert.equal(storyboardText(dir), before, 'a run that refused wrote nothing');
});

test('a project that names local is filled from the program it names, and the record says which', async (t) => {
  const dir = localProject(t);
  const run = await runJob({ dir, backend: backendFor(readProject(dir).project, { dir }) });

  assert.equal(run.state, 'complete', 'the record closes the way the scenes did');
  assert.deepEqual(
    run.steps.map((step) => [step.id, step.state]),
    [
      ['scene-01', 'done'],
      ['scene-02', 'done'],
    ],
    'the two scenes a model makes, and not the closing card',
  );

  for (const id of ['scene-01', 'scene-02']) {
    const { visual } = scene(dir, id);
    assert.equal(visual.status, 'ready');
    assert.equal(visual.source, `assets/generated/${id}.mp4`);
    assert.ok(existsSync(join(dir, visual.source)), `${id}'s asset is on disk`);
  }
  assert.equal(
    readFileSync(join(dir, 'assets/generated/scene-01.mp4'), 'utf8'),
    'the frames of scene-01, drawn by wan-2.1-1.3b',
    'the program was handed the model the project names, not a default',
  );

  const [first] = readJob({ dir }).steps;
  assert.equal(first.backend, 'local');
  assert.equal(first.model, PAIR.model.name, 'the project\'s own name, and no invented default');
  assert.equal(first.path, 'assets/generated/scene-01.mp4');
  assert.deepEqual(validateProject(readProject(dir)), [], 'every path the storyboard names is a file');
});

test('a program that exits non-zero leaves the scene failed, with its own last line in the reason', async (t) => {
  const dir = localProject(t, { program: REFUSES });

  const run = await runJob({ dir, backend: backendFor(readProject(dir).project, { dir }) });

  assert.equal(run.state, 'failed');
  const [step] = readJob({ dir }).steps;
  assert.equal(step.id, 'scene-01');
  assert.equal(step.state, 'failed');
  assert.match(
    step.reason,
    /^scene-01: the program exited 3 - the model refused to draw this scene$/,
    'the program\'s own words, so a person has something to act on rather than a number',
  );

  const { visual } = scene(dir, 'scene-01');
  assert.equal(visual.status, 'failed');
  assert.equal(visual.source, undefined, 'a failed scene names no asset');
  assert.equal(existsSync(join(dir, 'assets/generated/scene-01.mp4')), false, 'and nothing partial was kept');
});

test('the types an import may name are the ones the doc places under assets/source/', () => {
  assert.deepEqual(Object.keys(IMPORT_TYPES), ['source_video', 'screen_recording']);
  for (const extensions of Object.values(IMPORT_TYPES)) {
    assert.ok(Object.isFrozen(extensions), 'a caller cannot add a container the assembler has not met');
  }
  assert.equal(SOURCE_DIRECTORY, 'assets/source');
});

test('a file the user has is copied inside the project, and the scene points at the copy', (t) => {
  const dir = planned(t);
  const outside = join(workspace(t), 'take-01.mp4');
  writeFileSync(outside, 'the bytes of a take');
  const before = storyboardText(dir);

  const made = importScene({ dir, id: 'scene-02', file: outside, type: 'screen_recording' });

  assert.equal(made.path, 'assets/source/take-01.mp4');
  assert.equal(made.copied, true, 'a file from outside the project is brought in');
  assert.deepEqual(made.fields, ['visual.type', 'visual.source', 'visual.status'], 'three fields, no more');
  assert.equal(readFileSync(join(dir, made.path), 'utf8'), 'the bytes of a take', 'the bytes came across');
  assert.equal(readFileSync(outside, 'utf8'), 'the bytes of a take', 'the original stays where the person keeps it');

  const { visual } = scene(dir, 'scene-02');
  assert.equal(visual.type, 'screen_recording', 'declared as the capture it is');
  assert.equal(visual.source, 'assets/source/take-01.mp4');
  assert.equal(visual.status, 'ready', 'choosing the file is the approval');
  assert.match(visual.prompt, /Find the details/, 'the prompt a regenerate would use is left as found');

  const after = storyboardText(dir);
  for (const id of ['scene-01', 'scene-03']) {
    assert.equal(block(after, id), block(before, id), `${id} is untouched`);
  }
  assert.deepEqual(
    validateProject(readProject(dir)).filter((finding) => finding.scene === 'scene-02'),
    [],
    'the path the scene names is a file that is there',
  );
});

test('a file already under assets/source is pointed at rather than copied over itself', (t) => {
  const dir = planned(t);
  const inside = join(dir, SOURCE_DIRECTORY, 'take-02.mp4');
  writeFileSync(inside, 'the project already had this one');

  const made = importScene({ dir, id: 'scene-01', file: inside, type: 'source_video' });

  assert.equal(made.copied, false, 'a copy onto itself is how a file gets emptied');
  assert.equal(readFileSync(inside, 'utf8'), 'the project already had this one');
  assert.equal(scene(dir, 'scene-01').visual.source, 'assets/source/take-02.mp4');
  assert.equal(scene(dir, 'scene-01').visual.type, 'source_video', 'the scene can be re-typed by the import');
});

test('an import refuses what it cannot record, and leaves the project alone', (t) => {
  const dir = planned(t);
  const before = storyboardText(dir);
  const home = workspace(t);

  const take = join(home, 'take-03.mp4');
  writeFileSync(take, 'bytes');
  const words = join(home, 'notes.txt');
  writeFileSync(words, 'words');
  const folder = join(home, 'folder.mp4');
  mkdirSync(folder);
  writeFileSync(join(dir, SOURCE_DIRECTORY, 'take-03.mp4'), 'a different file, already here');

  const refused = [
    [{ id: 'scene-01', file: take, type: 'source_video' }, /take-03\.mp4 already holds a file/],
    [{ id: 'scene-09', file: take, type: 'source_video' }, /has no scene "scene-09"/],
    [{ id: 'scene-01', file: words, type: 'source_video' }, /is a \.txt file - source_video is imported from/],
    [{ id: 'scene-01', file: take, type: 'title_card' }, /not a type a file is imported as/],
    [{ id: 'scene-01', file: take, type: 'graphic' }, /layered over a scene rather than filling one/],
    [{ id: 'scene-01', file: folder, type: 'source_video' }, /is not a file/],
    [{ id: 'scene-01', file: join(home, 'gone.mp4'), type: 'source_video' }, /is not a file/],
  ];

  for (const [args, expected] of refused) {
    assert.throws(
      () => importScene({ dir, ...args }),
      (error) => {
        assert.ok(error instanceof ImportError, `${JSON.stringify(args)} is a refusal`);
        assert.match(error.message, expected);
        return true;
      },
    );
  }

  assert.throws(
    () => importScene({ dir, id: 'scene-01', file: 'take.mp4', type: 'source_video' }),
    TypeError,
    'resolving a relative path is the caller\'s job, not a working directory this module invents',
  );
  assert.throws(() => importScene({ dir, id: 'scene-01', type: 'source_video' }), TypeError, 'a scene and a file');

  assert.equal(storyboardText(dir), before, 'no scene moved');
  assert.equal(
    readFileSync(join(dir, SOURCE_DIRECTORY, 'take-03.mp4'), 'utf8'),
    'a different file, already here',
    'and the file that was there is untouched',
  );
});

test('a project nobody planned has no scene to fill, and says so', (t) => {
  const dir = initProject({ name: 'spring-launch', cwd: workspace(t) }).dir;
  const take = join(workspace(t), 'take-04.mp4');
  writeFileSync(take, 'bytes');

  assert.throws(
    () => importScene({ dir, id: 'scene-01', file: take, type: 'source_video' }),
    (error) => {
      assert.ok(error instanceof ImportError);
      assert.match(error.message, /storyboard\.yaml is not there/);
      return true;
    },
  );
});
