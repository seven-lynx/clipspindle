// Which backend a project asks for (`src/backends/select.js`): the closed list of names, the two
// objects behind them, and the refusals for a project that names none of them.
//
// The `local` branch answers three ways now. A project that states `generation.local` is read from
// the file, and the tests write the weights inside the temporary project so a `model.file` resolved
// against `dir` and one resolved against a working directory are told apart by what `inspect` says.
// A project that states neither leaf, with no option to stand in for it, is refused with the dotted
// field: a run that invented a model would be the same invention as a guessed backend. A caller's
// own `{ model, runtime }` outranks the file, whole rather than field by field, which is why one test
// hands over a pair the file it was given contradicts.
//
// The weights are two bytes and the program is `process.execPath`, for the reason
// `test/local-backend.test.js` points `runtime` at a tiny program instead of a real generator: the
// selector's question is which pair reached the backend, not what the pair makes.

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

/** The same setting, plus the pair a `local` run needs, as `generation.local`. */
const stating = (local) => ({ generation: { video_backend: 'local', local } });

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

test('a project that names local and states no pair is refused with the fields it lacks', (t) => {
  const dir = workspace(t);

  assert.throws(() => backendFor(naming('local'), { dir }), BackendError, 'no generation.local at all');
  assert.throws(() => backendFor(stating({}), { dir }), BackendError, 'a block that states nothing');
  assert.throws(
    () => backendFor(naming('local'), { dir }),
    /project\.yaml: a local run needs generation\.local\.model\.file \(the weights, as a project path\) and generation\.local\.runtime\.command \(the program that runs them\)/,
    'the dotted fields, not "no model file was named"',
  );
});

test('a project that states the pair is read from the project, not the caller', async (t) => {
  const dir = workspace(t);
  writeFileSync(join(dir, 'weights.bin'), 'weights\n');

  const backend = backendFor(
    stating({ model: { name: 'tiny', file: 'weights.bin' }, runtime: { command: process.execPath } }),
    { dir },
  );

  const state = await backend.inspect();
  assert.equal(state.available, true, 'the file resolved against the project, not a working directory');
  assert.equal(state.model, 'tiny', 'the name the project gave, not the default');
});

test('a model file outside the project is taken as written', async (t) => {
  const dir = workspace(t);
  const weights = join(workspace(t), 'weights.bin');
  writeFileSync(weights, 'weights\n');

  const backend = backendFor(
    stating({ model: { name: 'tiny', file: weights }, runtime: { command: process.execPath } }),
    { dir },
  );

  assert.equal((await backend.inspect()).available, true, 'an absolute path stays absolute');
});

test('an explicit pair wins over the file, both halves at once', async (t) => {
  const dir = workspace(t);
  const weights = join(dir, 'weights.bin');
  writeFileSync(weights, 'weights\n');

  const backend = backendFor(
    stating({
      model: { name: 'stated', file: 'absent.bin' },
      runtime: { command: 'no-such-program-anywhere' },
    }),
    { dir, model: { name: 'tiny', file: weights }, runtime: { command: process.execPath } },
  );

  const state = await backend.inspect();
  assert.equal(state.available, true, "the caller's pair, not the file's");
  assert.equal(state.model, 'tiny', 'nobody is half-overruled by the file they overruled');
});

test('half a pair is refused with the field that is missing, and only that one', async (t) => {
  const dir = workspace(t);
  const weights = join(dir, 'weights.bin');
  writeFileSync(weights, 'weights\n');

  const namesOnly = (field) => (error) =>
    error instanceof BackendError &&
    error.message.includes(field) &&
    !error.message.includes(field === 'model.file' ? 'runtime.command' : 'model.file');

  assert.throws(
    () => backendFor(stating({ model: { name: 'tiny', file: 'weights.bin' } }), { dir }),
    namesOnly('runtime.command'),
    'the weights, and no program to run them',
  );
  assert.throws(
    () => backendFor(stating({ runtime: { command: process.execPath } }), { dir }),
    namesOnly('model.file'),
    'a program, and no weights',
  );

  const backend = backendFor(stating({ runtime: { command: process.execPath } }), {
    dir,
    model: { name: 'tiny', file: weights },
  });
  assert.equal(
    (await backend.inspect()).available,
    true,
    'an option for the half the file lacks is a pair, not half of one',
  );
});

test('a pair whose file is not on this machine is a state, not a refusal', async (t) => {
  const backend = backendFor(
    stating({
      model: { name: 'tiny', file: 'assets/models/tiny.bin' },
      runtime: { command: process.execPath },
    }),
    { dir: workspace(t) },
  );

  const state = await backend.inspect();
  assert.equal(state.available, false, 'the project stated the pair; whether it is here is a fact');
  assert.deepEqual(state.missing, ['model']);
  assert.match(state.reason, /is not a file/);
});

test('a caller who states both needs nothing from the file, and the pair passes untouched', async (t) => {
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
