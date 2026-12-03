// The gate every build turn runs, and the one test a clone can run on its own: it names only
// files that are tracked, so CI has everything it needs and nothing local is required.
//
// `node --test` exits 1 when it finds no test file at all, so this is also what keeps
// `npm test` meaningful from the first commit instead of green by absence.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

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
