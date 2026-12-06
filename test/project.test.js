// The project loader, and the report it makes of what it read.
//
// Every fixture here is built from the three worked examples in `docs/formats.md`, written into a
// temporary directory - the same corpus `test/formats.test.js` and `test/yaml.test.js` answer to,
// so no second copy of the format is written into the suite. Each test then moves one thing in
// that corpus and asserts the one finding it earns.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
  ASPECT_RATIOS,
  PROJECT_FILE,
  ProjectError,
  readProject,
  validateProject,
} from '../src/project.js';
import { status } from '../src/status.js';
import { updateScene } from '../src/storyboard.js';
import { validate } from '../src/validate.js';
import { parse, toValue } from '../src/yaml.js';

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

/** Write one file, making the directories above it. */
function put(dir, rel, text) {
  const path = join(dir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/**
 * A temporary project: the worked examples with the given overrides, and media really on disk.
 * `null` for a file leaves it out of the project entirely.
 */
function fixture(t, { project = PROJECT, storyboard = STORYBOARD, roughCut = ROUGH_CUT, media = MEDIA } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-project-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  if (project !== null) put(dir, PROJECT_FILE, project);
  if (storyboard !== null) put(dir, 'storyboard.yaml', storyboard);
  if (roughCut !== null) put(dir, 'edit/rough-cut.yaml', roughCut);
  for (const rel of media) put(dir, rel, '');

  return dir;
}

/** The codes a project's findings carry, in the order they were reported. */
const codes = (dir) => validateProject(readProject(dir)).map((finding) => finding.code);

/** `project.yaml` with its `generation.local` block replaced by `text`: the one thing a person mistyped. */
const withLocal = (text) => PROJECT.replace(/ {2}local:\n(?: {4}.*\n)+/, text);


test('the three files arrive as the data they hold', (t) => {
  const loaded = readProject(fixture(t));

  assert.deepEqual(loaded.project, toValue(parse(PROJECT)));
  assert.deepEqual(
    loaded.roughCut,
    toValue(parse(ROUGH_CUT)),
    'a cut already on the frame grid is the data the file holds, with nothing added',
  );

  // The one value read as the bytes agree with it rather than as written: the worked example's scene
  // says `ready` and carries no approval, which is a scene nobody has approved yet.
  const storyboard = toValue(parse(STORYBOARD));
  storyboard.scenes[1].visual.status = 'needs_review';
  assert.deepEqual(loaded.storyboard, storyboard, 'a ready line with no approval is read as needs_review');

  assert.equal(loaded.project.schema_version, 2);
  assert.match(loaded.dir, /clipspindle-project-/);
});

test('the loaded data is the file, with no field added to it', (t) => {
  const loaded = readProject(fixture(t));
  const [, scene] = loaded.storyboard.scenes;

  assert.deepEqual(Object.keys(loaded).sort(), ['dir', 'media', 'project', 'roughCut', 'storyboard']);
  assert.deepEqual(Object.keys(scene).sort(), [
    'duration_seconds',
    'id',
    'narration',
    'purpose',
    'visual',
  ]);
  assert.deepEqual(Object.keys(scene.visual).sort(), ['source', 'status', 'type']);
});

test('every media path is resolved against the project directory', (t) => {
  const loaded = readProject(fixture(t));

  assert.deepEqual(
    loaded.media.map((entry) => [entry.file, entry.scene, entry.field, entry.relative]),
    [
      ['storyboard.yaml', 'scene-02', 'visual.source', 'assets/source/feature-demo.mp4'],
      ['edit/rough-cut.yaml', null, 'audio.narration', 'assets/audio/narration.wav'],
      ['edit/rough-cut.yaml', null, 'audio.music', 'assets/audio/bed-music.wav'],
    ],
  );

  for (const entry of loaded.media) {
    assert.equal(entry.absolute, join(loaded.dir, entry.relative));
    assert.equal(entry.outside, false);
  }
});

test('a scene that carries no media names none', (t) => {
  const loaded = readProject(fixture(t));

  assert.deepEqual(
    loaded.media.filter((entry) => entry.file === 'storyboard.yaml').map((entry) => entry.scene),
    ['scene-02'],
    'the placeholder and the planned scene contribute no path',
  );
});

test('a project with no storyboard yet still loads', (t) => {
  const loaded = readProject(fixture(t, { storyboard: null }));

  assert.equal(loaded.storyboard, null);
  assert.deepEqual(loaded.media.map((entry) => entry.field), ['audio.narration', 'audio.music']);
});

test('a project with no rough cut loads, and names no edit decisions', (t) => {
  const loaded = readProject(fixture(t, { roughCut: null }));

  assert.equal(loaded.roughCut, null);
  assert.deepEqual(loaded.media.map((entry) => entry.field), ['visual.source']);
});

test('a directory with no project.yaml is not a project, and the error says where it looked', (t) => {
  const dir = fixture(t, { project: null });

  assert.throws(
    () => readProject(dir),
    (error) => {
      assert.ok(error instanceof ProjectError, 'a refusal is an error, not a finding');
      assert.match(error.message, /project\.yaml/);
      assert.ok(error.message.includes(dir), 'the message names the directory it looked in');
      return true;
    },
  );
});

test('a file the subset refuses keeps the file name and the line', (t) => {
  const dir = fixture(t, { storyboard: `${STORYBOARD}extra: {a: 1}\n` });

  assert.throws(
    () => readProject(dir),
    (error) => {
      assert.ok(error instanceof ProjectError);
      assert.match(error.message, /storyboard\.yaml/);
      assert.equal(typeof error.line, 'number');
      return true;
    },
  );
});

test('the worked examples, with their media present, have nothing to report', (t) => {
  assert.deepEqual(validateProject(readProject(fixture(t))), []);
});

test('a file stating a version this build does not read is refused, naming both numbers', (t) => {
  const newer = (text) => text.replace(/^schema_version: \d+$/m, 'schema_version: 3');

  for (const [file, override] of [
    [PROJECT_FILE, { project: newer(PROJECT) }],
    ['storyboard.yaml', { storyboard: newer(STORYBOARD) }],
    ['edit/rough-cut.yaml', { roughCut: newer(ROUGH_CUT) }],
  ]) {
    const dir = fixture(t, override);

    assert.throws(
      () => readProject(dir),
      (error) => {
        assert.ok(error instanceof ProjectError, 'a refusal is an error, not a finding');
        assert.match(error.message, new RegExp(`^${file.replace(/[/.]/g, '\\$&')}: `), 'it names the file');
        assert.match(error.message, /schema_version 3 is newer than 2/, 'the version found, and the one supported');
        return true;
      },
      `${file} from a newer build is refused rather than rewritten`,
    );
  }
});

test('a file stating no version at all is a file a person typed, and it reads', (t) => {
  const unversioned = (text) => text.replace(/^schema_version: \d+\n/m, '');
  const loaded = readProject(
    fixture(t, {
      project: unversioned(PROJECT),
      storyboard: unversioned(STORYBOARD),
      roughCut: unversioned(ROUGH_CUT),
    }),
  );

  assert.equal(loaded.project.schema_version, undefined, 'and nothing is added to the data it hands back');
  assert.equal(loaded.storyboard.schema_version, undefined);
  assert.deepEqual(validateProject(loaded), [], 'the project it describes is the same one');
});

test('a file stating a version this build has grown past is read, not refused', (t) => {
  const older = (text) => text.replace(/^schema_version: \d+$/m, 'schema_version: 0');
  const dir = fixture(t, {
    project: older(PROJECT),
    storyboard: older(STORYBOARD),
    roughCut: older(ROUGH_CUT),
  });

  assert.equal(readProject(dir).project.schema_version, 0, 'only a newer file is the case to refuse');
  assert.deepEqual(codes(dir), [], 'nothing has been removed since, so there is nothing to fill');
});

test('every caller reports that refusal in the reader\'s words, not as a stack', (t) => {
  const dir = fixture(t, { project: PROJECT.replace(/^schema_version: \d+$/m, 'schema_version: 3') });

  for (const caller of [status, validate]) {
    assert.throws(
      () => caller(dir),
      /schema_version 3 is newer than 2/,
      `${caller.name} reports the sentence the reader wrote`,
    );
  }

  // `preview`, `export`, the page and a run reach the same read rather than one of their own, which
  // is why the two above stand for all of them.
  for (const rel of ['src/status.js', 'src/validate.js', 'src/export.js', 'gui/server.js', 'src/jobs.js']) {
    assert.match(read(rel), /readProject\(/, `${rel} reads the project through the one door`);
  }
});


test('a named file that is not there is one finding, with its path and its scene', (t) => {
  const dir = fixture(t, {
    media: MEDIA.filter((rel) => rel !== 'assets/source/feature-demo.mp4'),
  });

  const findings = validateProject(readProject(dir));

  assert.deepEqual(findings.map((finding) => finding.code), ['asset-missing']);
  assert.equal(findings[0].scene, 'scene-02');
  assert.equal(findings[0].path, 'assets/source/feature-demo.mp4');
  assert.match(findings[0].message, /scene-02/);
  assert.match(findings[0].message, /feature-demo\.mp4/);
});

test('a visual type outside the closed list is reported, and the project still loads', (t) => {
  const dir = fixture(t, {
    storyboard: STORYBOARD.replace('type: screen_recording', 'type: generated_audio'),
  });

  const findings = validateProject(readProject(dir));

  assert.deepEqual(findings.map((finding) => finding.code), ['visual-type-unknown']);
  assert.equal(findings[0].scene, 'scene-02');
  assert.equal(findings[0].type, 'generated_audio');
  assert.match(findings[0].message, /generated_audio/);
});

test('a scene with no visual at all is the same finding, with nothing to name', (t) => {
  const dir = fixture(t, {
    storyboard: STORYBOARD.replace(
      / {4}visual:\n {6}type: screen_recording\n {6}source: "assets\/source\/feature-demo\.mp4"\n {6}status: ready\n/,
      '',
    ),
  });

  const findings = validateProject(readProject(dir));

  assert.deepEqual(findings.map((finding) => finding.code), ['visual-type-unknown']);
  assert.equal(findings[0].scene, 'scene-02');
  assert.equal(findings[0].type, null);
  assert.match(findings[0].message, /has no visual/);
});

test('a duration that is not a positive number is reported for that scene', (t) => {
  const zero = fixture(t, {
    storyboard: STORYBOARD.replace('duration_seconds: 5', 'duration_seconds: 0'),
  });
  const negative = fixture(t, {
    storyboard: STORYBOARD.replace('duration_seconds: 5', 'duration_seconds: -2'),
  });

  assert.deepEqual(codes(zero), ['duration-invalid']);
  assert.deepEqual(codes(negative), ['duration-invalid']);
  assert.equal(validateProject(readProject(zero))[0].scene, 'scene-01');
});

test('an aspect ratio the assembler cannot fill is reported with the list it may use', (t) => {
  const dir = fixture(t, {
    project: PROJECT.replace('aspect_ratio: "9:16"', 'aspect_ratio: "3:2"'),
  });

  const findings = validateProject(readProject(dir));

  assert.deepEqual(findings.map((finding) => finding.code), ['aspect-ratio-unsupported']);
  assert.equal(findings[0].ratio, '3:2');
  assert.ok(ASPECT_RATIOS.every((ratio) => findings[0].message.includes(ratio)));
});

test('a local block that names no model is reported once per field, in the file its fields sit in', (t) => {
  const dir = fixture(t, { project: PROJECT.replace(/ {4}model:\n(?: {6}.*\n)+/, '') });

  const findings = validateProject(readProject(dir));

  assert.deepEqual(
    findings.map((finding) => [finding.code, finding.field]),
    [
      ['generation-local-invalid', 'generation.local.model.name'],
      ['generation-local-invalid', 'generation.local.model.file'],
    ],
  );
  assert.ok(findings.every((finding) => finding.file === PROJECT_FILE));
  assert.match(findings[0].message, /generation\.local\.model\.name/);
});

test('a local that is not a block is one finding, and nothing else in the file is blamed', (t) => {
  const dir = fixture(t, { project: withLocal('  local: "python"\n') });

  const findings = validateProject(readProject(dir));

  assert.deepEqual(findings.map((finding) => finding.code), ['generation-local-invalid']);
  assert.equal(findings[0].field, 'generation.local');
  assert.equal(findings[0].value, 'python');
  assert.match(findings[0].message, /not a block holding a model and a runtime/);
});

test('a program handed one word instead of a list of words is reported, and the block still loads', (t) => {
  const dir = fixture(t, {
    project: PROJECT.replace(
      'args:\n        - "scripts/generate.py"',
      'args: "scripts/generate.py"',
    ),
  });

  const findings = validateProject(readProject(dir));

  assert.deepEqual(findings.map((finding) => finding.field), ['generation.local.runtime.args']);
  assert.equal(findings[0].value, 'scripts/generate.py');
  assert.match(findings[0].message, /a list of words, one to a line/);
});

test('a project with four faults reports all four, in file order, without refusing to load', (t) => {
  const dir = fixture(t, {
    project: PROJECT.replace('aspect_ratio: "9:16"', 'aspect_ratio: "3:2"'),
    storyboard: STORYBOARD.replace('type: screen_recording', 'type: generated_audio').replace(
      'duration_seconds: 5',
      'duration_seconds: 0',
    ),
    media: MEDIA.filter((rel) => rel !== 'assets/source/feature-demo.mp4'),
  });

  const findings = validateProject(readProject(dir));

  assert.deepEqual(findings.map((finding) => finding.code), [
    'aspect-ratio-unsupported',
    'duration-invalid',
    'visual-type-unknown',
    'asset-missing',
  ]);
  assert.deepEqual(findings.map((finding) => finding.scene ?? null), [null, 'scene-01', 'scene-02', 'scene-02']);
  for (const finding of findings) assert.match(finding.message, /project\.yaml|storyboard\.yaml/);
});

test('a reference that climbs out of the project is reported, not resolved and trusted', (t) => {
  const dir = fixture(t, {
    storyboard: STORYBOARD.replace('assets/source/feature-demo.mp4', '../outside.mp4'),
  });

  const loaded = readProject(dir);
  const findings = validateProject(loaded);

  assert.deepEqual(findings.map((finding) => finding.code), ['asset-outside-project']);
  assert.equal(findings[0].path, '../outside.mp4');
  assert.equal(loaded.media[0].outside, true);
  assert.equal(loaded.media[0].absolute, join(dir, '..', 'outside.mp4'));
});

test('an absolute reference is outside the project too', (t) => {
  const absolute = join(tmpdir(), 'clipspindle-elsewhere.mp4');
  const dir = fixture(t, {
    storyboard: STORYBOARD.replace('assets/source/feature-demo.mp4', absolute.replace(/\\/g, '/')),
  });

  assert.deepEqual(codes(dir), ['asset-outside-project']);
});

test('a missing audio file is reported against the rough cut, with no scene to blame', (t) => {
  const dir = fixture(t, {
    media: MEDIA.filter((rel) => rel !== 'assets/audio/bed-music.wav'),
  });

  const findings = validateProject(readProject(dir));

  assert.deepEqual(findings.map((finding) => finding.code), ['asset-missing']);
  assert.equal(findings[0].file, 'edit/rough-cut.yaml');
  assert.equal(findings[0].scene, null);
  assert.equal(findings[0].path, 'assets/audio/bed-music.wav');
  assert.match(findings[0].message, /audio\.music/);
});

test('the report is findings, not a status: a caller gets every one of them', (t) => {
  const dir = fixture(t, { project: PROJECT.replace('aspect_ratio: "9:16"', 'aspect_ratio: "9:32"') });

  assert.equal(Array.isArray(validateProject(readProject(dir))), true);
  assert.equal(validateProject({ project: {}, storyboard: null, roughCut: null, media: [] }).length, 1);
});


// An approval is a fact about bytes, so these tests put a take on disk, let one write approve it, and
// then move the bytes underneath it. The state that comes back is the one `docs/formats.md` defines
// for the case, and the two numbers the write recorded are what it is compared against.

/** The take these tests write, so a size and a digest are read as numbers rather than counted by eye. */
const TAKE = 'the bytes of a take';

/** The scene the storyboard holds, by id, as the reader hands it back. */
const sceneOf = (dir, id) => readProject(dir).storyboard.scenes.find((scene) => scene.id === id);

/** Write a take where the worked example's scene-02 points, so there is a file to approve. */
const take = (dir, text = TAKE) => put(dir, 'assets/source/feature-demo.mp4', text);

/** The digest an approval of `text` records, computed here rather than trusted from the module. */
const digestOf = (text) => `sha256:${createHash('sha256').update(text).digest('hex')}`;

test('a scene approved by hand records the digest and the size of the file it approved', (t) => {
  const dir = fixture(t);
  take(dir);

  const approved = updateScene(dir, 'scene-02', { 'visual.status': 'ready' });

  assert.deepEqual(approved.approval, { digest: digestOf(TAKE), bytes: Buffer.byteLength(TAKE) });

  const held = sceneOf(dir, 'scene-02').visual;
  assert.equal(held.status, 'ready', 'the scene is the one a person approved');
  assert.equal(held.approval.digest, digestOf(TAKE), 'the digest of the file it names');
  assert.equal(held.approval.bytes, Buffer.byteLength(TAKE), 'and how many bytes that file had');
});

test('a take replaced after the approval is not the file that was approved', (t) => {
  const dir = fixture(t);
  take(dir);
  updateScene(dir, 'scene-02', { 'visual.status': 'ready' });

  take(dir, 'a second take, and a longer one');

  assert.equal(sceneOf(dir, 'scene-02').visual.status, 'stale', 'the approval names other bytes');
});

test('a replacement of exactly the same size is caught by the digest', (t) => {
  const dir = fixture(t);
  take(dir, 'take one');
  updateScene(dir, 'scene-02', { 'visual.status': 'ready' });

  take(dir, 'take two');

  assert.equal(sceneOf(dir, 'scene-02').visual.status, 'stale', 'the size agrees and the digest does not');
});

test('an approval of a file that is gone is not an approval', (t) => {
  const dir = fixture(t);
  take(dir);
  updateScene(dir, 'scene-02', { 'visual.status': 'ready' });

  rmSync(join(dir, 'assets/source/feature-demo.mp4'));

  assert.equal(sceneOf(dir, 'scene-02').visual.status, 'stale', 'the file the approval names is not there');
  assert.deepEqual(codes(dir), ['asset-missing'], 'and the report says so in its own words');
});

test('a ready line carrying no approval is a scene nobody has approved', (t) => {
  assert.equal(
    sceneOf(fixture(t), 'scene-02').visual.status,
    'needs_review',
    'the worked example, which no person has approved',
  );
});

test('a scene that was never ready is read as the file spells it, and gains no approval', (t) => {
  const dir = fixture(t);
  updateScene(dir, 'scene-02', { 'visual.status': 'stale' });

  const held = sceneOf(dir, 'scene-02').visual;
  assert.equal(held.status, 'stale');
  assert.equal('approval' in held, false, 'a state that asserts nothing records nothing');
});

test('a scene moved off ready drops the approval it carried', (t) => {
  const dir = fixture(t);
  take(dir);
  updateScene(dir, 'scene-02', { 'visual.status': 'ready' });

  const moved = updateScene(dir, 'scene-02', { 'visual.status': 'needs_review' });

  assert.equal(moved.approval, null);
  assert.equal('approval' in sceneOf(dir, 'scene-02').visual, false, 'the word no longer holds');
});

test('a scene with no file to approve records nothing, and reads as unapproved', (t) => {
  const dir = fixture(t, {
    storyboard: STORYBOARD.replace('assets/source/feature-demo.mp4', 'assets/source/nowhere.mp4'),
  });

  const approved = updateScene(dir, 'scene-02', { 'visual.status': 'ready' });

  assert.equal(approved.approval, null, 'an approval invented for a missing file would be a claim nobody made');
  assert.equal(sceneOf(dir, 'scene-02').visual.status, 'needs_review');
});
