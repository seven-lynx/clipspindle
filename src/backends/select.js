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
//   a model is not guessed    `createLocalBackend` needs a model file and a program to run it, and
//                             `project.yaml` has no field for either - the debt `./local.js`
//                             records. Both pass through from the caller; neither is invented here.
//                             A project that names `local` on a machine with nothing set up gets a
//                             backend whose own `inspect` says what is missing, which is exactly
//                             what `generateProject` refuses the run with.
//   the directory is named    `dir` is required, for the reason every factory requires it: the
//                             engine resolves nothing against a working directory of its own.
//   this file is a sibling    `./index.js` is imported by both factories, so a selector inside it
//                             would be a cycle - `index.js` -> `mock.js` -> `index.js`, with the
//                             contract's own bindings still uninitialised when `mock.js` echoes it.
//
// This module reads no file of its own choosing and no `process.argv`. It is handed the project a
// caller has already read; `src/` stays the engine, and the CLI is one caller of it.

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
 * The backend `project` asks for, built against `dir`.
 *
 * `{ model, runtime }` are the two things `createLocalBackend` needs and a project file cannot
 * state; they are passed through untouched, and a caller that has neither gets a backend that
 * reports itself unavailable rather than an exception. The `mock` branch takes no options at all,
 * because a placeholder needs nothing from a machine.
 *
 * Throws `BackendError` for a project that names nothing, or a name outside `BACKEND_NAMES`, and
 * `TypeError` for a missing `dir` - the split `./index.js` draws: a project a person can repair is a
 * refusal, and an argument a developer got wrong is a bug.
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

  return named === MOCK_NAME ? createMockBackend({ dir }) : createLocalBackend({ dir, model, runtime });
}
