// The timeline (`gui/timeline.js`): the cut as rows a person moves, and the edit written back as the
// `edit/rough-cut.yaml` that `preview`, `export` and the interface all read.
//
// The fixture is a project `init` wrote, `plan` planned, filled the way a generate run fills it and
// `assemble` cut, so the timeline moves the film the engine really left behind. The preview runs a
// script the test writes with `process.execPath`, the way `test/render.test.js` renders without
// ffmpeg: the film a preview drew is read off the run rather than asserted about a plan.
//
// The states a test has to stage are the ones a person reaches: a project nothing assembled yet, a
// scene the cut does not hold because nothing filled it, a scene named twice, a start before the
// film begins, and a join no renderer can draw.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { TimelineError, previewTimeline, timelineOf, writeTimeline } from '../gui/timeline.js';
import { assembleProject } from '../src/assemble.js';
import { initProject } from '../src/init.js';
import { planProject } from '../src/planner.js';
import { ROUGH_CUT_FILE, readProject } from '../src/project.js';
import { planRender } from '../src/render.js';
import { updateScene } from '../src/storyboard.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-timeline-'));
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

/** The scene ids a planned `product-ad` project holds, in storyboard order. */
const IDS = ['scene-01', 'scene-02', 'scene-03'];

/** A project `init` wrote and `plan` planned: two `generated_video` scenes and the closing card. */
function planned(t) {
  const dir = initProject({ name: 'spring-launch', cwd: workspace(t), template: 'product-ad' }).dir;
  writeFileSync(join(dir, 'brief.md'), BRIEF);
  // The template seeded a storyboard; the plan this test wants is the one that replaces it.
  planProject({ dir, overwrite: true });
  return dir;
}

/** Set the three scene lengths, so a timing assertion reads as the numbers the test chose. */
function lengths(dir, values) {
  values.forEach((seconds, index) => updateScene(dir, IDS[index], { duration_seconds: seconds }));
}

/**
 * A scene a generate run filled: the asset on disk under `assets/generated/`, and the storyboard
 * saying `ready` with that path - what `src/generate.js` leaves behind after a mock run.
 */
function filled(dir, id) {
  const relative = `assets/generated/${id}.mp4`;
  mkdirSync(join(dir, 'assets/generated'), { recursive: true });
  writeFileSync(join(dir, relative), `not really a video: ${id}`);
  updateScene(dir, id, { 'visual.status': 'ready', 'visual.source': relative });
  return relative;
}

/**
 * A project with a cut: both generated scenes placed from their files, the closing card placed from
 * its words, and three lengths the test chose, so the film runs sixteen seconds - five, seven, four.
 */
function assembled(t) {
  const dir = planned(t);
  filled(dir, 'scene-01');
  filled(dir, 'scene-02');
  lengths(dir, [5, 7, 4]);
  updateScene(dir, 'scene-03', { on_screen_text: 'Try it today' });
  assembleProject({ dir });
  return dir;
}

/** The cut's file as text, so a refusal can be shown to leave it alone. */
const cutText = (dir) => readFileSync(join(dir, ROUGH_CUT_FILE), 'utf8');

/** The cut's file, with blocks appended the way a person edits their own edit data. */
function append(dir, yaml) {
  const path = join(dir, ROUGH_CUT_FILE);
  const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n').replace(/\n*$/, '\n');
  writeFileSync(path, `${text}${yaml}`);
}

/**
 * The renderer a machine has: a script the test writes and `node` runs, so a preview is a real child
 * process without a video tool being installed anywhere the suite runs.
 */
function program(dir, body) {
  const path = join(dir, 'renderer.mjs');
  writeFileSync(path, body);
  return { command: process.execPath, args: [path] };
}

/** A program that draws the film, and keeps the argv it was handed as the film's bytes. */
const WRITES = `import { writeFileSync } from 'node:fs';
writeFileSync(process.argv.at(-1), JSON.stringify(process.argv.slice(2)));
`;

test('the timeline is the cut in film order, with the lengths the storyboard states', (t) => {
  const timeline = timelineOf({ dir: assembled(t) });

  assert.equal(timeline.relative, ROUGH_CUT_FILE);
  assert.deepEqual(
    timeline.scenes.map((scene) => scene.id),
    IDS,
    'the order the cut writes is the order the film plays',
  );
  assert.deepEqual(timeline.scenes.map((scene) => scene.start_seconds), [0, 5, 12]);
  assert.deepEqual(timeline.scenes.map((scene) => scene.duration_seconds), [5, 7, 4]);
  assert.deepEqual(
    timeline.scenes.map((scene) => scene.transition_in),
    ['fade', 'cut', 'cut'],
  );
  assert.equal(timeline.scenes[0].path, 'assets/generated/scene-01.mp4', 'the row a person knows');
  assert.equal(timeline.scenes[2].type, 'title_card');
  assert.equal(timeline.duration_seconds, 16);
  assert.deepEqual(timeline.skipped, []);
  assert.deepEqual(timeline.unplaced, []);
});

test('a project nothing assembled is a timeline of no scene, and says what is not in it', (t) => {
  const timeline = timelineOf({ dir: planned(t) });

  assert.deepEqual(timeline.scenes, [], 'a state the page draws rather than a failure');
  assert.equal(timeline.duration_seconds, 0);
  assert.deepEqual(timeline.unplaced, IDS, 'every storyboard scene the cut does not hold');
});

test('a reorder is written where preview and export read it', (t) => {
  const dir = assembled(t);

  const written = writeTimeline({
    dir,
    scenes: [
      { id: 'scene-03', start_seconds: 0 },
      { id: 'scene-01', start_seconds: 4 },
      { id: 'scene-02', start_seconds: 9 },
    ],
  });

  assert.deepEqual(written.path, join(dir, ROUGH_CUT_FILE));
  assert.deepEqual(written.scenes.map((scene) => scene.id), IDS.slice(2).concat(IDS.slice(0, 2)));
  assert.deepEqual(
    readProject(dir).roughCut.scenes,
    [
      { id: 'scene-03', start_seconds: 0, transition_in: 'fade' },
      { id: 'scene-01', start_seconds: 4, transition_in: 'cut' },
      { id: 'scene-02', start_seconds: 9, transition_in: 'cut' },
    ],
    'the cut the CLI reads, in the order the timeline wrote it',
  );

  const film = planRender({ dir });
  assert.deepEqual(
    film.scenes.map((scene) => [scene.id, scene.start_seconds]),
    [
      ['scene-03', 0],
      ['scene-01', 4],
      ['scene-02', 9],
    ],
    'the film `preview` draws is the timeline, not the storyboard order',
  );
});

test('a retime is where the film starts a scene, and the length stays the storyboard', (t) => {
  const dir = assembled(t);
  const before = timelineOf({ dir });

  const written = writeTimeline({
    dir,
    scenes: [
      { id: 'scene-01', start_seconds: 1.25 },
      { id: 'scene-02', start_seconds: 6.25 },
      { id: 'scene-03', start_seconds: 13.25 },
    ],
  });

  assert.deepEqual(written.scenes.map((scene) => scene.start_seconds), [1.25, 6.25, 13.25]);
  assert.deepEqual(
    written.scenes.map((scene) => scene.duration_seconds),
    before.scenes.map((scene) => scene.duration_seconds),
    'a row keeps the length the storyboard states - a longer scene is a storyboard edit',
  );
  assert.equal(written.duration_seconds, 17.25, 'milliseconds, from the last scene - not a float tail');
});

test('the blocks the timeline does not own are printed back', (t) => {
  const dir = assembled(t);
  append(
    dir,
    'audio:\n  narration: "assets/audio/narration.wav"\n  music_gain_db: -18\n' +
      'captions:\n  enabled: true\n  language: "en"\n',
  );

  writeTimeline({
    dir,
    scenes: [
      { id: 'scene-02', start_seconds: 0 },
      { id: 'scene-01', start_seconds: 7 },
      { id: 'scene-03', start_seconds: 12 },
    ],
  });

  const { audio, captions } = readProject(dir).roughCut;
  assert.deepEqual(audio, { narration: 'assets/audio/narration.wav', music_gain_db: -18 });
  assert.deepEqual(captions, { enabled: true, language: 'en' });
  assert.match(cutText(dir), /^audio:$/m, 'the mix under the film is the person\'s, not a reorder\'s');
});

test('the same timeline written twice is the same file', (t) => {
  const dir = assembled(t);
  const scenes = [
    { id: 'scene-02', start_seconds: 0 },
    { id: 'scene-03', start_seconds: 7 },
    { id: 'scene-01', start_seconds: 11 },
  ];

  writeTimeline({ dir, scenes });
  const first = cutText(dir);
  writeTimeline({ dir, scenes });

  assert.equal(cutText(dir), first, 'no clock, no counter: the same edit writes the same bytes');
});

test('a start an entry leaves out is the number the file already states', (t) => {
  const written = writeTimeline({
    dir: assembled(t),
    scenes: [{ id: 'scene-01' }, { id: 'scene-02' }, { id: 'scene-03' }],
  });

  assert.deepEqual(
    written.scenes.map((scene) => scene.start_seconds),
    [0, 5, 12],
    'the schedule a cut with nothing moved holds',
  );
});

test('an edit the cut cannot hold is refused, and the file is left alone', (t) => {
  const dir = assembled(t);
  const before = cutText(dir);

  const refusals = [
    {
      scenes: [{ id: 'scene-04' }, { id: 'scene-01' }, { id: 'scene-02' }, { id: 'scene-03' }],
      reason: /scene-04 is not a scene of this project/,
    },
    {
      scenes: [{ id: 'scene-01' }, { id: 'scene-01' }, { id: 'scene-02' }],
      reason: /scene-01 is on the timeline twice/,
    },
    {
      scenes: [{ id: 'scene-01' }],
      reason: /scene-02, scene-03 are in the cut and not on this timeline/,
    },
    {
      scenes: [
        { id: 'scene-01', start_seconds: -1 },
        { id: 'scene-02' },
        { id: 'scene-03' },
      ],
      reason: /scene-01 start_seconds -1 is not a time a film can begin at/,
    },
    {
      scenes: [
        { id: 'scene-01', transition_in: 'wipe' },
        { id: 'scene-02' },
        { id: 'scene-03' },
      ],
      reason: /scene-01 transition_in "wipe" is not one of cut, fade/,
    },
    {
      scenes: [{ start_seconds: 0 }, { id: 'scene-02' }, { id: 'scene-03' }],
      reason: /the scene at position 1 names no id/,
    },
  ];

  for (const { scenes, reason } of refusals) {
    assert.throws(
      () => writeTimeline({ dir, scenes }),
      (error) => error instanceof TimelineError && reason.test(error.message),
      reason.source,
    );
    assert.equal(cutText(dir), before, 'a refused edit writes nothing');
  }
});

test('a scene the cut does not hold is assemble\'s to place, not the timeline\'s', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  lengths(dir, [5, 7, 4]);
  updateScene(dir, 'scene-03', { on_screen_text: 'Try it today' });
  assembleProject({ dir });
  const before = cutText(dir);

  assert.deepEqual(timelineOf({ dir }).unplaced, ['scene-02'], 'the scene no asset was there for');

  assert.throws(
    () => writeTimeline({ dir, scenes: [{ id: 'scene-01' }, { id: 'scene-02' }, { id: 'scene-03' }] }),
    (error) => error instanceof TimelineError && /scene-02 is not in the cut/.test(error.message),
  );
  assert.equal(cutText(dir), before);
});

test('a project with no cut is refused in the words that say what to run', (t) => {
  assert.throws(
    () => writeTimeline({ dir: planned(t), scenes: [{ id: 'scene-01' }] }),
    (error) => error instanceof TimelineError && /edit\/rough-cut\.yaml holds no scene/.test(error.message) &&
      /assemble first/.test(error.message),
  );
});

test('a list that is not a list, and a directory that is not a project, each say so', (t) => {
  const dir = assembled(t);

  assert.throws(() => writeTimeline({ dir }), /needs scenes/);
  assert.throws(() => writeTimeline({ dir, scenes: 'scene-01' }), TypeError);
  assert.throws(() => timelineOf({ dir: workspace(t) }), /no project\.yaml/);
});

test('a preview draws the cut the timeline wrote, and records no delivery', async (t) => {
  const dir = assembled(t);

  writeTimeline({
    dir,
    scenes: [
      { id: 'scene-03', start_seconds: 0 },
      { id: 'scene-01', start_seconds: 4 },
      { id: 'scene-02', start_seconds: 9 },
    ],
  });

  const preview = await previewTimeline({ dir, renderer: program(dir, WRITES) });

  assert.equal(preview.relative, 'edit/preview.mp4');
  assert.ok(existsSync(join(dir, 'edit', 'preview.mp4')), 'the film the program drew');
  assert.deepEqual(
    preview.scenes.map((scene) => [scene.id, scene.start_seconds]),
    [
      ['scene-03', 0],
      ['scene-01', 4],
      ['scene-02', 9],
    ],
    'the preview is the timeline, watched before anything is exported',
  );
  assert.equal(preview.duration_seconds, 16, 'the same film the timeline measured');
  assert.equal(existsSync(join(dir, 'exports')), false, 'a preview is a view, not a delivery');
});
