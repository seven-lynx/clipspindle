// Stopping a job that is already running: `jobs/<job>.cancel`, written by whoever wants it stopped
// and read by the run it names.
//
// `docs/formats.md` promises a scene can be stopped and retried on its own, and the plan's own words
// are `clipspindle cancel job-123` - a command in a second process. That is why the request is a
// file: a GUI, a second CLI and a signal handler can all reach it, none of them has to be the process
// running the job, and no socket, port or dependency joins them.
//
// Four decisions hold the module together:
//
//   the request is a marker   the file's existence is the whole message. Nothing is delivered and
//                             nothing is acknowledged: a run asks `requested()` before each step and
//                             on each progress tick, and a job that never asks is a job that never
//                             stopped - which is why `src/jobs.js` asks at both places.
//   the marker is spent       the run that honours a marker clears it, so the next run of the same
//                             job starts clean. A marker left by a process that died stops the next
//                             run once, which is the same request honoured late, and that run clears
//                             it.
//   a stop is not a failure   `check` throws `CancelledError` from `src/backends/index.js`, the one
//                             error the pipeline already reads as "nothing ran, so nothing failed":
//                             `generateProject` puts the scene back and `src/jobs.js` records it
//                             `pending` rather than `failed`.
//   absence is a fact         `requested()` is `false` when there is no marker, never an error: a job
//                             nobody has cancelled is the ordinary case.
//
// This module reads no flag and no `process.argv`. The caller names the directory and the job; a
// `cancel` verb and a GUI button are callers of this, not second mechanisms.

import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { CancelledError } from '../backends/index.js';

/** The directory a cancel marker lives in, at the path `docs/formats.md` gives `jobs/`. */
export const CANCEL_DIRECTORY = 'jobs';

/** The extension a marker is written with, so `jobs/` holds records, locks and markers apart. */
export const CANCEL_EXTENSION = '.cancel';

/**
 * A job name as a file name: a bare word, for the reason `JOB_ID` in `src/jobs.js` gives.
 *
 * One fact with a copy in `src/jobs.js` and `src/logs.js`; `test/reliability.test.js` fails when they
 * drift. The pattern carries no `g` or `y` flag, so one shared copy keeps no position between calls.
 */
export const CANCEL_ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** Refuse a directory the module cannot resolve against. */
function rootOf(dir) {
  if (typeof dir !== 'string' || dir === '') {
    throw new TypeError('a cancel marker needs dir: the project directory its jobs/ lives in');
  }

  return resolve(dir);
}

/** Refuse a job name that is not a file name. */
function assertJobName(job) {
  if (typeof job !== 'string' || !CANCEL_ID.test(job)) {
    throw new TypeError(`job names the marker's file - a bare word such as "generate", not ${show(job)}`);
  }
}

/** The marker's name as a person reads it: project-relative, spelled with `/`. */
export function cancelFile(job) {
  assertJobName(job);
  return `${CANCEL_DIRECTORY}/${job}${CANCEL_EXTENSION}`;
}

/** The path a job's marker is read from and written to. */
function cancelPath(dir, job) {
  assertJobName(job);
  return join(dir, CANCEL_DIRECTORY, `${job}${CANCEL_EXTENSION}`);
}

/**
 * Ask the job `job` in `dir` to stop.
 *
 * Returns `{ dir, job, path, relative }`. The marker holds a line naming the job and, when one is
 * given, the `note` a person left with the request: it is read by a human with a text editor far more
 * often than by this module, which only asks whether it is there.
 */
export function requestCancel({ dir, job, note = null } = {}) {
  const root = rootOf(dir);
  const path = cancelPath(root, job);

  if (note !== null && typeof note !== 'string') {
    throw new TypeError(`a cancel note is a sentence for a person to read, not ${show(note)}`);
  }

  mkdirSync(join(root, CANCEL_DIRECTORY), { recursive: true });
  writeFileSync(path, note === null ? `cancel ${job}\n` : `cancel ${job}\n${note}\n`);

  return { dir: root, job, path, relative: cancelFile(job) };
}

/** Whether a stop has been asked for the job `job`. */
export function cancelRequested({ dir, job } = {}) {
  try {
    return statSync(cancelPath(rootOf(dir), job)).isFile();
  } catch {
    return false;
  }
}

/** Take the marker away, spending the request. `true` when one was there. */
export function clearCancel({ dir, job } = {}) {
  try {
    rmSync(cancelPath(rootOf(dir), job));
    return true;
  } catch {
    return false;
  }
}

/**
 * The signal a run holds for one job.
 *
 * Returns `{ job, relative, requested, check, clear }`. `check(subject)` is what a run calls before
 * it starts work: it throws the `CancelledError` the pipeline already knows how to record, naming the
 * subject that was about to run. `clear()` spends the request once the run has honoured it.
 */
export function cancelSignal({ dir, job } = {}) {
  const root = rootOf(dir);
  const relative = cancelFile(job);

  return {
    job,
    relative,
    requested: () => cancelRequested({ dir: root, job }),

    check(subject) {
      if (!cancelRequested({ dir: root, job })) return;
      throw new CancelledError(`cancelled: ${subject ?? job} - ${relative} was written, so nothing was made`);
    },

    clear: () => clearCancel({ dir: root, job }),
  };
}
