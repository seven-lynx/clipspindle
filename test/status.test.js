// What `status` says about a project: the settings that won and the layer each came from, and every
// scene with the state of its asset - as text for a person, and as the same facts through `--json`.
//
// Fixtures are the corpus the rest of the suite answers to: a project `init` wrote, and the worked
// examples in `docs/formats.md`, so no second copy of the format is written here. That doc is also
// the order `SETTING_PATHS` claims to print in, and the parity test at the end is what holds the two
// together - the same check `test/formats.test.js` keeps on the two closed lists. Half of these tests
// spawn the real CLI, because the text and the exit code are half of what this command ships.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { initProject } from '../src/init.js';
import { ProjectError } from '../src/project.js';
import { updateScene } from '../src/storyboard.js';
import {
  ASSET_PRESENCE,
  IDENTITY_FIELDS,
  LAYERS,
  SETTING_PATHS,
  render,
  resolveSettings,
  status,
} from '../src/status.js';

const CLI = fileURLToPath(new URL('../bin/clipspindle.js', import.meta.url));

/** Run the CLI with `args` in `cwd`, keeping stdout and stderr as text. */
const run = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const doc = read('docs/formats.md');
const examples = () => [...doc.matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((match) => match[1]);
const [PROJECT, STORYBOARD, ROUGH_CUT] = examples();

/** Every media path the worked examples name, so a fixture can put one on disk or leave it out. */
const MEDIA = [
  'assets/source/feature-demo.mp4',
  'assets/audio/narration.wav',
  'assets/audio/bed-music.wav',
];

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-status-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Write one file, making the directories above it. */
function put(dir, rel, text) {
  const path = join(dir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/**
 * A project made by `init` with no template: the two files the tool writes itself, and no
 * storyboard yet - the state a brief is planned from, which is what "0 scenes" below reports on.
 */
const clean = (t) => initProject({ name: 'spring-launch', cwd: workspace(t) }).dir;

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

  // An approval is a fact about bytes, so the worked example's `ready` scene is approved here the way
  // a person approves one - once its file is on disk. A fixture that moved the scene to another state
  // is left alone, because there is nothing to approve.
  if (storyboard !== null && readFileSync(join(dir, 'storyboard.yaml'), 'utf8').includes('status: ready')) {
    updateScene(dir, 'scene-02', { 'visual.status': 'ready' });
  }

  return dir;
}

/** The worked example without one of its blocks: a project that leaves a setting to a lower layer. */
const withoutBlock = (text, key) => text.replace(new RegExp(`^${key}:\\n(?: {2}.*\\n)+`, 'm'), '');

/** The row for one setting, so an assertion names the setting rather than an index. */
const rowFor = (report, path) => report.settings.find((row) => row.path === path);

test('the report names the project, its title, and every setting with the layer that won', (t) => {
  const dir = clean(t);

  const out = run(['status', 'spring-launch'], dirname(dir));

  assert.equal(out.status, 0, out.stderr);

  const lines = out.stdout.trimEnd().split('\n');
  assert.equal(lines[0], 'spring-launch  "Spring launch"', 'the directory and the title it carries');
  assert.equal(lines[1], 'schema_version 2', 'a project with no template says so by saying nothing');
  assert.ok(lines.includes('settings'), 'the settings are a section of their own');
  assert.ok(lines.includes('scenes'));
  assert.equal(lines.at(-1), '0 scenes, no media named yet', 'a project with no storyboard says so');

  assert.match(out.stdout, /^ {2}output\.aspect_ratio +"9:16" {2,}project$/m, 'the value and the layer');
  assert.match(out.stdout, /^ {2}style\.caption_theme +"brand-default" +project$/m);
  assert.doesNotMatch(out.stdout, /[ \t]+$/m, 'no line trails a space');
});

test('the settings read in the order docs/formats.md prints them, and the project wins the ones it sets', (t) => {
  const dir = fixture(t);

  const report = status(dir);

  assert.deepEqual(report.settings.map((row) => row.path), [...SETTING_PATHS]);
  assert.deepEqual(
    report.settings.filter((row) => row.layer !== 'project'),
    [],
    'the worked example writes all seventeen settings, so all seventeen come from the project',
  );
  assert.equal(report.name, dir.split(/[\\/]/).pop());
  assert.equal(report.title, 'Spring feature launch');
  assert.equal(report.template, 'product-ad');
  assert.equal(report.schemaVersion, 2);
  assert.equal(report.dir, dir, 'the report names the directory it read');
});

test('the pair a local run needs is reported as three settings, and its args not at all', (t) => {
  const report = status(fixture(t));

  assert.deepEqual(
    ['generation.local.model.name', 'generation.local.model.file', 'generation.local.runtime.command'].map(
      (path) => rowFor(report, path),
    ),
    [
      { path: 'generation.local.model.name', value: 'wan-2.1-1.3b', layer: 'project' },
      {
        path: 'generation.local.model.file',
        value: 'assets/models/wan2.1-1.3b.safetensors',
        layer: 'project',
      },
      { path: 'generation.local.runtime.command', value: 'python', layer: 'project' },
    ],
  );
  assert.equal(rowFor(report, 'generation.local.runtime.args'), undefined, 'a list is not a setting');
});

test('a block the file leaves out falls back to the built-in defaults, and only that block', (t) => {
  const dir = fixture(t, { project: withoutBlock(PROJECT, 'generation') });

  const report = status(dir);

  assert.deepEqual(
    ['generation.profile', 'generation.video_backend', 'generation.max_parallel_jobs', 'generation.unload_model_after_job'].map(
      (path) => rowFor(report, path).layer,
    ),
    ['default', 'default', 'default', 'default'],
  );
  assert.equal(rowFor(report, 'generation.profile').value, 'low-memory', 'the default is the value that won');
  assert.equal(rowFor(report, 'output.fps').layer, 'project', 'and the rest of the file still wins its own');
});

test('a flag wins for the run, the project over the user, the user over the default', (t) => {
  const dir = fixture(t, { project: withoutBlock(withoutBlock(PROJECT, 'generation'), 'review') });

  const report = status(dir, {
    user: { language: 'ja', review: { require_approval_before_final_export: false } },
    flags: { 'output.fps': 60 },
  });

  assert.deepEqual(rowFor(report, 'output.fps'), { path: 'output.fps', value: 60, layer: 'flag' });
  assert.deepEqual(
    rowFor(report, 'language'),
    { path: 'language', value: 'en', layer: 'project' },
    'the project beats the user, who asked for ja',
  );
  assert.deepEqual(rowFor(report, 'review.require_approval_before_final_export'), {
    path: 'review.require_approval_before_final_export',
    value: false,
    layer: 'user',
  });
  assert.deepEqual(rowFor(report, 'generation.profile'), {
    path: 'generation.profile',
    value: 'low-memory',
    layer: 'default',
  });
});

test('a setting no layer set is reported as unset rather than filled in', (t) => {
  const dir = fixture(t, { project: withoutBlock(PROJECT, 'style') });

  const report = status(dir);

  assert.deepEqual(rowFor(report, 'style.visual_direction'), {
    path: 'style.visual_direction',
    value: null,
    layer: null,
  });
  assert.equal(rowFor(report, 'style.caption_theme').layer, 'default', 'the settings beside it still resolve');
  assert.match(render(report), /^ {2}style\.visual_direction +- +unset$/m, 'and the line says so');
});

test('every scene comes out with its state and whether the asset it names is on disk', (t) => {
  const dir = fixture(t);

  const report = status(dir);

  assert.deepEqual(report.scenes, [
    { id: 'scene-01', type: 'generated_video', state: 'planned', unrecognised: false, asset: null },
    {
      id: 'scene-02',
      type: 'screen_recording',
      state: 'ready',
      unrecognised: false,
      asset: { path: 'assets/source/feature-demo.mp4', presence: 'present' },
    },
    { id: 'scene-03', type: 'placeholder', state: 'planned', unrecognised: false, asset: null },
  ]);
  assert.equal(report.summary, '3 scenes, 1 on disk', 'the line that closes the report counts them');

  rmSync(join(dir, 'assets/source/feature-demo.mp4'));

  const missing = status(dir);
  assert.equal(missing.scenes[1].asset.presence, 'missing', 'the same scene, now that the file is gone');
  assert.equal(missing.summary, '3 scenes, 1 missing');
});

test('a reference that leaves the project is named as outside, not as missing', (t) => {
  const dir = fixture(t, {
    storyboard: STORYBOARD.replace('assets/source/feature-demo.mp4', '../../elsewhere.mp4'),
  });

  const report = status(dir);

  assert.deepEqual(report.scenes[1].asset, { path: '../../elsewhere.mp4', presence: 'outside' });
  assert.equal(report.summary, '3 scenes, 1 outside the project');
});

test('a state the build has no name for is reported, not assumed to mean nothing', (t) => {
  const dir = fixture(t, { storyboard: STORYBOARD.replace('status: ready', 'status: probably-fine') });

  const report = status(dir);

  assert.equal(report.scenes[1].state, 'probably-fine', 'what the file said is kept');
  assert.equal(report.scenes[1].unrecognised, true);
  assert.equal(report.scenes[0].unrecognised, false, 'a word the build knows is not flagged');
  assert.equal(report.summary, '3 scenes, 1 scene with an unrecognised state, 1 on disk');
  assert.match(render(report), /probably-fine \(unrecognised\)/);
});


test('--json prints the same facts the engine hands back, as data', (t) => {
  const dir = fixture(t);

  const out = run(['status', dir, '--json'], dirname(dir));

  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stderr, '');
  assert.ok(out.stdout.endsWith('\n'), 'the JSON is a line of its own');
  assert.deepEqual(JSON.parse(out.stdout), status(dir), 'nothing in the text is computed a second time');
  assert.match(out.stdout, /"summary": "3 scenes, 1 on disk"/);
});

test('a directory that is not a project is a refusal, not a report', (t) => {
  const dir = fixture(t, { project: null });

  assert.throws(
    () => status(dir),
    (error) => {
      assert.ok(error instanceof ProjectError, 'a refusal is an error, so no caller reads it as a report');
      assert.match(error.message, /project\.yaml/);
      return true;
    },
  );

  const out = run(['status', dir], dirname(dir));

  assert.equal(out.status, 1);
  assert.equal(out.stdout, '', 'there was no project, so there is nothing to describe');
  assert.match(out.stderr, /^clipspindle: .*project\.yaml/);
  assert.doesNotMatch(out.stderr, /\n\s+at /, 'a refusal is a message, not a stack');
});

test('--json is status\'s own flag, and a flag it does not take is still usage', (t) => {
  const dir = fixture(t);

  assert.equal(run(['status', dir], dirname(dir)).status, 0, 'the text report is the default');

  const valued = run(['status', dir, '--json=true'], dirname(dir));
  assert.equal(valued.status, 2, 'a value a flag does not read is the expensive kind of typo');
  assert.match(valued.stderr, /--json takes no value/);

  const unknown = run(['status', dir, '--verbose'], dirname(dir));
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /status takes --json/);

  // The flag is per verb rather than global: `validate` reads it now, and a verb that reports
  // nothing - `cancel` answers one marker file - still refuses it rather than printing something a
  // script would have to parse.
  const other = run(['cancel', dir, '--json'], dirname(dir));
  assert.equal(other.status, 2, 'the flag belongs to the verbs that print a report');
  assert.match(other.stderr, /no --json here; cancel takes --job/);
});

test('the usage text names status and the one flag it takes', (t) => {
  const out = run(['--help'], workspace(t));

  assert.equal(out.status, 0);
  assert.match(out.stdout, /^  status \[dir\] /m);
  assert.match(out.stdout, /^  --json /m);
});

test('the layers are a closed list in precedence order, and a caller cannot reorder them', () => {
  assert.deepEqual([...LAYERS], ['default', 'user', 'project', 'flag']);
  assert.ok(Object.isFrozen(LAYERS));

  assert.throws(() => resolveSettings([{ name: 'cloud', values: {} }]), TypeError, 'a layer nobody defined');
  assert.throws(
    () => resolveSettings([{ name: 'project', values: {} }, { name: 'default', values: {} }]),
    TypeError,
    'the lower layer passed last would silently win',
  );
  assert.throws(
    () => resolveSettings([{ name: 'default', values: {} }, { name: 'default', values: {} }]),
    TypeError,
    'one layer twice is one report with two answers',
  );
});

test('what a scene asset can be is a closed list too', () => {
  assert.deepEqual([...ASSET_PRESENCE], ['present', 'missing', 'outside']);
  assert.ok(Object.isFrozen(ASSET_PRESENCE));
  assert.ok(Object.isFrozen(SETTING_PATHS));
  assert.equal(new Set(SETTING_PATHS).size, SETTING_PATHS.length, 'no setting is listed twice');
});

test('the settings are the doc example\'s leaves, minus its identity, in the order it prints them', () => {
  const stack = [];
  const leaves = [];

  for (const line of PROJECT.split('\n')) {
    const match = /^( *)([A-Za-z_][A-Za-z0-9_]*):(.*)$/.exec(line);
    if (match === null) continue;
    const depth = match[1].length / 2;
    stack.length = depth;
    stack[depth] = match[2];
    if (match[3].trim() !== '') leaves.push(stack.slice(0, depth + 1).join('.'));
  }

  assert.deepEqual(
    leaves.filter((path) => !IDENTITY_FIELDS.includes(path)),
    [...SETTING_PATHS],
    'the doc and the module name the same settings, in one order',
  );
});

