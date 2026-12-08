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
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { applyBrand, writeBrandKit } from '../src/brand.js';
import { initProject } from '../src/init.js';
import { ProjectError } from '../src/project.js';
import { updateScene } from '../src/storyboard.js';
import { validate } from '../src/validate.js';

const CLI = fileURLToPath(new URL('../bin/clipspindle.js', import.meta.url));

/** Run the CLI with `args` in `cwd`, keeping stdout and stderr as text. */
const run = (args, cwd, options = {}) =>
  spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', ...options });

/**
 * The renderer every test that is not about the renderer names: a stub pair written into the project,
 * `bin/ffmpeg.cmd` and the `ffprobe` beside it.
 *
 * `validate` reports a program this machine does not have, and `ffmpeg` is on no machine the suite
 * can assume: naming a pair that really is on disk gives the report one thing to hold against a
 * project rather than two, so a test about a missing asset says what it means wherever it runs. Both
 * halves are written because an export measures the film it wrote with the probe of the install that
 * drew it, and a renderer with nothing beside it is a finding of its own. They are files rather than
 * programs: `validate` asks whether a program is there and never starts it.
 *
 * The path it answers is absolute, and the pair is written into the project: a `--renderer` path
 * resolves against the directory a render starts in, which is the project rather than the caller's.
 */
function stubPair(dir) {
  mkdirSync(join(dir, 'bin'), { recursive: true });
  for (const name of ['ffmpeg.cmd', 'ffprobe.cmd']) writeFileSync(join(dir, 'bin', name), '@echo off\n');
  return join(dir, 'bin', 'ffmpeg.cmd');
}

/** `validate` for a project whose machine is not the question. */
const checked = (dir) => validate(dir, { renderer: stubPair(dir) });

/** The command line, with the renderer named for the same reason: `--renderer` is the flag. */
const cli = (args, cwd, options = {}) =>
  run([...args, '--renderer', stubPair(resolve(cwd ?? process.cwd(), args[1] ?? '.'))], cwd, options);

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

/** The weights `generation.local.model.file` names: a file, and nothing more - a model is bytes. */
const MODEL = 'assets/models/wan2.1-1.3b.safetensors';

/**
 * The worked example as a project this machine can run.
 *
 * `python` - what the doc states - is a program CI may not have, so the runtime is the Node running
 * this suite. It is written with `JSON.stringify` because the YAML subset reads the same escapes as
 * JSON: `\\` is one backslash, which a Windows path carries, and a POSIX path carries none.
 */
const HOSTED = PROJECT.replace('command: "python"', `command: ${JSON.stringify(process.execPath)}`);

/** The same project with a runtime no machine has: the finding a test can always make. */
const ABSENT = HOSTED.replace(
  `command: ${JSON.stringify(process.execPath)}`,
  'command: "clipspindle-no-such-program"',
);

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
 * `null` for a file leaves it out of the project entirely, and `media` decides which of the paths
 * the files name really exist - the weights included, because a `local` project whose model this
 * machine does not have is now something `validate` reports.
 */
function fixture(
  t,
  { project = HOSTED, storyboard = STORYBOARD, roughCut = ROUGH_CUT, media = [...MEDIA, MODEL] } = {},
) {
  const dir = workspace(t);

  if (project !== null) put(dir, 'project.yaml', project);
  if (storyboard !== null) put(dir, 'storyboard.yaml', storyboard);
  if (roughCut !== null) put(dir, 'edit/rough-cut.yaml', roughCut);
  for (const rel of media) put(dir, rel, '');

  // An approval is a fact about bytes, so the worked example's `ready` scene is approved here the way
  // a person approves one, now that its file is on disk. These tests are about other findings; a
  // fixture that moved the scene to another state is left alone, because there is nothing to approve,
  // and one that wrote a file the subset refuses is the subject of its own test.
  try {
    if (storyboard !== null && readFileSync(join(dir, 'storyboard.yaml'), 'utf8').includes('status: ready')) {
      updateScene(dir, 'scene-02', { 'visual.status': 'ready' });
    }
  } catch {
    // A storyboard a test broke on purpose stays broken.
  }

  return dir;
}

test('a project with nothing to report is one line and a zero exit', (t) => {
  const dir = clean(t);

  const { status, stdout, stderr } = cli(['validate', 'spring-launch'], dirname(dir));

  assert.equal(status, 0, stderr);
  assert.equal(stdout, 'spring-launch: nothing to report\n', 'one line, and nothing beside it');
  assert.equal(stderr, '', 'a clean project says nothing a caller has to notice');
});

test('the directory defaults to the one the command runs in', (t) => {
  const dir = clean(t);

  const { status, stdout } = cli(['validate'], dir);

  assert.equal(status, 0, stdout);
  assert.equal(stdout, 'spring-launch: nothing to report\n');
});

test('a missing asset, a bad duration and an unsupported aspect ratio are all reported, with their paths', (t) => {
  const dir = fixture(t, {
    project: PROJECT.replace('aspect_ratio: "9:16"', 'aspect_ratio: "3:2"'),
    storyboard: STORYBOARD.replace('duration_seconds: 5', 'duration_seconds: 0'),
    media: [...MEDIA, MODEL].filter((rel) => rel !== 'assets/source/feature-demo.mp4'),
  });

  const { status, stdout } = cli(['validate', dir], dir);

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

  const report = checked(dir);

  assert.deepEqual(report.findings.map((finding) => finding.code), ['duration-invalid']);
  assert.equal(report.ok, false);
  assert.equal(report.summary, '1 problem', 'a count of one is not a count of ones');
  assert.equal(report.dir, dir, 'the report names the directory it read');
  assert.equal(report.name, dir.split(/[\\/]/).pop());

  const empty = checked(clean(t));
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

  const { status, stdout, stderr } = cli(['validate', dir]);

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

  const { status, stderr } = cli(['validate', dir]);
  assert.equal(status, 1);
  assert.match(stderr, /storyboard\.yaml/);
});

test('a local project whose weights are gone and whose program is not installed reports both, with their paths', (t) => {
  const dir = fixture(t, { project: ABSENT, media: MEDIA });

  const report = checked(dir);

  assert.deepEqual(
    report.findings.map((finding) => finding.code),
    ['generation-model-missing', 'generation-runtime-unknown'],
    'the weights first, then the program - the order a run touches them in',
  );
  assert.equal(report.findings[0].path, MODEL, 'the path as the project spells it');
  assert.equal(report.findings[0].field, 'generation.local.model.file');
  assert.match(
    report.findings[0].message,
    /^project\.yaml: generation\.local\.model\.file "assets\/models\/wan2\.1-1\.3b\.safetensors" is not a file/,
  );
  assert.equal(report.findings[1].field, 'generation.local.runtime.command');
  assert.match(
    report.findings[1].message,
    /^project\.yaml: generation\.local\.runtime\.command "clipspindle-no-such-program" is not a program on this machine/,
  );
  assert.equal(report.summary, '2 problems');

  const { status, stdout } = cli(['validate', dir]);

  assert.equal(status, 1, 'a machine that cannot run the job is a refusal, as every finding is');
  const lines = stdout.trimEnd().split('\n');
  assert.equal(lines.length, 3, 'two findings and the sentence that closes them');
  assert.match(lines[0], /generation\.local\.model\.file/);
  assert.match(lines[1], /generation\.local\.runtime\.command/);
});

test('--json prints the report as data, so a script reads the code rather than the sentence', (t) => {
  const dir = fixture(t, { project: ABSENT, media: MEDIA });

  const { status, stdout } = cli(['validate', dir, '--json']);

  assert.equal(status, 1, 'the exit code is the verdict in both spellings');
  assert.deepEqual(JSON.parse(stdout), checked(dir), 'the object the engine handed back, unchanged');
  assert.deepEqual(
    JSON.parse(stdout).findings.map((finding) => finding.code),
    ['generation-model-missing', 'generation-runtime-unknown'],
    'and the two the machine added are in it, beside the rest',
  );
});

test('a mock project reports neither: a placeholder asks no machine for anything', (t) => {
  const dir = fixture(t, {
    project: ABSENT.replace('video_backend: "local"', 'video_backend: "mock"'),
    media: MEDIA,
  });

  const report = checked(dir);

  assert.deepEqual(report.findings, [], 'no weights on disk and no such program, and a mock run needs neither');
  assert.equal(report.ok, true);
});

test('a local project whose scenes ask for nothing is asked for no model', (t) => {
  // `init` names `local` and states no `generation.local` block, and the template it writes is four
  // placeholders: a film of cards needs no weights, so the pair is nobody's question here. This is
  // the half of the ruling that keeps the other half from being noise.
  const dir = clean(t);

  const report = checked(dir);

  assert.deepEqual(report.findings, [], 'a finding about weights no scene asks for is noise');
  assert.equal(report.summary, 'nothing to report');
  assert.equal(cli(['validate'], dir).status, 0);
});

test('a local project that states no pair is told what it lacks, before a run starts', (t) => {
  // The state every film in the batch was in: `video_backend: local`, no `generation.local` block, and
  // a scene that asks a model for a picture. `validate` said nothing to report, and the first scene of
  // a run said it instead - after the planning, the cutting and the waiting.
  const dir = fixture(t, {
    project: [
      'schema_version: 2',
      'title: "Houndmind"',
      'output:',
      '  aspect_ratio: "9:16"',
      '  resolution: "720x1280"',
      '  fps: 24',
      'generation:',
      '  profile: low-memory',
      '  video_backend: "local"',
      '',
    ].join('\n'),
    storyboard: [
      'schema_version: 2',
      'title: "Houndmind"',
      'scenes:',
      '  - id: scene-01',
      '    duration_seconds: 6',
      '    visual:',
      '      type: generated_video',
      '      prompt: "a robot walks through a doorway"',
      '      status: planned',
      '',
    ].join('\n'),
    roughCut: null,
    media: [],
  });

  const report = checked(dir);

  assert.deepEqual(
    report.findings.map((finding) => finding.code),
    ['generation-model-missing', 'generation-runtime-unknown'],
    'both absences, one finding each, in the order a run touches them',
  );
  assert.match(
    report.findings[0].message,
    /^local: no model file was named - /,
    'the sentence a refused run uses, rather than a second wording of it',
  );
  assert.match(report.findings[1].message, /^local: no runtime command was named - /);
  assert.equal(report.findings[0].field, 'generation.local.model.file', 'and the field a person adds');
  assert.equal(report.findings[1].field, 'generation.local.runtime.command');
  assert.equal(report.findings[0].path, undefined, 'there is no path to name when nobody named one');
  assert.equal(report.summary, '2 problems');

  assert.equal(cli(['validate', dir]).status, 1, 'a run on this machine would stop at its first scene');
});

test('a machine with no renderer says so, and names the flag that points at another', (t) => {
  const dir = fixture(t);

  const report = validate(dir, { renderer: 'clipspindle-no-such-renderer' });

  const [finding] = report.findings;
  assert.equal(finding.code, 'renderer-missing');
  assert.equal(finding.scope, 'machine', "the machine's finding, not the project's");
  assert.equal(finding.command, 'clipspindle-no-such-renderer', 'the program it looked for, as it was spelled');
  assert.equal(
    finding.message,
    'no program "clipspindle-no-such-renderer" is on this machine - preview and export start it, ' +
      'so install it, or name another with --renderer',
    'the program, the two verbs that start it, and the flag that names another one',
  );
  assert.equal(report.ok, false, 'a cut this machine cannot render is a problem, not a note');
  assert.equal(report.summary, '1 problem');
});

test('a renderer this machine has reports nothing, and the default is looked for on the PATH it was given', (t) => {
  const dir = fixture(t);

  assert.deepEqual(
    validate(dir, { renderer: stubPair(dir) }).findings,
    [],
    'a program that is a file on disk, with the probe it is measured with beside it, is a machine that can deliver',
  );

  // A PATH holding nothing at all: the same walk `findCommand` makes finds no `ffmpeg`, so the
  // project is reported against the renderer a preview would start rather than against one a test
  // named. This is the state a person meets before planning rather than after cutting.
  const empty = join(dir, 'empty');
  mkdirSync(empty);

  const bare = run(['validate', dir], dir, { env: { ...process.env, PATH: empty } });
  assert.equal(bare.status, 1, 'a machine that cannot render is a refusal, as every finding is');
  assert.equal(
    bare.stdout,
    'no program "ffmpeg" is on this machine - preview and export start it, so install it, or name ' +
      `another with --renderer\n${dir.split(/[\\/]/).pop()}: 1 problem\n`,
    'one finding and the sentence that closes it, and nothing about the project',
  );

  // The same machine, the same PATH, and a stub pair that really is a file: nothing to report - and
  // one finding, because a machine with neither program is a machine with one repair.
  const named = run(['validate', dir, '--renderer', stubPair(dir)], dir, {
    env: { ...process.env, PATH: empty },
  });
  assert.equal(named.status, 0, named.stdout);
  assert.match(named.stdout, /: nothing to report\n$/, 'the stub pair is the whole of what was missing');
});

test('a machine with the renderer and no probe says what an export would be missing', (t) => {
  const dir = fixture(t);
  mkdirSync(join(dir, 'bin'), { recursive: true });
  writeFileSync(join(dir, 'bin', 'ffmpeg.cmd'), '@echo off\n');

  // The PATH is emptied for the reason the test above empties it: `ffprobe` is on the machine the
  // suite happens to run on often enough that the finding would otherwise be about that machine.
  const empty = join(dir, 'empty');
  mkdirSync(empty);

  const { status, stdout } = run(['validate', dir, '--renderer', 'bin/ffmpeg.cmd'], dir, {
    env: { ...process.env, PATH: empty },
  });

  assert.equal(status, 1, 'a delivery this machine cannot measure is a problem, not a note');
  assert.equal(
    stdout,
    'no program "ffprobe" is on this machine - export reads the film it wrote back before it writes ' +
      'the record, so install it beside "bin/ffmpeg.cmd", or name one as the renderer\'s probe\n' +
      `${dir.split(/[\\/]/).pop()}: 1 problem\n`,
  );
});

test('--json says which findings are the machine\'s and which are the project\'s', (t) => {
  const dir = fixture(t, {
    project: PROJECT.replace('aspect_ratio: "9:16"', 'aspect_ratio: "3:2"'),
    media: [...MEDIA, MODEL],
  });

  const { status, stdout } = run(['validate', dir, '--json', '--renderer', 'clipspindle-no-such-renderer'], dir);
  const report = JSON.parse(stdout);

  assert.equal(status, 1);
  assert.deepEqual(
    report.findings.map((finding) => finding.code),
    ['aspect-ratio-unsupported', 'renderer-missing'],
    'the project first, then the machine - the order the report is appended in',
  );
  assert.deepEqual(
    report.findings.map((finding) => finding.scope ?? 'project'),
    ['project', 'machine'],
    'so a script can tell what its owner edits from what this computer installs',
  );
});

test('a flag validate does not take is usage, and the refusal names the verb', (t) => {
  const dir = clean(t);

  const flagged = run(['validate', '--scenes', 'scene-01'], dir);

  assert.equal(flagged.status, 2, 'a flag it does not take is a typo, not a project that says no');
  assert.match(flagged.stderr, /no --scenes here; validate takes --renderer, --json/);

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
  assert.match(stdout, /--json\s+plan, validate, /, 'and the flag that makes a report data');
  assert.match(
    stdout,
    /--renderer <cmd>\s+preview, export, validate/,
    'and the renderer, which validate reads so a person hears about it before the cut',
  );
});


// `review.require_approval_before_final_export` is the project's own word about what a delivery needs,
// and the report says it before a render is attempted: one sentence per scene, in the register the
// rest of the findings use.

test('a project that asks for an approval reports the scene a delivery would wait on', (t) => {
  const dir = fixture(t);
  updateScene(dir, 'scene-02', { 'visual.status': 'needs_review' });

  const report = checked(dir);
  const found = report.findings.filter((finding) => finding.code === 'asset-not-approved');

  assert.equal(found.length, 1, 'one line for the one scene');
  assert.equal(found[0].scene, 'scene-02');
  assert.equal(found[0].state, 'needs_review');
  assert.equal(found[0].file, 'storyboard.yaml', 'the file the scene is in, as every finding names it');
  assert.match(found[0].message, /scene-02/);
  assert.match(found[0].message, /review.require_approval_before_final_export/, 'the setting it waits on');
  assert.equal(report.ok, false);
});

test('a take that moved under its approval is reported the same way', (t) => {
  const dir = fixture(t);
  put(dir, 'assets/source/feature-demo.mp4', 'a replaced take');

  const found = checked(dir).findings.filter((finding) => finding.code === 'asset-not-approved');

  assert.equal(found.length, 1);
  assert.equal(found[0].state, 'stale', 'the approval names bytes the file no longer has');
});

test('a project that states the setting false, or states nothing, is asked no further', (t) => {
  const refused = HOSTED.replace(
    'require_approval_before_final_export: true',
    'require_approval_before_final_export: false',
  );
  const unstated = HOSTED.replace(/^review:\n(?: {2}.*\n)+/m, '');

  for (const [name, project] of [
    ['false', refused],
    ['absent', unstated],
  ]) {
    const dir = fixture(t, { project });
    updateScene(dir, 'scene-02', { 'visual.status': 'needs_review' });

    const report = checked(dir);

    assert.equal(
      report.findings.some((finding) => finding.code === 'asset-not-approved'),
      false,
      `a project that states ${name} reports no approval`,
    );
    assert.equal(report.ok, true);
  }
});

test('a scene the cut does not name is not a scene the delivery waits on', (t) => {
  const cut = ROUGH_CUT.replace(/ {2}- id: scene-02\n(?: {4}.*\n)+/, '');
  const dir = fixture(t, { roughCut: cut });
  updateScene(dir, 'scene-02', { 'visual.status': 'needs_review' });

  assert.equal(
    checked(dir).findings.some((finding) => finding.code === 'asset-not-approved'),
    false,
    'a delivery names the scenes the cut places',
  );
});

// A kit is not a field of the project, so nothing in `validateProject` reads it - and the card it draws
// is the one thing that can stop a render while every field reads clean. #10: `brand` and `preview`
// refused, and `validate` answered `nothing to report`.
test('a kit a render cannot draw is a finding here, before a render is spent', (t) => {
  const dir = clean(t);
  writeBrandKit({ dir, kit: { end_card: { text: 'github.com/seven-lynx/HoundMind' } } });
  const refusal = applyBrand({ dir }).findings[0];

  const report = checked(dir);

  assert.equal(report.ok, false, 'the project a person was told was ready is not');
  assert.deepEqual(report.findings.map((finding) => finding.code), ['overlay-overflow']);
  assert.equal(report.findings[0].message, refusal.message, 'in the sentence `brand` prints, word for word');
  assert.match(report.findings[0].message, /reported rather than cropped/);
  assert.equal(report.findings[0].scope, undefined, "a kit is the project's to fix, not the machine's");
});

// #9: `assemble` rounds a storyboard length onto the frame grid, and the difference used to be in no
// report at all - the storyboard said one length and the cut drew another in silence.
test('a scene length no frame sits on is reported with the frames the cut will hold', (t) => {
  const dir = clean(t);
  updateScene(dir, 'scene-01', { duration_seconds: 2.567 });

  const report = checked(dir);

  assert.deepEqual(report.findings.map((finding) => finding.code), ['duration-off-grid']);
  const [finding] = report.findings;
  assert.equal(finding.scene, 'scene-01');
  assert.equal(finding.field, 'duration_seconds');
  assert.equal(finding.seconds, 2.567, 'the length the storyboard asks for');
  assert.equal(finding.frames, 62, 'the frames the cut will hold at 24');
  assert.equal(finding.drawn, 2.583, 'and the seconds those frames are worth');
  assert.match(finding.message, /2\.567s/, 'the sentence names the length asked for');
  assert.match(finding.message, /62 frames, 2\.583s/, 'and what it becomes');
});

test('a length the grid holds is no finding at all', (t) => {
  const dir = clean(t);
  updateScene(dir, 'scene-01', { duration_seconds: 4.5 });

  assert.deepEqual(checked(dir).findings, [], '4.5s is 108 frames at 24, so there is nothing to say');
});

test('a kit that is not a kit is a finding rather than a crash', (t) => {
  const dir = clean(t);
  put(dir, 'brands/default.yaml', 'captions:\n  stroke: "thick"\n');

  const report = checked(dir);

  assert.deepEqual(report.findings.map((finding) => finding.code), ['brand-kit-invalid']);
  assert.equal(report.findings[0].file, 'brands/default.yaml');
  assert.match(report.findings[0].message, /captions\.stroke is not a block/);
});


