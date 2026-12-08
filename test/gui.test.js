// The GUI's server (`gui/server.js`): the two files the page is made of, the project and the job it
// reports, and the run it starts.
//
// The fixture is a project `init` wrote and `plan` planned, the way `test/jobs.test.js` builds one,
// with one line changed: `generation.video_backend` says `mock`, because a test has no GPU and the
// point of the fixture is that a submit goes *through* the selector rather than around it. The run a
// submit starts is then compared with `runJob` called directly on an identical project, because
// "the same engine functions the CLI calls" is only worth saying if it can be shown.
//
// Every request goes to the loopback, on a port the operating system picks, and the server is closed
// by the test that opened it - so the suite needs no fixture server and no fixed port.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createGuiServer } from '../gui/server.js';
import { SNAP_PIXELS, draggedFrame, edgeIndex, frameOf, secondsOf, snappedFrame } from '../gui/snap.js';
import { assembleProject } from '../src/assemble.js';
import { createMockBackend } from '../src/backends/mock.js';
import { framesOf, secondsOf as engineSeconds } from '../src/formats.js';
import { initProject } from '../src/init.js';
import { runJob } from '../src/jobs.js';
import { planProject } from '../src/planner.js';
import { readProject } from '../src/project.js';
import { status } from '../src/status.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-gui-'));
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
 * A project `init` wrote and `plan` planned: `scene-01` and `scene-02` are `generated_video` and
 * `scene-03` is the closing `title_card`, which is the scene no run may hold a step for.
 */
function planned(t) {
  const dir = initProject({ name: 'spring-launch', cwd: workspace(t), template: 'product-ad' }).dir;
  writeFileSync(join(dir, 'brief.md'), BRIEF);
  // The template seeded a storyboard; the plan this test wants is the one that replaces it.
  planProject({ dir, overwrite: true });
  return dir;
}

/** The fixture, with the backend its `project.yaml` names replaced by `backend`. */
function naming(t, backend) {
  const dir = planned(t);
  const file = join(dir, 'project.yaml');
  const text = readFileSync(file, 'utf8').replace('video_backend: local', `video_backend: ${backend}`);

  writeFileSync(file, text);
  assert.equal(readProject(dir).project.generation.video_backend, backend, 'the fixture names it');
  return dir;
}

/** The fixture a test can really run: the backend that needs no model. */
const served = (t) => naming(t, 'mock');

/** The server for `dir` on a free loopback port, closed when the test ends. */
async function listening(t, dir) {
  const server = createGuiServer({ dir });

  await new Promise((settle, refuse) => {
    server.once('error', refuse);
    server.listen(0, '127.0.0.1', settle);
  });

  t.after(() => {
    server.closeAllConnections();
    return new Promise((settle) => server.close(settle));
  });

  return `http://127.0.0.1:${server.address().port}`;
}

/** A request, and the status and JSON it answered with. */
async function ask(base, path, body = undefined) {
  const options =
    body === undefined
      ? undefined
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };

  const response = await fetch(`${base}${path}`, options);
  return { code: response.status, body: await response.json() };
}

/** One file of the page as text, for the assertions that read it rather than run it. */
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the page is three files, served from the package rather than from the project', async (t) => {
  const base = await listening(t, served(t));

  const shell = await fetch(`${base}/`);
  assert.equal(shell.status, 200);
  assert.match(shell.headers.get('content-type'), /text\/html/);

  const html = await shell.text();
  assert.match(html, /<title>ClipSpindle<\/title>/);
  assert.match(html, /<script type="module" src="\/app\.js"><\/script>/, 'the page loads one module');
  assert.match(html, /id="timeline-zoom"/, 'and the scale a drag is read at is a control on it');

  const script = await fetch(`${base}/app.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /text\/javascript/);

  const page = await script.text();
  assert.match(page, /async function api\(/, 'the only fetch path is in that module');
  assert.match(page, /revision: timeline\?\.revision/, 'and a save states the revision it read');
  assert.match(
    page,
    /error\.body\?\.timeline/,
    'a refusal that carries the cut is drawn from that answer rather than fetched again',
  );
  assert.match(page, /from '\.\/snap\.js'/, 'the magnet is a module of its own, so it can be read alone');
  assert.match(page, /start_frame: scene\.start_frame/, 'and a save sends a frame, not a decimal time');

  const snap = await fetch(`${base}/snap.js`);
  assert.equal(snap.status, 200, 'the module the page imports is served beside it');
  assert.match(snap.headers.get('content-type'), /text\/javascript/);
  assert.match(await snap.text(), /export function snappedFrame\(/, 'and it is the magnet it names');
});

test("the page's grid is the engine's grid, and the threshold is one distance in pixels", () => {
  for (const fps of [24, 25, 30, 29.97, 60]) {
    for (const seconds of [0, 0.1, 1.25, 2.567, 5, 12.5]) {
      assert.equal(frameOf(seconds, fps), framesOf(seconds, fps), `${seconds}s at ${fps} is the same frame`);
    }
    for (const frame of [0, 1, 7, 120, 384]) {
      assert.equal(secondsOf(frame, fps), engineSeconds(frame, fps), `frame ${frame} at ${fps} is the same time`);
    }
  }

  assert.equal(SNAP_PIXELS, 12, 'the one threshold, stated once, as a distance a hand understands');
  assert.equal(read('gui/snap.js').match(/SNAP_PIXELS =/g).length, 1, 'and stated nowhere else in that module');
  assert.doesNotMatch(read('gui/app.js'), /SNAP_PIXELS =/, 'nor in the page that uses it');
});

test('a gesture close to an edge lands on it, and the same gesture lands there at every zoom', () => {
  const fps = 24;
  // Four scenes of four seconds: a cut of shots of equal length, which is the case a magnet is for.
  const rows = [0, 96, 192, 288].map((start_frame) => ({ start_frame, frames: 96 }));
  const edges = edgeIndex(rows);

  assert.deepEqual(edges, [0, 96, 192, 288, 384], 'the zero, every scene edge, and the end of the cut');

  const edge = 192;

  for (const pixelsPerSecond of [30, 60, 120]) {
    // The same hand at three zooms: it lets go ten pixels short of the edge, and the strip is drawn
    // at a different scale each time - so the frame it stopped on differs and the answer does not.
    const dropped = draggedFrame(edge, -10, { pixelsPerSecond, fps });
    assert.notEqual(dropped, edge, `${pixelsPerSecond}px/s stops on a frame of its own`);
    assert.equal(
      snappedFrame(dropped, edges, { pixelsPerSecond, fps }),
      edge,
      `ten pixels short of a beat is that beat at ${pixelsPerSecond}px/s`,
    );
  }

  const clear = draggedFrame(edge, 40, { pixelsPerSecond: 120, fps });
  assert.equal(snappedFrame(clear, edges, { pixelsPerSecond: 120, fps }), clear, 'a clear miss keeps its frame');

  assert.equal(snappedFrame(3, edges, { pixelsPerSecond: 120, fps }), 0, 'the zero is an edge a drop lands on');
  assert.equal(snappedFrame(382, edges, { pixelsPerSecond: 120, fps }), 384, 'and so is the end of the cut');

  // A drag always lands on a whole frame, whether the magnet moved it or not.
  for (const pixels of [-37, -2, 1, 4, 91]) {
    assert.ok(Number.isInteger(draggedFrame(96, pixels, { pixelsPerSecond: 60, fps })), `${pixels}px is a frame`);
  }
});

test('the index is built once per gesture, and a drop cannot be dragged to its own start', () => {
  const page = read('gui/app.js');
  const began = page.slice(page.indexOf('function beginDrag'), page.indexOf('function move('));

  assert.equal(page.match(/edgeIndex\(/g).length, 1, 'one place in the page builds an index');
  assert.match(began, /const edges = edgeIndex\(/, 'and it is built when the gesture begins');
  assert.match(
    began,
    /draft\.filter\(\(_, at\) => at !== index\)/,
    'the row being dragged is left out, or its own start would be a magnet it could never leave',
  );

  const rows = [{ start_frame: 0, frames: 96 }, { start_frame: 96, frames: 96 }];
  assert.deepEqual(edgeIndex(rows), [0, 96, 192], 'and the index holds the edges of the strip as it stood');
  assert.deepEqual(edgeIndex([]), [0], 'a strip of nothing still has a zero to land on');
});

test('the project the interface reports is the object status makes', async (t) => {
  const dir = served(t);
  const base = await listening(t, dir);

  const answer = await ask(base, '/api/project');
  assert.equal(answer.code, 200);
  assert.deepEqual(answer.body, { status: status(dir) }, 'one function, not a shape that looks like it');
  assert.equal(answer.body.status.scenes.length, 3);
  assert.deepEqual(
    answer.body.status.scenes.map((scene) => scene.asset),
    [null, null, null],
    'nothing has been generated yet, so no scene names an asset',
  );
});

test('a submit runs the job through the engine, and leaves the record runJob leaves', async (t) => {
  const overHttp = served(t);
  const direct = served(t);
  const base = await listening(t, overHttp);

  const answer = await ask(base, '/api/job', { job: 'generate' });
  assert.equal(answer.code, 200);

  const { run } = answer.body;
  const compared = await runJob({
    dir: direct,
    backend: createMockBackend({ dir: direct }),
    job: 'generate',
  });

  assert.equal(run.state, 'complete');
  assert.equal(run.state, compared.state, 'the GUI and the CLI close the same record');
  assert.equal(run.relative, compared.relative);
  assert.equal(run.profile, compared.profile);
  assert.equal(run.slot, compared.slot);
  assert.deepEqual(
    run.steps.map((step) => [step.id, step.state]),
    compared.steps.map((step) => [step.id, step.state]),
  );
  assert.deepEqual(
    run.report.scenes.map((scene) => [scene.id, scene.status, scene.path]),
    compared.report.scenes.map((scene) => [scene.id, scene.status, scene.path]),
  );
  assert.deepEqual(
    run.steps.map((step) => step.id),
    ['scene-01', 'scene-02'],
    'the title card is placed at assembly, so the run holds no step for it',
  );

  // The storyboard is what a person reads afterwards: two filled scenes and the untouched card.
  const scenes = readProject(overHttp).storyboard.scenes;
  assert.deepEqual(
    scenes.map((scene) => [scene.id, scene.visual.status, scene.visual.source ?? null]),
    [
      ['scene-01', 'ready', 'assets/generated/scene-01.mp4'],
      ['scene-02', 'ready', 'assets/generated/scene-02.mp4'],
      ['scene-03', 'planned', null],
    ],
  );
});

test('the job panel reads the record and the log the run appended', async (t) => {
  const base = await listening(t, served(t));

  assert.deepEqual((await ask(base, '/api/job')).body.record, null, 'a project nobody has run');
  assert.deepEqual((await ask(base, '/api/job')).body.log, []);

  await ask(base, '/api/job', {});

  const answer = await ask(base, '/api/job');
  assert.equal(answer.code, 200);
  assert.equal(answer.body.job, 'generate');
  assert.equal(answer.body.defaultJob, 'generate', 'the page names no default of its own');
  assert.equal(answer.body.record.state, 'complete');
  assert.deepEqual(answer.body.record.steps.map((step) => step.state), ['done', 'done']);

  const events = answer.body.log.map((entry) => entry.event);
  assert.equal(events[0], 'opened', 'the log opens where the run did');
  assert.equal(events.at(-1), 'closed');
  assert.ok(events.includes('stepped') && events.includes('done'), 'and says what each step did');
});

test('a stop is the marker file the engine writes, so the button is the CLI cancel', async (t) => {
  const dir = served(t);
  const base = await listening(t, dir);

  const answer = await ask(base, '/api/cancel', {});
  assert.equal(answer.code, 200);
  assert.equal(answer.body.cancel, 'jobs/generate.cancel');
  assert.ok(existsSync(join(dir, 'jobs', 'generate.cancel')), 'the file the run asks about');
});

test('the timeline is the cut, read and written through the engine', async (t) => {
  const dir = served(t);
  const base = await listening(t, dir);

  const empty = await ask(base, '/api/timeline');
  assert.equal(empty.code, 200, 'a project nothing assembled is a state, not a refusal');
  assert.deepEqual(empty.body.timeline.scenes, []);

  await ask(base, '/api/job', {}); // the run that fills the two generated scenes
  assembleProject({ dir });

  const read = await ask(base, '/api/timeline');
  assert.deepEqual(
    read.body.timeline.scenes.map((scene) => scene.id),
    ['scene-01', 'scene-02', 'scene-03'],
    'the cut `assemble` wrote, in the order it plays',
  );
  assert.equal(read.body.timeline.revision, null, 'and it states no revision: a cut no reader has held');

  const written = await ask(base, '/api/timeline', {
    scenes: [
      { id: 'scene-03', start_seconds: 0 },
      { id: 'scene-01', start_seconds: 4 },
      { id: 'scene-02', start_seconds: 9 },
    ],
    revision: read.body.timeline.revision,
  });

  assert.equal(written.code, 200);
  assert.deepEqual(
    readProject(dir).roughCut.scenes.map((scene) => scene.id),
    ['scene-03', 'scene-01', 'scene-02'],
    'the file the CLI reads holds the order the page saved',
  );
  assert.deepEqual(
    written.body.timeline.scenes.map((scene) => scene.start_seconds),
    [0, 4, 9],
    'and the answer is what the file says, not what the page sent',
  );
  assert.equal(written.body.timeline.revision, 1, 'the write states which writing it left');

  const refused = await ask(base, '/api/timeline', { scenes: [{ id: 'scene-09' }] });
  assert.equal(refused.code, 400);
  assert.match(refused.body.error, /scene-09 is not a scene of this project/);

  const rows = [
    { id: 'scene-01', start_seconds: 0 },
    { id: 'scene-03', start_seconds: 4 },
    { id: 'scene-02', start_seconds: 9 },
  ];

  const again = await ask(base, '/api/timeline', {
    scenes: rows,
    revision: written.body.timeline.revision,
  });
  assert.equal(again.code, 200, 'the revision the page read is the one it may name');
  assert.equal(again.body.timeline.revision, 2);

  const stale = await ask(base, '/api/timeline', { scenes: rows, revision: 1 });
  assert.equal(stale.code, 409, 'a file that moved is a 409, not a 400: this caller has to look first');
  assert.match(stale.body.error, /revision 1 is not the revision the file holds \(2\)/);
  assert.match(stale.body.error, /the cut holds 3 scenes now/);
  assert.deepEqual(
    stale.body.timeline.scenes.map((scene) => scene.id),
    ['scene-01', 'scene-03', 'scene-02'],
    'the refusal carries the cut as it now stands, so the page has nothing left to ask for',
  );
  assert.equal(readProject(dir).roughCut.revision, 2, 'and the refused write wrote nothing');

  // What the page sends once a drag has been snapped onto the grid: frames, and the engine places
  // them exactly where they say - the same list `timeline --scenes` in a terminal could have written.
  const framed = await ask(base, '/api/timeline', {
    scenes: [
      { id: 'scene-02', start_frame: 0 },
      { id: 'scene-03', start_frame: 168 },
      { id: 'scene-01', start_frame: 264 },
    ],
    revision: 2,
  });

  assert.equal(framed.code, 200, 'a frame-aligned list is written as it stands');
  assert.deepEqual(
    framed.body.timeline.scenes.map((scene) => [scene.id, scene.start_frame]),
    [
      ['scene-02', 0],
      ['scene-03', 168],
      ['scene-01', 264],
    ],
    'and the answer is the frames the file now holds',
  );

  const wrong = await ask(base, '/api/preview');
  assert.equal(wrong.code, 405);
  assert.match(wrong.body.error, /is a POST/);
});

test('a path that is not a route is a 404, and so is a file that is on disk', async (t) => {
  const base = await listening(t, served(t));

  for (const path of ['/nope', '/server.js', '/package.json', '/../package.json']) {
    const answer = await ask(base, path);
    assert.equal(answer.code, 404, `${path} is not served`);
    assert.match(answer.body.error, /no GET /);
  }
});

test('a route read with the wrong method is a 405, not a 404', async (t) => {
  const base = await listening(t, served(t));

  const posted = await ask(base, '/api/project', {});
  assert.equal(posted.code, 405);
  assert.match(posted.body.error, /read with GET/);

  const read = await ask(base, '/api/cancel');
  assert.equal(read.code, 405);
  assert.match(read.body.error, /is a POST/);
});

test('a body that is not JSON is a 400 that says so', async (t) => {
  const base = await listening(t, served(t));

  const response = await fetch(`${base}/api/job`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: 'not json',
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /not JSON/);
});

test('a job name that is not a file name is refused in the engine words', async (t) => {
  const base = await listening(t, served(t));

  const answer = await ask(base, '/api/job', { job: '../escape' });
  assert.equal(answer.code, 400);
  assert.match(answer.body.error, /job names the record's file/);
});

test('a directory that is not a project is a 400 carrying the engine reason', async (t) => {
  const base = await listening(t, workspace(t));

  const answer = await ask(base, '/api/project');
  assert.equal(answer.code, 400);
  assert.match(answer.body.error, /no project\.yaml/);
});

test('a project that names local and states no pair is refused with the field it lacks', async (t) => {
  const base = await listening(t, naming(t, 'local'));

  const answer = await ask(base, '/api/job', {});
  assert.equal(answer.code, 400);
  assert.match(answer.body.error, /a local run needs generation\.local\.model\.file/);
});

