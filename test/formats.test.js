// The two halves of one fact. `docs/formats.md` is what a person reads; the modules that enforce a
// closed list the doc also carries - `src/formats.js`, `src/project.js`, `src/jobs.js`,
// `src/storyboard.js`, `src/variants.js`, `src/brand.js`, `src/backends/select.js`, and the reader in
// `src/yaml.js` -
// are what a caller checks against. This suite fails when they disagree - a name the module has and
// the doc forgot, or a name the doc has and the module never heard of - so neither copy can drift
// alone.
//
// The doc is parsed, not restated: the tables are the surface, and their row order is the order the
// module exports, because every list is written in the order a thing moves through it. The job
// record is the one worked example a person does not write, so it is read as a record - its four
// keys, the keys a step may add, and the states those steps are in - rather than as a table.
//
// The variants file is read from both ends: its two tables are the closed lists a variant may name,
// and its one worked example is written into a project and applied through `planVariant`, so the file
// the doc prints is one the engine takes rather than a shape that only reads well.
//
// The kit is read from both ends too, and one way further: the doc states the blocks a kit is written
// in and one worked example, and the example is written through `writeBrandKit` - the bytes it comes
// back as are compared with the block the doc prints - and read back through `readBrandKit`, so the
// file a person copies is the file the engine writes.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { DEFAULT_CALL_LIMIT_MS } from '../src/backends/local.js';
import { BACKEND_NAMES } from '../src/backends/select.js';
import { TRANSITIONS } from '../src/assemble.js';
import {
  BRAND_DIRECTORY,
  CAPTION_RANGES,
  COLOR_PATTERN,
  COLOR_ROLES,
  DEFAULT_KIT,
  KIT_EXTENSION,
  readBrandKit,
  writeBrandKit,
} from '../src/brand.js';
import { CAPTION_EXTENSION, EXPORT_FORMATS, PROBE_PROGRAM, exportProject } from '../src/export.js';
import { ASSET_STATES, SCHEMA_VERSION, VISUAL_TYPES } from '../src/formats.js';
import { SHOT_LEAVES, settingsFor } from '../src/generate.js';
import { BRIEF_FILE } from '../src/init.js';
import { LOG_EVENTS } from '../src/logs.js';
import {
  BREAK_SCRIPTS,
  CAPTION_BANDS,
  CAPTION_LINE_HEIGHT,
  CAPTION_MAX_CHARS,
  CAPTION_MIN_CHARS,
  CAPTION_POSITIONS,
  CARD_BANDS,
} from '../src/overlays.js';
import { BRIEF_SECTION } from '../src/planner.js';
import { PROFILE_NAMES, RESOURCE_PROFILES, SLOT_FILE } from '../src/profiles.js';
import {
  DEFAULT_RENDERER,
  DEFAULT_RENDER_LIMIT_MS,
  DELIVERY_QUALITY,
  PREVIEW_FILE,
  PREVIEW_LONG_EDGE,
  PREVIEW_QUALITY,
} from '../src/render.js';
import { JOB_ID, JOB_STATES, STEP_STATES } from '../src/jobs.js';
import { ASPECT_RATIOS } from '../src/project.js';
import { EDITABLE_SCENE_FIELDS, updateScene } from '../src/storyboard.js';
import { VARIANT_TARGETS, VARIANTS_FILE, planVariant, readVariants } from '../src/variants.js';
import { parse, REFUSED_CONSTRUCTS, READ_CONSTRUCTS, toValue } from '../src/yaml.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const doc = read('docs/formats.md');

/** The three files a project is made of, each with one worked example. */
const FILES = ['project.yaml', 'storyboard.yaml', 'edit/rough-cut.yaml'];

/** The one worked example the tool writes rather than a person: `jobs/<job>.yaml`. */
const RECORD = 'Job record';

/**
 * The one file a person writes that a project may do without: `edit/variants.yaml`.
 *
 * Not in `FILES`, because a project is three files and `init` writes no alternates. Its section
 * carries two closed lists and one example, so it is read the way an engine reads it - the tables
 * against the lists, the example against `readVariants` and `planVariant`.
 */
const VARIANTS = 'Variants';

/**
 * The one worked example that lives in a directory of its own: `brands/<name>.yaml`.
 *
 * Not in `FILES`, for the reason `VARIANTS` is not: a project is three files and `init` writes no kit.
 * Its section carries the blocks a kit is written in and one example, and the example is held the way
 * the engine holds a kit - written through `writeBrandKit`, read back through `readBrandKit`.
 */
const BRANDS = 'Brands';

/**
 * The keys a step may say beyond `id` and `state`, in the order the record writes them.
 *
 * `stepEntry` in `src/jobs.js` names this list itself and drops the ones that say nothing, so the
 * doc's "takes no line when absent" is a claim about that order rather than a shape invented here.
 */
const STEP_KEYS = ['backend', 'model', 'software', 'path', 'bytes', 'reason', 'settings'];

/** The text of one `## ` section, up to the next one. */
function section(heading) {
  const start = doc.indexOf(`## ${heading}`);
  assert.notEqual(start, -1, `docs/formats.md has a "## ${heading}" section`);
  const body = doc.slice(start + heading.length + 3);
  const end = body.indexOf('\n## ');
  return end === -1 ? body : body.slice(0, end);
}

/** The backticked first cell of every table row, in the order the rows are written. */
function tableNames(text) {
  return [...text.matchAll(/^\|\s*`([a-z0-9_]+)`\s*\|/gm)].map((match) => match[1]);
}

/**
 * The backticked first cell of every table row, whatever the name looks like.
 *
 * `tableNames` is the snake_case case and stays strict so a table of visual types cannot quietly
 * grow a name the assembler would refuse; a ratio is `16:9`, which that pattern does not read.
 */
function tableCells(text) {
  return [...text.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)].map((match) => match[1]);
}

/**
 * The text under one `### ` subsection of a `## ` section, up to the next heading of either depth.
 *
 * One section carrying two lists - what the reader reads and what it refuses - cannot be read with a
 * single pass of `tableCells` without the two running together, so the heading splits them.
 */
function subsection(heading, name) {
  const text = section(heading);
  const start = text.indexOf(`### ${name}`);
  assert.notEqual(start, -1, `docs/formats.md has a "### ${name}" subsection under "${heading}"`);
  const rest = text.slice(start + name.length + 5);
  const end = rest.indexOf('\n##');
  return end === -1 ? rest : rest.slice(0, end);
}

/** The body of every ```yaml block, in the order the blocks are written. */
function examples(text) {
  return [...text.matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((match) => match[1]);
}

/** Write one file of a project, making the directories above it. */
function put(dir, rel, text) {
  const path = join(dir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/**
 * The keys `recordOf` returns, in the order the object literal lists them.
 *
 * Read out of `src/export.js` as bytes for the reason the `PAID` table is: `recordOf` is private, and
 * the claim being pinned is the record's shape rather than the function's call. A key that is only
 * written when the run stated it - `captions` - is spread in rather than listed, so it is a line the
 * doc states as conditional instead of a row here.
 */
function exportRecordKeys() {
  const text = read('src/export.js');
  const body = text.slice(text.indexOf('function recordOf('));
  const start = body.indexOf('return {');
  const end = body.indexOf('\n  };', start);
  return body
    .slice(start + 'return {'.length, end)
    .split('\n')
    .map((line) => line.trim())
    .map((line) => line.match(/^([a-z_]+)[,:]/)?.[1])
    .filter(Boolean);
}

/**
 * The blocks a kit is written in, in the order the file prints them.
 *
 * Read out of `src/brand.js` as bytes for the reason `exportRecordKeys` reads `src/export.js`: the
 * list is private, and what is pinned is the order the doc prints rather than a function's call.
 */
function kitFields() {
  const listed = /const KIT_FIELDS = Object\.freeze\(\[([^\]]*)\]\)/.exec(read('src/brand.js'));
  assert.ok(listed, 'src/brand.js lists the blocks a kit is written in');
  return [...listed[1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
}

/**
 * The fields a `captions` block states, and the fields of the two blocks inside it, in the order
 * `src/brand.js` prints them.
 *
 * Read as bytes for the reason `kitFields` is: the lists are private, and what is pinned is the shape the
 * doc prints - the example a person copies - rather than a function's call.
 */
function captionFields() {
  const text = read('src/brand.js');
  const keys = (body) => [...body.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  const listed = (name) => {
    const found = new RegExp(`const ${name} = Object\\.freeze\\(\\[([^\\]]*)\\]\\)`).exec(text);
    assert.ok(found, `src/brand.js lists ${name}`);
    return keys(found[1]);
  };

  return {
    block: listed('CAPTION_KEYS'),
    stroke: listed('STROKE_KEYS'),
    background: listed('BACKGROUND_KEYS'),
  };
}

/**
 * Every row of every table in a section, as its cells, in order, with the backticks taken off.
 *
 * `tableCells` reads a row's first cell because a list names one thing per row; a profile's settings
 * are a value per profile, so the row is the surface and its cells are the claim.
 */
function tableRows(text) {
  return [...text.matchAll(/^\|(.+)\|$/gm)]
    .map((match) => match[1].split('|').map((cell) => cell.trim().replace(/^`|`$/g, '')))
    .filter((cells) => !cells.every((cell) => /^:?-+:?$/.test(cell)));
}

test('the doc states the brief the planner reads', () => {
  const text = section('The brief');

  assert.ok(text.includes(BRIEF_FILE), `the section names ${BRIEF_FILE}`);
  assert.ok(text.includes(`## ${BRIEF_SECTION}`), 'the section names the heading the planner reads');
  assert.match(text, /one sentence of it is one scene/, 'a beat is a scene');
  assert.match(text, /refuses three briefs/, 'the three refusals are stated');
});

test('the doc and the module name the same visual types', () => {
  assert.deepEqual(tableNames(section('Visual types')), [...VISUAL_TYPES]);
});

test('the doc and the module name the same asset states', () => {
  assert.deepEqual(tableNames(section('Asset states')), [...ASSET_STATES]);
});

// A transition is a bare word like a visual type, but held to the module's order rather than to a
// snake_case shape: the list is the order a cut reaches them in, and `tableCells` reads it.
test('the doc and the module name the same transitions', () => {
  assert.deepEqual(tableCells(section('Transition types')), [...TRANSITIONS]);
});

test('the doc and the module name the same aspect ratios', () => {
  assert.deepEqual(tableCells(section('Aspect ratios')), [...ASPECT_RATIOS]);
});

// A backend's name is a value of its own setting, so the list is a table like the visual types are -
// and the two claims a table cannot carry have a test of their own, read as prose.
test('the doc and the module name the same backends', () => {
  assert.deepEqual(tableNames(section('Backends')), [...BACKEND_NAMES]);
});

// A driver is handed the task, so the doc has to state every leaf the engine hands one. Read from
// `settingsFor` rather than written out here: a leaf added to the engine and not to the doc fails,
// which is the direction that matters - the engine is where a leaf is added.
test('the doc states every leaf a driver is handed, where it states the driver', () => {
  const text = subsection('Backends', 'A driver').replace(/\s+/g, ' ');

  const card = Object.keys(settingsFor(null, { id: 'scene-01' }));
  assert.deepEqual(
    card,
    ['prompt', 'duration_seconds', 'resolution', 'aspect_ratio', 'fps', 'profile'],
    'the six leaves a card is described by, in the order the engine writes them',
  );

  for (const leaf of [...card, ...SHOT_LEAVES]) {
    assert.ok(text.includes(`\`${leaf}\``), `docs/formats.md names \`${leaf}\` where it states the driver`);
  }
});

// The three things a program keeps are prose rather than a list - what arrives, what it prints, and
// what it does when nothing is listening - so they are read as prose, and only where the doc states
// the driver rather than the engine.
test('the doc states the contract a driver keeps', () => {
  const text = subsection('Backends', 'A driver').replace(/\s+/g, ' ');

  assert.match(text, /one path in `argv`/, 'the task file arrives as one argument');
  assert.match(text, /`\{"fraction": 0\.5\}`/, 'progress is a fraction on a line of its own');
  assert.match(text, /writes the clip to the `output` path the task names/, 'and the asset lands where it was asked for');
  assert.match(text, /not listening is a refusal rather than a timeout/, 'a composer that is not there is a refusal');
});

// The program is printed in the doc rather than shipped in `src/`, so the one claim a copy cannot be
// checked for is that it is complete: a fence that opens and never closes renders the rest of the
// section as code, and a person copying it gets a file with the next paragraph in it.
test('the driver the doc prints is one complete program', () => {
  const text = subsection('Backends', 'A driver');
  const blocks = [...text.matchAll(/^```python\n([\s\S]*?)^```$/gm)].map((match) => match[1]);

  assert.equal(blocks.length, 1, 'the driver is printed once');

  const [program] = blocks;
  assert.match(program, /^#!\/usr\/bin\/env python3$/m, 'it starts with the line that makes it a program');
  assert.match(program, /^if __name__ == "__main__":$/m, 'and ends able to run itself');
  assert.match(program, /sys\.argv\[1\]|sys\.argv\[2\]/, 'it reads the task file it is handed');
  assert.match(program, /"fraction"/, 'it prints the fraction the run reads');
  assert.match(program, /open\(output, "wb"\)/, 'and writes the clip at the path the task names');
  assert.doesNotMatch(program, /^(import|from) (comfyui|torch|numpy|requests)/m, 'with nothing to install beside Python 3');
});


// The formats are a table of names and the ratios they fill; the delivery record is the second
// example the tool writes rather than a person, so it is read as a record the way `jobs/<job>.yaml`
// is - its keys, in the order `recordOf` returns them.
test('the doc and the module name the same export formats', () => {
  assert.deepEqual(tableNames(subsection('Exports', 'Formats')), Object.keys(EXPORT_FORMATS));
});

// The delivery list is the project list, not a subset of it. Two tables can name six shapes and still
// let one list take a ratio the other refuses, which is a cut that can be planned and cannot be
// shipped in its own shape - so the values are held against `ASPECT_RATIOS` itself, in its order, and
// a ratio added to one list alone fails here.
test('every ratio a project may state is one a delivery can fill', () => {
  assert.deepEqual(
    Object.values(EXPORT_FORMATS),
    [...ASPECT_RATIOS],
    'the formats fill the six ratios a project may state, in that list order',
  );
});

test('the doc works the delivery record in the keys recordOf writes', () => {
  assert.deepEqual(tableNames(subsection('Exports', 'The record')), exportRecordKeys());
});

test('the doc says when a delivery owes a caption file', () => {
  const text = section('Exports').replace(/\s+/g, ' ');
  assert.ok(text.includes(`<format>${CAPTION_EXTENSION}`), 'the section names the caption file');
  assert.match(text, /three absences with three meanings/);
});

// The delivery follows the project's shape when the command names none, which is the rule the
// preview already had: the section states it for `export`, `planRender` states it for the preview,
// and the two are held together here so neither can state a rule of its own.
test('the doc states the delivery default rule the preview already follows', () => {
  const text = section('Exports').replace(/\s+/g, ' ');

  assert.match(text, /drawn in the shape `project\.yaml` states/, 'the section states the rule');
  assert.match(text, /absence means the project's own/, 'and says it is the preview\'s rule');
  assert.ok(
    read('src/render.js').includes("defaults to the project's own"),
    'src/render.js states the same rule for the preview',
  );
});

/**
 * The probe half of the stub pair: it reads the argv the stub renderer kept as the film's bytes and
 * reports the frame the graph scales to and the length `-t` closes it at - what an install that drew
 * the film the plan asked for would report.
 */
const PROBE = `import { readFileSync } from 'node:fs';
const drawn = JSON.parse(readFileSync(process.argv.at(-1), 'utf8'));
const [, width, height] = /scale=(\\d+):(\\d+)/.exec(drawn[drawn.indexOf('-filter_complex') + 1]);
process.stdout.write(JSON.stringify({ streams: [{ width: Number(width), height: Number(height) }], format: { duration: drawn.at(-2) } }));
`;

/**
 * The worked example as a project `export` can deliver: the three files the doc prints, the media
 * they name, and the shape `project.yaml` states changed to the one the test is about. The renderer
 * is the stub pair `test/render.test.js` uses - the program that draws the film and the probe that
 * reads it back, both scripts `node` runs - so a delivery is a real child process with no video tool
 * installed.
 */
function deliverable(t, aspect_ratio) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-formats-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  put(
    dir,
    'project.yaml',
    examples(section('project.yaml'))[0].replace(
      'aspect_ratio: "9:16"',
      `aspect_ratio: "${aspect_ratio}"`,
    ),
  );
  put(dir, 'storyboard.yaml', examples(section('storyboard.yaml'))[0]);
  put(dir, 'edit/rough-cut.yaml', examples(section('edit/rough-cut.yaml'))[0]);
  for (const media of [
    'assets/source/feature-demo.mp4',
    'assets/audio/narration.wav',
    'assets/audio/bed-music.wav',
  ]) {
    put(dir, media, `not really media: ${media}`);
  }

  // An approval is a fact about bytes, so the scene the example says is `ready` is approved here the
  // way a person approves one, now that its file is on disk: this project states the delivery rule,
  // and a delivery waits on a scene nobody has approved.
  updateScene(dir, 'scene-02', { 'visual.status': 'ready' });

  writeFileSync(
    join(dir, 'renderer.mjs'),
    "import { writeFileSync } from 'node:fs';\n" +
      'writeFileSync(process.argv.at(-1), JSON.stringify(process.argv.slice(2)));\n',
  );
  writeFileSync(join(dir, 'probe.mjs'), PROBE);

  return {
    dir,
    renderer: {
      command: process.execPath,
      args: [join(dir, 'renderer.mjs')],
      probe: { command: process.execPath, args: [join(dir, 'probe.mjs')] },
    },
  };
}

/** The record an export wrote, read back as the data the file holds. */
const recordFile = (dir, name) =>
  toValue(parse(readFileSync(join(dir, 'exports', `${name}.yaml`), 'utf8')));

// The shape a delivery fills is the project's when no format is named, and the file it lands in is
// named after that shape - so the record of a `4:5` project says `4:5` with no format line, and the
// same project delivered as `vertical` says the name it was asked for beside `9:16` instead.
test('a delivery that names no format fills the shape the project states', async (t) => {
  const { dir, renderer } = deliverable(t, '4:5');

  const followed = await exportProject({ dir, renderer });
  assert.equal(followed.aspect_ratio, '4:5', 'the shape project.yaml states');
  assert.equal(followed.format, null, 'and no format was asked for');
  assert.equal(followed.name, 'portrait', 'the delivery is filed under the shape it fills');
  assert.equal(followed.relative, 'exports/portrait.mp4');

  const written = recordFile(dir, 'portrait');
  assert.equal(written.aspect_ratio, '4:5', 'the record says the shape the film is in');
  assert.equal('format' in written, false, 'a null is not a line the subset can write');

  const named = await exportProject({ dir, format: 'vertical', renderer });
  assert.equal(named.aspect_ratio, '9:16', 'a named format wins over the shape the project states');
  assert.equal(named.record.format, 'vertical', 'and the record keeps the name it was asked for');
  assert.equal(named.relative, 'exports/vertical.mp4');
  assert.equal(recordFile(dir, 'vertical').format, 'vertical', 'the file says which delivery it is');
});

// A profile is a name and a bundle of settings, so the doc carries two tables: the catalog, read by
// its first cell, and a value per profile, read by the row. The second is what holds the doc to
// `RESOURCE_PROFILES` - a retry count that drifted in one copy and not the other is otherwise only
// visible in a run nobody made.
test('the doc and the module name the same profiles', () => {
  assert.deepEqual(
    tableCells(subsection('Profiles', 'The profiles')),
    [...PROFILE_NAMES],
  );
});

test('the doc states each profile as the bundle the module holds', () => {
  const [head, ...rows] = tableRows(subsection('Profiles', 'The settings'));
  assert.deepEqual(head.slice(1), [...PROFILE_NAMES], 'the columns are the profiles, in order');

  const stated = Object.fromEntries(PROFILE_NAMES.map((name) => [name, {}]));
  for (const [setting, ...values] of rows) {
    values.forEach((value, index) => {
      stated[head[index + 1]][setting] = value === 'true' ? true : value === 'false' ? false : Number(value);
    });
  }

  for (const name of PROFILE_NAMES) {
    const { summary, ...bundle } = RESOURCE_PROFILES[name];
    assert.ok(summary.length > 0, `src/profiles.js summarises ${name}`);
    assert.deepEqual(stated[name], bundle, `docs/formats.md states ${name} as the module holds it`);
  }
});

test('the doc names the lock a run leaves in jobs/', () => {
  assert.ok(section('Profiles').includes(SLOT_FILE), `the section names ${SLOT_FILE}`);
});

// A log is the one file the tool writes that a person reads line by line, so the doc works one and
// the suite reads it back as a line: the events are the module's closed list, and the worked line's
// four fields are the four a line carries.
test('the doc and the module name the same log events', () => {
  assert.deepEqual(tableNames(section('Logs')), [...LOG_EVENTS]);
});

test('the doc prints a line the module would write', () => {
  const [, line] = section('Logs').match(/^```text\n([\s\S]*?)^```$/m) ?? [];
  assert.ok(line, 'the section works one line of a log');

  const [seq, event, subject, detail] = line.trim().split(/\s{2,}/);
  assert.match(seq, /^\d{2}$/, 'the number is padded to two digits');
  assert.ok(LOG_EVENTS.includes(event), `"${event}" is an event the module knows`);
  assert.equal(subject, 'scene-01', 'the third field is the subject');
  assert.match(detail, /^assets\/generated\//, 'the fourth field is the detail');
});

// One renderer, two callers, and four things the doc has to say about it: where a preview lands, how
// big it is drawn, what program and argv a render is made of, and how long a program is given before
// the run stops it. The delivery record it writes is the one claim this section must not repeat -
// `## Exports` states it, and this one names it.
test('the doc states the preview path and the program a render calls', () => {
  const text = section('Preview and render');

  assert.ok(text.includes(PREVIEW_FILE), `the section names ${PREVIEW_FILE}`);
  assert.ok(text.includes(String(PREVIEW_LONG_EDGE)), 'the section names the edge a preview draws at');
  assert.ok(text.includes(PREVIEW_QUALITY.preset), 'the section names the preview preset');
  assert.ok(text.includes(`crf ${PREVIEW_QUALITY.crf}`), 'the section names the preview crf');
  assert.ok(text.includes(DEFAULT_RENDERER), `the section names ${DEFAULT_RENDERER}`);
  assert.ok(text.includes(`crf ${DELIVERY_QUALITY.crf}`), 'the section names the delivery crf');
  assert.ok(text.includes(PROBE_PROGRAM), `the section names ${PROBE_PROGRAM}, which reads a delivery back`);
  assert.match(
    text,
    new RegExp(`within \`${DEFAULT_RENDER_LIMIT_MS / 3_600_000}\` hour`),
    'the section names the limit a render is held to',
  );
  assert.match(text.replace(/\s+/g, ' '), /within one frame at the record's rate/, 'and the measurement it holds a film to');
  assert.match(text, /## Exports/, 'the record is named where it is stated');
  assert.doesNotMatch(
    text,
    /^\|\s*`schema_version`\s*\|/m,
    'the delivery record is stated once, under `## Exports`',
  );
});

// A header that calls the doc silent about what the doc now states - or names a paid debt as the
// precedent for one it still owes - is the one claim this suite cannot otherwise see: every list
// passes, and a reader believes the comment rather than the table. Each entry is the module, the text
// its header answers to - the doc text that closed its debt, or the section it names as still owed -
// and the wording it used while the debt was open. The file is read as bytes rather than imported,
// because what is pinned is the prose.
const PAID = [
  ['src/project.js', '## Aspect ratios', /names no list/],
  ['src/jobs.js', `## ${RECORD}`, /works no example of the record/],
  ['src/backends/local.js', '## Backends', /no field for a model/],
  ['src/logs.js', 'logs/', /JOB_DIRECTORY/],
  ['src/assemble.js', 'rough-cut', /names no list|the YAML subset header/],
  ['src/profiles.js', '## Profiles', /JOB_DIRECTORY/],
  ['src/render.js', '## Preview and render', /JOB_DIRECTORY/],
  ['src/export.js', '## Exports', /JOB_DIRECTORY/],
  ['src/planner.js', '## The brief', /no section in that doc|has no section/],
];

test('no header calls a debt the doc has taken on', () => {
  for (const [file, carried, retired] of PAID) {
    const text = read(file);
    assert.doesNotMatch(text, retired, `${file} no longer says the doc names nothing`);
    assert.ok(text.includes(carried), `${file} names "${carried}", the section its header answers to`);
    assert.doesNotMatch(text, /the same debt/, `${file} borrows no paid debt as a precedent`);
  }
});

// The claim is no longer "the caller carries it" but "here is where it is stated". Read as prose
// rather than as lines - the claim is what is pinned, and a reflow is not a change - and held
// against `src/backends/select.js`, the module that reads the two leaves and refuses by their
// dotted names, so neither half can drop one alone.
test('the doc says where a local run finds its model and its program', () => {
  const text = section('Backends').replace(/\s+/g, ' ');
  const selector = read('src/backends/select.js');

  assert.match(text, /`generation\.video_backend`/, 'the section names the setting it closes');

  for (const field of ['generation.local.model.file', 'generation.local.runtime.command']) {
    assert.ok(selector.includes(field), `src/backends/select.js reads ${field} off the project`);
    assert.ok(text.includes(`\`${field}\``), `docs/formats.md names ${field}`);
  }

  assert.match(
    text,
    /a project path resolved against the directory/,
    'the weights are a project path',
  );
  assert.match(text, /a name on `PATH` or a path/, 'the program may be a name or a path');
  assert.match(
    text,
    /An explicit option wins over the file, and the file over nothing/,
    'the precedence is stated, and it is the one `localPair` keeps',
  );
  assert.match(text, /is `validate`'s question/, 'a machine without them is reported, not thrown');
  assert.match(
    text,
    new RegExp(`within \`${DEFAULT_CALL_LIMIT_MS / 3_600_000}\` hour`),
    'the section names the limit a call is held to',
  );
  assert.doesNotMatch(text, /debt/, 'the pair is no longer debt the caller carries');
});

// The record's two lists are parity here and closure in `test/jobs.test.js`, which already holds them
// frozen, ordered and free of repeats - one home for the fact rather than two suites saying it twice.
test('the doc and the module name the same step states', () => {
  assert.deepEqual(tableNames(section('Step states')), [...STEP_STATES]);
});

test('the doc and the module name the same job states', () => {
  assert.deepEqual(tableNames(section('Job states')), [...JOB_STATES]);
});

test('the ratio list is closed: six names, written width:height, no repeats, frozen', () => {
  assert.equal(ASPECT_RATIOS.length, 6, 'six aspect ratios');
  assert.ok(Object.isFrozen(ASPECT_RATIOS), 'a caller cannot append a ratio to the list');
  assert.equal(new Set(ASPECT_RATIOS).size, ASPECT_RATIOS.length, 'no ratio is listed twice');
  for (const ratio of ASPECT_RATIOS) assert.match(ratio, /^\d+:\d+$/, `${ratio} is width:height`);
});

// The reader's two lists are the widest closed list the doc carries: not a value of one setting but
// the grammar all three files are written in, which is why it is read the same way - the doc's table
// against the module's array. The names are phrases rather than snake_case identifiers, so this is
// `tableCells`' case; a table read with `tableNames` would come back empty and pass.
test('the doc and the module read the same constructs', () => {
  assert.deepEqual(tableCells(subsection('The YAML subset', 'Read')), [...READ_CONSTRUCTS]);
});

test('the doc and the module refuse the same constructs', () => {
  assert.deepEqual(tableCells(subsection('The YAML subset', 'Refused')), [...REFUSED_CONSTRUCTS]);
});

test('both construct lists are frozen, free of repeats, and never name one thing twice', () => {
  for (const list of [READ_CONSTRUCTS, REFUSED_CONSTRUCTS]) {
    assert.ok(Object.isFrozen(list), 'a caller cannot append a construct to the list');
    assert.equal(new Set(list).size, list.length, 'no construct is listed twice');
    for (const name of list) assert.match(name, /^[a-z][a-z0-9 ,'-]*$/, `${name} is lowercase words`);
  }
  assert.deepEqual(
    READ_CONSTRUCTS.filter((name) => REFUSED_CONSTRUCTS.includes(name)),
    [],
    'a construct is read or refused, never both',
  );
});

test('both lists are closed: seven names each, no repeats, frozen against a caller', () => {
  assert.equal(VISUAL_TYPES.length, 7, 'seven visual types');
  assert.equal(ASSET_STATES.length, 7, 'seven asset states');
  for (const list of [VISUAL_TYPES, ASSET_STATES]) {
    assert.ok(Object.isFrozen(list), 'a caller cannot append a name to the list');
    assert.equal(new Set(list).size, list.length, 'no name is listed twice');
    for (const name of list) assert.match(name, /^[a-z][a-z0-9_]*$/, `${name} is snake_case`);
  }
});

test('the doc states the schema version the module exports', () => {
  const stated = /^Schema version: `(\d+)`$/m.exec(doc);
  assert.ok(stated, 'the doc states the schema version on a line of its own');
  assert.equal(Number(stated[1]), SCHEMA_VERSION);
});

// The number is half of it. The other half is what a reader does with a version it does not know,
// and which of the three cases is not a refusal at all - a person who meets the refusal has to be
// able to read it as a rule rather than as the tool having broken.
test('the doc says what a reader does with a version this build does not read', () => {
  const text = doc
    .slice(doc.indexOf('Schema version:'), doc.indexOf('## The brief'))
    .replace(/\s+/g, ' ');
  const version = String(SCHEMA_VERSION);

  assert.match(text, new RegExp(`stating a version above \`${version}\` is refused`), 'a newer file is refused');
  assert.match(text, /both numbers in the sentence/, 'and the refusal names both of them');
  assert.match(text, /filled forward/, 'an older one is read, not refused');
  assert.match(text, /no `schema_version` at all/, 'absence is stated as its own case');
  assert.match(text, new RegExp(`read as version \`${version}\``), 'and it reads as the version this build writes');
  assert.match(text, /converted .{0,20}on the way in|is converted\s+to frames on the way in/, 'the cut is the one unit a version moved');
  assert.ok(
    read('src/project.js').includes('versionRefusal'),
    'the reader the doc describes is the one in the tree',
  );
});

// The two files that carry a revision print it in the same place - under the version, where a reader
// looks for which writing of the file it is holding - and each section says what moves the number
// and what a refusal means. Without that, a `revision: 3` in a worked example reads as decoration.
test('the doc states the revision both writers keep, where they print it', () => {
  for (const file of ['storyboard.yaml', 'edit/rough-cut.yaml']) {
    const record = toValue(parse(examples(section(file))[0]));

    assert.deepEqual(
      Object.keys(record).slice(0, 2),
      ['schema_version', 'revision'],
      `${file} states its revision on the second line`,
    );
    assert.ok(Number.isInteger(record.revision), `${file} states a whole revision`);
    assert.ok(section(file).includes('`revision`'), `the section says what ${file}'s revision is`);
  }

  const cut = section('edit/rough-cut.yaml').replace(/\s+/g, ' ');
  assert.match(cut, /naming a revision the file has moved past/, 'the cut states what a refusal is');
  assert.match(cut, /`assemble` writes no revision/, 'and why a rebuilt cut states none');

  const storyboard = section('storyboard.yaml').replace(/\s+/g, ' ');
  assert.match(storyboard, /states the number back/, 'the storyboard says a caller names what it read');
});

test('the doc works one example of each file, one of the record and one of a kit', () => {
  assert.equal(examples(doc).length, FILES.length + 3, 'the lede adds no yaml block of its own');
  for (const file of FILES) {
    assert.equal(examples(section(file)).length, 1, `docs/formats.md works one ${file} example`);
  }
  assert.equal(examples(section(VARIANTS)).length, 1, 'docs/formats.md works one variants file');
  assert.equal(examples(section(BRANDS)).length, 1, 'docs/formats.md works one kit');
  assert.equal(examples(section(RECORD)).length, 1, 'docs/formats.md works one job record');
});

test('the doc works the record in the shape writeJob writes it', () => {
  const [block] = examples(section(RECORD));
  const record = toValue(parse(block));

  assert.deepEqual(
    Object.keys(record),
    ['schema_version', 'job', 'state', 'steps'],
    'the four keys a record always has, in the order the file writes them',
  );
  assert.equal(record.schema_version, SCHEMA_VERSION);
  assert.match(record.job, JOB_ID, 'a job is a file name, and the record names one');
  assert.ok(JOB_STATES.includes(record.state), `${record.state} is a job state`);

  for (const step of record.steps) {
    assert.deepEqual(Object.keys(step).slice(0, 2), ['id', 'state'], 'a step names itself first');
    for (const key of Object.keys(step).slice(2)) {
      assert.ok(STEP_KEYS.includes(key), `"${key}" is not a key the record writes on a step`);
    }
    assert.ok(STEP_STATES.includes(step.state), `${step.state} is a step state`);
  }

  const [worked, untouched] = record.steps;
  assert.ok(Object.keys(worked).length > 2, 'the worked step carries the optional keys');
  assert.deepEqual(Object.keys(untouched), ['id', 'state'], 'a step nothing ran for is two lines');
  assert.doesNotMatch(block, /\b(?:null|undefined)\b/, 'nothing absent is written as a word');
});

test('the doc tells the three files a person writes apart from the record the tool writes', () => {
  assert.match(section(RECORD), /`jobs\/<job>\.yaml`/, 'the record says where it lives');
  assert.match(section(RECORD), /The tool writes it and a person reads it/, 'and who writes it');
  for (const file of FILES) {
    assert.doesNotMatch(section(file), /The tool writes it/, `the doc does not hand ${file} to the tool`);
  }
});

test('the doc and the module name the same variant targets', () => {
  assert.deepEqual(
    tableCells(subsection(VARIANTS, 'The targets')),
    [...VARIANT_TARGETS],
    'the roles a variant may name by role, in the order the module lists them',
  );
});

test('the doc and the module name the same editable scene fields', () => {
  assert.deepEqual(
    tableCells(subsection(VARIANTS, 'The fields')),
    [...EDITABLE_SCENE_FIELDS],
    'a variant changes what an edit may change, and no field a scene id holds',
  );
});

test('the doc says where a variant lives and what a missing target is', () => {
  const text = section(VARIANTS);

  assert.ok(text.includes(VARIANTS_FILE), `the section names ${VARIANTS_FILE}`);
  assert.match(text, /`id` is not on the list and no variant may change it/, 'a scene id is no edit');
  assert.match(text, /`variant-target-missing`/, 'the doc names the finding a lost scene raises');
  assert.match(text.replace(/\s+/g, ' '), /is reported rather than refused/, 'and calls it a report');
  assert.ok(
    read('src/variants.js').includes('variant-target-missing'),
    'the engine raises the code the doc names',
  );
});

// The one worked example that is not one of `FILES`: written into a project the way a person writes
// it, then read and applied by the engine that takes it. A shape that parses but names a scene no
// storyboard holds would fail here rather than in someone's project.
test('the variants file the doc prints is one the engine reads and applies', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-formats-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  put(dir, 'project.yaml', examples(section('project.yaml'))[0]);
  put(dir, 'storyboard.yaml', examples(section('storyboard.yaml'))[0]);
  put(dir, VARIANTS_FILE, examples(section(VARIANTS))[0]);

  const held = readVariants({ dir });
  assert.equal(held.relative, VARIANTS_FILE, 'the file it read is the one the doc names');
  assert.deepEqual(Object.keys(held.variants), ['alt-hook', 'short-cta'], 'the names it holds');

  const planned = planVariant({ dir, name: 'alt-hook' });
  assert.deepEqual(planned.findings, [], 'every target the example names is one the storyboard holds');
  assert.equal(planned.ok, true);
  assert.deepEqual(
    planned.changes,
    [
      { scene: 'scene-01', field: 'narration' },
      { scene: 'scene-02', field: 'duration_seconds' },
    ],
    'a role names a scene by position, an id the scene it names',
  );
  assert.equal(planned.storyboard.scenes[0].narration, 'Meet a calmer inbox.');
  assert.equal(planned.storyboard.scenes[1].duration_seconds, 9);
  assert.equal(planned.storyboard.scenes.at(-1).duration_seconds, 4, 'a scene the variant skips');
});

// The kit's section is what a person copies a kit out of, so it is held the way the engine holds one:
// the constants name where the file lives and what it may state, and the blocks print in the order the
// writer prints them - `KIT_FIELDS`' order, read from the module rather than restated here.
test('the doc says where a kit lives and what a kit may state', () => {
  const text = section(BRANDS);

  assert.ok(
    text.includes(`\`${BRAND_DIRECTORY}/<name>${KIT_EXTENSION}\``),
    'the section names the file a kit is, as the two constants spell it',
  );
  for (const name of ['DEFAULT_KIT', 'COLOR_ROLES', 'COLOR_PATTERN', 'KIT_FIELDS']) {
    assert.ok(text.includes(`\`${name}\``), `the section names ${name}, the constant it answers to`);
  }
  for (const role of COLOR_ROLES) {
    assert.ok(text.includes(`\`${role}\``), `the section names the ${role} role`);
  }
  assert.match(
    text.replace(/\s+/g, ' '),
    /is reported rather than stored/,
    'a role outside the list is a report, not a swatch',
  );
  assert.ok(
    read('src/brand.js').includes('brand-color-invalid'),
    'the finding the section names is the one the engine raises',
  );
});

// The newest block a kit may state, held from both ends: the example under `### The file` states every
// field `src/brand.js` accepts, in the order the writer prints them, and the section names the places a
// caption sits in the order `src/overlays.js` holds them - so a field or a name added to one and not to
// the other fails here rather than in someone's project.
test('the doc states every field a caption theme may carry, and every place it may sit', () => {
  const fields = captionFields();
  const theme = subsection(BRANDS, 'The caption theme');
  const [example] = examples(section(BRANDS));
  const carried = toValue(parse(example)).captions;

  assert.deepEqual(Object.keys(carried), fields.block, 'the example states every field a theme may carry');
  assert.deepEqual(Object.keys(carried.stroke), fields.stroke, 'the stroke states its own');
  assert.deepEqual(Object.keys(carried.background), fields.background, 'and so does the box');

  assert.deepEqual(
    tableCells(theme).filter((cell) => CAPTION_POSITIONS.includes(cell)),
    [...CAPTION_POSITIONS],
    'the three places, in the order `src/overlays.js` holds them',
  );
  for (const [position, band] of Object.entries(CAPTION_BANDS)) {
    const row = tableRows(theme).find((cells) => cells[0] === position);
    assert.ok(row, `the section states the band ${position} resolves to`);
    assert.ok(
      row[1].includes(String(band.top)) && row[1].includes(String(band.bottom)),
      `${position} is the band the module holds: ${band.top} to ${band.bottom}`,
    );
  }
  for (const name of ['CAPTION_POSITIONS', 'CAPTION_BANDS', 'CAPTION_RANGES', 'brand-caption-invalid']) {
    assert.ok(theme.includes(name), `the section names ${name}, the name it answers to`);
  }
  for (const [field, range] of Object.entries(CAPTION_RANGES)) {
    assert.ok(
      theme.replace(/\s+/g, ' ').includes(`\`${range.min}\` and \`${range.max}\``),
      `the section states the range ${field} is held to, ${range.min} to ${range.max}`,
    );
  }
});

// The section a reader who wants their captions somewhere else in the frame needs: what a caption is,
// what decides its size, and which scripts a line may break inside - stated rather than discovered.
test('the doc states what a caption says, and the scripts a line breaks inside', () => {
  const text = section('Captions').replace(/\s+/g, ' ');

  for (const name of ['CAPTION_LINE_HEIGHT', 'CAPTION_MIN_CHARS', 'CAPTION_MAX_CHARS']) {
    assert.ok(text.includes(name), `the section names ${name}`);
  }
  assert.ok(text.includes(String(CAPTION_LINE_HEIGHT)), 'and the line height the module holds');
  assert.ok(text.includes(String(CAPTION_MIN_CHARS)), 'the floor a line is wrapped to');
  assert.ok(text.includes(String(CAPTION_MAX_CHARS)), 'and the ceiling that floor is drawn from');
  assert.ok(text.includes('overlay-overflow') && text.includes('word-too-long'), 'the two findings');
  assert.ok(text.includes('output.subtitles'), 'and where the sidecar comes from');
  assert.match(text, /never broken mid-word/, 'a line is not split');

  // The scripts a line may break inside are a closed list in the module, so the section is held to the
  // list rather than to a sentence: a script added to the wrap and left out of the doc fails here.
  for (const script of Object.keys(BREAK_SCRIPTS)) {
    assert.ok(text.includes(script), `the section names ${script}, which a line may break inside`);
  }
  assert.ok(text.includes('BREAK_SCRIPTS'), 'and names the list it is read from');
  assert.match(text, /full-width glyph.*costs two/, 'a wide glyph is stated as the two columns it costs');
  assert.match(text, /Korean/, 'and the script that reads as an omission is said to break at its spaces');
});

// A scene a template writes states both the words to show and the words to say, so the section says
// where the card goes: every row of `CARD_BANDS`, with the caption position it is derived from.
test('the doc says where a card is drawn when a caption is drawn too', () => {
  const text = section('Captions');
  const rows = tableRows(text);

  for (const [position, room] of Object.entries(CARD_BANDS)) {
    const name = position === 'none' ? 'captions off' : position;
    const row = rows.find((cells) => cells[0] === name);

    assert.ok(row, `the section states the room a card gets at ${name}`);
    assert.ok(
      row[1].includes(String(room.top)) && row[1].includes(String(room.bottom)),
      `${name} is the room the module holds: ${room.top} to ${room.bottom}`,
    );
  }

  assert.ok(text.includes('CARD_BANDS'), 'the section names the table it answers to');
  assert.match(
    text.replace(/\s+/g, ' '),
    /never be printed through/,
    'and why a card and a caption have a place each',
  );
});

test('the doc works a kit in the blocks the module writes, in its order', () => {
  const [block] = examples(section(BRANDS));
  assert.ok(block, 'the section works one example of a kit');

  assert.deepEqual(
    Object.keys(toValue(parse(block))),
    kitFields(),
    'the blocks a kit is written in, in the order the file prints them',
  );
});

// The one worked example held from both ends: written through `writeBrandKit` it is the text the doc
// prints, byte for byte, and read back through `readBrandKit` it is the tree the example states. A
// shape that reads well but names a block the engine does not write fails here rather than in someone's
// project - the same promise the variants example keeps through `planVariant`.
test('the kit the doc prints is one the engine writes and reads back', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-formats-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  put(dir, 'project.yaml', examples(section('project.yaml'))[0]);

  const [block] = examples(section(BRANDS));
  const written = writeBrandKit({ dir, kit: toValue(parse(block)) });

  assert.equal(
    written.relative,
    `${BRAND_DIRECTORY}/${DEFAULT_KIT}${KIT_EXTENSION}`,
    'a kit written without a name lands in the file the doc prints',
  );
  assert.equal(
    readFileSync(written.path, 'utf8'),
    block,
    'the text the doc prints is the text the engine writes',
  );

  const held = readBrandKit({ dir });
  assert.equal(held.relative, written.relative, 'the file it read is the one the doc names');
  assert.deepEqual(held.kit, toValue(parse(block)), 'the tree the example states, read back by name');

  // What the example states, held to the lists rather than to a second copy of its values: every role
  // a renderer tints, in the one form it can draw, and the paths a project-relative file is named by.
  assert.equal(
    Object.keys(held.kit.colors).length,
    COLOR_ROLES.length,
    'the example states every role a kit may tint',
  );
  for (const role of COLOR_ROLES) {
    assert.match(held.kit.colors[role], COLOR_PATTERN, `${role} is a #rrggbb colour`);
  }
  assert.match(held.kit.logo, /^assets\//, 'a logo is a project-relative path');
  assert.ok(held.kit.fonts.length > 0, 'the example names a font');
  for (const font of held.kit.fonts) {
    assert.equal(typeof font.family, 'string', 'a font names the family it is drawn in');
    assert.match(font.path, /^assets\//, 'and the project-relative path its file is at');
  }
  assert.equal(typeof held.kit.end_card.text, 'string', 'the card states the words it closes on');
  assert.ok(held.kit.end_card.held_seconds > 0, 'and a length in seconds, not a string');
});

// Read over the three files a person writes, and only those: a record's own `state` is a job state
// and its steps' states are step states, so the record has its own checks above rather than being
// compared against the visual types and the asset states.
test('every worked example uses a documented type and state', () => {
  const found = FILES.flatMap((file) => examples(section(file)))
    .flatMap((body) => [...body.matchAll(/^\s*(type|status):\s*([a-z0-9_]+)\s*$/gm)]);
  assert.ok(found.length >= 4, 'the storyboard example names types and states');
  for (const [, key, name] of found) {
    const closed = key === 'type' ? VISUAL_TYPES : ASSET_STATES;
    assert.ok(closed.includes(name), `"${name}" is not one of the documented ${key} names`);
  }
});

test('no worked example embeds media', () => {
  for (const body of examples(doc)) {
    assert.doesNotMatch(body, /base64|data:/i, 'media is referenced by path, never carried in a text file');
  }
});

test('the doc is product documentation: it names no local record', () => {
  assert.doesNotMatch(doc, /rundown|clipspindle-local|clinerules|github\/skills/i);
});
