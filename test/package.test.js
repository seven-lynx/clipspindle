// The gate every build turn runs, and the one test a clone can run on its own: it names only
// files that are tracked, so CI has everything it needs and nothing local is required.
//
// `node --test` exits 1 when it finds no test file at all, so this is also what keeps
// `npm test` meaningful from the first commit instead of green by absence.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const exists = (rel) => existsSync(new URL(`../${rel}`, import.meta.url));

test('the package is an ESM node project', () => {
  const doc = JSON.parse(read('package.json'));
  assert.equal(doc.name, 'clipspindle');
  assert.equal(doc.type, 'module');
  assert.match(doc.engines.node, />=\s*22/);
  assert.equal(doc.scripts.test, 'node --test');
});

test('the README opens with the product name and says what it is', () => {
  const text = read('README.md');
  assert.match(text, /^# ClipSpindle$/m, 'the README opens with a title');
  assert.match(text, /local-first/, 'the README says what the tool is');
});

test('the working tree is not the record: nothing tracked names the plan tool', () => {
  const text = read('.gitignore');
  assert.match(text, /^node_modules\/$/m);
  assert.doesNotMatch(text, /rundown/i, 'a tracked file must not name the local record');
});

// The README is the front page of a published repository, so it is held to the thing it claims: the
// verbs it lists are the verbs the command line dispatches, the requirements are the ones the
// package states, the doc it points at is in the tree, and its licence is the same one in all three
// places that state it. Each pair is read from both sides, so a change to one that leaves the other
// behind fails here rather than in review.

/** The verbs `bin/clipspindle.js` dispatches, from its own usage block: `  init <name>`, `  plan [dir]`. */
function dispatched() {
  return [...read('bin/clipspindle.js').matchAll(/^ {2}([a-z]+) (?:<[a-z]+>|\[dir\])/gm)].map(
    (match) => match[1],
  );
}

/** The verbs the README's command table lists, from its first column: ``| `init <name>` | ...``. */
function listed() {
  return [...read('README.md').matchAll(/^\| `([a-z]+)(?: <[a-z]+>| \[dir\])` \|/gm)].map(
    (match) => match[1],
  );
}

test('the README names every verb the command line dispatches, and no other', () => {
  const verbs = dispatched();
  assert.ok(verbs.length >= 11, `the command line has verbs to list: ${verbs.length}`);
  assert.deepEqual(
    listed().sort(),
    verbs.sort(),
    'the front page and the usage block name the same commands',
  );
});

test('the README states the requirement the package states', () => {
  const doc = JSON.parse(read('package.json'));
  const text = read('README.md');
  const major = />=\s*(\d+)/.exec(doc.engines.node)?.[1];

  assert.ok(major, 'the package states the node version it needs');
  assert.ok(text.includes(`Node ${major}`), `the README asks for Node ${major}, as the package does`);

  // Two sides of one claim: what the front page says the tree depends on, and what `package.json`
  // installs. A dependency added without a line in the README, and a README line naming a package the
  // file does not install, both fail here rather than in somebody's install.
  const dependencies = Object.keys(doc.dependencies ?? {});
  assert.deepEqual(dependencies, ['fontkit'], 'the package names the one thing it depends on at runtime');

  for (const name of dependencies) assert.ok(text.includes(name), `the README names ${name}`);
  assert.doesNotMatch(text, /no runtime dependencies/, 'and no longer claims to install nothing');
});

test('the README points at the doc that describes a project', () => {
  assert.match(read('README.md'), /docs\/formats\.md/, 'the contract is named where a reader starts');
  assert.ok(exists('docs/formats.md'), 'and it is in the tree');
});

test('the licence is one id, in the three places that state it', () => {
  const stated = JSON.parse(read('package.json')).license;
  const text = read('README.md');

  assert.match(stated, /^[A-Za-z0-9.-]+$/, 'package.json holds an SPDX id rather than prose');
  assert.ok(text.includes(stated), `the README states ${stated}`);
  assert.match(read('LICENSE'), /^ {20}GNU AFFERO GENERAL PUBLIC LICENSE$/m);
  // The mapping is written out rather than derived: a licence change is a decision, and this line
  // is where the suite is told about it. The file's title is the only part of 34kB of verbatim text
  // worth pinning - the rest is the licence's own, and not a line of it is ours to edit.
  assert.equal(stated, 'AGPL-3.0-only', 'the LICENSE title and the SPDX id agree');
});

test('the front page is product documentation: it names no local record', () => {
  for (const file of ['README.md', 'CHANGELOG.md']) {
    assert.doesNotMatch(
      read(file),
      /rundown|clipspindle-local|clinerules|github\/skills/i,
      `${file} cites a path that is not published`,
    );
  }
});

test('the README keeps the house line length, tables and fences aside', () => {
  const source = read('README.md');
  const lines = source.split(/\r\n|\n|\r/);
  const long = [];

  // A table row and a command inside a fence are as long as their content makes them; the prose
  // around them is what wraps, at the same hundred columns the changelog is held to.
  let fenced = false;
  for (const [index, line] of lines.entries()) {
    if (/^```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (!fenced && !line.startsWith('|') && line.length > 100) long.push(`${index + 1}: ${line.length}`);
  }

  assert.deepEqual(long, [], 'a line past 100 columns wraps');
  assert.deepEqual(lines.filter((line) => line !== line.trimEnd()), [], 'no trailing whitespace');
  assert.ok(source.endsWith('\n'), 'the file ends with a newline');
});
