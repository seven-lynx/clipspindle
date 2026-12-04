// The changelog is the one tracked file that claims what each commit did, so the gate reads it: a
// bullet that names no commit, a hash claimed twice, an entry citing a test that is not there, or a
// line past the house length all fail here rather than in review.
//
// It reads tracked files only - `CHANGELOG.md` and the `test/*.test.js` names inside it - so CI
// needs nothing local. The check that compares the entries against `git log` needs git, so it stays
// outside this file: the gate stays static, and a clone with a shallow history still runs it.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const exists = (rel) => existsSync(new URL(`../${rel}`, import.meta.url));

const ENTRY = /^- \*\*([0-9a-f]{7,40}|pending)\*\* · (\d{4}-\d{2}-\d{2}) · \S/;
const GROUP = /^### (\d\. .+|Baseline)$/;
const PROOF = /Proved by\s+`(test\/[\w.-]+\.test\.js)`/;

const text = read('CHANGELOG.md');

/**
 * The entries in file order, each with the group it sits under and the lines it wraps onto. Blocks
 * are cut on the bullet rather than the line, so an entry can be reflowed without reading as two.
 */
function entries(source) {
  const found = [];
  let group = null;
  let lines = null;
  for (const line of source.split(/\r\n|\n|\r/)) {
    if (GROUP.test(line)) {
      [, group] = /^### (.+)$/.exec(line);
      lines = null;
    } else if (line.startsWith('#')) {
      group = null;
      lines = null;
    } else if (line.startsWith('- **')) {
      lines = [line];
      found.push({ group, lines });
    } else if (lines) {
      lines.push(line);
    }
  }
  return found;
}

test('the changelog opens with the title and the rule it keeps', () => {
  assert.match(text, /^# Changelog$/m, 'the title is the first thing in it');
  assert.match(text, /Every commit lands here/, 'the rule is stated, not left to be inferred');
  assert.match(text, /newest first/, 'the order is stated the same way');
});

test('every commit gets an entry, and the backfill is in it', () => {
  const found = entries(text);
  assert.ok(found.length >= 17, `the history is recorded, not sampled: ${found.length} entries`);
  for (const { lines } of found) {
    assert.match(lines[0], ENTRY, `not an entry: ${lines[0].slice(0, 70)}`);
  }
});

test('an entry waiting for its hash is the newest of its group, and there is at most one', () => {
  const found = entries(text);
  const pending = found.filter(({ lines }) => /^- \*\*pending\*\*/.test(lines[0]));
  assert.ok(pending.length <= 1, 'one commit lands at a time, so one entry waits at a time');
  if (pending.length === 1) {
    // `Cross-cutting` is pinned above the phases by the group order below, so "newest" is measured
    // inside the entry's own group: the top of its phase, with no older entry of that phase above
    // it. Comparing against the first entry of the whole file would only ever accept a
    // cross-cutting commit, which is a rule no phase can keep.
    const [entry] = pending;
    const above = found.slice(0, found.indexOf(entry)).filter((other) => other.group === entry.group);
    assert.deepEqual(above, [], 'the newest entry of its group is the one that has no hash yet');
  }
});

test('a hash is claimed by one entry, and by no two', () => {
  const hashes = entries(text)
    .map(({ lines }) => /^- \*\*([0-9a-f]+)\*\*/.exec(lines[0])?.[1])
    .filter((hash) => hash !== undefined);
  assert.equal(new Set(hashes).size, hashes.length, 'two entries are naming one commit');
});

test('the groups run newest first, and so do the dates inside them', () => {
  const groups = [...text.matchAll(/^### (.+)$/gm)].map((match) => match[1]);
  assert.ok(groups.length > 0, 'the file is grouped, not one flat list');

  const numbered = groups.filter((name) => /^\d/.test(name)).map((name) => Number(name[0]));
  assert.deepEqual(
    numbered,
    [...numbered].sort((a, b) => b - a),
    'the newest phase opens the file',
  );
  if (groups.includes('Cross-cutting')) {
    assert.ok(
      groups.indexOf('Cross-cutting') < groups.findIndex((name) => /^\d/.test(name)),
      'what serves the repository rather than a phase sits above the phases',
    );
  }
  if (groups.includes('Baseline')) {
    assert.equal(groups.at(-1), 'Baseline', 'what the tree was carved from is the last group');
  }

  for (const group of groups) {
    const dates = entries(text)
      .filter((entry) => entry.group === group)
      .map(({ lines }) => /^- \*\*[^*]+\*\* · (\d{4}-\d{2}-\d{2})/.exec(lines[0])[1]);
    assert.deepEqual(dates, [...dates].sort().reverse(), `"${group}" is oldest last`);
  }
});

test('every entry says what proves it, and that proof is in the tree', () => {
  for (const { lines } of entries(text)) {
    const proof = PROOF.exec(lines.join(' '));
    assert.ok(proof, `an entry with nothing to run is a claim: ${lines[0].slice(0, 70)}`);
    assert.ok(exists(proof[1]), `${proof[1]} is cited and is not here`);
  }
});

test('the changelog keeps the house line length and a clean edge', () => {
  // Either line ending: `core.autocrlf` makes the working tree CRLF on Windows and CI sees LF.
  const lines = text.split(/\r\n|\n|\r/);
  assert.deepEqual(
    lines.filter((line) => line.length > 100),
    [],
    'a line past 100 columns wraps',
  );
  assert.deepEqual(
    lines.filter((line) => line !== line.trimEnd()),
    [],
    'no trailing whitespace',
  );
  assert.ok(text.endsWith('\n'), 'the file ends with a newline');
});
