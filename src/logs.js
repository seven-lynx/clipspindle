// The log a run leaves behind: `logs/<job>.log`, one line per thing that happened, in the order it
// happened.
//
// `docs/formats.md` lists `logs/` among the directories a project grows, says of a `failed` scene that
// "the reason is in its log", and prints one line of one under `## Logs`: the closed events, the number
// that orders them, and the two absences that stop a line rather than pad it. That section and this
// module are held to each other by `test/formats.test.js`. `src/init.js` leaves the directory to the
// step that writes into it, which is this one.
//
// Four decisions hold the module together:
//
//   a line is one event       `LOG_EVENTS` is closed, because a reader greps for the words. A line
//                             carries a number, an event, a subject and a detail, so
//                             `03  done  scene-01  assets/generated/scene-01.mp4` says a step made a
//                             file without a second file to join against.
//   appended, never rewritten a job record is written whole, because a resume reads the whole of it;
//                             a log is a history, so a resumed run writes after the run before it and
//                             the number says where one run ended and the next began.
//   no clock                  nothing in a line is a timestamp, for the reason `seedFor` gives: the
//                             same project run twice writes the same bytes, so a test can compare a
//                             log and two machines can diff one. The order is the number, and the
//                             number is the order things happened in.
//   absence stops the line     a line with no subject, or with no detail, writes what it has rather
//                             than a `null` placeholder - the rule `statedSettings` applies to a
//                             settings block. A detail with no subject is a caller's bug and is
//                             refused: the detail is about the subject.
//
// This module reads no flag and no `process.argv`. The caller names the directory and the job; a
// `logs` verb and a GUI log pane are callers of this, not second writers.

import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Where a job's log lives, at the directory `docs/formats.md` gives it. */
export const LOG_DIRECTORY = 'logs';

/** The extension a log is written with. */
export const LOG_EXTENSION = '.log';

/**
 * A job name as a file name: a bare word, for the reason `JOB_ID` in `src/jobs.js` gives.
 *
 * One fact with a copy in `src/jobs.js` and `src/jobs/cancel.js`; `test/reliability.test.js` fails
 * when they drift, the way `test/generate.test.js` fails when the two backend type lists do. The
 * pattern carries no `g` or `y` flag, so one shared copy keeps no position between calls.
 */
export const LOG_ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/**
 * The events a line may name, in the order a run reaches them.
 *
 * Closed for the reason `VISUAL_TYPES` is: a reader greps for these words, so an event the tool
 * invented at one call site is a word no reader knows to look for.
 */
export const LOG_EVENTS = Object.freeze([
  'opened',
  'stepped',
  'done',
  'retried',
  'failed',
  'cancelled',
  'closed',
]);

/** A log that is there and will not read, or cannot be written, naming the file and the line at fault. */
export class LogError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'LogError';
    if (cause && typeof cause.line === 'number') this.line = cause.line;
  }
}

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** Refuse a job name that is not a file name. */
function assertJobName(job) {
  if (typeof job !== 'string' || !LOG_ID.test(job)) {
    throw new TypeError(`job names the log's file - a bare word such as "generate", not ${show(job)}`);
  }
}

/** Refuse an event that is not one of `LOG_EVENTS`. */
function assertEvent(event) {
  if (typeof event !== 'string' || !LOG_EVENTS.includes(event)) {
    throw new TypeError(`${show(event)} is not a log event - the events are ${LOG_EVENTS.join(', ')}`);
  }
}

/** Refuse a field that is not a word: a line is text, and an object in it is a caller's bug. */
function assertField(name, value) {
  if (value === null || value === undefined) return;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new TypeError(`a log line's ${name} is a word, not ${show(value)}`);
  }
}

/** The path a job's log is read from and written to. */
function logPath(dir, job) {
  assertJobName(job);
  return join(dir, LOG_DIRECTORY, `${job}${LOG_EXTENSION}`);
}

/** The log's name as a person reads it: project-relative, spelled with `/`. */
export function logFile(job) {
  assertJobName(job);
  return `${LOG_DIRECTORY}/${job}${LOG_EXTENSION}`;
}

/** The width an event is padded to, so the events line up in a reader's eye. */
const EVENT_WIDTH = LOG_EVENTS.reduce((widest, event) => Math.max(widest, event.length), 0);

/** One entry as a line. The number is padded so a log past line nine still lines up. */
function lineOf(entry) {
  const parts = [String(entry.seq).padStart(2, '0'), entry.event.padEnd(EVENT_WIDTH)];
  if (entry.subject !== null && entry.subject !== undefined) parts.push(String(entry.subject));
  if (entry.detail !== null && entry.detail !== undefined) parts.push(String(entry.detail));
  return parts.join('  ').trimEnd();
}

/** A line's two variable fields, split where the subject ends and the detail begins. */
function splitOnce(rest) {
  const at = rest.search(/\s{2,}/);
  if (at === -1) return [rest, null];
  return [rest.slice(0, at), rest.slice(at).trimStart()];
}

/**
 * One line read back as an entry: the number, the event, the subject and the detail.
 *
 * Refused rather than skipped when it will not parse: a line a reader cannot place is a fact the log
 * lost, and skipping it would hand back a history with a hole a caller could not see.
 */
function entryOf(line, where) {
  const match = /^(\d+)\s{2}(\S+)(?:\s{2,}(.*))?$/.exec(line);
  if (match === null) {
    throw new LogError(
      `${where}: a log line reads "<number>  <event>  <subject>  <detail>", not ${JSON.stringify(line)}`,
    );
  }

  const [, seq, event, rest] = match;
  if (!LOG_EVENTS.includes(event)) {
    throw new LogError(`${where}: ${show(event)} is not a log event - the events are ${LOG_EVENTS.join(', ')}`);
  }

  const said = rest === undefined || rest.trim() === '' ? [] : splitOnce(rest.trimEnd());
  return { seq: Number(seq), event, subject: said[0] ?? null, detail: said[1] ?? null };
}

/** The entries as the text of a log, which is what a caller prints or diffs. */
export function renderLog(entries) {
  if (!Array.isArray(entries)) throw new TypeError(`renderLog takes the entries a log holds, not ${show(entries)}`);
  return entries.length === 0 ? '' : `${entries.map((entry) => lineOf(entry)).join('\n')}\n`;
}

/**
 * The entries a job's log holds, in the order they were written, or `[]` when the job has none.
 *
 * Absent is `[]` rather than a refusal, for the reason `readJob` returns `null`: a job no run has
 * started is a state to report. A log that is there and will not read is a `LogError` naming the
 * file and the line to fix.
 */
export function readLog({ dir, job } = {}) {
  if (typeof dir !== 'string' || dir === '') {
    throw new TypeError('readLog needs dir: the project directory its logs/ is read from');
  }

  const path = logPath(resolve(dir), job);
  const relative = logFile(job);

  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw new LogError(`${relative}: ${error.message}`, error);
  }

  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line, index) => entryOf(line, `${relative}: line ${index + 1}`));
}

/**
 * A job's log, open for appending, with the entries it already holds read back in.
 *
 * Returns `{ dir, job, path, relative, append, entries, text }`. `append(event, { subject, detail })`
 * writes one line and hands back the entry it wrote; `entries()` and `text()` read the log as this
 * run leaves it, which is what a caller prints when the run ends.
 *
 * The file is opened in append mode rather than rewritten, so a resumed run adds to the history
 * instead of replacing it, and the number seeds itself from the lines already there.
 */
export function openLog({ dir, job } = {}) {
  if (typeof dir !== 'string' || dir === '') {
    throw new TypeError('openLog needs dir: the project directory its logs/ is written into');
  }

  const root = resolve(dir);
  const path = logPath(root, job);
  const relative = logFile(job);
  const entries = readLog({ dir: root, job });

  return {
    dir: root,
    job,
    path,
    relative,

    append(event, { subject = null, detail = null } = {}) {
      assertEvent(event);
      assertField('subject', subject);
      assertField('detail', detail);
      if (detail !== null && subject === null) {
        throw new TypeError(`${relative}: a detail is about a subject - ${show(event)} names no subject`);
      }

      const entry = { seq: entries.length + 1, event, subject, detail };
      entries.push(entry);

      try {
        mkdirSync(join(root, LOG_DIRECTORY), { recursive: true });
        appendFileSync(path, `${lineOf(entry)}\n`);
      } catch (error) {
        entries.pop();
        throw new LogError(`${relative}: ${error.message}`, error);
      }

      return entry;
    },

    entries: () => entries.map((entry) => ({ ...entry })),
    text: () => renderLog(entries),
  };
}
