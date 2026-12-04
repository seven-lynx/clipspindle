// The two halves of one fact. `docs/formats.md` is what a person reads; `src/formats.js` - and the
// module that enforces a closed list the doc also carries - is what a caller checks against. This
// suite fails when they disagree - a name the module has and the doc forgot, or a name the doc has
// and the module never heard of - so neither copy can drift alone.
//
// The doc is parsed, not restated: the tables are the surface, and their row order is the order the
// module exports, because both lists are written in the order a scene moves through them.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { ASSET_STATES, SCHEMA_VERSION, VISUAL_TYPES } from '../src/formats.js';
import { ASPECT_RATIOS } from '../src/project.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const doc = read('docs/formats.md');

/** The three files a project is made of, each with one worked example. */
const FILES = ['project.yaml', 'storyboard.yaml', 'edit/rough-cut.yaml'];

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

/** The body of every ```yaml block, in the order the blocks are written. */
function examples(text) {
  return [...text.matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((match) => match[1]);
}

test('the doc and the module name the same visual types', () => {
  assert.deepEqual(tableNames(section('Visual types')), [...VISUAL_TYPES]);
});

test('the doc and the module name the same asset states', () => {
  assert.deepEqual(tableNames(section('Asset states')), [...ASSET_STATES]);
});

test('the doc and the module name the same aspect ratios', () => {
  assert.deepEqual(tableCells(section('Aspect ratios')), [...ASPECT_RATIOS]);
});

test('the ratio list is closed: six names, written width:height, no repeats, frozen', () => {
  assert.equal(ASPECT_RATIOS.length, 6, 'six aspect ratios');
  assert.ok(Object.isFrozen(ASPECT_RATIOS), 'a caller cannot append a ratio to the list');
  assert.equal(new Set(ASPECT_RATIOS).size, ASPECT_RATIOS.length, 'no ratio is listed twice');
  for (const ratio of ASPECT_RATIOS) assert.match(ratio, /^\d+:\d+$/, `${ratio} is width:height`);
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

test('the doc works exactly one example of each file', () => {
  assert.equal(examples(doc).length, FILES.length, 'the lede adds no yaml block of its own');
  for (const file of FILES) {
    assert.equal(examples(section(file)).length, 1, `docs/formats.md works one ${file} example`);
  }
});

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
