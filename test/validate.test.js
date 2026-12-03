// The report `validate` makes of a project, and the two things it can do with it: turn a clean
// project into one line, and turn a broken one into every reason a run would stop, in one pass.
//
// Fixtures come from the corpus the rest of the suite answers to - `init` for a project with nothing
// to report, and the worked examples in `docs/formats.md` for a project with faults in it - so no
// second copy of the format is written here. Half of these tests spawn the real CLI, because the
// exit code is half of what this command ships: 0 nothing to report, 1 the project says no, 2 the
// command line did not make sense.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { initProject } from '../src/init.js';
import { ProjectError } from '../src/project.js';
import { validate } from '../src/validate.js';

const CLI = fileURLToPath(new URL('../bin/clipspindle.js', import.meta.url));

/** Run the CLI with `args` in `cwd`, keeping stdout and stderr as text. */
const run = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

const read = (rel) =>
  readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const doc = read('docs/formats.md');
const examples = () => [...doc.matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((match) => match[1]);
const [PROJECT, STORYBOARD, ROUGH_CUT] = examples();

/** Every media path the worked examples name, so a fixture can leave one out. */
const MEDIA = [
  'assets/source/feature-demo.mp4',
  'assets/audio/narration.wav',
  'assets/audio/bed-music.wav',
];

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-validate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Write one file, making the directories above it. */
function put(dir, rel, text) {
  const path = join(dir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** A project made by `init`: the one the tool writes itself, with nothing to report. */
const clean = (t) =>
  initProject({ name: 'spring-launch', cwd: workspace(t), template: 'product-ad' }).dir;

/**
 * The worked examples written into a temporary directory, with media really on disk.
 * `null` for a file leaves it out of the project entirely.
 */
function fixture(
  t,
  { project = PROJECT, storyboard = STORYBOARD, roughCut = ROUGH_CUT, media = MEDIA } = {},
) {
  const dir = workspace(t);

  if (project !== null) put(dir, 'project.yaml', project);
  if (storyboard !== null) put(dir, 'storyboard.yaml', storyboard);
  if (roughCut !== null) put(dir, 'edit/rough-cut.yaml', roughCut);
  for (const rel of media) put(dir, rel, '');

  return dir;
}

test('a project with nothing to report is one line and a zero exit', (t) => {
  const dir = clean(t);

  const { status, stdout, stderr } = run(['validate', 'spring-launch'], dirname(dir));

  assert.equal(status, 0, stderr);
  assert.equal(stdout, 'spring-launch: nothing to report\n', 'one line, and nothing beside it');
  assert.equal(stderr, '', 'a clean project says nothing a caller has to notice');
});

test('the directory defaults to the one the command runs in', (t) => {
  const dir = clean(t);

  const { status, stdout } = run(['validate'], dir);

  assert.equal(status, 0, stdout);
  assert.equal(stdout, 'spring-launch: nothing to report\n');
});

test('a missing asset, a bad duration and an unsupported aspect ratio are all reported, with their paths', (t) => {
  const dir = fixture(t, {
    project: PROJECT.replace('aspect_ratio: "9:16"', 'aspect_ratio: "3:2"'),
    storyboard: STORYBOARD.replace('duration_seconds: 5', 'duration_seconds: 0'),
    media: MEDIA.filter((rel) => rel !== 'assets/source/feature-demo.mp4'),
  });

  const { status, stdout } = run(['validate', dir]);

  assert.equal(status, 1, 'a project with faults is a refusal as far as a script is concerned');

  const lines = stdout.trimEnd().split('\n');
  assert.equal(lines.length, 4, 'three findings and the sentence that closes them, nothing else');
  assert.match(lines[0], /^project\.yaml: output\.aspect_ratio "3:2" is not one of /);
  assert.match(lines[1], /^storyboard\.yaml: scene-01 duration_seconds 0 is not a positive number/);
  assert.match(
    lines[2],
    /^storyboard\.yaml: scene-02 visual\.source "assets\/source\/feature-demo\.mp4" is not a file$/,
    'the path a person has to fix is in the line',
  );
  assert.match(lines[3], /^clipspindle-validate-\w+: 3 problems$/, 'and the count closes it');
});

test('the engine hands back findings and a count, and throws on none of them', (t) => {
  const dir = fixture(t, {
    storyboard: STORYBOARD.replace('duration_seconds: 5', 'duration_seconds: -2'),
  });

  const report = validate(dir);

  assert.deepEqual(report.findings.map((finding) => finding.code), ['duration-invalid']);
  assert.equal(report.ok, false);
  assert.equal(report.summary, '1 problem', 'a count of one is not a count of ones');
  assert.equal(report.dir, dir, 'the report names the directory it read');
  assert.equal(report.name, dir.split(/[\\/]/).pop());

  const empty = validate(clean(t));
  assert.deepEqual(empty.findings, []);
  assert.equal(empty.ok, true);
  assert.equal(empty.summary, 'nothing to report');
});

test('a directory that is not a project is a refusal, not a report', (t) => {
  const dir = fixture(t, { project: null });

  assert.throws(
    () => validate(dir),
    (error) => {
      assert.ok(error instanceof ProjectError, 'a refusal is an error, so no caller reads it as a finding');
      assert.match(error.message, /project\.yaml/);
      return true;
    },
  );

  const { status, stdout, stderr } = run(['validate', dir]);

  assert.equal(status, 1);
  assert.equal(stdout, '', 'there was no project, so there is nothing to report on');
  assert.match(stderr, /^clipspindle: .*project\.yaml/);
  assert.doesNotMatch(stderr, /\n\s+at /, 'a refusal is a message, not a stack');
});

test('a file the YAML subset refuses is a refusal that keeps its line', (t) => {
  const dir = fixture(t, { storyboard: `${STORYBOARD}extra: {a: 1}\n` });

  assert.throws(
    () => validate(dir),
    (error) => {
      assert.ok(error instanceof ProjectError);
      assert.match(error.message, /storyboard\.yaml/);
      assert.equal(typeof error.line, 'number', 'a person is told which line to fix');
      return true;
    },
  );

  const { status, stderr } = run(['validate', dir]);
  assert.equal(status, 1);
  assert.match(stderr, /storyboard\.yaml/);
});

test('a flag validate does not take is usage, and the refusal names the verb', (t) => {
  const dir = clean(t);

  const flagged = run(['validate', '--json'], dir);

  assert.equal(flagged.status, 2, 'a flag it does not take is a typo, not a project that says no');
  assert.match(flagged.stderr, /validate takes no options/);
  assert.match(flagged.stderr, /--json/);

  const two = run(['validate', 'a', 'b'], dir);
  assert.equal(two.status, 2);
  assert.match(two.stderr, /one directory/);
});

test('the usage text names every command it explains', (t) => {
  const dir = workspace(t);

  const { status, stdout } = run(['--help'], dir);

  assert.equal(status, 0);
  assert.match(stdout, /^Usage: clipspindle <command>/);
  assert.match(stdout, /  init <name> /);
  assert.match(stdout, /  validate \[dir\] /);
});
