// `init` is the only command that writes a project's opening state, so the shape of a new project
// is pinned here: the files `docs/formats.md` describes, the directories the media lives under,
// and the two things it refuses - a target that already holds anything, and a template that is not
// in the catalog.
//
// Half of these tests run the engine directly and half spawn the real CLI, because the seam
// between them is part of what this step ships: `src/init.js` works from data a caller hands it,
// and `bin/clipspindle.js` is thin enough that everything true of the engine is true of the
// command. The fixtures are temporary directories, the same way `test/project.test.js` builds one.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ASSET_DIRECTORIES, BRIEF_FILE, InitError, initProject } from '../src/init.js';
import { PROJECT_FILE, STORYBOARD_FILE, readProject, validateProject } from '../src/project.js';
import { TEMPLATES } from '../src/templates/index.js';
import { parse, toValue } from '../src/yaml.js';

const CLI = fileURLToPath(new URL('../bin/clipspindle.js', import.meta.url));

/** A temporary directory to create projects in, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-init-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Run the CLI in `cwd` with `args`, keeping stdout and stderr as text. */
const run = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

/** The `project.yaml` `init` wrote, as the data it holds. */
const settings = (dir) => toValue(parse(readFileSync(join(dir, PROJECT_FILE), 'utf8')));

const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8').replace(/\r\n/g, '\n');


test('the command writes the project docs/formats.md describes', (t) => {
  const cwd = workspace(t);
  const { status, stdout } = run(['init', 'spring-launch', '--template', 'product-ad'], cwd);

  assert.equal(status, 0, stdout);
  assert.match(stdout, /"Spring launch"/, 'the title it derived is printed back to the caller');

  const dir = join(cwd, 'spring-launch');
  assert.equal(existsSync(join(dir, BRIEF_FILE)), true);

  const project = settings(dir);
  assert.equal(project.schema_version, 2);
  assert.deepEqual(
    Object.keys(project.style),
    ['visual_direction', 'caption_theme', 'brand_assets'],
    'the style block reads in the order the doc lists it',
  );
  assert.equal(project.title, 'Spring launch');
  assert.equal(project.template, 'product-ad');
  assert.equal(project.language, 'en');
  assert.equal(project.output.aspect_ratio, '9:16');
  assert.equal(project.output.resolution, '720x1280');
  assert.equal(project.output.fps, 24);
  assert.equal(project.style.visual_direction, TEMPLATES['product-ad'].style.visual_direction);
  assert.equal(project.style.brand_assets, 'assets/graphics/brand/');
  assert.equal(project.generation.max_parallel_jobs, 1);
  assert.equal(project.review.require_approval_before_final_export, true);
});

test('the brief is the skeleton a person fills in, opened by the title', (t) => {
  const cwd = workspace(t);
  run(['init', 'spring-launch', '--template', 'product-ad'], cwd);

  const brief = read(join(cwd, 'spring-launch'), BRIEF_FILE);

  assert.match(brief, /^# Spring launch$/m, 'the brief opens with the title');
  for (const heading of ['## What this is', '## Audience', '## Constraints']) {
    assert.ok(brief.includes(heading), `the brief asks for ${heading}`);
  }
  assert.ok(
    brief.includes(TEMPLATES['product-ad'].summary),
    'the template says what a brief for this kind of video is asking',
  );
});

test('a blank project is the same files with no template and no style of its own', (t) => {
  const cwd = workspace(t);
  const { status } = run(['init', 'untitled-video'], cwd);

  assert.equal(status, 0);

  const dir = join(cwd, 'untitled-video');
  const project = settings(dir);

  assert.equal(project.title, 'Untitled video');
  assert.equal('template' in project, false, 'no template means no template key');
  assert.equal('visual_direction' in project.style, false, 'a blank project has no style opinion to inherit');
  assert.equal(project.style.caption_theme, 'brand-default', 'the defaults are still there');
  assert.ok(read(dir, BRIEF_FILE).includes('## What this is'));
});

test('every directory the media lives under is created', (t) => {
  const cwd = workspace(t);
  run(['init', 'spring-launch'], cwd);

  const dir = join(cwd, 'spring-launch');
  for (const relative of ASSET_DIRECTORIES) {
    assert.ok(statSync(join(dir, relative)).isDirectory(), relative);
  }
  assert.ok(ASSET_DIRECTORIES.includes('assets/graphics/brand'), 'the brand directory project.yaml names');
  assert.ok(ASSET_DIRECTORIES.includes('edit'), 'where edit/rough-cut.yaml will land');
});

test('what init wrote is a project with nothing to report', (t) => {
  const cwd = workspace(t);
  run(['init', 'spring-launch', '--template', 'product-ad'], cwd);

  assert.deepEqual(validateProject(readProject(join(cwd, 'spring-launch'))), []);
});


test('a target that already holds anything is refused, and nothing is written', (t) => {
  const cwd = workspace(t);
  const target = join(cwd, 'spring-launch');
  mkdirSync(target);
  writeFileSync(join(target, 'notes.txt'), 'mine');

  const { status, stderr } = run(['init', 'spring-launch'], cwd);

  assert.equal(status, 1, 'a refusal is exit 1, not a usage error');
  assert.match(stderr, /already holds 1 entry/);
  assert.match(stderr, /notes\.txt/, 'the message names what is in the way');
  assert.deepEqual(readdirSync(target), ['notes.txt'], 'the directory is left exactly as it was');
  assert.equal(existsSync(join(target, PROJECT_FILE)), false);
});

test('an empty directory is a usable target', (t) => {
  const cwd = workspace(t);
  mkdirSync(join(cwd, 'spring-launch'));

  const { status } = run(['init', 'spring-launch'], cwd);

  assert.equal(status, 0);
  assert.equal(existsSync(join(cwd, 'spring-launch', PROJECT_FILE)), true);
});

test('the engine refuses in the same place, so the CLI is not where the rule lives', (t) => {
  const cwd = workspace(t);
  mkdirSync(join(cwd, 'occupied'));
  writeFileSync(join(cwd, 'occupied', 'a.txt'), '');

  assert.throws(
    () => initProject({ name: 'occupied', cwd }),
    (error) => error instanceof InitError && /already holds/.test(error.message),
  );
});

test('a template outside the catalog is refused, with the ones there are', (t) => {
  const cwd = workspace(t);

  const { status, stderr } = run(['init', 'spring-launch', '--template', 'cooking-show'], cwd);

  assert.equal(status, 1);
  assert.match(stderr, /cooking-show/);
  assert.match(stderr, /product-ad/, 'the refusal lists the templates that exist');
  assert.match(stderr, /feature-guide/, 'both of them, not just the one this test typed past');
  assert.equal(existsSync(join(cwd, 'spring-launch')), false, 'nothing is created for a name it cannot honour');
});

test('a name that climbs out of the working directory is refused, not resolved', (t) => {
  const root = workspace(t);
  const inside = join(root, 'inside');
  mkdirSync(inside);

  const { status, stderr } = run(['init', '../outside'], inside);

  assert.equal(status, 1);
  assert.match(stderr, /stays inside/);
  assert.equal(existsSync(join(root, 'outside')), false);
});

test('an absolute name is a different request, and is refused as one', (t) => {
  const cwd = workspace(t);
  const absolute = join(cwd, 'elsewhere').replace(/\\/g, '/');

  const { status, stderr } = run(['init', absolute], cwd);

  assert.equal(status, 1);
  assert.match(stderr, /not a path from the root/);
  assert.equal(existsSync(join(cwd, 'elsewhere')), false);
});

test('the engine takes the directory it is given and derives nothing from where it runs', (t) => {
  const cwd = workspace(t);

  const made = initProject({ name: 'projects/spring-launch', cwd, template: 'product-ad' });

  assert.equal(made.dir, join(cwd, 'projects', 'spring-launch'));
  assert.equal(made.title, 'Spring launch', 'the title comes from the created directory, not the path');
  assert.equal(made.template, 'product-ad');
  assert.deepEqual(made.files, [PROJECT_FILE, BRIEF_FILE, STORYBOARD_FILE], 'a template seeds a storyboard');
  assert.deepEqual(made.directories, [...ASSET_DIRECTORIES]);

  const blank = initProject({ name: 'projects/untitled-video', cwd });
  assert.deepEqual(blank.files, [PROJECT_FILE, BRIEF_FILE], 'a blank project writes no scenes nobody chose');
  assert.equal('template' in blank, true, 'the result says which template was used, even when none was');

  assert.throws(() => initProject({ name: 'nowhere' }), TypeError, 'no cwd, no project');
});

test('nothing, an unknown command and a missing name are usage, which is not a refusal', (t) => {
  const cwd = workspace(t);

  const asked = run([], cwd);
  assert.equal(asked.status, 0, 'a bare command line explains itself rather than failing');
  assert.match(asked.stdout, /Usage: clipspindle/);

  const unknown = run(['build'], cwd);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /no command "build"/);

  const nameless = run(['init'], cwd);
  assert.equal(nameless.status, 2);
  assert.match(nameless.stderr, /one name/);

  const mistyped = run(['init', 'spring-launch', '--templte', 'product-ad'], cwd);
  assert.equal(mistyped.status, 2);
  assert.match(mistyped.stderr, /--templte/);
  assert.equal(existsSync(join(cwd, 'spring-launch')), false, 'a mistyped flag creates nothing');
});

test('the package declares the command the README names', () => {
  const doc = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

  assert.equal(doc.bin.clipspindle, 'bin/clipspindle.js');
  assert.equal(existsSync(CLI), true);
  assert.match(readFileSync(CLI, 'utf8'), /^#!\/usr\/bin\/env node/, 'the command is an executable script');
});

test('the template catalog is closed, and frozen so a caller cannot add to it', () => {
  assert.ok(Object.isFrozen(TEMPLATES));
  assert.deepEqual(Object.keys(TEMPLATES), ['product-ad', 'feature-guide']);
  assert.throws(() => {
    TEMPLATES['cooking-show'] = {};
  }, TypeError);
});
