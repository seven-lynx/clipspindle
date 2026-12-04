// The variation mode and the brand kit (`src/variants.js`, `src/brand.js`): alternates recorded against
// the project they belong to, and a kit of colours, logo, fonts and end card applied by name.
//
// The fixtures are projects `init` wrote and `plan` planned, with the brand files a person copies in
// afterwards, so what a report places is what the engine really leaves behind. The states a test has
// to stage are the ones a person reaches on a machine nobody runs a test on: a logo deleted between
// the run that made the kit and the export, a path that points out of the project, a colour typed as
// a name, a card longer than the safe area holds, a variant that still names a scene the storyboard
// no longer has.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  BRAND_DIRECTORY,
  BrandError,
  COLOR_PATTERN,
  COLOR_ROLES,
  DEFAULT_KIT,
  KIT_EXTENSION,
  applyBrand,
  listBrandKits,
  readBrandKit,
  writeBrandKit,
} from '../src/brand.js';
import { initProject } from '../src/init.js';
import { overlayFrame } from '../src/overlays.js';
import { planProject } from '../src/planner.js';
import { ProjectError, readProject } from '../src/project.js';
import {
  VARIANTS_FILE,
  VARIANT_TARGETS,
  VariantsError,
  planVariant,
  readVariants,
  recordVariant,
} from '../src/variants.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-variants-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** The three beats the brief below holds, in the order the file writes them. */
const BEATS = [
  'Meet a clearer way to organize your work.',
  'Find the details you need, right when you need them.',
  'Try it today.',
];

/** A brief a person filled in: the skeleton `init` writes, with the section the planner reads. */
const BRIEF = ['# Spring feature launch', '', '## What this is', '', BEATS.join(' '), ''].join('\n');

/** A project `init` wrote and `plan` planned: three scenes, each with the words the brief gave it. */
function planned(t) {
  const dir = initProject({ name: 'spring-launch', cwd: workspace(t), template: 'product-ad' }).dir;
  writeFileSync(join(dir, 'brief.md'), BRIEF);
  // The template seeded a storyboard; the plan these tests want is the one that replaces it.
  planProject({ dir, overwrite: true });
  return dir;
}

/** A logo and a font in the directory `style.brand_assets` names, the way a person drops them in. */
function brandFiles(dir) {
  writeFileSync(join(dir, 'assets/graphics/brand/logo.svg'), 'not really a logo');
  writeFileSync(join(dir, 'assets/graphics/brand/inter.ttf'), 'not really a font');
}

/** The kit the tests apply: the four things a kit of this build holds, all of them on disk. */
const KIT = {
  colors: { background: '#0b1f3a', text: '#ffffff', accent: '#f5a524' },
  logo: 'assets/graphics/brand/logo.svg',
  fonts: [{ family: 'Inter', path: 'assets/graphics/brand/inter.ttf' }],
  end_card: { text: 'Spring is here. Start free today.', held_seconds: 4 },
};

/** A planned project with a logo, a font and the kit above recorded as `default`. */
function brandProject(t) {
  const dir = planned(t);
  brandFiles(dir);
  writeBrandKit({ dir, kit: KIT });
  return dir;
}

/** The kit file a name is, as the constants say: `brands/default.yaml`. */
const kitPath = (dir, name = DEFAULT_KIT) =>
  join(dir, BRAND_DIRECTORY, `${name}${KIT_EXTENSION}`);

test('the lists a kit and a variant answer to are closed and frozen', () => {
  for (const list of [COLOR_ROLES, VARIANT_TARGETS]) {
    assert.ok(Object.isFrozen(list));
    assert.ok(list.length > 0);
    assert.equal(new Set(list).size, list.length, 'no role and no target is named twice');
  }

  assert.deepEqual([...COLOR_ROLES], ['background', 'text', 'accent'], 'the roles a renderer tints');
  assert.deepEqual([...VARIANT_TARGETS], ['hook', 'call-to-action'], 'the beats a role names');

  assert.match('#0b1f3a', COLOR_PATTERN);
  assert.doesNotMatch('navy', COLOR_PATTERN, 'a colour is hex, not a name');

  assert.equal(BRAND_DIRECTORY, 'brands');
  assert.equal(VARIANTS_FILE, 'edit/variants.yaml', 'variants sit beside the cut, not in it');
  for (const relative of [BRAND_DIRECTORY, VARIANTS_FILE]) {
    assert.doesNotMatch(relative, /^([A-Za-z]:|\\|\/)/, `${relative} is project-relative`);
  }
});

test('a kit is written as text and read back by name', (t) => {
  const dir = brandProject(t);
  const text = readFileSync(kitPath(dir), 'utf8');

  const order = ['colors:', 'logo:', 'fonts:', 'end_card:'].map((block) => text.indexOf(`\n${block}`));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "the blocks print in the module's order");
  assert.match(text, /background: "#0b1f3a"/, 'a colour is quoted, because # would read as a comment');
  assert.deepEqual(listBrandKits({ dir }), [DEFAULT_KIT]);

  const read = readBrandKit({ dir });
  assert.equal(read.relative, 'brands/default.yaml');
  assert.equal(read.path, kitPath(dir));
  assert.deepEqual(read.kit, KIT, 'the data read back is the data written');
});

test('one kit is applied to a vertical frame and a landscape one, and there is still one kit', (t) => {
  const dir = brandProject(t);
  const portrait = applyBrand({ dir, frame: overlayFrame({ output: { resolution: '720x1280' } }) });
  const wide = applyBrand({ dir, frame: overlayFrame({ output: { resolution: '1280x720' } }) });

  assert.equal(portrait.ok, true, portrait.findings.map((finding) => finding.message).join('; '));
  assert.deepEqual(portrait.colors, KIT.colors);
  assert.deepEqual(wide.colors, portrait.colors, 'the same colours at every frame');
  assert.deepEqual(wide.logo, portrait.logo);
  assert.deepEqual(wide.fonts, portrait.fonts);
  assert.equal(portrait.logo.presence, 'present');
  assert.deepEqual(portrait.fonts, [{ family: 'Inter', path: KIT.fonts[0].path, presence: 'present' }]);

  const frames = [
    [portrait, overlayFrame({ output: { resolution: '720x1280' } })],
    [wide, overlayFrame({ output: { resolution: '1280x720' } })],
  ];
  for (const [report, frame] of frames) {
    const rect = report.end_card.rect;
    assert.equal(report.end_card.placed, true);
    assert.equal(rect.x, frame.margin);
    assert.equal(rect.width, frame.width - frame.margin * 2);
    assert.ok(rect.y >= 0 && rect.y + rect.height <= frame.height, 'the card is inside its own frame');
  }

  assert.notDeepEqual(portrait.end_card.rect, wide.end_card.rect, 'each frame is placed in its pixels');
  assert.deepEqual(readdirSync(join(dir, BRAND_DIRECTORY)), ['default.yaml'], 'one kit, two frames');
  assert.match(portrait.summary, /^default: 3 colours, a logo, 1 font, end card placed$/);
});

test('the frame a kit is applied to is the project own when a caller names none', (t) => {
  const dir = brandProject(t);
  const report = applyBrand({ dir });
  const stated = overlayFrame(readProject(dir).project);

  assert.deepEqual(report.end_card.rect, applyBrand({ dir, frame: stated }).end_card.rect);
  assert.equal(report.end_card.held_seconds, 4);
  assert.equal(report.end_card.text, KIT.end_card.text);
});

test('a name no kit carries is refused with the kits there are', (t) => {
  const dir = brandProject(t);
  writeBrandKit({ dir, name: 'winter', kit: KIT });

  assert.throws(() => readBrandKit({ dir, name: 'spring' }), (error) => {
    assert.ok(error instanceof BrandError);
    assert.match(error.message, /no brand kit "spring"/);
    assert.match(error.message, /brands\/ holds default, winter$/);
    return true;
  });
});

test('a logo and a font that are not there are reported in the words validate used', (t) => {
  const dir = brandProject(t);
  rmSync(join(dir, 'assets/graphics/brand/logo.svg'));
  rmSync(join(dir, 'assets/graphics/brand/inter.ttf'));

  const report = applyBrand({ dir });

  assert.equal(report.ok, false);
  assert.deepEqual(report.findings.map((finding) => finding.code), ['asset-missing', 'asset-missing']);
  assert.equal(report.findings[0].file, 'brands/default.yaml');
  assert.equal(
    report.findings[0].message,
    'brands/default.yaml: logo "assets/graphics/brand/logo.svg" is not a file',
  );
  assert.match(report.findings[1].message, /^brands\/default\.yaml: fonts\[0\]\.path .* is not a file$/);
  assert.equal(report.logo.presence, 'missing');
  assert.deepEqual(report.colors, KIT.colors, 'the colours still apply');
  assert.equal(report.end_card.placed, true, 'the card still places');
  assert.match(report.summary, /2 problems$/);
});

test('a path that leaves the project is outside, not missing', (t) => {
  const dir = brandProject(t);
  writeBrandKit({ dir, kit: { ...KIT, logo: '../elsewhere/logo.svg' } });

  const report = applyBrand({ dir });

  assert.deepEqual(report.findings.map((finding) => finding.code), ['asset-outside-project']);
  assert.equal(report.logo.presence, 'outside');
  assert.equal(report.logo.path, '../elsewhere/logo.svg', 'the path is reported as written');
  assert.match(report.findings[0].message, /leaves the project/);
});

test('a colour that is not #rrggbb is reported by role, and does not apply', (t) => {
  const dir = brandProject(t);
  writeBrandKit({
    dir,
    kit: { ...KIT, colors: { background: '#0b1f3a', accent: 'blue', highlight: '#ffffff' } },
  });

  const report = applyBrand({ dir });

  assert.deepEqual(report.colors, { background: '#0b1f3a' }, 'only the colour that is one applies');
  assert.deepEqual(report.findings.map((finding) => finding.field), ['colors.accent', 'colors.highlight']);
  assert.deepEqual(report.findings.map((finding) => finding.code), [
    'brand-color-invalid',
    'brand-color-invalid',
  ]);
  assert.match(report.findings[0].message, /"blue" is not a #rrggbb colour/);
  assert.match(report.findings[1].message, /a kit tints background, text, accent$/);
  assert.equal(report.findings[0].role, 'accent');
});

test('an end card longer than the safe area is reported, not cropped', (t) => {
  const dir = brandProject(t);
  const text = 'Spring is here, and everything that comes with it, for everyone who wants it, on every screen you own.';
  writeBrandKit({ dir, kit: { ...KIT, end_card: { text, held_seconds: 4 } } });

  const report = applyBrand({ dir });

  const [finding] = report.findings;
  assert.equal(finding.code, 'overlay-overflow');
  assert.equal(finding.reason, 'too-many-lines');
  assert.equal(finding.field, 'end_card.text');
  assert.equal(report.end_card.placed, false);
  assert.equal(report.end_card.rect, null, 'no rectangle, because there is nowhere it fits');
  assert.deepEqual(report.end_card.lines.join(' '), text, 'every word is still there, in order');
  assert.match(finding.message, /reported rather than cropped/);
  assert.match(report.summary, /end card reported, 1 problem$/);
});

test('a card length that is not a positive number is reported as a duration', (t) => {
  const dir = brandProject(t);
  writeBrandKit({ dir, kit: { ...KIT, end_card: { text: 'Start free', held_seconds: 0 } } });

  const report = applyBrand({ dir });

  assert.deepEqual(report.findings.map((finding) => finding.code), ['duration-invalid']);
  assert.equal(report.end_card.held_seconds, null, 'a length nobody stated is absent');
  assert.match(report.findings[0].message, /end_card held_seconds 0 is not a positive number of seconds/);
});

test('a kit whose blocks are not blocks is refused rather than drawn', (t) => {
  const dir = brandProject(t);
  writeFileSync(kitPath(dir, 'broken'), 'colors: red\n');

  assert.throws(() => readBrandKit({ dir, name: 'broken' }), (error) => {
    assert.ok(error instanceof BrandError);
    assert.match(error.message, /brands\/broken\.yaml: colors is not a block/);
    return true;
  });
  assert.throws(() => applyBrand({ dir, name: 'broken' }), /colors is not a block/);
});

test('a name that is not a word cannot leave the brands directory', (t) => {
  const dir = brandProject(t);

  assert.throws(() => readBrandKit({ dir, name: '../escape' }), (error) => {
    assert.ok(error instanceof BrandError);
    assert.match(error.message, /is not a kit name/);
    return true;
  });
  assert.equal(existsSync(join(dir, 'escape.yaml')), false);
});

test('two alternates of one project are recorded in one file, and nothing else moves', (t) => {
  const dir = planned(t);
  const storyboard = readFileSync(join(dir, 'storyboard.yaml'), 'utf8');
  const entries = readdirSync(dir).sort();

  const hook = recordVariant({
    dir,
    name: 'alt-hook',
    patch: { hook: { narration: 'Meet a calmer inbox.', on_screen_text: 'A calmer inbox' } },
  });
  recordVariant({ dir, name: 'alt-cta', patch: { 'call-to-action': { on_screen_text: 'Start free' } } });

  assert.equal(hook.relative, VARIANTS_FILE);
  assert.equal(hook.path, join(dir, VARIANTS_FILE));
  assert.deepEqual(hook.targets, ['hook']);
  assert.equal(readFileSync(join(dir, 'storyboard.yaml'), 'utf8'), storyboard, 'the storyboard is untouched');
  assert.deepEqual(readdirSync(dir).sort(), entries, 'no second project was made to hold a second hook');
  assert.deepEqual(Object.keys(readVariants({ dir }).variants), ['alt-hook', 'alt-cta']);

  const text = readFileSync(join(dir, VARIANTS_FILE), 'utf8');
  assert.equal(text.match(/^variants:$/gm).length, 1, 'one file holds both alternates');
});

test('a variant is the storyboard with its alternates applied, scene by scene', (t) => {
  const dir = planned(t);
  recordVariant({
    dir,
    name: 'alt-hook',
    patch: {
      hook: { narration: 'Meet a calmer inbox.', on_screen_text: 'A calmer inbox' },
      'scene-02': { duration_seconds: 9 },
    },
  });

  const before = readProject(dir).storyboard;
  const report = planVariant({ dir, name: 'alt-hook' });

  assert.equal(report.ok, true);
  assert.deepEqual(report.changes, [
    { scene: 'scene-01', field: 'narration' },
    { scene: 'scene-01', field: 'on_screen_text' },
    { scene: 'scene-02', field: 'duration_seconds' },
  ]);
  assert.equal(report.summary, 'alt-hook: 2 scenes changed, 3 fields');
  assert.deepEqual(
    report.storyboard.scenes.map((scene) => scene.id),
    before.scenes.map((scene) => scene.id),
    'the scenes, their order and their ids are the project ones',
  );
  assert.equal(report.storyboard.scenes[0].narration, 'Meet a calmer inbox.');
  assert.equal(report.storyboard.scenes[0].on_screen_text, 'A calmer inbox');
  assert.equal(report.storyboard.scenes[1].duration_seconds, 9);
  assert.deepEqual(report.storyboard.scenes[2], before.scenes[2], 'a scene the variant names is untouched');
  assert.notEqual(before.scenes[0].narration, 'Meet a calmer inbox.', 'the project keeps its own words');
  assert.equal(report.storyboard.schema_version, before.schema_version);
});

test('a target the storyboard no longer holds is reported while the rest apply', (t) => {
  const dir = planned(t);
  recordVariant({
    dir,
    name: 'alt-hook',
    patch: {
      'scene-07': { narration: 'A scene that was cut' },
      hook: { narration: 'Meet a calmer inbox.' },
    },
  });

  const report = planVariant({ dir, name: 'alt-hook' });

  assert.equal(report.ok, false);
  assert.deepEqual(report.findings.map((finding) => finding.code), ['variant-target-missing']);
  assert.equal(report.findings[0].variant, 'alt-hook');
  assert.deepEqual(report.changes, [{ scene: 'scene-01', field: 'narration' }]);
  assert.equal(report.storyboard.scenes[0].narration, 'Meet a calmer inbox.');
  assert.match(
    report.findings[0].message,
    /neither hook nor call-to-action nor a scene this storyboard holds \(scene-01, scene-02, scene-03\)/,
  );
  assert.match(report.summary, /1 problem$/);
});

test('a field an edit may not change is the caller bug', (t) => {
  const dir = planned(t);

  assert.throws(
    () => recordVariant({ dir, name: 'alt-hook', patch: { hook: { id: 'scene-09' } } }),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(error.message, /a scene id is not an edit/);
      return true;
    },
  );
  assert.throws(
    () => recordVariant({ dir, name: 'alt-hook', patch: { hook: { tempo: 'fast' } } }),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(error.message, /"tempo" is not a field an edit may change/);
      return true;
    },
  );
  assert.throws(() => recordVariant({ dir, name: 'alt-hook', patch: {} }), /at least one target/);
  assert.equal(existsSync(join(dir, VARIANTS_FILE)), false, 'a refused variant writes nothing');
});

test('a variant the file does not hold is refused with the names it has', (t) => {
  const dir = planned(t);
  recordVariant({ dir, name: 'alt-hook', patch: { hook: { narration: 'Meet a calmer inbox.' } } });

  assert.throws(() => planVariant({ dir, name: 'alt-cta' }), (error) => {
    assert.ok(error instanceof VariantsError);
    assert.match(error.message, /no variant "alt-cta" - edit\/variants\.yaml holds alt-hook$/);
    return true;
  });
});

test('a variant name is a word, so a variant cannot leave its file', (t) => {
  const dir = planned(t);

  assert.throws(
    () => recordVariant({ dir, name: '../escape', patch: { hook: { narration: 'x' } } }),
    (error) => {
      assert.ok(error instanceof VariantsError);
      assert.match(error.message, /is not a variant name/);
      return true;
    },
  );
  assert.equal(existsSync(join(dir, 'escape')), false);
});

test('a project with no variants file has none, and a variant with no storyboard is refused', (t) => {
  const dir = initProject({ name: 'blank', cwd: workspace(t) }).dir;
  const read = readVariants({ dir });

  assert.deepEqual(read.variants, {});
  assert.equal(read.path, null, 'no file, rather than an empty one');
  assert.equal(existsSync(join(dir, VARIANTS_FILE)), false);

  assert.throws(() => planVariant({ dir, name: 'alt-hook' }), (error) => {
    assert.ok(error instanceof VariantsError);
    assert.match(error.message, /storyboard\.yaml is not there/);
    return true;
  });
});

test('both modules refuse what is not a project, and a directory that is not a path', (t) => {
  const empty = workspace(t);

  for (const call of [
    () => applyBrand({ dir: empty }),
    () => readBrandKit({ dir: empty }),
    () => listBrandKits({ dir: empty }),
    () => readVariants({ dir: empty }),
    () => planVariant({ dir: empty, name: 'alt-hook' }),
  ]) {
    assert.throws(call, (error) => {
      assert.ok(error instanceof ProjectError);
      assert.match(error.message, /no project\.yaml$/);
      return true;
    });
  }

  for (const call of [
    () => applyBrand({ dir: 42 }),
    () => readVariants({ dir: 42 }),
    () => planVariant({ dir: 42, name: 'alt-hook' }),
    () => recordVariant({ dir: 42, name: 'alt-hook', patch: { hook: { narration: 'x' } } }),
  ]) {
    assert.throws(call, TypeError, 'a directory that is not a path is a caller bug');
  }
});
