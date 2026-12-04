// The templates `--template` may name, and the promise each one keeps: a new project already holds
// its scenes, its settings and the words a person replaces, before a model has been asked for
// anything.
//
// Two halves, and the split is the point. `src/templates/index.js` is read directly for the parts a
// template promises itself - the durations add up, every beat is a marked placeholder, the catalog
// is closed - and the real CLI is spawned for the part only a written project can prove: that
// `init --template` puts those scenes and settings on disk, in the layout `docs/formats.md` prints,
// with `validate` finding nothing to report.
//
// The last test is where the two meet: `plan` drafts a storyboard from a brief, so a template that
// has already given you one is the case `plan` refuses, and the refusal is what keeps the file a
// person edits from being replaced by a paragraph nobody wrote.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { VISUAL_TYPES } from '../src/formats.js';
import { BRIEF_FILE, initProject } from '../src/init.js';
import { PROJECT_FILE, STORYBOARD_FILE, readProject, validateProject } from '../src/project.js';
import { PLACEHOLDER_MARK, TEMPLATES, storyboardFor } from '../src/templates/index.js';

const CLI = fileURLToPath(new URL('../bin/clipspindle.js', import.meta.url));

const NAMES = Object.keys(TEMPLATES);

/** A temporary directory to create projects in, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-templates-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Run the CLI in `cwd` with `args`, keeping stdout and stderr as text. */
const run = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

/** One file of a project, with the line endings a Windows checkout gives it normalised away. */
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8').replace(/\r\n/g, '\n');

/** A project the real command created from `template`, and what it printed while doing it. */
function fromTemplate(t, template) {
  const cwd = workspace(t);
  const made = run(['init', 'spring-launch', '--template', template], cwd);
  assert.equal(made.status, 0, made.stderr);
  return { cwd, dir: join(cwd, 'spring-launch'), made };
}

test('the catalog is closed at the two templates the plan names, and frozen against a caller', () => {
  assert.deepEqual(Object.keys(TEMPLATES), ['product-ad', 'feature-guide']);
  assert.ok(Object.isFrozen(TEMPLATES));

  for (const [name, template] of Object.entries(TEMPLATES)) {
    assert.ok(Object.isFrozen(template), `${name} is frozen too`);
    assert.ok(Object.isFrozen(template.scenes), `${name}'s scenes are frozen`);
    assert.ok(template.summary.length > 0, `${name} says what a brief for it is asking`);
    assert.ok(template.scenes.length >= 3, `${name} is more than one scene`);
    for (const scene of template.scenes) assert.ok(Object.isFrozen(scene));
  }

  assert.throws(() => {
    TEMPLATES['cooking-show'] = {};
  }, TypeError);
});

test("a template's scenes add up to the duration it promises", () => {
  for (const [name, template] of Object.entries(TEMPLATES)) {
    const seconds = template.scenes.map((scene) => scene.duration_seconds);
    const total = seconds.reduce((carried, value) => carried + value, 0);

    for (const value of seconds) {
      assert.ok(Number.isInteger(value) && value >= 1, `${name}: ${value} is a whole second or more`);
    }
    assert.equal(
      total,
      template.target_duration_seconds,
      `${name} promises ${template.target_duration_seconds}s and its scenes add up to ${total}s`,
    );
  }
});

test('every seeded scene is a planned placeholder whose words are marked for replacing', () => {
  for (const [name, template] of Object.entries(TEMPLATES)) {
    const data = storyboardFor({ title: 'Spring launch', template: name });

    assert.equal(data.schema_version, 1, 'the schema version every project file carries');
    assert.equal(data.title, 'Spring launch', 'the storyboard is named after the project');
    assert.equal(data.scenes.length, template.scenes.length);

    data.scenes.forEach((scene, index) => {
      const where = `${name} scene ${index + 1}`;
      assert.equal(scene.id, `scene-0${index + 1}`, `${where} is numbered the way a storyboard numbers`);
      assert.deepEqual(
        scene.visual,
        { type: 'placeholder', status: 'planned' },
        `${where} is the deliberately empty scene, with no media behind it`,
      );
      assert.ok(VISUAL_TYPES.includes(scene.visual.type), `${where} names a documented visual type`);
      assert.equal(scene.visual.source, undefined, `${where} has not been given a file`);
      assert.ok(scene.purpose.length > 0, `${where} says what it is for`);
      assert.ok(scene.narration.startsWith(PLACEHOLDER_MARK), `${where} says its narration is a placeholder`);
      assert.ok(scene.on_screen_text.startsWith(PLACEHOLDER_MARK), `${where} says its screen text is one`);
    });
  }
});

test('a blank project is handed no storyboard, and a name outside the catalog is a TypeError', () => {
  assert.equal(storyboardFor({ title: 'Untitled video', template: null }), null);
  assert.equal(storyboardFor(), null, 'no arguments is no template, not a crash');

  assert.throws(
    () => storyboardFor({ template: 'cooking-show' }),
    (error) => error instanceof TypeError && /no template "cooking-show"/.test(error.message),
  );
});

test('init --template product-ad writes the scenes and settings the catalog promises', (t) => {
  const { dir, made } = fromTemplate(t, 'product-ad');

  for (const file of [PROJECT_FILE, BRIEF_FILE, STORYBOARD_FILE]) {
    assert.ok(existsSync(join(dir, file)), `${file} is there`);
    assert.ok(made.stdout.includes(file), `${file} is named back to the caller`);
  }

  const loaded = readProject(dir);
  assert.deepEqual(
    loaded.storyboard.scenes,
    storyboardFor({ title: 'Spring launch', template: 'product-ad' }).scenes,
    'the file holds the scenes the template seeds, in the order it lists them',
  );
  assert.equal(loaded.project.template, 'product-ad');
  assert.equal(loaded.project.target_duration_seconds, 30);
  assert.equal(loaded.project.output.aspect_ratio, '9:16', 'a template with no opinion inherits the default');
  assert.equal(loaded.project.output.resolution, '720x1280');
  assert.equal(loaded.project.style.visual_direction, TEMPLATES['product-ad'].style.visual_direction);
  assert.deepEqual(validateProject(loaded), [], 'nothing is missing before anything is generated');
  assert.ok(
    read(dir, BRIEF_FILE).includes(TEMPLATES['product-ad'].summary),
    'the brief still says what this kind of video is asking',
  );
});

test('init --template feature-guide writes its own shape and its own length', (t) => {
  const { dir } = fromTemplate(t, 'feature-guide');

  const loaded = readProject(dir);
  assert.equal(loaded.project.template, 'feature-guide');
  assert.equal(loaded.project.target_duration_seconds, 60);
  assert.equal(loaded.project.output.aspect_ratio, '16:9', 'a guide is watched on a desktop');
  assert.equal(loaded.project.output.resolution, '1280x720');
  assert.equal(loaded.project.output.fps, 24, 'the settings a template leaves alone keep their defaults');
  assert.deepEqual(
    Object.keys(loaded.project.output),
    ['aspect_ratio', 'resolution', 'fps', 'subtitles'],
    'the block reads in the order the doc prints it',
  );
  assert.equal(loaded.project.style.visual_direction, TEMPLATES['feature-guide'].style.visual_direction);
  assert.deepEqual(
    loaded.storyboard.scenes.map((scene) => scene.duration_seconds),
    TEMPLATES['feature-guide'].scenes.map((scene) => scene.duration_seconds),
  );
  assert.deepEqual(validateProject(loaded), []);
});

test('a blank project is the two files it always was, with no storyboard to edit', (t) => {
  const cwd = workspace(t);
  const made = initProject({ name: 'untitled-video', cwd });

  assert.deepEqual(made.files, [PROJECT_FILE, BRIEF_FILE]);
  assert.equal(
    existsSync(join(made.dir, STORYBOARD_FILE)),
    false,
    'nothing has been said about its scenes yet, so there is no file saying it',
  );
  assert.equal(readProject(made.dir).storyboard, null);
});

test('a plan does not quietly replace the scenes a template handed over', (t) => {
  const { dir } = fromTemplate(t, 'feature-guide');
  const before = read(dir, STORYBOARD_FILE);

  const planned = run(['plan'], dir);
  assert.equal(planned.status, 1, 'the file is the one a person edits, so it is replaced only when told');
  assert.match(planned.stderr, /storyboard\.yaml is already there/);
  assert.equal(read(dir, STORYBOARD_FILE), before, 'the refusal left every byte where the template put it');

  const forced = run(['plan', '--overwrite'], dir);
  assert.equal(forced.status, 1, 'a brief nobody filled in is still not a plan');
  assert.match(forced.stderr, /still what init wrote/);
  assert.equal(read(dir, STORYBOARD_FILE), before, 'a refused plan writes nothing');
});

test('the doc names the templates the catalog holds', () => {
  const doc = readFileSync(new URL('../docs/formats.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

  assert.match(doc, /^## Templates$/m, 'the catalog has a section a person can read');
  for (const name of NAMES) {
    assert.ok(doc.includes(`\`${name}\``), `docs/formats.md names ${name}`);
  }
  assert.match(doc, /storyboard\.yaml/, 'the doc says what a template seeds');
});
