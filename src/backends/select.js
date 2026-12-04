// Which backend a project asks for, and the one place that turns that word into one.
//
// `project.yaml` names a backend with `generation.video_backend`, and every caller that wants a
// scene filled has to turn that name into an object answering `./index.js`. This is that turn, once:
// a CLI verb and the GUI hand `runJob` the same backend for the same project instead of each
// spelling the choice themselves, which is what "a second caller, not a second pipeline" costs.
//
// Five decisions hold the module together:
//
//   the list is closed        `BACKEND_NAMES` is the two backends there are, and a name outside it
//                             is refused with the names there are - the reason `VISUAL_TYPES` is
//                             closed. Each name is imported from the module that answers to it, so a
//                             rename cannot leave a stale copy here.
//   absence is a refusal      a project that names no `generation.video_backend` is refused rather
//                             than handed `DEFAULTS.generation.video_backend`: `status` prints
//                             `unset` for a setting no file stated, and a run that quietly chose one
//                             would be the same invention one layer down.
//   the file states the pair  `generation.local` names the model and the program a `local` run uses,
//                             and this module reads them off the project it is handed: `model.file`
//                             resolves against `dir`, the way every project path does, and
//                             `runtime.command` goes as written, because whether there is such a
//                             program is the backend's question - a second `PATH` walk here would
//                             be a second answer. An explicit option wins over the file, whole
//                             rather than field by field, which is the precedence
//                             `docs/formats.md` promises a flag over a setting, one layer down. A
//                             project that states neither, and a caller who states no option, is
//                             refused with the dotted field it lacks: a run that invented a model
//                             would be the same invention `absence is a refusal` turns down a field
//                             over.
//   the directory is named    `dir` is required, for the reason every factory requires it: the
//                             engine resolves nothing against a working directory of its own.
//   this file is a sibling    `./index.js` is imported by both factories, so a selector inside it
//                             would be a cycle - `index.js` -> `mock.js` -> `index.js`, with the
//                             contract's own bindings still uninitialised when `mock.js` echoes it.
//
// This module reads no file of its own choosing and no `process.argv`. It is handed the project a
// caller has already read; `src/` stays the engine, and the CLI is one caller of it.

import { resolve } from 'node:path';

import { PROJECT_FILE } from '../project.js';
import { BackendError } from './index.js';
import { BACKEND_NAME as LOCAL_NAME, createLocalBackend } from './local.js';
import { BACKEND_NAME as MOCK_NAME, createMockBackend } from './mock.js';

/**
 * The backends a project may name, in the order a message lists them.
 *
 * A closed list for the reason `VISUAL_TYPES` is: this module either knows how to build one of these
 * or it does not, and a name it has never heard of would be a run with no object behind it. The
 * `video_backend` values `docs/formats.md` shows, `local` and `mock`, are these two.
 */
export const BACKEND_NAMES = Object.freeze([LOCAL_NAME, MOCK_NAME]);

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/**
 * The pair a `local` run needs: the caller's option where there is one, the project's own where
 * there is not.
 *
 * `model.file` is a project path, so it resolves against `dir` - relative to the project when it
 * carries no root, as written when it does, the ruling `../project.js` already applies to the media a
 * scene names. `runtime.command` is handed on as written: a command with no separator is a name on
 * `PATH`, and `./local.js` is where that walk lives, so resolving it here would be a second answer
 * to "is that a program".
 *
 * Both halves are taken whole rather than field by field, so a caller who states one is never
 * half-overruled by the file it was handed. Throws `BackendError` naming every field the project
 * lacks that no option supplied - both in one sentence, the way `validateProject` reports all its
 * findings at once, because a person asked to fix one, re-run, and be told about the second has been
 * asked twice for one repair.
 */
function localPair(project, { dir, model, runtime }) {
  const stated = project?.generation?.local;
  const file = stated?.model?.file;
  const command = stated?.runtime?.command;

  const lacks = [];
  if (model === null && (typeof file !== 'string' || file === '')) {
    lacks.push('generation.local.model.file (the weights, as a project path)');
  }
  if (runtime === null && (typeof command !== 'string' || command === '')) {
    lacks.push('generation.local.runtime.command (the program that runs them)');
  }

  if (lacks.length > 0) {
    throw new BackendError(
      `${PROJECT_FILE}: a ${LOCAL_NAME} run needs ${lacks.join(' and ')} - ` +
        'or each passed as an option of its own',
    );
  }

  return {
    model: model ?? { name: stated?.model?.name, file: resolve(dir, file) },
    runtime: runtime ?? { command, args: stated?.runtime?.args },
  };
}

/**
 * The backend `project` asks for, built against `dir`.
 *
 * `{ model, runtime }` are a caller's own answer to what a `local` run needs: an argument that
 * outranks the file, the way a command-line flag outranks a setting everywhere else. Omitted, both
 * come from `generation.local`, which is where a project states them, and `model.file` is resolved
 * against `dir` on the way. Supplied, both are used untouched. The `mock` branch takes no options at
 * all, because a placeholder needs nothing from a machine.
 *
 * Throws `BackendError` for a project that names nothing, a name outside `BACKEND_NAMES`, or a
 * `local` project that states neither leaf with no option to stand in for it, and `TypeError` for a
 * missing `dir` - the split `./index.js` draws: a project a person can repair is a refusal, and an
 * argument a developer got wrong is a bug.
 */
export function backendFor(project, { dir, model = null, runtime = null } = {}) {
  if (typeof dir !== 'string' || dir === '') {
    throw new TypeError('backendFor needs dir: the project directory the backend writes into');
  }

  const named = project?.generation?.video_backend;

  if (named === undefined || named === null) {
    throw new BackendError(
      `${PROJECT_FILE} names no generation.video_backend - a run needs one of ${BACKEND_NAMES.join(', ')}`,
    );
  }

  if (!BACKEND_NAMES.includes(named)) {
    throw new BackendError(
      `${PROJECT_FILE}: generation.video_backend ${show(named)} is not a backend - ` +
        `the backends there are ${BACKEND_NAMES.join(', ')}`,
    );
  }

  if (named === MOCK_NAME) return createMockBackend({ dir });

  return createLocalBackend({ dir, ...localPair(project, { dir, model, runtime }) });
}
