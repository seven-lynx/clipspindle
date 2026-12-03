// The contract a generation backend answers to, written once.
//
// A backend is a model and the machinery around it: something that can say whether it is there,
// say what a task will cost, be loaded and unloaded, run one task while reporting how far it has
// got, and be stopped. `BACKEND_METHODS` is that list, in the order a run touches it, and it is
// closed for the reason `VISUAL_TYPES` is: a caller schedules against these seven, so a backend
// missing one has to fail at the seam rather than at the job that first needed it.
//
// Three decisions hold the module together:
//
//   duck-typed, no base class   a backend is an object with these seven functions. `src/` has no
//                               class hierarchy anywhere, and a base class would make one
//                               backend's convenience the shape every other one inherits.
//   every call is async        a backend may read a model file, spawn a process or wait on a GPU
//                               for any of the seven, so all of them return a promise. The mock
//                               obeys this too, and that is the point: a caller written against the
//                               mock cannot come out accidentally synchronous.
//   two kinds of refusal       `TypeError` is a caller that broke the interface - a bug, and
//                               nothing a project can fix. `BackendError` is a backend answering
//                               "I cannot run this", including a cancelled run, which a caller has
//                               to report rather than surface as a crash.
//
// This module reads no file and no flag. `src/` is the engine, the CLI is one caller of it, and a
// future GUI is a second caller rather than a second pipeline.

/**
 * The calls a backend makes, in the order one run touches them.
 *
 * `inspect` and `estimate` come before `load` because the resource profile decides whether to load
 * at all, and `unload` comes last because a job that keeps its model warm is a decision taken above
 * this interface, not a call a backend chooses to skip.
 */
export const BACKEND_METHODS = Object.freeze([
  'inspect',
  'estimate',
  'load',
  'run',
  'progress',
  'cancel',
  'unload',
]);

/**
 * A scene id as a backend uses it: a file name.
 *
 * The bare word the YAML subset writes an unquoted key as, for the same reason - an id that needed
 * quoting is one a path, a shell or a URL would each spell differently. A numeric id is refused as
 * well: numbers move when a scene is reordered, which is why a scene carries an id.
 *
 * Here rather than inside one backend, because every backend names a file after the scene it fills,
 * and an id that climbs out of the project with `..` has to be refused once rather than once per
 * backend. The pattern carries no `g` or `y` flag, so one shared copy keeps no position between
 * calls.
 */
export const SCENE_ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** A backend could not do the work it was asked for, and says why. */
export class BackendError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'BackendError';
    this.cancelled = false;
  }
}

/**
 * A run that stopped because it was cancelled.
 *
 * Its own class rather than a flag each caller remembers to set: `cancelled` is true because the
 * error is this one, and `instanceof BackendError` still holds, so a caller that only wants "the
 * backend said no" catches one family and one that needs to tell a stop from a failure asks the
 * flag.
 */
export class CancelledError extends BackendError {
  constructor(message, cause) {
    super(message, cause);
    this.name = 'CancelledError';
    this.cancelled = true;
  }
}

/**
 * Check that `candidate` answers the interface, and hand it back.
 *
 * Returning it lets a factory end with `return assertBackend(backend)` rather than checking and
 * then repeating the object. A member that is present but not a function is refused exactly as a
 * missing one: a backend whose `run` is a string is not a backend, and the difference would only
 * show up at the first scene.
 *
 * A `TypeError`, not a `BackendError`: what is wrong is the object a developer passed, not a
 * project a person can repair.
 */
export function assertBackend(candidate, label = 'backend') {
  if (candidate === null || typeof candidate !== 'object') {
    throw new TypeError(`${label} is not a backend - a backend is an object with ${BACKEND_METHODS.join(', ')}`);
  }

  const missing = BACKEND_METHODS.filter((method) => typeof candidate[method] !== 'function');
  if (missing.length > 0) {
    throw new TypeError(
      `${label} has no ${missing.join(', ')} - a backend is an object with ${BACKEND_METHODS.join(', ')}`,
    );
  }

  return candidate;
}
