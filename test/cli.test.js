// The command line (`bin/clipspindle.js`) as a script sees it: a separate process, an exit code and
// the text it printed - because "every action the interface offers has a verb with the same
// behaviour" is a claim about the second surface, and only running it can show that.
//
// The fixture is a project the CLI itself built - `init`, a brief, `plan` - with
// `generation.video_backend` saying `mock` the way `test/gui.test.js` says it: a test has no GPU.
// Each verb is then compared with the engine function the interface's route answers with - `status`
// for `GET /api/project`, `readJob` and `readLog` for `GET /api/job`, `runJob` under the selector's
// backend for `POST /api/job`, `assembleProject`, `timelineOf`, `readVariants`, `recordVariant`,
// `planVariant`, `readBrandKit`, `writeBrandKit`, `applyBrand` - on a second identical project when the
// verb writes, and on the same one when it only reads, so "the same behaviour" is shown rather than
// asserted. Nothing here needs ffmpeg: the two
// verbs that render are held to the refusal a machine without a program gets, which is what proves
// they reached the engine.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { assembleProject } from '../src/assemble.js';
import { backendFor } from '../src/backends/select.js';
import { BRAND_DIRECTORY, applyBrand, listBrandKits, readBrandKit, writeBrandKit } from '../src/brand.js';
import { DEFAULT_JOB, readJob, runJob } from '../src/jobs.js';
import { readLog } from '../src/logs.js';
import { readProject } from '../src/project.js';
import { status } from '../src/status.js';
import { timelineOf } from '../src/timeline.js';
import { VARIANTS_FILE, planVariant, readVariants, recordVariant } from '../src/variants.js';
import { parse, stringify, toValue } from '../src/yaml.js';

const BIN = fileURLToPath(new URL('../bin/clipspindle.js', import.meta.url));

/** Every verb the table names, in the order `--help` prints them. */
const VERBS = [
  'init',
  'plan',
  'validate',
  'status',
  'generate',
  'approve',
  'job',
  'cancel',
  'assemble',
  'timeline',
  'variant',
  'brand',
  'preview',
  'export',
];

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * Every file under a project and what it holds, so a verb that claims to write nothing can be held to
 * it: a variant is a second reading of the scenes, not a second project.
 */
function snapshot(dir) {
  const tree = {};

  for (const name of readdirSync(dir, { recursive: true }).sort()) {
    const path = join(dir, name);
    tree[name] = statSync(path).isFile() ? readFileSync(path, 'utf8') : null;
  }

  return tree;
}

/**
 * The command line as a script runs it.
 *
 * `process.execPath` rather than a shell, and the arguments as an array, so what a test asks for is
 * what the verb receives - the reason `test/planner.test.js` spawns the command the same way.
 */
function clipspindle(args, cwd) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });
}

/** The three beats the brief below holds, in the order the file writes them. */
const BEATS = [
  'Meet a clearer way to organize your work.',
  'Find the details you need, right when you need them.',
  'Try it today.',
];

/** A brief a person filled in: the skeleton `init` writes, with the section the planner reads. */
const BRIEF = ['# Spring feature launch', '', '## What this is', '', BEATS.join(' '), ''].join('\n');

/** `generation.video_backend: mock`, edited into the project the way a person edits their settings. */
function mockBackend(dir) {
  const file = join(dir, 'project.yaml');
  writeFileSync(file, readFileSync(file, 'utf8').replace('video_backend: local', 'video_backend: mock'));

  assert.equal(readProject(dir).project.generation.video_backend, 'mock', 'the fixture names the mock');
  return dir;
}

/**
 * A project the command line built: `init` from the product-ad template, a brief, and `plan`.
 *
 * `scene-01` and `scene-02` are `generated_video` and `scene-03` is the closing `title_card`, which
 * is the scene no run may hold a step for.
 */
function built(t) {
  const root = workspace(t);

  const init = clipspindle(['init', 'spring-launch', '--template', 'product-ad'], root);
  assert.equal(init.status, 0, init.stderr);

  const dir = join(root, 'spring-launch');
  writeFileSync(join(dir, 'brief.md'), BRIEF);

  // The template seeded a storyboard; the plan this test wants is the one that replaces it.
  const plan = clipspindle(['plan', '--overwrite'], dir);
  assert.equal(plan.status, 0, plan.stderr);

  return dir;
}

/** The same project, asking for the mock backend: the fixture every verb below runs against. */
function planned(t) {
  return mockBackend(built(t));
}

/**
 * The program a `local` run spawns: the contract the backend documents, as little of it as a test
 * needs - a progress tick, then the file the task named.
 */
const FILLS = `import { readFileSync, writeFileSync } from 'node:fs';

const task = JSON.parse(readFileSync(process.argv[2], "utf8"));

for (const fraction of [0, 0.5, 1]) console.log(JSON.stringify({ fraction }));

writeFileSync(task.output, Buffer.from("the frames of " + task.scene));
`;

/**
 * The same project asking for the `local` backend, with the pair a run needs really on disk.
 *
 * The backend a cost can be held against is this one: `estimate` states a scene's own duration
 * without loading anything, and the mock states nothing at all. The program is this machine's own
 * Node over a stub, so the fixture runs on every platform with no shell and no shebang.
 */
function local(t) {
  const dir = built(t);

  mkdirSync(join(dir, 'models'), { recursive: true });
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'models/local.ckpt'), 'weights');
  writeFileSync(join(dir, 'scripts/stub.mjs'), FILLS);

  const file = join(dir, 'project.yaml');
  const stated = toValue(parse(readFileSync(file, 'utf8')));
  writeFileSync(
    file,
    stringify({
      ...stated,
      generation: {
        ...stated.generation,
        local: {
          model: { name: 'wan-2.1-1.3b', file: 'models/local.ckpt' },
          runtime: { command: process.execPath, args: ['scripts/stub.mjs'] },
        },
      },
    }),
  );

  return dir;
}

/** The seconds the two scenes a model makes would spend, which is the total a run is priced at. */
function total(dir) {
  const [one, two] = readProject(dir).storyboard.scenes;
  return one.duration_seconds + two.duration_seconds;
}

/** The fixture after `generate`: both generated scenes filled by the mock backend. */
function generated(t) {
  const dir = planned(t);

  const run = clipspindle(['generate'], dir);
  assert.equal(run.status, 0, run.stderr);

  return dir;
}

/** The fixture after `assemble`: the same project with `edit/rough-cut.yaml` written. */
function assembled(t) {
  const dir = generated(t);

  const cut = clipspindle(['assemble'], dir);
  assert.equal(cut.status, 0, cut.stderr);

  return dir;
}

test('a script drives a whole project, and every read is the report the engine makes', async (t) => {
  const root = workspace(t);

  const init = clipspindle(['init', 'spring-launch', '--template', 'product-ad'], root);
  assert.equal(init.status, 0, init.stderr);
  assert.match(
    init.stdout,
    /^Created "Spring launch" in .*spring-launch from the product-ad template$/m,
  );

  const dir = join(root, 'spring-launch');
  writeFileSync(join(dir, 'brief.md'), BRIEF);

  const plan = clipspindle(['plan', '--overwrite'], dir);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /^Replanned 3 scenes in .*storyboard\.yaml$/m);

  // The machine is named rather than defaulted: `validate` reports a machine that has no `ffmpeg`,
  // and now the `ffprobe` an export measures its delivery with - and this test is about the project,
  // not about the machine the suite happens to run on. The pair is two files, because `validate` asks
  // whether a program is there and never starts one.
  mkdirSync(join(dir, 'bin'), { recursive: true });
  for (const name of ['ffmpeg.cmd', 'ffprobe.cmd']) writeFileSync(join(dir, 'bin', name), '@echo off\n');

  const check = clipspindle(['validate', '--renderer', 'bin/ffmpeg.cmd'], dir);
  assert.equal(check.status, 1, 'a local project that names no model and no program is refused here');
  assert.match(check.stdout, /no model file was named/, 'the pair a `local` run needs, before a run starts');
  assert.match(check.stdout, /no runtime command was named/);

  // The script chooses the backend that needs no machine, which is what a project shaped and cut
  // before anything is generated does.
  mockBackend(dir);

  // `status --json` is what `GET /api/project` answers with, for the reason the route gives: one
  // report, read once, printed two ways.
  const report = clipspindle(['status', '--json'], dir);
  assert.equal(report.status, 0, report.stderr);
  assert.deepEqual(JSON.parse(report.stdout), status(dir), 'status is the interface project panel');

  const run = clipspindle(['generate'], dir);
  assert.equal(run.status, 0, run.stderr);
  assert.match(
    run.stdout,
    /^generate: 2 scenes to fill  no duration stated  no memory stated$/m,
    'the cost is printed first, and a number the mock cannot state is said in words rather than as 0',
  );
  assert.ok(
    run.stdout.indexOf('scenes to fill') < run.stdout.indexOf('steps made'),
    'the line lands before the summary, because it was printed while the run was still deciding',
  );
  assert.match(run.stdout, /^generate: complete - 2 of 2 steps made$/m, 'the closing card is no step');
  assert.match(run.stdout, /^  scene-01  done  mock  /m, 'the step names what produced its asset');
  assert.match(run.stdout, /^  logs\/generate\.log$/m, 'and the log the run wrote');

  // The same fixture filled by the engine `POST /api/job` calls, so the run is compared rather than
  // trusted: a step's seed is a hash of the job and the scene, so two projects answer alike.
  const other = planned(t);
  const loaded = readProject(other);
  const direct = await runJob({
    dir: loaded.dir,
    backend: backendFor(loaded.project, { dir: loaded.dir }),
    job: DEFAULT_JOB,
  });

  const state = clipspindle(['job', '--json'], dir);
  assert.equal(state.status, 0, state.stderr);

  const held = JSON.parse(state.stdout);
  assert.deepEqual(
    held,
    {
      job: DEFAULT_JOB,
      defaultJob: DEFAULT_JOB,
      record: readJob({ dir, job: DEFAULT_JOB }),
      log: readLog({ dir, job: DEFAULT_JOB }),
    },
    'job --json is the object GET /api/job answers with',
  );
  assert.deepEqual(held.record.steps, direct.steps, 'the steps the engine fills directly');

  const cut = clipspindle(['assemble'], dir);
  assert.equal(cut.status, 0, cut.stderr);
  assert.match(cut.stdout, /^edit\/rough-cut\.yaml: 3 scenes, /m);

  const timeline = clipspindle(['timeline', '--json'], dir);
  assert.deepEqual(JSON.parse(timeline.stdout), timelineOf({ dir }), 'timeline is the cut the page draws');
});

test('generate --max-seconds refuses a queue it cannot afford, and leaves the project alone', (t) => {
  const dir = local(t);
  const before = snapshot(dir);
  const spent = total(dir);
  const budget = Math.floor(spent) - 1;

  const run = clipspindle(['generate', '--max-seconds', String(budget)], dir);

  assert.equal(run.status, 2, 'the invocation is what has to change, so the code is the one a flag gets');
  assert.match(run.stderr, new RegExp(`generate: ${spent}s to fill`), 'the total the fold found is in the sentence');
  assert.match(run.stderr, new RegExp(`over the budget of ${budget}s`), 'and the budget it was held against');
  assert.match(
    run.stderr,
    new RegExp(`raise --max-seconds to ${Math.ceil(spent)} or more`),
    'and the flag that raises it, with the number that would admit the queue',
  );

  assert.deepEqual(snapshot(dir), before, 'no job record, no log, no asset: the tree is as the run found it');
  assert.equal(existsSync(join(dir, 'jobs')), false, 'nothing was opened, so nothing was recorded');
  assert.equal(existsSync(join(dir, 'assets', 'generated', 'scene-01.mp4')), false, 'and no scene was filled');
});

test('generate --json carries a budget refusal as a finding rather than as prose', (t) => {
  const dir = local(t);
  const spent = total(dir);

  const run = clipspindle(['generate', '--json', '--max-seconds', '1'], dir);

  assert.equal(run.status, 2, 'the verdict is the same in both spellings');
  assert.equal(run.stderr, '', 'the data is the whole of what the verb said');

  const refusal = JSON.parse(run.stdout);
  assert.equal(refusal.ok, false);
  assert.deepEqual(refusal.findings.map((finding) => finding.code), ['generate-budget-exceeded']);
  assert.deepEqual(
    [refusal.findings[0].duration_seconds, refusal.findings[0].max_seconds],
    [spent, 1],
    'both numbers travel as data, so a script needs no parser for the sentence',
  );
  assert.match(refusal.findings[0].message, /--max-seconds/);
  assert.doesNotMatch(run.stdout, /^Usage:/m, 'the finding stands where the usage dump would be, which is not data');
});

test('a run at or under its budget proceeds, and the cost line says it was within it', (t) => {
  const dir = local(t);
  const spent = total(dir);

  const run = clipspindle(['generate', '--max-seconds', String(spent)], dir);

  assert.equal(run.status, 0, run.stderr);
  assert.match(
    run.stdout,
    new RegExp(
      `^generate: 2 scenes to fill  ${spent}s estimated  no memory stated  within --max-seconds ${spent}$`,
      'm',
    ),
    'the last second of a budget is still a budget, and the line says which one',
  );
  assert.match(run.stdout, /^generate: complete - 2 of 2 steps made$/m, 'and the run filled both scenes');
  assert.equal(existsSync(join(dir, 'assets', 'generated', 'scene-01.mp4')), true, 'the asset is where the scene says');
});

test('a queue nobody can price runs under a budget, and the report says none was applied', (t) => {
  const dir = planned(t);

  const run = clipspindle(['generate', '--max-seconds', '1'], dir);

  assert.equal(run.status, 0, 'a budget held against nothing refuses nothing');
  assert.match(
    run.stdout,
    /^generate: 2 scenes to fill  no duration stated  no memory stated  no budget applied - no scene stated a cost$/m,
    'the line says the budget was not applied, and why, rather than reading a null as a zero',
  );
  assert.match(run.stdout, /^generate: complete - 2 of 2 steps made$/m, 'and the run went on to fill both');

  // The same fact as data: `report.budget` says so with a key rather than an absence, so a script
  // does not have to read a missing field as a refused run.
  const data = JSON.parse(clipspindle(['generate', '--json', '--max-seconds', '1'], planned(t)).stdout);
  assert.deepEqual(data.report.budget, { max_seconds: 1, applied: false, reason: 'no scene stated a cost' });
  assert.equal(data.report.cost.duration_seconds, null, 'and the cost it could not fold is still an absence');
});

test('--max-seconds is whole seconds, and anything else is the command line that is wrong', (t) => {
  const dir = planned(t);

  const fraction = clipspindle(['generate', '--max-seconds', '2.5'], dir);
  assert.equal(fraction.status, 2);
  assert.match(fraction.stderr, /--max-seconds is a whole number of seconds, not "2\.5"/);

  const word = clipspindle(['generate', '--max-seconds', 'soon'], dir);
  assert.equal(word.status, 2);
  assert.match(word.stderr, /--max-seconds is a whole number of seconds, not "soon"/);
});

test('assemble is the cut the engine builds, reported as data', (t) => {
  const dir = generated(t);

  const cut = clipspindle(['assemble', '--json'], dir);
  assert.equal(cut.status, 0, cut.stderr);
  assert.deepEqual(JSON.parse(cut.stdout), assembleProject({ dir }), 'the report assembleProject returns');
});

test('timeline --scenes is the order and the times a script asked for', (t) => {
  const dir = assembled(t);

  const written = clipspindle(['timeline', '--scenes', 'scene-03@0,scene-01@4,scene-02@9'], dir);
  assert.equal(written.status, 0, written.stderr);
  assert.match(written.stdout, /^edit\/rough-cut\.yaml: written - 3 scenes, /m);

  const timeline = timelineOf({ dir });
  assert.deepEqual(timeline.scenes.map((scene) => scene.id), ['scene-03', 'scene-01', 'scene-02']);
  assert.deepEqual(timeline.scenes.map((scene) => scene.start_seconds), [0, 4, 9]);

  // The read prints the rows the write did, so a script and a person read one shape.
  const read = clipspindle(['timeline'], dir);
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /^  1  scene-03  0s  /m);
});

test('timeline --revision names the writing of the cut a script read', (t) => {
  const dir = assembled(t);
  const rows = 'scene-03@0,scene-01@4,scene-02@9';

  const first = clipspindle(['timeline', '--scenes', rows], dir);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /^edit\/rough-cut\.yaml: written - 3 scenes, .*revision 1$/m, 'the line names it');

  const read = clipspindle(['timeline'], dir);
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /revision 1/, 'and a read prints the number the write left behind');

  // The cut states a revision now, so a write that names none is a script written before the key.
  const old = clipspindle(['timeline', '--scenes', rows], dir);
  assert.equal(old.status, 1);
  assert.match(old.stderr, /this write states no revision and the file holds 1/);

  const second = clipspindle(['timeline', '--scenes', rows, '--revision', '1'], dir);
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /revision 2/);

  const behind = clipspindle(['timeline', '--scenes', rows, '--revision', '1'], dir);
  assert.equal(behind.status, 1, 'a refusal is the project saying no, so the code is the project\'s');
  assert.match(behind.stderr, /revision 1 is not the revision the file holds \(2\)/);

  const wrong = clipspindle(['timeline', '--scenes', rows, '--revision', 'latest'], dir);
  assert.equal(wrong.status, 2, 'a flag that names no revision is the invocation to change');
  assert.match(wrong.stderr, /--revision is the number the read printed/);
});

test('variant reads the alternates the project holds, and the engine holds the same ones', (t) => {
  const dir = planned(t);

  // No file is the state `readVariants` reports rather than a fault, so the verb says so and exits 0.
  const none = clipspindle(['variant'], dir);
  assert.equal(none.status, 0, none.stderr);
  assert.equal(
    none.stdout.trim(),
    'edit/variants.yaml: no variant yet - a project records one when it wants a second reading of a scene',
  );

  // The alternates are the engine's: two entries in one file, so a second hook costs an entry rather
  // than a second project.
  recordVariant({ dir, name: 'alt-hook', patch: { hook: { narration: 'Meet a calmer inbox, in one place.' } } });
  recordVariant({ dir, name: 'alt-cta', patch: { 'call-to-action': { on_screen_text: 'Start free' } } });

  const read = clipspindle(['variant'], dir);
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /^edit\/variants\.yaml: 2 variants$/m);
  assert.match(read.stdout, /^  alt-hook  hook$/m);
  assert.match(read.stdout, /^  alt-cta   call-to-action$/m, 'the names are padded to one column to type from');

  // One report, printed two ways - the reason `status --json` is held to `status()`.
  const report = clipspindle(['variant', '--json'], dir);
  assert.equal(report.status, 0, report.stderr);
  assert.deepEqual(JSON.parse(report.stdout), readVariants({ dir }), 'variant is the report the engine makes');

  // A file the engine will not read is the project saying no: `VariantsError` in `REFUSALS` is what
  // makes the exit code 1 and the sentence the engine's rather than a stack trace.
  writeFileSync(join(dir, VARIANTS_FILE), 'variants: not-a-block\n');
  const broken = clipspindle(['variant'], dir);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /edit\/variants\.yaml: variants is not a block - each variant is a name under it/);

  // A directory that is not a project refuses the same way, and names the file it lacks.
  const outside = clipspindle(['variant'], workspace(t));
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /no project\.yaml$/m);
});

test('variant --name applies one alternate, prints what moved, and writes nothing', (t) => {
  const dir = planned(t);

  recordVariant({
    dir,
    name: 'alt-hook',
    patch: { hook: { narration: 'Meet a calmer inbox, in one place.' }, 'scene-02': { duration_seconds: 12 } },
  });

  const before = snapshot(dir);

  const applied = clipspindle(['variant', '--name', 'alt-hook'], dir);
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /^  scene-01  narration$/m, 'a row names the scene and the field it moved');
  assert.match(applied.stdout, /^  scene-02  duration_seconds$/m);
  assert.equal(
    applied.stdout.trimEnd().split('\n').at(-1),
    'alt-hook: 2 scenes changed, 2 fields',
    'the summary that counts them closes the report',
  );
  assert.deepEqual(snapshot(dir), before, 'a variant is a reading of the scenes, so the verb writes none');

  // One report printed two ways, and the read rule applies: nothing was written, so the engine is
  // asked the same project rather than a second identical one.
  const data = clipspindle(['variant', '--name', 'alt-hook', '--json'], dir);
  assert.equal(data.status, 0, data.stderr);
  assert.deepEqual(JSON.parse(data.stdout), planVariant({ dir, name: 'alt-hook' }), 'the engine object, unchanged');

  // A target the storyboard no longer holds is the finding `planVariant` reports, and the run exits 1:
  // a script has to tell a variant that applied from one that only mostly did.
  recordVariant({ dir, name: 'alt-stale', patch: { 'scene-07': { narration: 'A scene the cut lost.' } } });

  const partial = clipspindle(['variant', '--name', 'alt-stale'], dir);
  assert.equal(partial.status, 1);
  assert.match(partial.stdout, /^edit\/variants\.yaml: variant "alt-stale" names "scene-07", which is neither/m);
  assert.equal(
    partial.stdout.trimEnd().split('\n').at(-1),
    'alt-stale: 0 scenes changed, 0 fields, 1 problem',
    'the finding is printed before the count, the way validate prints one',
  );

  // Each refusal is the engine's sentence, through the `VariantsError` that `REFUSALS` holds.
  const unknown = clipspindle(['variant', '--name', 'alt-cta'], dir);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /no variant "alt-cta" - edit\/variants\.yaml holds alt-hook, alt-stale/);

  const root = workspace(t);
  clipspindle(['init', 'blank'], root);

  const unplanned = clipspindle(['variant', '--name', 'alt-hook', 'blank'], root);
  assert.equal(unplanned.status, 1, 'a project with no storyboard has no scenes to read again');
  assert.match(unplanned.stderr, /storyboard\.yaml is not there - a variant is a second reading of scenes/);

  writeFileSync(join(dir, VARIANTS_FILE), 'variants: not-a-block\n');

  const broken = clipspindle(['variant', '--name', 'alt-hook'], dir);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /edit\/variants\.yaml: variants is not a block/);
});

test('variant --record writes the file the engine writes, and keeps what was recorded', (t) => {
  const dir = planned(t);
  const files = workspace(t);
  const patchFile = join(files, 'alt-hook.yaml');
  const patch = {
    hook: { narration: 'Meet a calmer inbox, in one place.' },
    'scene-02': { duration_seconds: 12 },
  };

  // A patch is written the way a person writes one: the block `edit/variants.yaml` holds, in a file of
  // its own, outside the project - `--patch` is read as typed rather than as a path inside the project.
  writeFileSync(
    patchFile,
    ['hook:', '  narration: Meet a calmer inbox, in one place.', 'scene-02:', '  duration_seconds: 12', ''].join('\n'),
  );

  const written = clipspindle(['variant', '--record', 'alt-hook', '--patch', patchFile], dir);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(
    written.stdout.trim(),
    'edit/variants.yaml: written - alt-hook changes hook, scene-02',
    'the file it landed in, the name, and the targets it now names',
  );

  // The write is the engine's, so the file is compared with `recordVariant` on a second identical
  // project rather than trusted: the same block goes in and the same bytes come out.
  const other = planned(t);
  recordVariant({ dir: other, name: 'alt-hook', patch });
  assert.equal(
    readFileSync(join(dir, VARIANTS_FILE), 'utf8'),
    readFileSync(join(other, VARIANTS_FILE), 'utf8'),
    'a run of the verb and a call of the engine leave the same file',
  );

  // A second recording is one more entry, not a rewrite: the alternate the file already held stays,
  // and holds what it held.
  const second = join(files, 'alt-cta.yaml');
  writeFileSync(second, 'call-to-action:\n  on_screen_text: Start free\n');

  const again = clipspindle(['variant', '--record', 'alt-cta', '--patch', second], dir);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.stdout.trim(), 'edit/variants.yaml: written - alt-cta changes call-to-action');
  assert.deepEqual(Object.keys(readVariants({ dir }).variants), ['alt-hook', 'alt-cta'], 'the first stays');
  assert.deepEqual(readVariants({ dir }).variants['alt-hook'], patch, 'and holds what it was recorded with');

  // One report printed two ways. Recording the same patch again is the same merge - the file does not
  // move - so the engine is asked the same project, the rule the other variant tests follow.
  const data = clipspindle(['variant', '--record', 'alt-hook', '--patch', patchFile, '--json'], dir);
  assert.equal(data.status, 0, data.stderr);
  assert.deepEqual(
    JSON.parse(data.stdout),
    recordVariant({ dir, name: 'alt-hook', patch }),
    'variant --record --json is the object recordVariant answers with',
  );
});

test('variant --record refuses a patch it cannot record, in the engine words', (t) => {
  const dir = planned(t);
  const files = workspace(t);

  // One file per refusal, named after what it states, so the sentence that comes back can be traced.
  const stated = (name, body) => {
    const path = join(files, name);
    writeFileSync(path, body);
    return path;
  };
  const refuse = (args) => clipspindle(['variant', ...args], dir);

  // A name that is not a word, a target that names no field and a patch that is not a block of targets
  // are `VariantsError`'s, which `REFUSALS` holds: the engine's sentence, and exit 1.
  const badName = refuse(['--record', 'alt hook', '--patch', stated('name.yaml', 'hook:\n  narration: hi\n')]);
  assert.equal(badName.status, 1);
  assert.match(badName.stderr, /"alt hook" is not a variant name - a variant is one word in edit\/variants\.yaml/);

  const noField = refuse(['--record', 'alt-hook', '--patch', stated('field.yaml', 'hook: narration\n')]);
  assert.equal(noField.status, 1);
  assert.match(noField.stderr, /variant "alt-hook" target "hook" names no field/);

  const noTargets = refuse(['--record', 'alt-hook', '--patch', stated('targets.yaml', '- narration\n')]);
  assert.equal(noTargets.status, 1);
  assert.match(noTargets.stderr, /a variant needs at least one target to change/);

  // A field no edit may change arrives as the engine's `TypeError` and leaves as the same sentence: a
  // patch is a file a person wrote, so this is a refusal rather than a stack trace.
  const noEdit = refuse(['--record', 'alt-hook', '--patch', stated('id.yaml', 'hook:\n  id: scene-09\n')]);
  assert.equal(noEdit.status, 1);
  assert.match(noEdit.stderr, /a scene id is not an edit - a rough cut, a job and a log line all refer to it/);

  // A file the YAML subset will not read is a refusal too, naming the path and the line that carried it.
  const unreadable = refuse(['--record', 'alt-hook', '--patch', stated('flow.yaml', 'hook:\n  narration: [a]\n')]);
  assert.equal(unreadable.status, 1);
  assert.match(unreadable.stderr, /flow\.yaml": line 2: a flow sequence is outside the subset/);

  // A path typed at a prompt is the other kind of mistake: usage, and the flag is named.
  const missing = refuse(['--record', 'alt-hook', '--patch', join(files, 'nowhere.yaml')]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--patch names the file a variant is read from - there is no ".*nowhere\.yaml"/);

  // Recording is the pair, and applying is not recording.
  const alone = refuse(['--record', 'alt-hook']);
  assert.equal(alone.status, 2);
  assert.match(alone.stderr, /--record names the alternate a patch is recorded as/);

  const unnamed = refuse(['--patch', stated('pair.yaml', 'hook:\n  narration: hi\n')]);
  assert.equal(unnamed.status, 2);
  assert.match(unnamed.stderr, /--patch is the file --record reads/);

  const both = refuse([
    '--name',
    'alt-hook',
    '--record',
    'alt-hook',
    '--patch',
    stated('both.yaml', 'hook:\n  narration: hi\n'),
  ]);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /applies an alternate with --name or records one with --record/);

  // Nothing any of them was given reached the project.
  assert.equal(existsSync(join(dir, VARIANTS_FILE)), false, 'a refused patch records nothing');

  // The two flags are in the usage text, so the surface a person reads names them beside the verb.
  const help = clipspindle(['--help'], files);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /^  --record <name> +variant: record an alternate/m);
  assert.match(help.stdout, /^  --patch <file> +variant: the YAML file/m);
});

test('brand reads the kits the project holds, and the engine holds the same ones', (t) => {
  const dir = planned(t);

  // No `brands/` is the state `listBrandKits` reports rather than a fault, so the verb says so and
  // exits 0 - and the report it prints as data is the empty list the engine answered with.
  const none = clipspindle(['brand'], dir);
  assert.equal(none.status, 0, none.stderr);
  assert.equal(
    none.stdout.trim(),
    'brands/: no brand kit yet - a project keeps one when it wants the colours, logo and fonts drawn by name',
  );

  const empty = clipspindle(['brand', '--json'], dir);
  assert.equal(empty.status, 0, empty.stderr);
  assert.deepEqual(JSON.parse(empty.stdout), [], 'a project that holds no kit holds no kit');

  // The kits are the engine's, so a row is one `readBrandKit` reads back: the file it lives in and the
  // blocks it states, in the order `listBrandKits` sorts the names.
  writeBrandKit({
    dir,
    name: 'sunset',
    kit: { colors: { background: '#0b1f3a', text: '#ffffff' }, end_card: { text: 'Try it today.' } },
  });
  writeBrandKit({ dir, name: 'dawn', kit: { logo: 'assets/graphics/logo.png' } });

  const read = clipspindle(['brand'], dir);
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /^brands\/: 2 kits$/m);
  assert.match(read.stdout, /^  dawn    brands\/dawn\.yaml  logo$/m);
  assert.match(
    read.stdout,
    /^  sunset  brands\/sunset\.yaml  colors, end_card$/m,
    'the names are padded to one column to type from',
  );

  // Which kits there are and what each one states are both the engine's answers, so the two ways of
  // printing one report cannot describe `brands/` two ways - the reason `status --json` is held to
  // `status()`.
  const report = clipspindle(['brand', '--json'], dir);
  assert.equal(report.status, 0, report.stderr);
  assert.deepEqual(
    JSON.parse(report.stdout),
    listBrandKits({ dir }).map((name) => readBrandKit({ dir, name })),
    'brand is the listing and the reads the engine makes',
  );

  // A kit whose blocks are not blocks is the project saying no: `BrandError` in `REFUSALS` is what
  // makes the exit code 1 and the sentence the engine's rather than a stack trace.
  writeFileSync(join(dir, BRAND_DIRECTORY, 'broken.yaml'), 'colors: not-a-block\n');
  const broken = clipspindle(['brand'], dir);
  assert.equal(broken.status, 1);
  assert.match(
    broken.stderr,
    /brands\/broken\.yaml: colors is not a block - colors names fields, not one value/,
  );

  // A directory that is not a project refuses the same way, and names the file it lacks.
  const outside = clipspindle(['brand'], workspace(t));
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /no project\.yaml$/m);
});

test('brand --name applies a kit to the frame the project states, and writes nothing', (t) => {
  const dir = planned(t);
  const project = join(dir, 'project.yaml');

  // A logo and a font in the directory `style.brand_assets` names, the way a person drops them in, so
  // the kit below is one a frame can draw rather than one that reports two files that are not there.
  writeFileSync(join(dir, 'assets/graphics/brand/logo.svg'), 'not really a logo');
  writeFileSync(join(dir, 'assets/graphics/brand/inter.ttf'), 'not really a font');

  writeBrandKit({
    dir,
    name: 'sunset',
    kit: {
      colors: { background: '#0b1f3a', text: '#ffffff', accent: '#f5a524' },
      logo: 'assets/graphics/brand/logo.svg',
      fonts: [{ family: 'Inter', path: 'assets/graphics/brand/inter.ttf' }],
      end_card: { text: 'Spring is here. Start free today.', held_seconds: 4 },
    },
  });

  const before = snapshot(dir);

  const applied = clipspindle(['brand', '--name', 'sunset'], dir);
  assert.equal(applied.status, 0, applied.stderr);

  // The rows are held to `applyBrand`'s own report, so the print is compared with the engine rather than
  // with a literal a second reading of the kit would have to agree with.
  const report = applyBrand({ dir, name: 'sunset' });
  const rows = applied.stdout.trimEnd().split('\n');
  const { rect } = report.end_card;

  assert.equal(rows[0], 'brands/sunset.yaml: sunset', 'the head names the file the kit lives in');
  assert.deepEqual(
    rows.slice(1, 4),
    ['  colors.background  #0b1f3a', '  colors.text  #ffffff', '  colors.accent  #f5a524'],
    'a colour is printed by the role it tints, in the order a frame draws them',
  );
  assert.equal(rows[4], '  logo  assets/graphics/brand/logo.svg  present', 'the logo and the file it names');
  assert.equal(rows[5], '  fonts[0]  Inter  assets/graphics/brand/inter.ttf  present', 'each font with its file');
  assert.equal(
    rows[6],
    `  end_card  "Spring is here. Start free today."  lines ${report.end_card.lines.length}  ` +
      `rect ${rect.x},${rect.y} ${rect.width}x${rect.height}  held 4s`,
    'the card says its words, the lines they fill, the rectangle they were placed in, and how long it is up',
  );
  assert.deepEqual(rows.slice(7), [report.summary], 'a kit that reports no problem prints no finding');
  assert.equal(rows.at(-1), 'sunset: 3 colours, a logo, 1 font, end card placed');

  assert.deepEqual(snapshot(dir), before, 'a kit is applied in memory, so the verb writes none');

  /**
   * The project's `output.resolution`, rewritten the way a person edits their settings. The quote is
   * optional because `init` writes whichever form the value needs.
   */
  function restate(from, to) {
    const text = readFileSync(project, 'utf8');
    const stated = new RegExp(`^( *)resolution: "?${from}"?$`, 'm');
    assert.match(text, stated, `the fixture states ${from}`);
    writeFileSync(project, text.replace(stated, `$1resolution: ${to}`));
  }

  // One report printed two ways, and the read rule applies: nothing was written, so the engine is asked
  // the same project rather than a second identical one.
  const data = clipspindle(['brand', '--name', 'sunset', '--json'], dir);
  assert.equal(data.status, 0, data.stderr);
  assert.deepEqual(JSON.parse(data.stdout), report, 'the engine object, unchanged');

  // The frame is the project's own, so the same kit placed in a landscape project is a different
  // rectangle: one kit applied at whichever frame a caller draws, rather than a kit per format.
  restate('720x1280', '1280x720');

  const wide = clipspindle(['brand', '--name', 'sunset', '--json'], dir);
  assert.equal(wide.status, 0, wide.stderr);
  assert.deepEqual(
    JSON.parse(wide.stdout).end_card.rect,
    applyBrand({ dir, name: 'sunset' }).end_card.rect,
    'the frame the project states is the frame the card is placed in',
  );
  assert.notDeepEqual(JSON.parse(wide.stdout).end_card.rect, rect, 'a wider frame places the words elsewhere');

  restate('1280x720', '720x1280');

  // The read path is what it was: `--name` applies one kit, and a verb with no flag still lists them.
  const read = clipspindle(['brand'], dir);
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /^brands\/: 1 kit$/m);
  assert.match(read.stdout, /^  sunset  brands\/sunset\.yaml  colors, logo, fonts, end_card$/m);

  // A logo deleted between the run that wrote the kit and the export is the finding `applyBrand`
  // reports: the rows still print - the colours and the card still apply - and the run exits 1, because
  // a script has to tell a kit that applied from one that only mostly did.
  rmSync(join(dir, 'assets/graphics/brand/logo.svg'));

  const degraded = clipspindle(['brand', '--name', 'sunset'], dir);
  assert.equal(degraded.status, 1, 'a kit a frame cannot draw whole is not a kit that applied');

  const lines = degraded.stdout.trimEnd().split('\n');
  assert.equal(
    lines.at(-2),
    'brands/sunset.yaml: logo "assets/graphics/brand/logo.svg" is not a file',
    'the finding is printed before the count, in the engine sentence',
  );
  assert.equal(lines.at(-1), applyBrand({ dir, name: 'sunset' }).summary, 'and the summary still closes it');

  const verdict = clipspindle(['brand', '--name', 'sunset', '--json'], dir);
  assert.equal(verdict.status, 1, 'the same verdict, whichever way a caller asked it to print');
  assert.deepEqual(JSON.parse(verdict.stdout), applyBrand({ dir, name: 'sunset' }));

  // A name no kit carries is `openKit`'s refusal, naming the kits there are - `BrandError` in `REFUSALS`
  // is what makes the exit code 1 and the sentence the engine's rather than a stack trace.
  const unknown = clipspindle(['brand', '--name', 'spring'], dir);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /no brand kit "spring" - brands\/ holds sunset$/m);

  // A project that states no usable resolution is `overlayFrame`'s refusal through `OverlayError` in
  // `REFUSALS`: a card is placed against a frame, so the project has to state one.
  restate('720x1280', 'huge');

  const unframed = clipspindle(['brand', '--name', 'sunset'], dir);
  assert.equal(unframed.status, 1);
  assert.match(
    unframed.stderr,
    /project\.yaml: output\.resolution "huge" is not WIDTHxHEIGHT - a caption is placed against a frame/,
    'the sentence a person can act on',
  );
  assert.doesNotMatch(unframed.stderr, /^\s+at /m, 'a refusal is a sentence, not a stack trace');

  restate('huge', '720x1280');

  // A kit whose blocks are not blocks is `checked`'s refusal, and reaches the caller the same way.
  writeFileSync(join(dir, BRAND_DIRECTORY, 'broken.yaml'), 'colors: not-a-block\n');

  const broken = clipspindle(['brand', '--name', 'broken'], dir);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /brands\/broken\.yaml: colors is not a block - colors names fields, not one value/);

  // A written kit is the pair `--write` and `--file`, so a line that states half of it, or asks to
  // apply and write at once, is told the command line is wrong: exit 2, before any file is opened.
  // The write itself is the next test's.
  const files = workspace(t);
  const typed = join(files, 'dusk.yaml');
  writeFileSync(typed, 'colors:\n  background: "#101010"\n');

  const halves = [
    [['brand', '--write', 'dusk'], /--write names the kit a file is written as; --file says which file/],
    [['brand', '--file', typed], /--file is the kit --write writes - a file writes nothing without a name/],
    [
      ['brand', '--name', 'sunset', '--write', 'dusk', '--file', typed],
      /brand applies a kit with --name or writes one with --write, never both/,
    ],
  ];

  for (const [args, sentence] of halves) {
    const refused = clipspindle(args, dir);
    assert.equal(refused.status, 2, args.join(' '));
    assert.match(refused.stderr, sentence);
  }

  // The flags are in the usage text, so the surface a person reads names them beside the verb.
  const help = clipspindle(['--help'], dir);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /^  --name <name> +variant, brand: apply the named alternate/m);
  assert.match(help.stdout, /^  --write <name> +brand: write a kit under this name/m);
  assert.match(help.stdout, /^  --file <file> +brand: the YAML file whose blocks a written kit takes/m);
});

test('brand --write writes the kit the engine writes, and keeps what the file held', (t) => {
  const dir = planned(t);
  const files = workspace(t);
  const file = join(files, 'dusk.yaml');

  // A kit is written the way a person writes one: the blocks `brands/<name>.yaml` holds, in a file of
  // its own, outside the project - `--file` is read as typed rather than as a path inside the project.
  // `motion` is a block this build does not know, so the same run shows what becomes of one.
  writeFileSync(
    file,
    [
      'motion:',
      '  ease: gentle',
      'end_card:',
      '  text: Try it today.',
      'colors:',
      '  background: "#0b1f3a"',
      '  text: "#ffffff"',
      'logo: assets/graphics/brand/logo.svg',
      '',
    ].join('\n'),
  );

  assert.equal(existsSync(join(dir, BRAND_DIRECTORY)), false, 'the project holds no kit yet');

  const written = clipspindle(['brand', '--write', 'dusk', '--file', file], dir);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(
    written.stdout.trim(),
    'brands/dusk.yaml: written - dusk',
    'the file it landed in, and the kit it now holds',
  );

  // The first kit a project is given makes `brands/`, and what it holds is the tree the file held -
  // which is what makes a kit a person writes the shape the engine takes.
  const kit = readBrandKit({ dir, name: 'dusk' }).kit;
  assert.deepEqual(
    kit,
    {
      colors: { background: '#0b1f3a', text: '#ffffff' },
      logo: 'assets/graphics/brand/logo.svg',
      end_card: { text: 'Try it today.' },
      motion: { ease: 'gentle' },
    },
    'the blocks the file stated, and no others',
  );

  // The order is `writeBrandKit`'s: the fields `KIT_FIELDS` names, in its order, and then the one this
  // build does not know - a block is added to a kit rather than dropped from it.
  assert.deepEqual(Object.keys(kit), ['colors', 'logo', 'end_card', 'motion'], 'known fields first');

  // The write is the engine's, so the file is compared with `writeBrandKit` on a second identical
  // project rather than trusted: the same tree goes in and the same bytes come out.
  const other = planned(t);
  writeBrandKit({ dir: other, name: 'dusk', kit });
  assert.equal(
    readFileSync(join(dir, BRAND_DIRECTORY, 'dusk.yaml'), 'utf8'),
    readFileSync(join(other, BRAND_DIRECTORY, 'dusk.yaml'), 'utf8'),
    'a run of the verb and a call of the engine leave the same file',
  );

  // One report printed two ways. Writing the same kit again is the same file - it does not move - so
  // the engine is asked the same project, the rule the other brand tests follow.
  const data = clipspindle(['brand', '--write', 'dusk', '--file', file, '--json'], dir);
  assert.equal(data.status, 0, data.stderr);
  assert.deepEqual(
    JSON.parse(data.stdout),
    writeBrandKit({ dir, name: 'dusk', kit }),
    'brand --write --json is the object writeBrandKit answers with',
  );

  // And a kit the verb wrote is a kit the verb reads: one row, naming the file and its blocks.
  const read = clipspindle(['brand'], dir);
  assert.equal(read.status, 0, read.stderr);
  assert.match(read.stdout, /^  dusk  brands\/dusk\.yaml  colors, logo, end_card, motion$/m);
});

test('brand --write refuses a kit it cannot write, in the engine words', (t) => {
  const dir = planned(t);
  const files = workspace(t);

  // One file per refusal, named after what it states, so the sentence that comes back can be traced.
  const stated = (name, body) => {
    const path = join(files, name);
    writeFileSync(path, body);
    return path;
  };
  const refuse = (args) => clipspindle(['brand', ...args], dir);

  // A file the YAML subset will not read is a refusal naming the path and the line that carried it -
  // the split `--patch` draws, so a person's file is one sentence rather than a stack trace.
  const unreadable = refuse(['--write', 'dusk', '--file', stated('flow.yaml', 'colors:\n  background: [a]\n')]);
  assert.equal(unreadable.status, 1);
  assert.match(unreadable.stderr, /flow\.yaml": line 2: a flow sequence is outside the subset/);

  // A kit is a block of named blocks; a list, a block that is one value, or a file that states nothing
  // is `checked`'s refusal, and it names the file the kit would have been written to.
  const listed = refuse(['--write', 'dusk', '--file', stated('list.yaml', '- a colour\n')]);
  assert.equal(listed.status, 1);
  assert.match(
    listed.stderr,
    /brands\/dusk\.yaml is not a kit - a kit names colors, a logo, fonts, an end card and a caption theme/,
  );

  const oneValue = refuse(['--write', 'dusk', '--file', stated('colors.yaml', 'colors: not-a-block\n')]);
  assert.equal(oneValue.status, 1);
  assert.match(oneValue.stderr, /brands\/dusk\.yaml: colors is not a block - colors names fields, not one value/);

  const blank = refuse(['--write', 'dusk', '--file', stated('blank.yaml', '\n')]);
  assert.equal(blank.status, 1);
  assert.match(blank.stderr, /brands\/dusk\.yaml is not a kit/, 'an empty file states no kit');

  // A name that is not a word is `kitName`'s refusal, which is the project's rather than the line's.
  const badName = refuse(['--write', 'dusk kit', '--file', stated('name.yaml', 'logo: assets/logo.svg\n')]);
  assert.equal(badName.status, 1);
  assert.match(badName.stderr, /"dusk kit" is not a kit name - a kit is one word under brands\//);

  // A path typed at a prompt is the other kind of mistake: usage, and the flag is named.
  const missing = refuse(['--write', 'dusk', '--file', join(files, 'nowhere.yaml')]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--file names the file a kit is read from - there is no ".*nowhere\.yaml"/);

  // Nothing any of them was given reached the project - not even the directory a kit would live in.
  assert.equal(existsSync(join(dir, BRAND_DIRECTORY)), false, 'a refused kit writes nothing');
});

test('job prints the record and the log, and cancel asks a run to stop', (t) => {
  const dir = generated(t);

  const state = clipspindle(['job'], dir);
  assert.equal(state.status, 0, state.stderr);
  assert.match(state.stdout, /^generate: complete - 2 of 2 steps made$/m);
  assert.match(state.stdout, /^01  opened/m, 'the log line the run wrote first');

  const stopped = clipspindle(['cancel', '--job', 'take-2'], dir);
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.equal(stopped.stdout.trim(), 'jobs/take-2.cancel written - the run stops at its next step');
  assert.equal(existsSync(join(dir, 'jobs', 'take-2.cancel')), true, 'the marker a run asks about');
});

test('a verb that cannot do its work refuses in the engine words and exits 1', (t) => {
  const dir = assembled(t);

  const outside = clipspindle(['generate'], workspace(t));
  assert.equal(outside.status, 1, 'a directory that is not a project is a refusal, not an empty answer');
  assert.match(outside.stderr, /^clipspindle: .*no project\.yaml/m);

  const unknown = clipspindle(['timeline', '--scenes', 'scene-99'], dir);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /scene-99 is not a scene of this project/);

  // Both render verbs are held to the refusal a machine with no program gets: reaching that
  // sentence is what shows the verb handed the engine its own directory and its own flag.
  const preview = clipspindle(['preview', '--renderer', 'definitely-not-a-program'], dir);
  assert.equal(preview.status, 1);
  assert.match(preview.stderr, /no program "definitely-not-a-program" is on this machine/);

  const format = clipspindle(['export', '--format', 'poster'], dir);
  assert.equal(format.status, 1);
  assert.match(format.stderr, /no export format "poster"/);

  const root = workspace(t);
  clipspindle(['init', 'blank'], root);

  const none = clipspindle(['assemble', 'blank'], root);
  assert.equal(none.status, 1, 'a project with no storyboard has no cut to build');
  assert.match(none.stderr, /storyboard\.yaml is not there - a rough cut is built from the scenes of one/);
});

test('a flag a verb does not take, and a job name that is not a file, are usage', (t) => {
  const dir = assembled(t);

  const wrong = clipspindle(['status', '--job', 'generate'], dir);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /no --job here; status takes --json/);

  const bad = clipspindle(['job', '--job', 'done already'], dir);
  assert.equal(bad.status, 2, "a name typed at a prompt is the command line's mistake");
  assert.match(bad.stderr, /--job names the record's file - a bare word such as "generate"/);

  const scenes = clipspindle(['timeline', '--scenes', 'scene-01@later'], dir);
  assert.equal(scenes.status, 2);
  assert.match(scenes.stderr, /"scene-01@later" states no start a film can begin at/);

  // A flag one verb takes is not a flag every verb takes, and the refusal names the verb.
  const named = clipspindle(['status', '--name', 'alt-hook'], dir);
  assert.equal(named.status, 2);
  assert.match(named.stderr, /no --name here; status takes --json/);

  const unvalued = clipspindle(['variant', '--name'], dir);
  assert.equal(unvalued.status, 2);
  assert.match(unvalued.stderr, /--name needs a value/);
});

test('the usage text names every verb, so the table is the surface a script reads', (t) => {
  const out = clipspindle(['--help'], workspace(t));

  assert.equal(out.status, 0, out.stderr);

  for (const verb of VERBS) {
    assert.match(out.stdout, new RegExp(`^  ${verb} `, 'm'), `${verb} is in the table`);
  }
});


// `approve` is what makes a person's word a fact about bytes: it is the one write somebody can run by
// hand that records the digest and the size of the file the scene names, and it exists because a
// `ready` line typed into the file is read as `needs_review` - nobody can say they looked.

/** The take these tests approve, so the size they assert is counted rather than added up by eye. */
const TAKE = 'a take a person watched';

test('approve records the digest and the size of the file the scene names', (t) => {
  const dir = generated(t);
  writeFileSync(join(dir, 'assets/generated/scene-01.mp4'), TAKE);

  const out = clipspindle(['approve', 'scene-01'], dir);

  assert.equal(out.status, 0, out.stderr);
  assert.match(
    out.stdout,
    new RegExp(`^approved: scene-01 - sha256:[0-9a-f]{64}, ${Buffer.byteLength(TAKE)} bytes$`, 'm'),
    'the scene, the digest of the file, and how big it was',
  );

  const scene = readProject(dir).storyboard.scenes[0];
  assert.equal(scene.visual.status, 'ready', 'the file is the one it was approved for');
  assert.equal(scene.visual.approval.bytes, Buffer.byteLength(TAKE));
});

test('approve names the project first when it is not this directory', (t) => {
  const dir = generated(t);

  const out = clipspindle(['approve', basename(dir), 'scene-02'], dirname(dir));

  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /^approved: scene-02 /m);
});

test('approve refuses a scene with nothing to approve, and writes nothing', (t) => {
  const dir = planned(t);
  const before = readFileSync(join(dir, 'storyboard.yaml'), 'utf8');

  const out = clipspindle(['approve', 'scene-01'], dir);

  assert.equal(out.status, 1, 'a refusal, not a usage error');
  assert.match(out.stderr, /scene-01 names no media/);
  assert.match(out.stderr, /visual\.source/, 'and the field to fix');
  assert.equal(readFileSync(join(dir, 'storyboard.yaml'), 'utf8'), before, 'a refusal leaves the file alone');
});

test('approve answers a scene the storyboard does not hold with the ids it does', (t) => {
  const dir = generated(t);

  const out = clipspindle(['approve', 'scene-09'], dir);

  assert.equal(out.status, 1);
  assert.match(out.stderr, /no scene "scene-09"/);
  assert.match(out.stderr, /scene-01, scene-02/, 'the reader names what the file holds');
});

test('approve --json prints the write itself, with the approval beside the fields', (t) => {
  const dir = generated(t);

  const out = clipspindle(['approve', '--json', 'scene-02'], dir);

  assert.equal(out.status, 0, out.stderr);

  const written = JSON.parse(out.stdout);
  assert.equal(written.scene, 'scene-02');
  assert.match(written.approval.digest, /^sha256:[0-9a-f]{64}$/);
  assert.equal(
    written.fields.join(', '),
    'visual.status',
    'the approval is a consequence of the write, not a field the caller named',
  );
});
