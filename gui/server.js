// The GUI's server: one HTTP surface over the engine, and nothing else.
//
// `gui/index.html`, `gui/app.js` and `gui/snap.js` are a page; this is what the page talks to. Every
// answer it gives is a function `src/` already exports and the command line already calls - `status`
// for the project, `readJob` and `readLog` for the record a run leaves, `runJob` for the run itself,
// `requestCancel` for a stop, and the timeline's own reads and writes from `src/timeline.js` - so the
// interface cannot become a second pipeline with its own rules.
//
// Five decisions hold the module together:
//
//   the routes are a table   three static files and five endpoints, named literally. A handler that
//                            resolved a request path against a directory would be the one place a
//                            `..` could leave `gui/`, so there is no such handler: a path that is
//                            not one of the three files is a 404, whatever it says.
//   a body is JSON or nothing `POST` takes an optional `{ job }` and, on the timeline, `{ scenes }`;
//                            it reads nothing else. A body that will not parse is a 400 rather than a
//                            default, because the caller who mistyped should be told instead of
//                            quietly getting the last name.
//   a refusal is a 400       the engine's own errors (`ProjectError`, `JobError`,
//                            `GenerationError`, `ProfileError`, `LogError`, `BackendError`,
//                            `TimelineError`, `RenderError`) and a caller's `TypeError` carry a
//                            message a person can act on, so that message is the response body.
//                            The one exception is a stale revision, which is a 409 with the cut as it
//                            now stands in the same body: that caller has to look before it writes
//                            again, and a second round trip would only tell it what the answer could.
//                            Anything else is a bug in this file and stays a 500.
//   the loopback is the host The server binds `127.0.0.1`, and it has no token and no `--host`:
//                            exposing a project to a network is a decision with its own gate, and
//                            one this file does not make. `docs/` says nothing about it either, so
//                            the debt is named here rather than settled by accident.
//   no backend is named      `POST /api/job` reads the project and hands `backendFor` the settings
//                            it states, so "the same engine functions the CLI calls" is a fact about
//                            this file rather than a promise in a comment.
//
// `createGuiServer` reads no `process.argv`; the block at the bottom is the only part that does, and
// it is a developer's way in rather than the interface.

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { BackendError } from '../src/backends/index.js';
import { backendFor } from '../src/backends/select.js';
import { GenerationError } from '../src/generate.js';
import { DEFAULT_JOB, JobError, readJob, runJob } from '../src/jobs.js';
import { requestCancel } from '../src/jobs/cancel.js';
import { LogError, readLog } from '../src/logs.js';
import { ProfileError } from '../src/profiles.js';
import { ProjectError, readProject } from '../src/project.js';
import { RenderError } from '../src/render.js';
import { status } from '../src/status.js';

import {
  RevisionError,
  TimelineError,
  previewTimeline,
  timelineOf,
  writeTimeline,
} from '../src/timeline.js';

/**
 * The two files the page is made of, by the path a browser asks for.
 *
 * Resolved from this module's own location rather than from a working directory: the page ships
 * beside the server, so which project it reports cannot change which files it is.
 */

/**
 * The engine errors this file reports verbatim.
 *
 * Each one is a sentence the person who owns the project can act on - a missing storyboard, a job
 * name that is not a file name, a model that is not installed - so turning it into "400" alone would
 * throw away the half a caller needs.
 */
const REFUSALS = [
  ProjectError,
  JobError,
  GenerationError,
  ProfileError,
  LogError,
  BackendError,
  TimelineError,
  RenderError,
];

/**
 * A route that exists, read with a method it does not take.
 *
 * Its own class so the answer is a 405 rather than a 404: a caller that used `POST` on a read-only
 * path has the path right and the verb wrong, and a page that said "no such route" would send them
 * looking in the wrong place.
 */
class MethodError extends Error {}

/** A value as a message shows it: a string quoted, anything else as itself. */
function show(value) {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** Answer with JSON, and say how long it is so a caller need not read to the end to know. */
function sendJson(response, code, body) {
  const text = `${JSON.stringify(body, null, 2)}\n`;
  response.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

/** Answer with one of the page's two files, as the text it is. */
function sendFile(response, { file, type }) {
  const text = readFileSync(file, 'utf8');
  response.writeHead(200, { 'content-type': type, 'content-length': Buffer.byteLength(text) });
  response.end(text);
}

/**
 * The JSON object a request body holds, or `{}` when there is no body.
 *
 * Read as text rather than streamed into a parser because a body here is one small object, and a
 * parse that fails is the caller's mistake - the `TypeError` family this file answers with 400 -
 * rather than a crash that would arrive as a 500.
 */
async function bodyOf(request) {
  let text = '';
  for await (const chunk of request) text += chunk;
  if (text.trim() === '') return {};

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new TypeError(`the request body is not JSON: ${error.message}`);
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('the request body is a JSON object, or nothing at all');
  }

  return parsed;
}

/**
 * The job a request names, or the one the server was opened with.
 *
 * Only the shape is checked here; whether it is a file name is `src/jobs.js`'s ruling, and a name
 * that climbs out of the project is refused there as a `TypeError`.
 */
function jobOf(body, fallback) {
  if (!Object.hasOwn(body, 'job')) return fallback;
  if (typeof body.job !== 'string') {
    throw new TypeError(`a job name is a word such as "generate", not ${show(body.job)}`);
  }
  return body.job;
}

/**
 * One job's record and log, as the page reads them.
 *
 * Both come back as data - the steps a resume reads and the entries a run appended - because how a
 * line looks is the page's decision, not this file's. A project with no run behind it hands back a
 * `null` record and an empty log, which is a state to report rather than a failure.
 */
function jobState({ dir, job }) {
  return { job, defaultJob: DEFAULT_JOB, record: readJob({ dir, job }), log: readLog({ dir, job }) };
}

/**
 * The run `POST /api/job` starts: `runJob` with the backend the project names.
 *
 * `readProject` first, because the backend a project asks for is one of its settings - and the same
 * read `runJob` will make, so a project that will not open is refused before a job is opened.
 */
async function startJob({ dir, job }) {
  const loaded = readProject(dir);
  const backend = backendFor(loaded.project, { dir: loaded.dir });
  return { run: await runJob({ dir: loaded.dir, backend, job }) };
}

/** An error as the answer it becomes: the engine's own words, or this file's 500. */
function failure(error) {
  if (error instanceof MethodError) return { code: 405, body: { error: error.message } };
  if (error instanceof RevisionError) return { code: 409, body: { error: error.message } };
  if (error instanceof TypeError) return { code: 400, body: { error: error.message } };
  if (REFUSALS.some((Kind) => error instanceof Kind)) return { code: 400, body: { error: error.message } };
  return { code: 500, body: { error: `the interface failed: ${error?.message ?? String(error)}` } };
}

/**
 * The rows a page sends, written into the cut - and the revision it read, stated back.
 *
 * A write the cut has moved past is answered here rather than by `failure`, because the answer is
 * the refusal and the file it is about: the page draws the cut that now exists instead of sending the
 * same list a second time at it.
 */
function writeCut({ dir, body }) {
  try {
    return { code: 200, body: { timeline: writeTimeline({ dir, scenes: body.scenes, revision: body.revision }) } };
  } catch (error) {
    if (!(error instanceof RevisionError)) throw error;
    return { code: 409, body: { error: error.message, timeline: timelineOf({ dir }) } };
  }
}

/**
 * One request, answered.
 *
 * The whole surface is the eight paths below. Anything else is a 404 that names them, so a caller
 * who guessed at a route is told the list rather than left to read this file.
 */
async function answer(request, response, opened) {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  const method = request.method ?? 'GET';

  const file = STATIC[path];
  if (file !== undefined) {
    if (method !== 'GET') throw new MethodError(`${path} is read with GET`);
    sendFile(response, file);
    return;
  }

  if (path === '/api/project') {
    if (method !== 'GET') throw new MethodError('/api/project is read with GET');
    sendJson(response, 200, { status: status(opened.dir) });
    return;
  }

  if (path === '/api/job') {
    if (method === 'GET') {
      sendJson(response, 200, jobState(opened));
      return;
    }
    if (method === 'POST') {
      const body = await bodyOf(request);
      sendJson(response, 200, await startJob({ ...opened, job: jobOf(body, opened.job) }));
      return;
    }
    throw new MethodError('/api/job is read with GET and started with POST');
  }

  if (path === '/api/cancel') {
    if (method !== 'POST') throw new MethodError('/api/cancel is a POST');
    const body = await bodyOf(request);
    const job = jobOf(body, opened.job);
    sendJson(response, 200, { cancel: requestCancel({ dir: opened.dir, job }).relative });
    return;
  }

  if (path === '/api/timeline') {
    if (method === 'GET') {
      sendJson(response, 200, { timeline: timelineOf({ dir: opened.dir }) });
      return;
    }
    if (method === 'POST') {
      const body = await bodyOf(request);
      const { code, body: answer } = writeCut({ dir: opened.dir, body });
      sendJson(response, code, answer);
      return;
    }
    throw new MethodError('/api/timeline is read with GET and written with POST');
  }

  if (path === '/api/preview') {
    if (method !== 'POST') throw new MethodError('/api/preview is a POST');
    sendJson(response, 200, { preview: await previewTimeline({ dir: opened.dir }) });
    return;
  }

  sendJson(response, 404, {
    error:
      `no ${method} ${path} here - the paths are ` +
      `${[
        ...Object.keys(STATIC),
        '/api/project',
        '/api/job',
        '/api/cancel',
        '/api/timeline',
        '/api/preview',
      ].join(', ')}`,
  });
}

/**
 * The server for `dir`: the page, and the five endpoints behind it.
 *
 * `dir` is resolved once, so a relative project path and an absolute one report the same project.
 * `job` is the name a request that names none runs under - `generate` unless a caller opens the
 * server for a second attempt. The returned server is not listening: a caller decides the host and
 * the port, which is what lets a test bind a free one on the loopback.
 */
export function createGuiServer({ dir, job = DEFAULT_JOB } = {}) {
  if (typeof dir !== 'string' || dir === '') {
    throw new TypeError('createGuiServer needs dir: the project directory the interface opens');
  }

  const opened = { dir: resolve(dir), job };

  return createServer((request, response) => {
    answer(request, response, opened).catch((error) => {
      const { code, body } = failure(error);
      if (response.headersSent) {
        response.end();
        return;
      }
      sendJson(response, code, body);
    });
  });
}

/**
 * The developer's way in: `node gui/server.js <project-dir> [--port <n>]`.
 *
 * The project is read once here, so a directory that is not one is a sentence on stderr rather than
 * a page whose first request fails. Port 0 asks the operating system for a free one, and the URL
 * printed is the one that answers - no port is invented here for a caller to collide with.
 */
function serveFromArgv(argv) {
  const [target, ...rest] = argv;

  if (target === undefined || target.startsWith('--')) {
    process.stderr.write('usage: node gui/server.js <project-dir> [--port <n>]\n');
    return 2;
  }

  const at = rest.indexOf('--port');
  const port = at === -1 ? 0 : Number(rest[at + 1]);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write(`gui: --port takes a number from 0 to 65535, not ${rest[at + 1]}\n`);
    return 2;
  }

  try {
    status(target);
  } catch (error) {
    process.stderr.write(`clipspindle: ${error.message}\n`);
    return 1;
  }

  const server = createGuiServer({ dir: target });
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(`gui: ${resolve(target)}\n`);
    process.stdout.write(`     http://127.0.0.1:${server.address().port}/\n`);
    process.stdout.write('     ctrl-c to stop\n');
  });

  return 0;
}

const invoked =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invoked) process.exitCode = serveFromArgv(process.argv.slice(2));

const STATIC = Object.freeze({
  '/': { file: new URL('./index.html', import.meta.url), type: 'text/html; charset=utf-8' },
  '/index.html': { file: new URL('./index.html', import.meta.url), type: 'text/html; charset=utf-8' },
  '/app.js': { file: new URL('./app.js', import.meta.url), type: 'text/javascript; charset=utf-8' },
  '/snap.js': { file: new URL('./snap.js', import.meta.url), type: 'text/javascript; charset=utf-8' },
});
