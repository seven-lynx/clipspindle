// Which backend a project asks for (`src/backends/select.js`): the closed list of names, the two
// objects behind them, and the refusals for a project that names none of them.
//
// The `local` branch is proved without a model. `createLocalBackend` reports what a machine is
// missing rather than throwing, so "nothing is set up here" is a state a test can assert - and a
// model file plus a program are supplied only to check that the pair a caller hands over is the pair
// the backend reports, which is the same reason `test/local-backend.test.js` points `runtime` at a
// tiny program instead of at a real generator.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { BACKEND_METHODS, BackendError } from '../src/backends/index.js';
import { BACKEND_NAMES, backendFor } from '../src/backends/select.js';

/** A temporary project directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-select-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** The one setting the selector reads, as `readProject` hands it over. */
const naming = (backend) => ({ generation: { video_backend: backend } });

test('the backends a project may name are two, and the list is closed', () => {
  assert.deepEqual(BACKEND_NAMES, ['local', 'mock']);
  assert.ok(Object.isFrozen(BACKEND_NAMES), 'a caller cannot append a name to the list');
});

test('a project that names mock gets a backend that answers the whole contract', async (t) => {
  const backend = backendFor(naming('mock'), { dir: workspace(t) });

  for (const method of BACKEND_METHODS) {
    assert.equal(typeof backend[method], 'function', `the mock answers ${method}`);
  }

  const state = await backend.inspect();
  assert.equal(state.backend, 'mock');
  assert.equal(state.available, true, 'a placeholder needs nothing from the machine');
});

test('a project that names local, with nothing set up, is told what is missing', async (t) => {
  const backend = backendFor(naming('local'), { dir: workspace(t) });
  const state = await backend.inspect();

  assert.equal(state.backend, 'local');
  assert.equal(state.available, false, 'no model and no program is a state, not a throw');
  assert.deepEqual(state.missing, ['model', 'runtime'], 'in the order a run would need them');
  assert.match(state.reason, /no model file was named/);
});

test('a model and a program are the caller to name, and they pass through untouched', async (t) => {
  const dir = workspace(t);
  const weights = join(dir, 'model.bin');
  writeFileSync(weights, 'weights\n');

  const backend = backendFor(naming('local'), {
    dir,
    model: { name: 'tiny', file: weights },
    runtime: { command: process.execPath },
  });

  const state = await backend.inspect();
  assert.equal(state.available, true, 'a model file and a program that is on the machine');
  assert.equal(state.model, 'tiny', 'the name the caller gave, not an invented default');
});

test('a project that names no backend is refused rather than defaulted', (t) => {
  const dir = workspace(t);

  assert.throws(() => backendFor({}, { dir }), BackendError, 'no generation block at all');
  assert.throws(() => backendFor({ generation: {} }, { dir }), BackendError, 'an empty one');
  assert.throws(
    () => backendFor({}, { dir }),
    /names no generation\.video_backend - a run needs one of local, mock/,
  );
});

test('a name outside the list is refused with the names there are', (t) => {
  const dir = workspace(t);

  assert.throws(
    () => backendFor(naming('unreal'), { dir }),
    /"unreal" is not a backend - the backends there are local, mock/,
  );
  assert.throws(() => backendFor(naming(7), { dir }), /is not a backend/, 'a number is not a name');
});

test('the selector will not guess where the project is', () => {
  const project = naming('mock');

  assert.throws(() => backendFor(project), TypeError, 'no options at all');
  assert.throws(() => backendFor(project, {}), TypeError, 'options with no dir');
  assert.throws(() => backendFor(project, { dir: '' }), TypeError, 'an empty dir');
});
