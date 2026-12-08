// `docs/formats.md` is the corpus and the specification: the worked examples of a project file, the
// variants file, a kit and the record a run leaves are what a file looks like, so they are what the
// reader must read and the writer must print back character for character. The doc is parsed here
// rather than restated, the way `test/formats.test.js` parses it - if an example changes, this suite
// follows it without an edit.
//
// The rest is the other half of the promise: the subset is closed, and a construct outside it is
// refused with the line that carried it, never guessed at and never silently rewritten.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { YamlError, fromValue, parse, stringify, toValue } from '../src/yaml.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const doc = read('docs/formats.md');

/** The body of every ```yaml block in the doc, in the order the blocks are written. */
const examples = () => [...doc.matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((match) => match[1]);

test('every worked example is written back byte for byte', () => {
  const blocks = examples();
  assert.equal(
    blocks.length,
    6,
    'one example of each project file, the variants file, a kit and the record a run writes',
  );
  for (const block of blocks) {
    assert.ok(block.endsWith('\n'), 'an example ends with a newline, as a file does');
    assert.equal(stringify(parse(block)), block);
  }
});

test('the examples read as typed values, in the order the file lists the keys', () => {
  const [project, storyboard, roughCut] = examples().map((block) => toValue(parse(block)));

  assert.equal(project.schema_version, 2);
  assert.equal(project.title, 'Spring feature launch');
  assert.equal(project.target_duration_seconds, 30);
  assert.deepEqual(Object.keys(project.output), ['aspect_ratio', 'resolution', 'fps', 'subtitles']);
  assert.equal(project.output.aspect_ratio, '9:16');
  assert.equal(project.output.fps, 24, 'a whole number is a number, not a string');
  assert.equal(project.output.subtitles, true, '`true` is a boolean, not a string');
  assert.equal(project.review.require_approval_before_final_export, true);

  assert.equal(storyboard.scenes.length, 3);
  assert.equal(storyboard.scenes[0].duration_seconds, 5);
  assert.equal(storyboard.scenes[0].visual.type, 'generated_video');
  assert.equal(storyboard.scenes[1].visual.status, 'ready');
  assert.deepEqual(
    Object.keys(storyboard.scenes[0]),
    ['id', 'duration_seconds', 'purpose', 'narration', 'on_screen_text', 'visual'],
    'a scene reads in the order it was written',
  );

  assert.equal(roughCut.storyboard, 'storyboard.yaml');
  assert.equal(roughCut.fps, 24, 'the rate the cut counts its frames at is a number too');
  assert.equal(roughCut.scenes[2].start_frame, 288, 'and a start is a whole frame, not a decimal time');
  assert.equal(roughCut.audio.music_gain_db, -18, 'a negative number keeps its sign');
  assert.equal(roughCut.captions.enabled, true);
});

/**
 * One row per construct the header of `src/yaml.js` refuses, with the line that has to be named.
 * Every row is a file a person could plausibly write, and every refusal is the module's answer.
 */
const REFUSED = [
  { name: 'tab indentation', text: 'a:\n\tb: 1\n', line: 2, message: /tab indentation/ },
  { name: 'a flow mapping', text: 'a: {b: 1}\n', line: 1, message: /flow mapping/ },
  { name: 'a flow sequence', text: 'a: [1, 2]\n', line: 1, message: /flow sequence/ },
  { name: 'a block scalar', text: 'a: |\n  text\n', line: 1, message: /block scalar/ },
  { name: 'an anchor', text: 'a: &anchor\n', line: 1, message: /anchor/ },
  { name: 'an alias', text: 'a: *alias\n', line: 1, message: /alias/ },
  { name: 'a tag', text: 'a: !tag x\n', line: 1, message: /tag/ },
  { name: 'a document marker', text: '---\na: 1\n', line: 1, message: /document marker/ },
  { name: 'an explicit key', text: 'a: ? b\n', line: 1, message: /explicit key/ },
  { name: 'a duplicate key', text: 'a: 1\na: 2\n', line: 2, message: /already in this block/ },
  { name: 'a key with no block', text: 'a:\n', line: 1, message: /no value and no indented block/ },
  { name: 'null', text: 'a: null\n', line: 1, message: /null is outside the subset/ },
  { name: 'a comment after a value', text: 'a: 1 # note\n', line: 1, message: /comment after a value/ },
  { name: 'two spaces after the colon', text: 'a:  1\n', line: 1, message: /exactly one space/ },
  { name: 'an unterminated quote', text: 'a: "b\n', line: 1, message: /unterminated double-quoted/ },
  { name: 'an unknown escape', text: 'a: "b\\q"\n', line: 1, message: /is not one the subset reads/ },
  { name: 'content after a closing quote', text: 'a: "b" c\n', line: 1, message: /after a closing quote/ },
  { name: 'a number the writer would round', text: 'a: 1.0\n', line: 1, message: /would print "1"/ },
  { name: 'trailing whitespace', text: 'a: 1 \n', line: 1, message: /trailing whitespace/ },
  { name: 'a misaligned block', text: 'a:\n  b: 1\n   c: 2\n', line: 3, message: /does not line up/ },
  { name: 'a line that is not a key', text: 'a: 1\nnope\n', line: 2, message: /"key: value"/ },
];

test('a construct outside the subset is refused, naming the line that carried it', () => {
  for (const { name, text, line, message } of REFUSED) {
    assert.throws(
      () => parse(text),
      (error) => {
        assert.ok(error instanceof YamlError, `${name} raises a YamlError`);
        assert.equal(error.line, line, `${name} names line ${line}`);
        assert.match(error.message, message);
        assert.match(error.message, new RegExp(`^line ${line}: `), `${name} leads with its line`);
        return true;
      },
    );
  }
});

test('a refusal is an error, not a status: nothing is returned for the caller to use', () => {
  assert.throws(() => parse('a: {b: 1}\n'), YamlError);
  assert.throws(() => parse('a: 1\na: 2\n'), YamlError);
});

test('a plain value is written in the layout the doc demonstrates', () => {
  assert.equal(
    stringify({
      schema_version: 1,
      title: 'Spring feature launch',
      output: { aspect_ratio: '9:16', fps: 24, subtitles: true },
    }),
    [
      'schema_version: 1',
      'title: "Spring feature launch"',
      'output:',
      '  aspect_ratio: "9:16"',
      '  fps: 24',
      '  subtitles: true',
      '',
    ].join('\n'),
  );
  assert.equal(
    stringify({
      scenes: [
        { id: 'scene-01', duration_seconds: 5, visual: { type: 'generated_video', status: 'planned' } },
      ],
    }),
    [
      'scenes:',
      '  - id: scene-01',
      '    duration_seconds: 5',
      '    visual:',
      '      type: generated_video',
      '      status: planned',
      '',
    ].join('\n'),
  );
});

test('a string is quoted only where a bare word would be read back as something else', () => {
  assert.equal(
    stringify({
      plain: 'scene-01',
      keyword: 'true',
      ratio: '9:16',
      empty: '',
      negative: '-18',
      path: 'assets/graphics/brand/',
    }),
    [
      'plain: scene-01',
      'keyword: "true"',
      'ratio: "9:16"',
      'empty: ""',
      'negative: "-18"',
      'path: assets/graphics/brand/',
      '',
    ].join('\n'),
  );
});

test('a tree built from data prints what the same value prints', () => {
  const value = { title: 'x', scenes: [{ id: 'scene-01', duration_seconds: 5 }] };
  assert.equal(stringify(fromValue(value)), stringify(value));
  assert.deepEqual(toValue(fromValue(value)), value);
});

test('reading what the writer wrote writes the same text again', () => {
  const once = stringify({ title: 'x', nested: { list: [1, 2] }, flags: { on_by_default: true } });
  assert.equal(stringify(parse(once)), once);
  assert.equal(stringify(toValue(parse(once))), once);
});

test('a file written on Windows is read the same and written with one line ending', () => {
  assert.equal(stringify(parse('a: 1\r\nb: 2\r\n')), 'a: 1\nb: 2\n');
});

test('changing a scene status moves exactly one line', () => {
  const block = examples()[1];
  const tree = parse(block);
  const scenes = tree.body.entries.find((entry) => entry.key.value === 'scenes').value;
  const visual = scenes.items[0].value.entries.find((entry) => entry.key.value === 'visual').value;
  visual.entries.find((entry) => entry.key.value === 'status').value.value = 'queued';

  const before = block.split('\n');
  const after = stringify(tree).split('\n');
  assert.equal(after.length, before.length, 'no line was added or removed');
  const moved = before.map((line, at) => (line === after[at] ? null : at)).filter((at) => at !== null);
  assert.deepEqual(moved.map((at) => after[at]), ['      status: queued']);
});

test('a comment and a blank line survive a change', () => {
  const text = [
    '# the project',
    'title: "x"',
    '',
    '# the output',
    'output:',
    '  fps: 24',
    '',
    'style:',
    '  caption_theme: "brand"',
    '',
  ].join('\n');
  const tree = parse(text);
  tree.body.entries[1].value.entries[0].value.value = 30;
  assert.equal(stringify(tree), text.replace('fps: 24', 'fps: 30'));
});

test('a collection with no members is refused rather than written as an empty flow form', () => {
  assert.throws(() => stringify({ scenes: [] }), /an empty sequence has no form/);
  assert.throws(() => stringify({ output: {} }), /an empty mapping has no form/);
  assert.throws(() => stringify({ title: null }), /null and undefined have no form/);
});

