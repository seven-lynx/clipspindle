// The gate every build turn runs, and the one test a clone can run on its own: it names only
// files that are tracked, so CI has everything it needs and nothing local is required.
//
// `node --test` exits 1 when it finds no test file at all, so this is also what keeps
// `npm test` meaningful from the first commit instead of green by absence.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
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

// The demo programmes' projects are data - nine projects, their exports and the screenshots they were
// cut from - and they live inside this tree so the owner's home directory is not the record of where the
// work stands. One line is what keeps `git add -A` from carrying them, so one line is what is held.
test('the demo projects are data, and the index cannot carry them', () => {
  assert.match(read('.gitignore'), /^demos\/$/m);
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

// The workflow is the same kind of fact as the verbs and the licence: it says what the published
// repository does with a change, so it is read from the tree rather than trusted. What it is held
// to is the promise the README already makes - a clone has everything the gate needs - because a
// workflow that reaches for a local directory, a secret or a cached path is a workflow that only
// runs on the machine it was written on, and a stranger's red run is the first anyone hears of it.

/** The one workflow, read as text: one file, so the suite needs no YAML parser to see it. */
const WORKFLOW = '.github/workflows/ci.yml';

test('a clone runs the gate: the workflow runs the suite on every push', () => {
  assert.ok(exists(WORKFLOW), `${WORKFLOW} is what runs the gate on a change`);

  // Read once, with the line endings this repository is checked out on folded away, so every
  // pattern below reads as the file a person sees rather than as the platform they are on.
  const text = read(WORKFLOW).replace(/\r\n/g, '\n');

  // Both doors into `main`: a push to a branch, and a pull request against one. A filter on
  // either would put work back to "it runs when someone remembers", which is the absence this
  // file exists to end.
  const opening = text.split('\n').indexOf('on:');
  assert.notEqual(opening, -1, 'the workflow states the events it runs on');
  const events = [];
  for (const line of text.split('\n').slice(opening + 1)) {
    if (line.trim() === '') continue;
    if (!line.startsWith(' ')) break;
    events.push(line.trim());
  }

  assert.ok(events.includes('push:'), 'every push runs the suite');
  assert.ok(events.includes('pull_request:'), 'and so does every pull request');
  assert.doesNotMatch(events.join(' '), /branches:/, 'neither is narrowed to the branches that already pass');

  // The version is the one `engines` states, read from the package rather than repeated here, so
  // a bump that leaves the workflow on the old major fails on the side that moved.
  const doc = JSON.parse(read('package.json'));
  const major = />=\s*(\d+)/.exec(doc.engines.node)?.[1];
  assert.ok(major, 'the package states the node version it needs');
  assert.match(text, /actions\/setup-node/, 'the workflow pins a version with the action that does it');
  assert.match(
    text,
    new RegExp(`node-version:\\s*['"]?${major}['"]?\\s*$`, 'm'),
    `the workflow pins Node ${major}, as the package does`,
  );

  for (const os of ['ubuntu-latest', 'windows-latest']) {
    assert.ok(text.includes(os), `the suite runs on ${os}`);
  }
  assert.match(text, /^ {8}run: npm test$/m, 'and the job is the suite, run through the script that names it');

  // Three ways a job starts depending on one machine: a secret, a cache of a directory that only
  // a clone has, and a path under a tree that is not published. The last is the same list
  // `rundown guard` keeps out of tracked files, read here from the other side so the two cannot
  // disagree about what a local path is.
  assert.doesNotMatch(text, /secrets\./, 'a job that needs a secret is not one a stranger can run');
  assert.doesNotMatch(text, /cache:/, 'and a cache of a local directory is the same dependence');
  assert.doesNotMatch(
    text,
    /clipspindle-local|rundown|clinerules|github\/skills/i,
    'nothing published names a tree that lives only in a local clone',
  );

  // The job has to be able to go red: a step that swallows its own exit is a green run over a red
  // suite, which is the failure worse than no workflow at all.
  assert.doesNotMatch(text, /continue-on-error/, 'a failing step fails the job');
});

// The lock is the other half of the same claim. `package.json` states the range a project depends on,
// and the lock states the tree that range resolved to, so a clone, a runner and the machine a change
// was written on install one tree rather than three. `npm ci` is the install that reads it and refuses
// when it disagrees with the manifest, so both doors in - the fence a reader copies and the job that
// runs on every push - go through it, and this test reads them rather than trusting the install that
// wrote the lock.

/** The tree the range resolved to, as the installs read it. */
const LOCKFILE = 'package-lock.json';

test('the lock pins the tree the package states, and every install reads it', () => {
  assert.ok(exists(LOCKFILE), `${LOCKFILE} is tracked, so a clone installs the tree it names`);

  const doc = JSON.parse(read('package.json'));
  const lock = JSON.parse(read(LOCKFILE));
  const root = lock.packages?.[''];

  assert.ok(Number.isInteger(lock.lockfileVersion), 'the lock states the format it was written in');
  assert.ok(root, 'and the root package, which is what `npm ci` holds the manifest against');
  assert.equal(root.name, doc.name, 'the lock names the package the manifest names');
  assert.equal(root.version, doc.version, 'at the version the manifest states');
  assert.deepEqual(
    root.dependencies ?? {},
    doc.dependencies ?? {},
    'and the ranges it states, so the install cannot resolve a tree nobody asked for',
  );

  // A lock nothing installs from is a file rather than a pin: the job is the half that fails when a
  // range and a lock drift apart, and the front page is the half a person copies.
  assert.match(read('README.md'), /^npm ci$/m, 'the front page installs from the lock');
  assert.match(
    read(WORKFLOW).replace(/\r\n/g, '\n'),
    /^ {8}run: npm ci$/m,
    'and the job installs from it rather than resolving the range again',
  );
});

// A tool that decodes media and serves a page needs a door that is not the issue tracker, because
// an issue is public the moment it is written. The policy is a published file, so it is held the
// way the README is - to the thing it claims - and to one more: a policy nobody links is a policy a
// reporter never finds, so the front page has to point at it before a reader installs anything.

/** The private channel, as the link a reporter follows rather than as a sentence about one. */
const ADVISORY = /github\.com\/seven-lynx\/clipspindle\/security\/advisories\/new/;

test('a hole is reported privately, and the front page says where', () => {
  assert.ok(exists('SECURITY.md'), 'SECURITY.md is where a hole is reported');

  const policy = read('SECURITY.md');
  assert.match(policy, ADVISORY, 'the private advisory flow is named as a link that can be followed');
  assert.match(policy, /^## What is a hole$/m, 'what counts as one is stated');
  assert.match(policy, /^## What is not$/m, 'and so is what does not, so a reporter is not guessing');
  assert.match(
    policy,
    /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+) days\b/i,
    'and a reporter is told when to expect an answer',
  );

  // The policy is only reachable if the page a reader opens first says so, and it has to be before
  // the install instructions: a person who has already installed has nothing left to read it for.
  const readme = read('README.md');
  const at = readme.indexOf('SECURITY.md');
  assert.ok(at !== -1, 'the front page points at the policy');
  assert.ok(
    at < readme.indexOf('## Get it'),
    'in the part of the front page a reader reaches before installing',
  );

  // Published prose, like the rest of the front page: it names no tree that only a clone has.
  assert.doesNotMatch(
    policy,
    /clipspindle-local|rundown|clinerules|github\/skills/i,
    'the policy cites no path that is not published',
  );
});

// A report arrives as "it does not work", and the two facts that would make it answerable are the
// version and the command the person has already run. The forms ask for both, so the first reply
// is about the fault rather than about what the fault was. Each template is read as the form it is:
// one block per question, and a question that stops being required is the regression nobody sees.

/** The questions a form asks, each with the block of text it owns. */
function questions(source) {
  const found = [];
  for (const block of source.replace(/\r\n/g, '\n').split(/\n(?= {2}- type: )/)) {
    const id = /^ {4}id: (\S+)$/m.exec(block);
    if (id !== null) found.push({ id: id[1], block });
  }
  return found;
}

/** The questions a person cannot submit without answering, in the order the form asks them. */
const insisted = (source) =>
  questions(source)
    .filter(({ block }) => /^ {6}required: true$/m.test(block))
    .map(({ id }) => id);

test('a bug report asks for the version, the command and what it printed', () => {
  const form = '.github/ISSUE_TEMPLATE/bug_report.yml';
  assert.ok(exists(form), `${form} is the form a fault arrives through`);

  const text = read(form);
  assert.deepEqual(
    insisted(text),
    ['version', 'command', 'printed', 'expected'],
    'the four facts that make a report answerable are the four the form insists on',
  );

  // Every question is asked as a question, in words a person would use: a field labelled
  // "Description" is the one that comes back holding a feeling rather than a fault.
  for (const { id, block } of questions(text)) {
    assert.match(block, /^ {6}label: \S.*\?$/m, `${id} is asked as a question a person would answer`);
  }

  // The command is the line the gate already ran, so the field reads it as one rather than as prose.
  assert.match(text, /^ {6}render: powershell$/m, 'and the command is taken as the line it was');
});

test('a feature request asks for the verb, and a hole goes somewhere private', () => {
  const feature = '.github/ISSUE_TEMPLATE/feature_request.yml';
  const config = '.github/ISSUE_TEMPLATE/config.yml';
  assert.ok(exists(feature), `${feature} is the form an idea arrives through`);
  assert.ok(exists(config), `${config} is what keeps the blank issue off`);

  assert.deepEqual(
    insisted(read(feature)),
    ['verb', 'intent'],
    'a feature arrives as the command that got in the way and what it was for',
  );

  // Two doors, and neither of them blank: a report that skips the forms is the report that has to
  // be answered twice, and a hole reported as an issue is one published before it is fixed.
  const settings = read(config);
  assert.match(settings, /^blank_issues_enabled: false$/m, 'the blank issue is off');
  assert.match(settings, ADVISORY, 'and the private channel is offered beside the forms');
  assert.doesNotMatch(settings, /url:.*\/issues\/new/, 'with no link that sends a hole to the tracker');
});

// A green run is a claim, and a claim a reader cannot check is a slogan. What the suite does not
// prove is the half a person has to know before trusting it, so the README carries the list - and
// the list is read against the suite rather than believed: a test file that gains a skip and is not
// named there fails here, which is the pairing `test/formats.test.js` keeps between the doc and the
// closed lists it prints.

/** The test files that can skip a case, read from the directory rather than listed in this file. */
function skipping() {
  return readdirSync(new URL('../test/', import.meta.url))
    .filter((name) => name.endsWith('.test.js'))
    .filter((name) => /\bt\.skip\(/.test(read(`test/${name}`)))
    .map((name) => `test/${name}`)
    .sort();
}

test('the README says what a green run does not prove', () => {
  assert.ok(skipping().length > 0, 'the suite skips something, so there is a list to keep');

  const readme = read('README.md');
  const opened = readme.indexOf('## Test');
  const closed = readme.indexOf('## Licence');
  assert.ok(opened !== -1 && closed > opened, 'the test section is where a reader deciding looks');

  const section = readme.slice(opened, closed);

  // The four gaps a person weighing a green run has to know about. Each one is paired with what
  // would cover it, because a list without that second half is a disclaimer rather than an account.
  const gaps = ['No program is called', 'No model is loaded', 'No connection is opened', 'No media is decoded'];
  for (const gap of gaps) assert.ok(section.includes(gap), `the list names "${gap}"`);

  // Counted with the wrapping folded away, because where a line breaks is the README's business and
  // whether a gap says what would cover it is the list's.
  const covering = (section.replace(/\s+/g, ' ').match(/What covers it:/g) ?? []).length;
  assert.equal(
    (section.match(/^- \*\*/gm) ?? []).length,
    covering,
    'every gap in the list says what would cover it',
  );

  // And the list cannot drift behind the suite: a file that can skip a case is a file it names.
  for (const file of skipping()) {
    assert.ok(section.includes(file), `${file} can skip a case, so the list of unproven things names it`);
  }
});
