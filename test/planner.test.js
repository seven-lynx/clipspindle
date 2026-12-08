// The planner and the storyboard it writes: a brief read as beats, a draft that validates, and an
// edit that moves one line of the file instead of rewriting the one beside it.
//
// The fixtures are projects `init` wrote and a brief a person filled in, the way
// `test/mock-backend.test.js` builds them - the directory the storyboard lands in is the one the
// tool really creates. The last three tests spawn `bin/clipspindle.js`, because a verb's exit code
// and the text it prints are behaviour, and no engine call can prove them.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { VISUAL_TYPES } from '../src/formats.js';
import { initProject } from '../src/init.js';
import { PlanError, SCREEN_TEXT_LIMIT, planProject } from '../src/planner.js';
import { readProject, validateProject } from '../src/project.js';
import { StoryboardError, updateScene } from '../src/storyboard.js';

const BIN = fileURLToPath(new URL('../bin/clipspindle.js', import.meta.url));

/** A file as text, with the one line ending the project's own files are written with. */
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-planner-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A project `init` wrote, so the storyboard lands where the tool really put the directories. */
const project = (t, template = null) =>
  initProject({ name: 'spring-launch', cwd: workspace(t), template }).dir;

/** The three beats the brief below holds, in the order the file writes them. */
const BEATS = [
  'Meet a clearer way to organize your work.',
  'Find the details you need, right when you need them.',
  'Try it today.',
];

/** A brief a person filled in: the skeleton `init` writes, with the first section answered. */
const BRIEF = [
  '# Spring feature launch',
  '',
  '## What this is',
  '',
  BEATS.join(' '),
  '',
  '## Audience',
  '',
  'Teams that already keep their notes in a shared folder.',
  '',
  '## Constraints',
  '',
  'Nine by sixteen, thirty seconds, no voice-over.',
  '',
].join('\n');

/** A brief with one section, from the beats given. */
const briefOf = (beats) => `# A video\n\n## What this is\n\n${beats.join(' ')}\n`;

/** A project holding that brief, and the plan that reading it produced. */
function planned(t, { template = 'product-ad', brief = BRIEF } = {}) {
  const dir = project(t, template);
  writeFileSync(join(dir, 'brief.md'), brief);
  // A template seeds a storyboard; the plan these tests read is the one that replaces it.
  return { dir, made: planProject({ dir, overwrite: template !== null }) };
}

/** The project.yaml the directory holds, with the target replaced. */
function retarget(dir, seconds) {
  const path = join(dir, 'project.yaml');
  const text = read(path).replace(/^target_duration_seconds: \d+$/m, `target_duration_seconds: ${seconds}`);
  writeFileSync(path, text);
}

test('a brief becomes one scene per beat, in the order the brief made them', (t) => {
  const { made } = planned(t);

  assert.deepEqual(made.scenes.map((scene) => scene.narration), BEATS);
  assert.deepEqual(made.scenes.map((scene) => scene.id), ['scene-01', 'scene-02', 'scene-03']);
  assert.deepEqual(
    made.scenes.map((scene) => scene.purpose),
    ['Opening hook', 'Show the point', 'Call to action'],
    'the first promises, the last asks, the rest show',
  );
});

test('the storyboard it writes is read back as the data it was built from, in the documented layout', (t) => {
  const { dir, made } = planned(t);
  const loaded = readProject(dir);

  assert.equal(loaded.storyboard.schema_version, 2);
  assert.equal(loaded.storyboard.title, 'Spring launch', 'the project names the video, so the storyboard does');
  assert.deepEqual(loaded.storyboard.scenes, made.scenes);

  const text = read(made.path);
  assert.match(text, /^schema_version: 2$/m);
  assert.match(text, /^title: "Spring launch"$/m);
  assert.match(text, /^scenes:$/m);
  assert.match(text, /^ {2}- id: scene-01$/m);
  assert.match(text, /^ {4}duration_seconds: \d+$/m);
  assert.match(text, /^ {6}status: planned$/m);
  assert.ok(text.endsWith('\n') && !text.endsWith('\n\n'), 'a file the subset writes ends in one newline');
});

test('the planned project passes validation with nothing to report', (t) => {
  const { dir } = planned(t);
  assert.deepEqual(validateProject(readProject(dir)), []);
});

test('the durations are whole seconds that add up to the target, however the beats are written', (t) => {
  const { dir, made } = planned(t);
  const seconds = made.scenes.map((scene) => scene.duration_seconds);

  assert.equal(readProject(dir).project.target_duration_seconds, 30);
  for (const value of seconds) {
    assert.ok(Number.isInteger(value), `${value} is a whole number of seconds`);
    assert.ok(value >= 1, 'every scene gets at least a second');
  }
  assert.equal(seconds.reduce((carried, value) => carried + value, 0), 30, 'the shares add up to the target');
  assert.ok(seconds[1] > seconds[2], 'the longest beat is the longest scene');
});

test('a target too tight for the beats is still shared without a scene under a second', (t) => {
  const { dir } = planned(t);
  retarget(dir, 4);

  const { scenes } = planProject({ dir, overwrite: true });
  assert.deepEqual(scenes.map((scene) => scene.duration_seconds), [1, 2, 1]);
});

test('a long beat does not take the seconds its neighbours need', (t) => {
  const dir = project(t);
  writeFileSync(
    join(dir, 'brief.md'),
    briefOf([
      'A slow, bright push through a workspace that is tidier than any workspace has ever been.',
      'Short one.',
      'Short two.',
      'Short three.',
    ]),
  );
  retarget(dir, 4);

  const { scenes } = planProject({ dir });
  assert.deepEqual(scenes.map((scene) => scene.duration_seconds), [1, 1, 1, 1]);
});

test('a brief with more beats than the target has seconds is refused, naming both numbers', (t) => {
  const dir = project(t);
  writeFileSync(join(dir, 'brief.md'), BRIEF);
  retarget(dir, 2);

  assert.throws(
    () => planProject({ dir }),
    (error) => {
      assert.ok(error instanceof PlanError, 'a refusal, so a caller reports it rather than crashing');
      assert.match(error.message, /holds 3 beats/);
      assert.match(error.message, /target_duration_seconds is 2/);
      assert.match(error.message, /shorten the brief or raise target_duration_seconds/, 'both ways out are named');
      return true;
    },
  );

  assert.equal(existsSync(join(dir, 'storyboard.yaml')), false, 'a refused plan writes nothing');
});

test('the brief init writes is refused, blank or from a template, rather than planned as prose', (t) => {
  const blank = project(t);
  assert.throws(() => planProject({ dir: blank }), /still what init wrote/);
  assert.equal(existsSync(join(blank, 'storyboard.yaml')), false);

  const templated = project(t, 'product-ad');
  assert.throws(
    () => planProject({ dir: templated, overwrite: true }),
    /still what init wrote/,
    'a template summary is not a brief',
  );
});

test('a brief without the section the planner reads is refused, and names the section', (t) => {
  const dir = project(t);
  writeFileSync(join(dir, 'brief.md'), '# Spring feature launch\n\n## Audience\n\nTeams.\n');

  assert.throws(() => planProject({ dir }), /has no "## What this is" section/);
});

test('every planned scene says what it wants, and needs no media to be planned', (t) => {
  const { made } = planned(t);

  for (const scene of made.scenes) {
    assert.equal(scene.visual.status, 'planned');
    assert.ok(VISUAL_TYPES.includes(scene.visual.type), `${scene.visual.type} is a documented type`);
    assert.equal(scene.visual.source, undefined, 'a planned scene has not been given a file yet');
  }

  assert.deepEqual(
    made.scenes.map((scene) => scene.visual.type),
    ['generated_video', 'generated_video', 'title_card'],
    'a closing line is drawn rather than filmed',
  );
  assert.equal(
    made.scenes[0].visual.prompt,
    `${BEATS[0]} bright, clear, product-focused`,
    'the visual direction a template set is in the prompt',
  );
  assert.equal(made.scenes[2].visual.prompt, undefined, 'a title card draws its own text');
});

test('a project with no visual direction asks the backend for the beat alone', (t) => {
  const { made } = planned(t, { template: null });
  assert.equal(made.scenes[0].visual.prompt, BEATS[0]);
  assert.equal(made.title, 'Spring launch', 'the title comes from project.yaml, not from the template');
});

test('a second plan refuses to replace the storyboard, because the file is the one a person edits', (t) => {
  const { dir } = planned(t);
  updateScene(dir, 'scene-01', { narration: 'A line this person wrote.' });

  assert.throws(() => planProject({ dir }), /already there/);
  assert.equal(
    readProject(dir).storyboard.scenes[0].narration,
    'A line this person wrote.',
    'the edit survived the refusal',
  );

  const replaced = planProject({ dir, overwrite: true });
  assert.equal(replaced.overwritten, true);
  assert.equal(readProject(dir).storyboard.scenes[0].narration, BEATS[0], 'only the plan that was asked for replaced it');
});

test('editing one field moves the line it named and the revision, and nothing else', (t) => {
  const { dir, made } = planned(t);
  const before = read(made.path).replace('scenes:', '# the order these play in\nscenes:');
  writeFileSync(made.path, before);

  const edited = updateScene(dir, 'scene-02', { narration: 'Say it once, clearly.' });

  const wasLines = before.split('\n');
  const nowLines = read(made.path).split('\n');
  const moved = nowLines.filter((line, index) => line !== wasLines[index]);

  assert.deepEqual(edited.fields, ['narration']);
  assert.equal(moved.length, 2, 'two lines move: the field, and the writing of the file it is in');
  assert.match(moved.join('\n'), /^revision: \d+$/m, 'one of them is the revision the edit leaves');
  assert.ok(moved.includes('    narration: "Say it once, clearly."'), 'and the other is the field it named');
  assert.equal(nowLines.length, wasLines.length, 'no line was added or lost');
  assert.match(read(made.path), /^# the order these play in$/m, 'the comment a person wrote is still there');
  assert.equal(readProject(dir).storyboard.scenes[1].narration, 'Say it once, clearly.');
});

test('a field a scene does not carry yet is added at the column the others print at', (t) => {
  const { dir, made } = planned(t);

  const added = updateScene(dir, 'scene-01', { 'visual.source': 'assets/source/hook.mp4' });

  assert.deepEqual(added.fields, ['visual.source']);
  assert.match(read(made.path), /^ {6}source: assets\/source\/hook\.mp4$/m, 'inside the block it belongs to');
  assert.equal(readProject(dir).storyboard.scenes[0].visual.source, 'assets/source/hook.mp4');
});

test('a scene can be moved to another documented state, and the project still validates', (t) => {
  const { dir } = planned(t);
  writeFileSync(join(dir, 'assets/source/hook.mp4'), 'a take');

  updateScene(dir, 'scene-01', { 'visual.source': 'assets/source/hook.mp4', 'visual.status': 'ready' });

  const scene = readProject(dir).storyboard.scenes[0];
  assert.equal(scene.visual.status, 'ready', 'the file it names is the one it was approved for');
  assert.equal(scene.visual.approval.bytes, 6, 'and the approval says what was approved');
  assert.deepEqual(validateProject(readProject(dir)), []);
});

test('an edit cannot name a scene that is not there, a field outside the list, or a new id', (t) => {
  const { dir } = planned(t);

  assert.throws(
    () => updateScene(dir, 'scene-09', { narration: 'x' }),
    (error) => {
      assert.ok(error instanceof StoryboardError, 'a refusal, because the id came from a person');
      assert.match(error.message, /no scene "scene-09"/);
      assert.match(error.message, /scene-01, scene-02, scene-03/, 'the ids it does hold are named');
      return true;
    },
  );

  assert.throws(() => updateScene(dir, 'scene-01', { id: 'opening' }), TypeError);
  assert.throws(() => updateScene(dir, 'scene-01', { 'visual.seed': 7 }), /not a field an edit may change/);
  assert.throws(() => updateScene(dir, 'scene-01', {}), TypeError);
  assert.throws(() => updateScene(join(dir, 'nowhere'), 'scene-01', { narration: 'x' }), StoryboardError);
});

test('the on-screen text is the beat, at a length a person reads at a glance', (t) => {
  const { made } = planned(t);

  for (const scene of made.scenes) {
    assert.ok(scene.on_screen_text.length <= SCREEN_TEXT_LIMIT, `${scene.on_screen_text.length} characters`);
    assert.doesNotMatch(scene.on_screen_text, /[.!?]$/);
    assert.ok(scene.narration.startsWith(scene.on_screen_text), "it is the scene's own words, not a paraphrase");
  }

  assert.equal(made.scenes[1].on_screen_text, 'Find the details you need, right when you need');
  assert.equal(made.scenes[2].on_screen_text, 'Try it today');
});

/** Run the command line the way a script would: a separate process, and no shell in between. */
function clipspindle(args) {
  return spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
}

test('plan names what it wrote, and the file it leaves is one a person can edit', (t) => {
  // A blank project: the one `plan` drafts into, because a template has already handed over a
  // storyboard and replacing that is a different run - the one `--overwrite` asks for, below.
  const dir = project(t);
  writeFileSync(join(dir, 'brief.md'), BRIEF);

  const run = clipspindle(['plan', dir]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^Planned 3 scenes in .*storyboard\.yaml$/m, 'the run says what it wrote, and where');
  assert.match(run.stdout, /^ {2}scene-01\s+12s\s+generated_video\s+planned$/m);
  assert.match(run.stdout, /^ {2}scene-03\s+4s\s+title_card\s+planned$/m);
  assert.match(run.stdout, /edit it before anything is generated/, 'nothing has been generated at this point');

  const asData = clipspindle(['plan', dir, '--overwrite', '--json']);
  assert.equal(asData.status, 0, asData.stderr);
  const report = JSON.parse(asData.stdout);
  assert.equal(report.scenes.length, 3, '--json prints the same three scenes');
  assert.equal(report.overwritten, true, 'and says the storyboard it replaced was there');
});

test('plan refuses a brief init wrote with exit 1, because a person can fix it', (t) => {
  const dir = project(t);

  const run = clipspindle(['plan', dir]);

  assert.equal(run.status, 1, 'a refusal a person can fix is exit 1, not a crash');
  assert.equal(run.stdout, '');
  assert.match(run.stderr, /^clipspindle: brief\.md is still what init wrote/m);
  assert.equal(existsSync(join(dir, 'storyboard.yaml')), false);
});

test('plan takes at most one directory and no flag it does not have', (t) => {
  const dir = project(t);

  const tooMany = clipspindle(['plan', dir, dir]);
  assert.equal(tooMany.status, 2, 'the command line itself did not make sense');
  assert.match(tooMany.stderr, /plan takes at most one directory/);

  const wrong = clipspindle(['plan', dir, '--scene', 'scene-01']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /no --scene here; plan takes --json, --overwrite/);
});



