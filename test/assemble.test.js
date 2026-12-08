// The rough cut (`src/assemble.js`): which scenes end up in `edit/rough-cut.yaml`, where each one
// starts, and what is said about the scenes that do not. The fixtures are projects `init` wrote and
// `plan` planned, filled the way a generate run fills them - a file under `assets/generated/` and the
// storyboard saying `ready` - so the scenes a cut places are the ones the engine really leaves behind.
//
// The states a test has to stage are the ones a person reaches on a machine nobody runs a test on: an
// asset deleted between the run that made it and the cut, a scene nothing has filled yet, a path that
// points out of the project, and a file whose decisions a person made by hand.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  AssembleError,
  CUT_TRANSITION,
  DRAWN_TYPES,
  OPENING_TRANSITION,
  TRANSITIONS,
  assembleProject,
} from '../src/assemble.js';
import { initProject } from '../src/init.js';
import { planProject } from '../src/planner.js';
import {
  ProjectError,
  ROUGH_CUT_FILE,
  STORYBOARD_FILE,
  readProject,
  validateProject,
} from '../src/project.js';
import { updateScene } from '../src/storyboard.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-assemble-'));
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

/**
 * A project `init` wrote and `plan` planned: `scene-01` and `scene-02` are `generated_video` and
 * `scene-03` is the closing `title_card`, the scene a cut can place with no media at all.
 */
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

/** The ids the cut placed, in the order it placed them. */
const ids = (report) => report.scenes.map((scene) => scene.id);

/** The start times the cut placed, in the order it placed them. */
const starts = (report) => report.scenes.map((scene) => scene.start_seconds);

/** The frame each scene was placed on, in the order the film plays them. */
const placedAt = (report) => report.scenes.map((scene) => scene.start_frame);

/** The frames each scene lasts, in the order the film plays them. */
const lasts = (report) => report.scenes.map((scene) => scene.frames);

/** The transitions the cut placed, in the order it placed them. */
const transitions = (report) => report.scenes.map((scene) => scene.transition_in);

/** The reason a scene was left out, by id, or `null` when the cut placed it. */
function reasonFor(report, id) {
  return report.skipped.find((entry) => entry.id === id)?.reason ?? null;
}

/** `edit/rough-cut.yaml` as text, with the one line ending this project's own files are written with. */
const cutText = (dir) => readFileSync(join(dir, ROUGH_CUT_FILE), 'utf8').replace(/\r\n/g, '\n');


test('the cut is edit/rough-cut.yaml, and the two lists it reads are closed', () => {
  assert.equal(ROUGH_CUT_FILE, 'edit/rough-cut.yaml', 'the path docs/formats.md gives the edit data');
  assert.deepEqual(DRAWN_TYPES, ['title_card', 'placeholder'], 'the scenes a cut places with no file');
  assert.deepEqual(TRANSITIONS, ['cut', 'fade'], 'the transitions a cut knows how to draw');
  assert.equal(OPENING_TRANSITION, 'fade', 'a cut opens out of nothing');
  assert.equal(CUT_TRANSITION, 'cut', 'and continues without a join a viewer has to wait through');

  for (const list of [DRAWN_TYPES, TRANSITIONS]) {
    assert.ok(Object.isFrozen(list), 'a caller cannot append a name to the list');
    assert.equal(new Set(list).size, list.length, 'no name is listed twice');
  }
  for (const name of [OPENING_TRANSITION, CUT_TRANSITION]) {
    assert.ok(TRANSITIONS.includes(name), `${name} is one of the transitions the cut names`);
  }
});

test('the cut is the scenes with an asset, in storyboard order, each starting where the last ended', (t) => {
  const dir = planned(t);
  const first = filled(dir, 'scene-01');
  const second = filled(dir, 'scene-02');
  lengths(dir, [5, 7, 4]);

  const report = assembleProject({ dir });

  assert.equal(report.dir, dir);
  assert.equal(report.path, join(dir, ROUGH_CUT_FILE), 'the cut is written where the project keeps it');
  assert.equal(report.relative, ROUGH_CUT_FILE);
  assert.deepEqual(ids(report), IDS, 'the storyboard order, and every scene that can be placed');
  assert.deepEqual(starts(report), [0, 5, 12], 'each scene starts where the one before it ended');
  assert.deepEqual(placedAt(report), [0, 120, 288], 'on the frame grid, at the rate the project states');
  assert.deepEqual(lasts(report), [120, 168, 96], 'and each one lasts the frames its length is');
  assert.deepEqual(report.scenes.map((scene) => scene.duration_seconds), [5, 7, 4]);
  assert.deepEqual(transitions(report), ['fade', 'cut', 'cut'], 'the first opens, the rest join');
  assert.deepEqual(report.scenes.map((scene) => scene.path), [first, second, null], 'a drawn scene has no file');
  assert.deepEqual(report.skipped, [], 'nothing was left out');
  assert.equal(report.duration_seconds, 16, 'the cut runs as long as its scenes');
});

test('the file says what the report says, and reads back as a project file', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  filled(dir, 'scene-02');
  lengths(dir, [5, 7, 4]);

  const report = assembleProject({ dir });
  const schedule = report.scenes.map(({ id, start_frame, frames, transition_in }) => ({
    id,
    start_frame,
    frames,
    transition_in,
  }));

  assert.deepEqual(
    readProject(dir).roughCut,
    { schema_version: 2, fps: 24, storyboard: STORYBOARD_FILE, scenes: schedule },
    'the file holds the schedule and the grid it is counted on, and nothing a scene already says',
  );

  const text = cutText(dir);
  assert.match(text, /^schema_version: 2\n/, 'the file opens with the schema version');
  assert.match(text, /^fps: 24\n/m, 'and says the rate its frames are counted at');
  assert.match(text, /^storyboard: "?storyboard\.yaml"?\n/m, 'and names the storyboard it was built from');
  assert.match(
    text,
    /^ {2}- id: scene-01\n {4}start_frame: 0\n {4}frames: 120\n {4}transition_in: fade\n/m,
    'one block a scene: the frame it starts on, how many it lasts, and how it joins',
  );
});

test('a scene whose asset file is gone is reported instead of silently dropped', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  const second = filled(dir, 'scene-02');
  lengths(dir, [5, 7, 4]);

  rmSync(join(dir, second));
  assert.deepEqual(
    validateProject(readProject(dir)).map((finding) => finding.scene),
    ['scene-02'],
    'validate already says the file is not there',
  );

  const report = assembleProject({ dir });

  assert.deepEqual(ids(report), ['scene-01', 'scene-03'], 'the scene with no asset is not placed');
  assert.deepEqual(starts(report), [0, 5], 'and the cut closes the gap rather than leaving a hole');
  assert.match(
    reasonFor(report, 'scene-02') ?? '',
    /scene-02 names "assets\/generated\/scene-02\.mp4", which is not a file/,
  );
});

test('a scene nothing has filled yet is reported with the state it is in', (t) => {
  const dir = planned(t);
  lengths(dir, [5, 7, 4]);

  const report = assembleProject({ dir });

  assert.deepEqual(ids(report), ['scene-03'], 'the closing title card is drawn, so it is placed');
  assert.deepEqual(starts(report), [0]);
  assert.equal(report.duration_seconds, 4);
  assert.match(reasonFor(report, 'scene-01') ?? '', /scene-01 is "planned" and names no media/);
  assert.match(reasonFor(report, 'scene-02') ?? '', /scene-02 is "planned" and names no media/);
  assert.deepEqual(report.scenes[0].path, null);
  assert.equal(report.scenes[0].state, 'planned', 'the report says the scene is still a promise');
});

test('a placeholder is placed with no media either', (t) => {
  const dir = planned(t);
  updateScene(dir, 'scene-02', { 'visual.type': 'placeholder' });
  lengths(dir, [5, 7, 4]);

  const report = assembleProject({ dir });

  assert.deepEqual(ids(report), ['scene-02', 'scene-03'], 'both drawn scenes are placed');
  assert.deepEqual(starts(report), [0, 7], 'and the cut runs from the first one it could place');
  assert.deepEqual(report.scenes.map((scene) => scene.path), [null, null]);
});

test('a path that leaves the project is reported, not placed', (t) => {
  const dir = planned(t);
  lengths(dir, [5, 7, 4]);
  updateScene(dir, 'scene-01', { 'visual.status': 'ready', 'visual.source': '../elsewhere.mp4' });

  const report = assembleProject({ dir });

  assert.deepEqual(ids(report), ['scene-03']);
  assert.match(reasonFor(report, 'scene-01') ?? '', /which leaves the project/);
});

test('a scene with no length cannot be placed, and the report says why', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  filled(dir, 'scene-02');
  lengths(dir, [5, 7, 4]);
  updateScene(dir, 'scene-02', { duration_seconds: 0 });

  const report = assembleProject({ dir });

  assert.deepEqual(ids(report), ['scene-01', 'scene-03'], 'a scene of no length is not a scene in a cut');
  assert.deepEqual(starts(report), [0, 5]);
  assert.match(reasonFor(report, 'scene-02') ?? '', /duration_seconds 0 is not a positive number of seconds/);
});

test('a length that does not land on a frame is rounded once, and the joins do not drift', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  filled(dir, 'scene-02');
  lengths(dir, [0.1, 0.2, 0.3]);

  const report = assembleProject({ dir });

  // At 24 fps these lengths are 2.4, 4.8 and 7.2 frames. Each is rounded once, where it becomes a
  // frame - and the schedule after that is a sum of integers, so no join has anything left to round.
  assert.deepEqual(lasts(report), [2, 5, 7], 'each length, rounded once, at the rate');
  assert.deepEqual(placedAt(report), [0, 2, 7], 'and each start is the sum of the frames before it');
  assert.deepEqual(starts(report), [0, 0.083, 0.292], 'read back as the milliseconds a person sees');
  assert.equal(report.duration_seconds, 0.583, 'the film is its frames, not a float tail');

  assert.deepEqual(
    readProject(dir).roughCut.scenes.map((scene) => scene.start_frame),
    [0, 2, 7],
    'and the file holds the integer sum rather than a schedule re-rounded at each join',
  );
});

test('the timings and transitions a person decided are kept, and the blocks around them survive', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  filled(dir, 'scene-02');
  lengths(dir, [5, 7, 4]);

  mkdirSync(join(dir, 'edit'), { recursive: true });
  writeFileSync(
    join(dir, ROUGH_CUT_FILE),
    [
      'schema_version: 1',
      'storyboard: "storyboard.yaml"',
      'scenes:',
      '  - id: scene-02',
      '    start_seconds: 8',
      '    transition_in: "fade"',
      'audio:',
      '  narration: "assets/audio/narration.wav"',
      '  music_gain_db: -18',
      'captions:',
      '  enabled: true',
      '',
    ].join('\n'),
  );

  const report = assembleProject({ dir });

  assert.deepEqual(starts(report), [0, 8, 15], 'the start time a person set is where the next scene ends');
  assert.deepEqual(transitions(report), ['fade', 'fade', 'cut'], 'and so is the transition they chose');

  const cut = readProject(dir).roughCut;
  assert.deepEqual(cut.audio, { narration: 'assets/audio/narration.wav', music_gain_db: -18 });
  assert.deepEqual(cut.captions, { enabled: true });
  assert.deepEqual(
    cut.scenes.map((scene) => scene.id),
    IDS,
    'the schedule is refreshed around the decisions, not over them',
  );
});

test('a scene the storyboard no longer holds leaves the cut, and the report names it', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  lengths(dir, [5, 7, 4]);

  mkdirSync(join(dir, 'edit'), { recursive: true });
  writeFileSync(
    join(dir, ROUGH_CUT_FILE),
    [
      'schema_version: 1',
      'storyboard: "storyboard.yaml"',
      'scenes:',
      '  - id: scene-09',
      '    start_seconds: 30',
      '    transition_in: "cut"',
      '',
    ].join('\n'),
  );

  const report = assembleProject({ dir });

  assert.deepEqual(report.dropped, ['scene-09'], 'the id a person will look for is in the report');
  assert.deepEqual(ids(report), ['scene-01', 'scene-03']);
  assert.deepEqual(
    readProject(dir).roughCut.scenes.map((scene) => scene.id),
    ['scene-01', 'scene-03'],
    'a scene nothing can place is not left in the file',
  );
});

test('a project with nothing to place writes no cut at all', (t) => {
  const dir = planned(t);
  for (const id of IDS) updateScene(dir, id, { 'visual.type': 'generated_video' });
  lengths(dir, [5, 7, 4]);

  const report = assembleProject({ dir });

  assert.equal(report.path, null, 'nothing to place is no cut, and no file');
  assert.equal(report.relative, ROUGH_CUT_FILE);
  assert.deepEqual(report.scenes, []);
  assert.equal(report.duration_seconds, 0);
  assert.equal(report.skipped.length, 3, 'every scene is accounted for');
  assert.equal(existsSync(join(dir, ROUGH_CUT_FILE)), false, 'and no cut file was written for it');
});

test('a transition the renderer cannot draw is refused, and the file is left as it was', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  lengths(dir, [5, 7, 4]);

  mkdirSync(join(dir, 'edit'), { recursive: true });
  const before = [
    'schema_version: 1',
    'storyboard: "storyboard.yaml"',
    'scenes:',
    '  - id: scene-01',
    '    start_seconds: 0',
    '    transition_in: "dissolve"',
    '',
  ].join('\n');
  writeFileSync(join(dir, ROUGH_CUT_FILE), before);

  assert.throws(() => assembleProject({ dir }), (error) => {
    assert.ok(error instanceof AssembleError);
    assert.match(error.message, /scene-01 transition_in "dissolve" is not one of cut, fade/);
    return true;
  });

  assert.equal(cutText(dir), before, 'a refused cut changes nothing a person wrote');
});


test('a cut written before the frame grid reads as the film the grid places', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  filled(dir, 'scene-02');
  lengths(dir, [5, 7, 4]);
  updateScene(dir, 'scene-03', { on_screen_text: 'Try it today' });

  // A version 1 cut: a start in seconds, and every length left to the storyboard it names.
  mkdirSync(join(dir, 'edit'), { recursive: true });
  writeFileSync(
    join(dir, ROUGH_CUT_FILE),
    [
      'schema_version: 1',
      'storyboard: "storyboard.yaml"',
      'scenes:',
      '  - id: scene-01',
      '    start_seconds: 0',
      '    transition_in: "fade"',
      '  - id: scene-02',
      '    start_seconds: 5',
      '    transition_in: "cut"',
      '  - id: scene-03',
      '    start_seconds: 12',
      '    transition_in: "cut"',
      '',
    ].join('\n'),
  );

  // The read is the conversion, and it is one function: seconds times the rate the project states,
  // with each length taken from the storyboard - so what a caller gets back is the grid, not a file.
  const converted = readProject(dir).roughCut;
  assert.equal(converted.schema_version, 1, 'the file is read as the version it states');
  assert.equal(converted.fps, 24, 'and the cut is given the rate the project draws at');
  assert.deepEqual(
    converted.scenes.map(({ id, start_frame, frames }) => [id, start_frame, frames]),
    [
      ['scene-01', 0, 120],
      ['scene-02', 120, 168],
      ['scene-03', 288, 96],
    ],
    'every start in seconds is a frame, and every length is the storyboard the file names',
  );

  const reported = assembleProject({ dir });

  assert.deepEqual(
    reported.scenes.map(({ id, start_frame, frames }) => [id, start_frame, frames]),
    converted.scenes.map(({ id, start_frame, frames }) => [id, start_frame, frames]),
    'the converted cut and the one written on the grid place the same film',
  );
  assert.equal(reported.duration_seconds, 16, 'so the two totals are one total');
  assert.equal(
    readProject(dir).roughCut.schema_version,
    2,
    'and the file is rewritten at the version this build stamps',
  );
});

test('a cut counted at a rate the project does not draw at is refused', (t) => {
  const dir = planned(t);
  filled(dir, 'scene-01');
  lengths(dir, [5, 7, 4]);

  mkdirSync(join(dir, 'edit'), { recursive: true });
  writeFileSync(
    join(dir, ROUGH_CUT_FILE),
    [
      'schema_version: 2',
      'fps: 30',
      'storyboard: "storyboard.yaml"',
      'scenes:',
      '  - id: scene-01',
      '    start_frame: 0',
      '    frames: 150',
      '',
    ].join('\n'),
  );

  assert.throws(() => assembleProject({ dir }), (error) => {
    assert.ok(error instanceof ProjectError, 'the read refuses it, so every caller says one sentence');
    assert.match(error.message, /fps 30 is not the rate project\.yaml states \(24\)/);
    assert.match(error.message, /assemble the cut again/, 'and names the command that fixes it');
    return true;
  });
});

test('a project nobody planned is refused, and a directory that is not one is left to readProject', (t) => {
  const unplanned = initProject({ name: 'spring-launch', cwd: workspace(t) }).dir;
  assert.throws(() => assembleProject({ dir: unplanned }), (error) => {
    assert.ok(error instanceof AssembleError);
    assert.match(error.message, /storyboard\.yaml is not there/);
    assert.match(error.message, /plan first/);
    return true;
  });

  const empty = workspace(t);
  assert.throws(() => assembleProject({ dir: empty }), ProjectError);
});

