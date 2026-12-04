// What makes a long job survivable (`src/jobs/cancel.js`, `src/logs.js`, `src/profiles.js`, and the
// run in `src/jobs.js` that holds the three together): a stop that keeps the work already done, a log
// a person can read after the fact, a failed step that gets another try, and one GPU-heavy job at a
// time.
//
// The fixtures are the ones `test/jobs.test.js` builds - a project `init` wrote and `plan` planned,
// filled by the mock - so a log line, a retry and a lock are the ones the tool really writes. A
// machine that runs out of memory, a person who changes their mind and a backend that falls over are
// states no test can reach with a real model.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { BACKEND_METHODS, BackendError } from '../src/backends/index.js';
import { createMockBackend } from '../src/backends/mock.js';
import { initProject } from '../src/init.js';
import { CANCEL_ID, cancelFile, cancelRequested, cancelSignal, clearCancel, requestCancel } from '../src/jobs/cancel.js';
import { DEFAULT_JOB, JOB_ID, readJob, runJob } from '../src/jobs.js';
import { LOG_DIRECTORY, LOG_EVENTS, LOG_ID, LogError, logFile, readLog, renderLog } from '../src/logs.js';
import { planProject } from '../src/planner.js';
import {
  DEFAULT_PROFILE,
  PROFILE_NAMES,
  ProfileError,
  RESOURCE_PROFILES,
  SLOT_FILE,
  acquireSlot,
  profileFor,
  readSlot,
  releaseSlot,
  resolveProfile,
} from '../src/profiles.js';
import { readProject } from '../src/project.js';
import { updateScene } from '../src/storyboard.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-reliability-'));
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
 * A project `init` wrote and `plan` planned: `scene-01` and `scene-02` are work, and `scene-03` is
 * the closing `title_card`, which no job holds a step for.
 *
 * `profile` rewrites `generation.profile` in `project.yaml`, the way a person with an editor would:
 * the run reads the file, so the test changes the file rather than the run.
 */
function planned(t, { template = 'product-ad', profile = null } = {}) {
  const dir = initProject({ name: 'spring-launch', cwd: workspace(t), template }).dir;
  writeFileSync(join(dir, 'brief.md'), BRIEF);
  // A template seeds a storyboard; the plan this test wants is the one that replaces it.
  planProject({ dir, overwrite: template !== null });

  if (profile !== null) {
    const file = join(dir, 'project.yaml');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^(  profile:).*$/m, `$1 ${profile}`));
    assert.equal(readProject(dir).project.generation.profile, profile, 'the project states the profile');
  }

  return dir;
}

/** The asset a filled scene lands in, resolved against the project. */
const assetOf = (dir, id) => join(dir, 'assets', 'generated', `${id}.mp4`);

/** A backend that writes down the calls a run makes, wrapping one that really answers them. */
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

/** The mock, with one scene answering something other than an asset: whatever the test staged. */
function staged(options, { on = 'scene-02', answer }) {
  const mock = createMockBackend(options);

  return {
    ...mock,
    run: async (task, progress) => {
      if (task.scene.id === on) return answer(task, () => mock.run(task, progress));
      return mock.run(task, progress);
    },
  };
}

/** A mock that asks for the job to stop once the scene `on` has been written. */
function cancelAfter(dir, { on = 'scene-01', job = DEFAULT_JOB } = {}) {
  return staged({ dir }, {
    on,
    answer: async (task, carryOn) => {
      const asset = await carryOn();
      requestCancel({ dir, job });
      return asset;
    },
  });
}

/** A mock that asks for the job to stop while the scene `on` is half-filled. */
function cancelDuring(dir, { on = 'scene-02', job = DEFAULT_JOB } = {}) {
  const mock = createMockBackend({ dir });

  return {
    ...mock,
    run: (task, options) =>
      mock.run(task, {
        ...options,
        onProgress: (tick) => {
          options?.onProgress?.(tick);
          if (task.scene.id === on && tick.fraction === 0.5) requestCancel({ dir, job });
        },
      }),
  };
}

/** A mock that refuses the scene `on` the first `times` times it is asked, then fills it. */
function flaky(dir, { on = 'scene-01', times = 1, reason = 'the model ran out of memory' } = {}) {
  const mock = createMockBackend({ dir });
  let asked = 0;

  return {
    ...mock,
    run: async (task, options) => {
      if (task.scene.id === on && (asked += 1) <= times) throw new BackendError(`${on}: ${reason}`);
      return mock.run(task, options);
    },
  };
}

test('the profiles, the log events and the job-name patterns are closed lists that agree', () => {
  assert.equal(DEFAULT_PROFILE, 'low-memory');
  assert.deepEqual(PROFILE_NAMES, ['low-memory', 'balanced', 'quality']);

  for (const name of PROFILE_NAMES) {
    const profile = resolveProfile(name);

    assert.equal(profile.name, name);
    assert.ok(Object.isFrozen(RESOURCE_PROFILES[name]), `${name} is frozen`);
    assert.equal(profile.max_parallel_jobs, 1, `${name} runs one GPU-heavy job at a time`);
    assert.ok(Number.isInteger(profile.attempts) && profile.attempts >= 2, `${name} retries a failed step`);
    assert.equal(typeof profile.unload_model_after_job, 'boolean');
    assert.equal(typeof profile.summary, 'string', `${name} says what it promises`);
  }

  assert.ok(
    resolveProfile('quality').attempts > resolveProfile('balanced').attempts &&
      resolveProfile('balanced').attempts > resolveProfile('low-memory').attempts,
    'the costlier profile tries hardest',
  );

  assert.throws(
    () => resolveProfile('lowmem'),
    (error) => error instanceof ProfileError && /the profiles are low-memory, balanced, quality/.test(error.message),
    'a name the tool does not know is refused with the list',
  );

  assert.ok(Object.isFrozen(LOG_EVENTS));
  assert.equal(new Set(LOG_EVENTS).size, LOG_EVENTS.length, 'no event is listed twice');
  for (const event of LOG_EVENTS) assert.match(event, /^[a-z]+$/);

  assert.equal(LOG_ID.source, JOB_ID.source, 'the log names its file the way the record does');
  assert.equal(CANCEL_ID.source, JOB_ID.source, 'and so does the cancel marker');
  assert.equal(LOG_DIRECTORY, 'logs');
  assert.equal(logFile('generate'), 'logs/generate.log');
  assert.equal(cancelFile('generate'), 'jobs/generate.cancel');
  assert.equal(SLOT_FILE, 'jobs/gpu.lock');
});

test('the profile a project states wins over the profile it names', () => {
  assert.equal(profileFor({}).name, DEFAULT_PROFILE, 'a project that states nothing gets the default');
  assert.equal(profileFor({ generation: { profile: 'balanced' } }).name, 'balanced');
  assert.equal(profileFor({ generation: {} }).attempts, resolveProfile(DEFAULT_PROFILE).attempts);

  const overridden = profileFor({
    generation: { profile: 'quality', max_parallel_jobs: 2, unload_model_after_job: true },
  });

  assert.equal(overridden.max_parallel_jobs, 2, 'the file is what a person edited');
  assert.equal(overridden.unload_model_after_job, true);
  assert.equal(
    overridden.attempts,
    resolveProfile('quality').attempts,
    'a value the project does not state is the profile\'s',
  );

  assert.throws(() => profileFor({ generation: { profile: 'nope' } }), ProfileError, 'a typo is refused, not rounded down');
});

test('the cancel signal says what it stopped, and spends the marker it honoured', (t) => {
  const dir = workspace(t);
  const signal = cancelSignal({ dir, job: 'generate' });

  assert.equal(signal.requested(), false, 'a job nobody cancelled is the ordinary case');
  assert.doesNotThrow(() => signal.check('scene-01'));

  const asked = requestCancel({ dir, job: 'generate', note: 'changed my mind' });
  assert.equal(asked.relative, 'jobs/generate.cancel');
  assert.equal(signal.requested(), true);
  assert.match(
    readFileSync(asked.path, 'utf8'),
    /^cancel generate\nchanged my mind\n$/,
    'the marker is for a person to read too',
  );

  assert.throws(
    () => signal.check('scene-02'),
    (error) => error.cancelled === true && /^cancelled: scene-02 - jobs\/generate\.cancel was written/.test(error.message),
    'a stop throws the error the pipeline already records',
  );

  assert.equal(clearCancel({ dir, job: 'generate' }), true);
  assert.equal(cancelRequested({ dir, job: 'generate' }), false, 'a spent marker is gone');
  assert.equal(clearCancel({ dir, job: 'generate' }), false, 'nothing to spend is not an error');

  assert.throws(() => requestCancel({ dir, job: '../escape' }), TypeError, 'a job name is a file name');
});
test('every run writes a log a reader can follow, in the order the run happened', async (t) => {
  const dir = planned(t);
  const run = await runJob({ dir, backend: createMockBackend({ dir }) });

  assert.equal(run.log, 'logs/generate.log');
  assert.equal(run.profile, 'low-memory');
  assert.equal(run.slot, SLOT_FILE, 'the run held the machine for as long as it ran');

  const entries = readLog({ dir, job: 'generate' });
  assert.deepEqual(
    entries.map((entry) => [entry.seq, entry.event, entry.subject]),
    [
      [1, 'opened', 'low-memory'],
      [2, 'stepped', 'scene-01'],
      [3, 'done', 'scene-01'],
      [4, 'stepped', 'scene-02'],
      [5, 'done', 'scene-02'],
      [6, 'closed', 'complete'],
    ],
  );

  assert.equal(entries[0].detail, '2 of 2 steps owed');
  assert.equal(entries[2].detail, 'assets/generated/scene-01.mp4', 'a done line names the file it made');
  assert.equal(entries[5].detail, 'every step made');

  const text = readFileSync(join(dir, LOG_DIRECTORY, 'generate.log'), 'utf8');
  assert.equal(text, renderLog(entries), 'the file reads back as the entries the run wrote');
  assert.doesNotMatch(text, /\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/, 'no clock: the same run logs the same bytes');
  assert.doesNotMatch(text, /null|undefined/);
});

test('a cancel between two scenes keeps every asset the run finished, and a resume fills only the rest', async (t) => {
  const dir = planned(t);
  const run = await runJob({ dir, backend: cancelAfter(dir, { on: 'scene-01' }) });

  assert.equal(run.state, 'cancelled');
  assert.equal(run.report.cancelled, true, 'a stop is reported rather than thrown');
  assert.deepEqual(run.steps.map((step) => [step.id, step.state]), [
    ['scene-01', 'done'],
    ['scene-02', 'pending'],
  ]);

  const asset = assetOf(dir, 'scene-01');
  assert.ok(existsSync(asset), 'the asset the run finished is still there');
  assert.equal(existsSync(assetOf(dir, 'scene-02')), false, 'nothing was made for the scene it stopped on');
  assert.equal(cancelRequested({ dir, job: 'generate' }), false, 'the run spent the marker it honoured');

  const [stopped] = readLog({ dir, job: 'generate' }).filter((entry) => entry.event === 'cancelled');
  assert.equal(stopped.subject, 'scene-02');
  assert.match(stopped.detail, /jobs\/generate\.cancel/, 'the log says what stopped it');

  // A marker where the asset was: a resume that filled the scene again would overwrite it.
  writeFileSync(asset, 'a marker the resume must not overwrite');

  const { backend, calls } = recorded(createMockBackend({ dir }));
  const resumed = await runJob({ dir, backend });

  assert.equal(resumed.state, 'complete');
  assert.deepEqual(calls.filter((call) => call.startsWith('run ')), ['run scene-02'], 'the finished scene is not made again');
  assert.equal(readFileSync(asset, 'utf8'), 'a marker the resume must not overwrite');
});

test('a cancel that lands while a scene is filling stops before the file is written', async (t) => {
  const dir = planned(t);
  const run = await runJob({ dir, backend: cancelDuring(dir, { on: 'scene-02' }) });

  assert.equal(run.state, 'cancelled');
  assert.deepEqual(run.steps.map((step) => [step.id, step.state]), [
    ['scene-01', 'done'],
    ['scene-02', 'pending'],
  ]);
  assert.ok(existsSync(assetOf(dir, 'scene-01')));
  assert.equal(existsSync(assetOf(dir, 'scene-02')), false, 'a half-filled scene leaves no partial asset');

  const stops = readLog({ dir, job: 'generate' }).filter((entry) => entry.event === 'cancelled');
  assert.equal(stops.length, 1, 'a stop is not retried');
  assert.match(stops[0].detail, /^cancelled: scene-02 at \d+% - nothing was written$/, "the backend's own reason");

  const resumed = await runJob({ dir, backend: createMockBackend({ dir }) });
  assert.equal(resumed.state, 'complete');
  assert.ok(existsSync(assetOf(dir, 'scene-02')));
});

test('a failed step retries under the profile it was given, and the log names every attempt', async (t) => {
  const dir = planned(t, { profile: 'balanced' });
  const run = await runJob({ dir, backend: flaky(dir, { on: 'scene-01', times: 2 }) });

  assert.equal(run.profile, 'balanced');
  assert.equal(run.state, 'complete', 'two refusals and a third ask make the asset');

  const entries = readLog({ dir, job: 'generate' });
  const retries = entries.filter((entry) => entry.event === 'retried');
  assert.deepEqual(retries.map((entry) => entry.subject), ['scene-01', 'scene-01']);
  assert.match(
    retries[0].detail,
    /^attempt 1 of 3: scene-01: the model ran out of memory$/,
    'the profile says how many tries there are',
  );
  assert.match(retries[1].detail, /^attempt 2 of 3: scene-01: /);
  assert.equal(entries.some((entry) => entry.event === 'failed'), false, 'a step that came good is not recorded as failed');

  const [step] = readJob({ dir, job: 'generate' }).steps;
  assert.equal(step.state, 'done');
  assert.equal(step.reason, undefined, 'and it has nothing to explain');
});

test("under low-memory a step gets one retry, and the reason it ends on is the backend's", async (t) => {
  const dir = planned(t);
  const run = await runJob({ dir, backend: flaky(dir, { on: 'scene-01', times: 5 }) });

  assert.equal(run.profile, 'low-memory');
  assert.equal(run.state, 'failed');

  const entries = readLog({ dir, job: 'generate' });
  const retries = entries.filter((entry) => entry.event === 'retried');
  assert.equal(retries.length, 1, 'low-memory tries twice, so it retries once');
  assert.match(retries[0].detail, /^attempt 1 of 2: /);

  const [refused] = entries.filter((entry) => entry.event === 'failed');
  assert.equal(refused.subject, 'scene-01');
  assert.match(refused.detail, /the model ran out of memory/, 'the reason is in the log, which is what the doc promises');

  const record = readJob({ dir, job: 'generate' });
  assert.equal(record.steps.find((step) => step.id === 'scene-01').state, 'failed');
  assert.equal(record.steps.find((step) => step.id === 'scene-02').state, 'done', 'one refused scene does not lose the run');
});
test('two GPU-heavy jobs cannot start at once under low-memory, and the lock is gone when the run ends', async (t) => {
  const dir = planned(t);

  // Both runs are asked for before either finishes, which is the moment two callers really contend:
  // the first has taken the machine and marked nothing yet, so the second still sees work to do.
  const first = runJob({ dir, backend: createMockBackend({ dir }) });
  const second = runJob({ dir, backend: createMockBackend({ dir }), job: 'take-2' });

  await assert.rejects(
    () => second,
    (error) =>
      error instanceof ProfileError && error.message.includes(SLOT_FILE) && error.message.includes('"generate"'),
    'a second job is refused by name, with the lock to look at',
  );
  assert.equal(existsSync(join(dir, 'jobs', 'take-2.yaml')), false, 'a refused job leaves no record to resume');

  assert.equal((await first).state, 'complete');
  assert.equal(readSlot({ dir }), null, 'the lock is released when the run ends');

  for (const id of ['scene-01', 'scene-02']) updateScene(dir, id, { 'visual.status': 'stale' });

  const later = await runJob({ dir, backend: createMockBackend({ dir }), job: 'take-2' });
  assert.equal(later.state, 'complete', 'the machine is free again');
  assert.equal(readSlot({ dir }), null);
});

test('a lock a killed process left behind is stale when the record it names has closed', (t) => {
  const dir = planned(t);
  const profile = resolveProfile('low-memory');
  mkdirSync(join(dir, 'jobs'), { recursive: true });
  writeFileSync(join(dir, 'jobs', 'gpu.lock'), 'generate\n');

  assert.throws(
    () => acquireSlot({ dir, job: 'take-2', profile }),
    (error) => error instanceof ProfileError && /cancel that job or wait for it to finish/.test(error.message),
    'a job that is still running holds the machine',
  );

  assert.deepEqual(acquireSlot({ dir, job: 'take-2', profile, stale: ['generate'] }).jobs, ['take-2']);

  const again = acquireSlot({ dir, job: 'take-2', profile });
  assert.deepEqual(again.jobs, ['take-2'], 'a job takes its own name back rather than listing it twice');

  assert.equal(again.release(), true);
  assert.equal(readSlot({ dir }), null, 'the last job out leaves no lock behind');
  assert.equal(releaseSlot({ dir, job: 'take-2' }), false, 'nothing to release is not an error');
});

test('a resumed run appends to the lines already there, and a log that will not read names the line', async (t) => {
  const dir = planned(t);
  mkdirSync(join(dir, LOG_DIRECTORY), { recursive: true });
  writeFileSync(join(dir, LOG_DIRECTORY, 'generate.log'), 'this is not a line\n');

  assert.throws(
    () => readLog({ dir, job: 'generate' }),
    (error) => error instanceof LogError && /^logs\/generate\.log: line 1: /.test(error.message),
    'a line a reader cannot place is refused, not skipped',
  );

  rmSync(join(dir, LOG_DIRECTORY, 'generate.log'));

  await runJob({ dir, backend: createMockBackend({ dir }) });
  const again = await runJob({ dir, backend: createMockBackend({ dir }) });

  assert.equal(again.state, 'complete');
  assert.equal(again.slot, null, 'a job with nothing owed asks no model for the machine');

  const entries = readLog({ dir, job: 'generate' });
  assert.deepEqual(
    entries.map((entry) => entry.seq),
    [1, 2, 3, 4, 5, 6, 7, 8],
    'the number continues where the last run stopped',
  );
  assert.deepEqual(entries.slice(6).map((entry) => [entry.event, entry.subject, entry.detail]), [
    ['opened', 'low-memory', 'nothing owed'],
    ['closed', 'complete', 'nothing owed'],
  ]);
});


