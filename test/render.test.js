// The renderer and the delivery (`src/render.js`, `src/export.js`): what the film is, what program
// draws it, and what the project keeps as the record of the run.
//
// Nothing here needs ffmpeg. The renderer is a script the test writes into the temporary project and
// runs with `process.execPath`, so a render is a real child process - spawned, quoted when it fails,
// believed only when the file is there - on every platform the suite runs on, and what it writes is
// the argv it was handed. The fixtures are projects `init` wrote, `plan` planned, `assemble` cut and
// a person gave `audio` and `captions` to, so the film planned is the one the engine really leaves.
//
// The states a test has to stage are the ones a person reaches on a machine nobody runs a test on: an
// asset deleted between the cut and the export, a program that fails with a filter it will not parse,
// a program that exits 0 and writes nothing, a machine that has no program at all, a scene shorter
// than the fade joining it, and a caption wider than the safe area holds.

import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { assembleProject } from '../src/assemble.js';
import { applyBrand, BRAND_DIRECTORY, writeBrandKit } from '../src/brand.js';
import {
  CAPTION_EXTENSION,
  DEFAULT_FORMAT,
  EXPORTS_DIRECTORY,
  EXPORT_FORMATS,
  ExportError,
  exportProject,
  findProbe,
  previewProject,
  softwareVersion,
  srtText,
} from '../src/export.js';
import { initProject } from '../src/init.js';
import { planOverlays } from '../src/overlays.js';
import { planProject } from '../src/planner.js';
import { PROJECT_FILE, ROUGH_CUT_FILE } from '../src/project.js';
import {
  DEFAULT_RENDERER,
  DEFAULT_RENDER_LIMIT_MS,
  DELIVERY_QUALITY,
  DRAWN_TEXT,
  END_CARD_SCENE,
  FADE_SECONDS,
  IMAGE_EXTENSIONS,
  PREVIEW_FILE,
  PREVIEW_LONG_EDGE,
  RenderError,
  filterText,
  fitFrame,
  planRender,
  renderArgv,
  renderProject,
  scaleFrame,
} from '../src/render.js';
import { updateScene } from '../src/storyboard.js';
import { parse, toValue } from '../src/yaml.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-render-'));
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

/** The scene ids a planned `product-ad` project holds, in storyboard order. */
const IDS = ['scene-01', 'scene-02', 'scene-03'];

/** A project `init` wrote and `plan` planned: two `generated_video` scenes and the closing card. */
function planned(t) {
  const dir = initProject({ name: 'spring-launch', cwd: workspace(t), template: 'product-ad' }).dir;
  writeFileSync(join(dir, 'brief.md'), BRIEF);
  // The template seeded a storyboard; the plan this test wants is the one that replaces it.
  planProject({ dir, overwrite: true });
  return dir;
}

/** Set the three scene lengths, so a timing assertion reads as the numbers the test chose. */
function lengths(dir, values) {
  values.forEach((seconds, index) => updateScene(dir, IDS[index], { duration_seconds: seconds }));
}

/**
 * A scene a generate run filled: the asset on disk under `assets/generated/`, and the storyboard
 * saying `ready` with that path - what `src/generate.js` leaves behind after a mock run.
 */
function filled(dir, id) {
  const relative = `assets/generated/${id}.mp4`;
  mkdirSync(join(dir, 'assets/generated'), { recursive: true });
  writeFileSync(join(dir, relative), `not really a video: ${id}`);
  updateScene(dir, id, { 'visual.status': 'ready', 'visual.source': relative });
  return relative;
}

/**
 * A project with a rough cut: `scene-01` and `scene-02` placed from their files, the closing
 * `title_card` placed from its words, and three lengths the test chose, so the film runs sixteen
 * seconds - five, seven, four.
 */
function cut(t) {
  const dir = planned(t);
  filled(dir, 'scene-01');
  filled(dir, 'scene-02');
  lengths(dir, [5, 7, 4]);
  updateScene(dir, 'scene-03', { on_screen_text: 'Try it today' });
  assembleProject({ dir });
  return dir;
}

/**
 * A project whose kit states the three colours and the card it ends on - the example
 * `docs/formats.md` prints under "Brands", written by the engine rather than typed into the test.
 */
const KIT = {
  colors: { background: '#0b1f3a', text: '#ffffff', accent: '#f5a524' },
  end_card: { text: 'Try it today.', held_seconds: 4 },
};

/** The same cut, with a kit in `brands/` that a person wrote before rendering. */
function kitted(t) {
  const dir = cut(t);
  writeBrandKit({ dir, kit: KIT });
  return dir;
}

/**
 * The same cut, with a kit that places its card but states no colour at all: a kit can say where the
 * film ends without saying anything about how it is drawn.
 */
function cardOnly(t) {
  const dir = cut(t);
  writeBrandKit({ dir, kit: { end_card: KIT.end_card } });
  return dir;
}

/** A font file in the project, at the project-relative path a kit names its type by. */
function fontFile(dir) {
  const relative = 'assets/graphics/brand/inter.ttf';
  mkdirSync(join(dir, 'assets/graphics/brand'), { recursive: true });
  writeFileSync(join(dir, relative), 'not really a font');
  return relative;
}

/**
 * The first face this machine has, of the three `test/overlays.test.js` lists first: a measured budget
 * needs a font, and the tree ships none, so the test reads the machine's own and skips where there is
 * none rather than shipping bytes under a licence this repository cannot grant.
 */
const SYSTEM_FONTS = [
  'C:/Windows/Fonts/arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
];

/** That face, copied into the project at the path a kit names its type by - or `null` where none is. */
function realFont(dir) {
  const source = SYSTEM_FONTS.find((path) => existsSync(path));
  if (source === undefined) return null;

  const relative = 'assets/graphics/brand/inter.ttf';
  mkdirSync(join(dir, 'assets/graphics/brand'), { recursive: true });
  copyFileSync(source, join(dir, relative));
  return relative;
}

/** The same cut, with a kit that states the colours and the type its cards are drawn in. */
function typed(t) {
  const dir = cut(t);
  writeBrandKit({ dir, kit: { ...KIT, fonts: [{ family: 'Inter', path: fontFile(dir) }] } });
  return dir;
}

/** The cut's file, with blocks appended the way a person edits their own edit data. */
function append(dir, yaml) {
  const path = join(dir, ROUGH_CUT_FILE);
  const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n').replace(/\n*$/, '\n');
  writeFileSync(path, `${text}${yaml}`);
}

/** A file under `assets/audio/`, written so the project names something that is there. */
function audioFile(dir, name) {
  const relative = `assets/audio/${name}`;
  mkdirSync(join(dir, 'assets/audio'), { recursive: true });
  writeFileSync(join(dir, relative), `not really audio: ${name}`);
  return relative;
}

/** The cut with a narration track, a music bed under it, and captions turned on. */
function withAudio(t) {
  const dir = cut(t);
  const narration = audioFile(dir, 'narration.wav');
  const music = audioFile(dir, 'bed-music.wav');
  append(
    dir,
    `audio:\n  narration: "${narration}"\n  music: "${music}"\n  music_gain_db: -18\ncaptions:\n  enabled: true\n  language: "en"\n`,
  );
  return dir;
}

/** The same cut with its captions on, and a kit that states the theme they are drawn in. */
function themed(t, captions) {
  const dir = withAudio(t);
  writeBrandKit({ dir, kit: { ...KIT, captions } });
  return dir;
}

/** The cut's second scene joining with a fade, so one film has both a fade and a cut in it. */
function faded(dir) {
  const path = join(dir, ROUGH_CUT_FILE);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/transition_in: cut/, 'transition_in: fade'));
  return dir;
}

/** `project.yaml` with one setting a person could have edited by hand. */
function setting(dir, name, value) {
  const path = join(dir, PROJECT_FILE);
  writeFileSync(path, readFileSync(path, 'utf8').replace(new RegExp(`${name}: .*`), `${name}: ${value}`));
}

/** The record an export wrote, read back as the data the file holds. */
function recordOf(dir, format) {
  return toValue(parse(readFileSync(join(dir, EXPORTS_DIRECTORY, `${format}.yaml`), 'utf8')));
}

/**
 * The renderer a machine has: a script the test writes and `node` runs, so a render is a real child
 * process without a video tool being installed anywhere the suite runs.
 *
 * It is a pair - the program that draws the film and the probe that reads it back - because an
 * install is one, and an export measures what it wrote before it records it. `probeBody` is the
 * second half, so a test that is about something else gets a probe that reports the plan's own
 * numbers and need not mention it.
 */
let programs = 0;
function program(dir, body, probeBody = MEASURES) {
  programs += 1;
  const path = join(dir, `renderer-${programs}.mjs`);
  const probePath = join(dir, `probe-${programs}.mjs`);
  writeFileSync(path, body);
  writeFileSync(probePath, probeBody);
  return {
    command: process.execPath,
    args: [path],
    probe: { command: process.execPath, args: [probePath] },
  };
}

/** A program that draws the film, and keeps the argv it was handed as the film's bytes. */
const WRITES = `import { writeFileSync } from 'node:fs';
writeFileSync(process.argv.at(-1), JSON.stringify(process.argv.slice(2)));
`;

/**
 * The plan the stub renderer was handed, read out of the film it left: the frame the graph scales to
 * and the length `-t` closes it at. Every probe below starts from these two lines.
 */
const PLANNED = `import { readFileSync } from 'node:fs';
const drawn = JSON.parse(readFileSync(process.argv.at(-1), 'utf8'));
const [, width, height] = /scale=(\\d+):(\\d+)/.exec(drawn[drawn.indexOf('-filter_complex') + 1]);
const duration = drawn.at(-2);
`;

/**
 * A probe that reports what the plan asked for - the frame and the length - which is what a real one
 * says about a film that was drawn as it was told to be.
 */
const MEASURES = `${PLANNED}process.stdout.write(JSON.stringify({ streams: [{ width: Number(width), height: Number(height) }], format: { duration } }));
`;

/** A probe that read a film of another shape than the one that was planned and drawn. */
const MISSHAPEN = `${PLANNED}process.stdout.write(JSON.stringify({ streams: [{ width: Number(width) - 80, height: Number(height) }], format: { duration } }));
`;

/** A probe that read a film two frames longer than the one the plan asked for. */
const LONGER = `${PLANNED}process.stdout.write(JSON.stringify({ streams: [{ width: Number(width), height: Number(height) }], format: { duration: String(Number(duration) + 2 / 24) } }));
`;

/** A program that refuses the graph, the way a renderer does: its own line, and an exit code. */
const FAILS = `process.stderr.write('Error opening filterscript: no such label "v"\\n');
process.exit(1);
`;

/** A program that claims success and writes nothing: worse than a failure, because it looks like one. */
const SILENT = `console.log('done');
`;

/**
 * A program with no face, in the words `ffmpeg` uses on a machine that has it and no fonts: the crash
 * #8 was reported as, and the one this build names for itself.
 */
const NO_FACE_SAYS = `process.stderr.write('Fontconfig error: Cannot load default config file: File not found\\n');
process.exit(1);
`;

/**
 * A program that says one line and then never exits: an encoder waiting for something that is never
 * coming. It is the run the old code could not end, because the only thing it waited on was a `close`
 * that a wedged child never sends.
 */
const HANGS = `import { writeFileSync } from 'node:fs';
writeFileSync(2, 'encoder: waiting for input\\n');
setInterval(() => {}, 1000);
`;

/** The codes a plan reported, in the order it made them - the shape `test/overlays.test.js` uses. */
const codes = (plan) => plan.findings.map((finding) => finding.code);

test('the formats, the frame and the program are the closed lists they export', () => {
  assert.deepEqual(Object.keys(EXPORT_FORMATS), [
    'landscape',
    'vertical',
    'square',
    'portrait',
    'classic',
    'tall',
  ]);
  assert.equal(EXPORT_FORMATS.landscape, '16:9');
  assert.equal(EXPORT_FORMATS.vertical, '9:16', 'the shape `init` writes, and the one a phone holds');
  assert.equal(EXPORT_FORMATS.square, '1:1');
  assert.equal(EXPORT_FORMATS.portrait, '4:5');
  assert.equal(EXPORT_FORMATS.classic, '4:3');
  assert.equal(EXPORT_FORMATS.tall, '3:4');
  assert.ok(Object.hasOwn(EXPORT_FORMATS, DEFAULT_FORMAT), 'the default is one of them');
  assert.ok(Object.isFrozen(EXPORT_FORMATS), 'a caller cannot add a shape an export cannot fill');

  for (const [name, ratio] of Object.entries(EXPORT_FORMATS)) {
    assert.match(ratio, /^\d+:\d+$/, `${name} states a ratio a frame can be built from`);
  }

  assert.equal(DEFAULT_RENDERER, 'ffmpeg', 'the program every machine that renders has');
  assert.equal(
    DEFAULT_RENDER_LIMIT_MS,
    60 * 60_000,
    'an hour: past a render that is working, short of one that is not',
  );
  assert.match(PREVIEW_FILE, /^edit\//, 'a preview lives beside the cut it was made from');
  assert.ok(PREVIEW_LONG_EDGE > 0 && PREVIEW_LONG_EDGE < 720, 'a preview is smaller than a delivery');
  assert.ok(FADE_SECONDS > 0 && FADE_SECONDS <= 1, 'a fade is short enough to sit inside a scene');
  assert.ok(Object.isFrozen(IMAGE_EXTENSIONS), 'the still extensions are a fact, not a setting');
  assert.ok(DELIVERY_QUALITY.crf > 0 && DELIVERY_QUALITY.crf < 51, 'a crf an encoder reads');
  assert.match(DELIVERY_QUALITY.preset, /^[a-z]+$/, 'a preset an encoder reads');
});

test('a frame is the largest one of its shape the project box holds', () => {
  const box = { resolution: '720x1280', fps: 24 };

  assert.deepEqual(fitFrame({ ...box, aspect_ratio: '9:16' }), {
    width: 720,
    height: 1280,
    fps: 24,
    aspect_ratio: '9:16',
    resolution: '720x1280',
  });

  assert.equal(fitFrame({ ...box, aspect_ratio: '16:9' }).resolution, '720x404', 'fitted, not cropped');
  assert.equal(fitFrame({ ...box, aspect_ratio: '1:1' }).resolution, '720x720');

  for (const ratio of Object.values(EXPORT_FORMATS)) {
    const frame = fitFrame({ ...box, aspect_ratio: ratio });
    assert.equal(frame.width % 2, 0, `${ratio} is an even width`);
    assert.equal(frame.height % 2, 0, `${ratio} is an even height`);
    assert.ok(frame.width <= 720 && frame.height <= 1280, `${ratio} fits inside the box`);
  }
});

test('a preview is the same film at a smaller size, not another shape', () => {
  const frame = fitFrame({ resolution: '720x1280', fps: 24, aspect_ratio: '9:16' });
  const preview = scaleFrame(frame, PREVIEW_LONG_EDGE);

  assert.equal(preview.resolution, '270x480');
  assert.equal(preview.aspect_ratio, frame.aspect_ratio);
  assert.equal(preview.fps, frame.fps);
  assert.throws(() => scaleFrame(frame, 0), TypeError);
});

test('a project with no usable frame or rate is refused by the field it can fix', () => {
  const box = { resolution: '720x1280', fps: 24, aspect_ratio: '9:16' };

  assert.throws(
    () => fitFrame({ ...box, resolution: undefined }),
    (error) => error instanceof RenderError && /output\.resolution is missing/.test(error.message),
  );
  assert.throws(() => fitFrame({ ...box, resolution: '720p' }), /is not WIDTHxHEIGHT/);
  assert.throws(() => fitFrame({ ...box, fps: 0 }), /output\.fps 0 is not a positive number/);
  assert.throws(() => fitFrame({ ...box, aspect_ratio: 'wide' }), /is not WIDTH:HEIGHT/);
});

test('the plan names the film the cut and the storyboard describe', (t) => {
  const plan = planRender({ dir: cut(t) });

  assert.equal(plan.ok, true);
  assert.deepEqual(plan.findings, []);
  assert.equal(plan.frame.resolution, '720x1280');
  assert.equal(plan.scenes[0].transition_in, 'fade', 'a cut opens out of nothing');
  assert.deepEqual(plan.scenes.map((scene) => scene.id), IDS);
  assert.deepEqual(plan.scenes.map((scene) => scene.duration_seconds), [5, 7, 4]);
  assert.deepEqual(plan.joins, [
    { index: 1, kind: 'cut' },
    { index: 2, kind: 'cut' },
  ]);
  assert.equal(plan.duration_seconds, 16);
  assert.equal(plan.scenes[2].drawn, true, 'the closing card is drawn rather than placed from a file');
  assert.equal(plan.relative, PREVIEW_FILE);
  assert.equal(plan.summary, '3 scenes at 720x1280, 16s, captions off');
});
test('the kit a project keeps is applied to the frame the film is drawn in', (t) => {
  const dir = kitted(t);
  const plan = planRender({ dir });

  assert.equal(plan.brand.relative, 'brands/default.yaml');
  assert.deepEqual(plan.brand.colors, KIT.colors, 'the colours by role, as the kit states them');
  assert.ok(plan.brand.end_card.placed, 'the card is placed in the frame this film fills');
  assert.deepEqual(plan.findings, [], 'a kit that reads as written adds no fault');

  const preview = planRender({ dir, longEdge: PREVIEW_LONG_EDGE });

  assert.equal(Math.max(preview.frame.width, preview.frame.height), PREVIEW_LONG_EDGE);
  assert.ok(
    preview.brand.end_card.rect.width < plan.brand.end_card.rect.width,
    'a preview places the card that fits the preview, not the delivery',
  );
});

test('a project that wrote no kit plans none, rather than refusing the render', (t) => {
  const plan = planRender({ dir: cut(t) });

  assert.equal(plan.brand, null);
  assert.equal(plan.ok, true);
});

test('a kit that is not a colour is the plan\'s fault, in the kit\'s own sentence', (t) => {
  const dir = cut(t);
  writeBrandKit({ dir, kit: { colors: { background: 'navy' } } });

  const plan = planRender({ dir });

  assert.deepEqual(codes(plan), ['brand-color-invalid']);
  assert.equal(plan.ok, false);
  assert.equal(plan.findings[0].file, 'brands/default.yaml');
});

test('a kit that will not read refuses the render instead of being ignored', (t) => {
  const dir = cut(t);
  mkdirSync(join(dir, BRAND_DIRECTORY), { recursive: true });
  writeFileSync(join(dir, BRAND_DIRECTORY, 'default.yaml'), 'colors: "not a block"\n');

  assert.throws(() => planRender({ dir }), RenderError);
  assert.throws(() => planRender({ dir }), /colors is not a block/);
});



test('a kit states where a caption sits, the size of its type and what is drawn around it', (t) => {
  const dir = themed(t, {
    position: 'center',
    scale: 1.5,
    color: 'accent',
    stroke: { color: 'background', width: 0.12 },
    background: { color: 'background', margin: 0.4 },
  });

  const brand = applyBrand({ dir });

  assert.deepEqual(
    brand.captions,
    {
      position: 'center',
      scale: 1.5,
      band: { top: 461, bottom: 819 },
      line_height: 90,
      color: KIT.colors.accent,
      stroke: { color: KIT.colors.background, width: 11 },
      background: { color: KIT.colors.background, margin: 36 },
      stated: true,
    },
    'the band in the pixels of the picture, and the stroke and box in fractions of the line',
  );
  assert.deepEqual(codes(brand), [], 'a theme written as the doc states it is drawn as written');
});

test('a kit that states no caption theme is drawn in the band this build has always used', (t) => {
  const brand = applyBrand({ dir: kitted(t) });

  assert.deepEqual(
    brand.captions,
    {
      position: 'bottom',
      scale: 1,
      band: { top: 794, bottom: 1152 },
      line_height: 60,
      color: KIT.colors.text,
      stroke: { color: null, width: 0 },
      background: { color: null, margin: 0 },
      stated: false,
    },
    'the lower third, the line height the shape solved for, and nothing drawn around the words',
  );
});

test('a caption theme a kit could not draw is reported by the field that states it', (t) => {
  const typo = applyBrand({ dir: themed(t, { positon: 'top' }) });

  assert.deepEqual(codes(typo), ['brand-caption-invalid']);
  assert.equal(typo.findings[0].field, 'captions.positon');
  assert.match(typo.findings[0].message, /a theme states position, scale, color, stroke, background/);
  assert.equal(typo.captions.position, 'bottom', 'the band this build draws in, since the typo names none');

  const nested = applyBrand({ dir: themed(t, { stroke: { colour: 'text' } }) });
  assert.equal(nested.findings[0].field, 'captions.stroke.colour');
  assert.match(nested.findings[0].message, /stroke states color, width/);

  const middle = applyBrand({ dir: themed(t, { position: 'middle' }) });
  assert.equal(middle.findings[0].field, 'captions.position');
  assert.match(middle.findings[0].message, /a caption sits at top, center, bottom/);
  assert.equal(middle.captions.position, 'bottom');

  const huge = applyBrand({ dir: themed(t, { scale: 9 }) });
  assert.equal(huge.findings[0].field, 'captions.scale');
  assert.match(huge.findings[0].message, /outside the range 0\.5 to 2/);
  assert.equal(huge.captions.scale, 1, 'the size the shape solved for, since nine times it fits nowhere');
});

test('a theme names a role the kit states, because a kit may state no accent at all', (t) => {
  const dir = withAudio(t);
  writeBrandKit({ dir, kit: { colors: { text: '#ffffff' }, captions: { color: 'accent' } } });

  const brand = applyBrand({ dir });

  assert.equal(brand.findings[0].field, 'captions.color');
  assert.match(
    brand.findings[0].message,
    /is not a colour this kit states - a theme names a role the colors block states: text/,
  );
  assert.equal(brand.captions.color, '#ffffff', 'and the film\'s text role answers where the theme names none');
});

test('a captions block that is not a block refuses the kit rather than being guessed at', (t) => {
  const dir = cut(t);
  mkdirSync(join(dir, BRAND_DIRECTORY), { recursive: true });
  writeFileSync(join(dir, BRAND_DIRECTORY, 'default.yaml'), 'captions:\n  stroke: "thick"\n');

  assert.throws(() => applyBrand({ dir }), /captions.stroke is not a block/);
});

test('a caption theme moves the caption and the card with it', (t) => {
  const dir = themed(t, { position: 'top' });
  const theme = applyBrand({ dir }).captions;
  const report = planOverlays({ dir, theme });

  const cue = report.captions.cues[0];
  assert.equal(cue.rect.y + cue.rect.height, theme.band.bottom, 'stacked on the band the theme moved to');
  assert.ok(cue.rect.y + cue.rect.height < report.frame.height / 2, 'a top theme draws above the middle');

  const card = report.titles[0];
  assert.deepEqual(card.rect, { x: 43, y: 764, width: 634, height: 60 }, 'the card takes the room the band leaves');
  assert.ok(card.rect.y >= theme.band.bottom, 'which is below a caption that moved to the top');
});

test('the caption theme is the kit\'s, so the label a project writes moves nothing', (t) => {
  const labelled = withAudio(t);
  setting(labelled, 'caption_theme', '"neon"');
  const bare = withAudio(t);

  assert.deepEqual(planOverlays({ dir: labelled }).captions, planOverlays({ dir: bare }).captions);
  assert.equal(
    planOverlays({ dir: labelled }).captions.theme.position,
    'bottom',
    'the theme resolved from the frame rather than the label a project keeps',
  );
});

test('a theme\'s scale is the size a caption is wrapped at rather than painted over', (t) => {
  const dir = themed(t, { scale: 2 });
  const theme = applyBrand({ dir }).captions;

  assert.equal(theme.line_height, 120, 'twice the line height the shape solved for');

  const scaled = planOverlays({ dir, theme });
  const unplaced = scaled.captions.cues.filter((cue) => cue.placed === false);
  assert.ok(unplaced.length > 0, 'twice the type costs lines the band does not hold');
  assert.equal(scaled.findings.length, unplaced.length, 'each one reported rather than cropped');
  assert.ok(scaled.findings.every((finding) => finding.reason === 'too-many-lines'));
  assert.deepEqual(codes(planOverlays({ dir })), [], 'the same words fit at the size the shape solved for');
});

test('a fade overlaps the scenes it joins, so the film is shorter than the schedule says', (t) => {
  const plan = planRender({ dir: faded(cut(t)) });

  assert.deepEqual(plan.joins[0], { index: 1, kind: 'fade', overlap: FADE_SECONDS, offset: 4.5 });
  assert.deepEqual(plan.joins[1], { index: 2, kind: 'cut' });
  assert.equal(plan.duration_seconds, 15.5, 'the cut says sixteen; the film is the overlap shorter');
});

test('a scene shorter than a fade takes half of itself instead', (t) => {
  const dir = cut(t);
  updateScene(dir, 'scene-02', { duration_seconds: 0.6 });
  assembleProject({ dir });

  const plan = planRender({ dir: faded(dir) });

  assert.equal(plan.joins[0].kind, 'fade');
  assert.equal(plan.joins[0].overlap, 7 / 24, 'half of the shorter scene, in whole frames: 7 of 14');
});

test('a project with nothing to draw is refused with the step that is owed', (t) => {
  const unplanned = initProject({ name: 'fresh', cwd: workspace(t) }).dir;

  assert.throws(
    () => planRender({ dir: unplanned }),
    (error) => error instanceof RenderError && /plan first/.test(error.message),
  );
  assert.throws(() => planRender({ dir: planned(t) }), /assemble first/);
});

test('an asset that is gone is reported rather than rendered around', (t) => {
  const dir = cut(t);
  rmSync(join(dir, 'assets/generated/scene-01.mp4'));

  const plan = planRender({ dir });

  assert.equal(plan.ok, false);
  assert.deepEqual(codes(plan), ['asset-missing']);
  assert.deepEqual(plan.scenes.map((scene) => scene.id), ['scene-02', 'scene-03']);
  assert.match(plan.summary, /1 problem$/);
});

test('a narration file that is gone is one finding, not one per layer', (t) => {
  const dir = withAudio(t);
  rmSync(join(dir, 'assets/audio/narration.wav'));

  const plan = planRender({ dir });

  assert.equal(plan.ok, false);
  assert.deepEqual(codes(plan), ['asset-missing'], 'the renderer and the overlays noticed one file');
  assert.equal(plan.audio.narration, null, 'and the mix it would have been in is not planned');
  assert.notEqual(plan.audio.music, null, 'the bed it does have is');
});

test('a caption that would be cropped is reported, not cut', (t) => {
  const dir = withAudio(t);
  updateScene(dir, 'scene-01', {
    narration: 'A line no safe area holds, said again until it is too long to place: '.repeat(3).trim(),
  });

  const plan = planRender({ dir });

  assert.equal(plan.ok, false);
  assert.deepEqual(codes(plan), ['overlay-overflow']);
  assert.ok(plan.captions.cues.length > 0, 'the cues that do fit are still placed');

  const overflowed = plan.captions.cues.filter((cue) => !cue.placed);
  assert.equal(overflowed.length, 1, 'the cue that does not fit is reported, not shortened');
  assert.equal(overflowed[0].scene, 'scene-01');
  assert.equal(overflowed[0].rect, null, 'and carries no rectangle to draw it in');
  assert.match(overflowed[0].text, /^A line no safe area holds/, 'every word it needs is still there');
});

test('a caption is wrapped to the budget the kit\'s own type allows', (t) => {
  const dir = cut(t);
  const relative = realFont(dir);
  if (relative === null) return t.skip('no font on this machine, so nothing is measured');

  writeBrandKit({ dir, kit: { ...KIT, fonts: [{ family: 'Inter', path: relative }] } });
  append(dir, 'captions:\n  enabled: true\n');

  const plan = planRender({ dir });
  const typed = planOverlays({ dir, font: join(dir, relative) });

  assert.equal(plan.captions.measured, true, 'the film says its captions were budgeted in the type it draws');
  assert.deepEqual(
    plan.captions.cues.map((cue) => cue.lines),
    typed.captions.cues.map((cue) => cue.lines),
    'and the lines are the ones that face allows, not the estimate',
  );
  assert.equal(plan.captions.cues.length, typed.captions.cues.length, 'the same cues, wrapped differently');
});

test('the graph fits every scene, joins them, and mixes the audio under both', (t) => {
  const plan = planRender({ dir: faded(withAudio(t)) });
  const script = filterText(plan);

  assert.ok(
    script.includes(
      '[0:v]scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,' +
        'setsar=1,fps=24,trim=duration=5,setpts=PTS-STARTPTS,format=yuv420p,',
    ),
    script,
  );
  assert.ok(script.includes('fade=t=in:st=0:d=0.5[s0]'), 'the film fades up from black behind the caption');
  assert.ok(script.includes('[s0][s1]xfade=transition=fade:duration=0.5:offset=4.5[x1]'), script);
  assert.ok(script.includes('[x1][s2]concat=n=2:v=1:a=0[v]'), script);
  assert.ok(script.includes('[3:a]aresample=48000[a0]'), script);
  assert.ok(script.includes('[4:a]aresample=48000,volume=-18dB[a1]'), script);
  assert.ok(script.includes('[a0][a1]amix=inputs=2:duration=longest[a]'), script);
});

test('the argv names the inputs, the graph and the film, in that order', (t) => {
  const dir = withAudio(t);
  const plan = planRender({ dir, path: 'exports/vertical.mp4' });
  const { command, args, script } = renderArgv({
    plan,
    renderer: { command: 'ffmpeg', args: ['-nostdin'] },
  });

  assert.equal(command, 'ffmpeg');
  assert.equal(args[0], '-nostdin', 'the caller carries its own arguments before ours');
  assert.equal(args[args.indexOf('-filter_complex') + 1], script, 'the graph rides in the argv');
  assert.ok(args.includes(join(dir, 'assets/generated/scene-01.mp4')), 'a clip is an input by absolute path');
  assert.ok(
    args.includes('color=c=black:s=720x1280:r=24:d=4'),
    'a drawn scene is a colour source of its own length',
  );
  assert.ok(args.includes('-map') && args.includes('[v]') && args.includes('[a]'));
  assert.equal(args.includes('-an'), false, 'a film with sound is muxed with it');
  assert.ok(args.includes(String(plan.duration_seconds)), 'the film ends where the plan says');
  assert.equal(args.at(-1), plan.path, 'the output is the last thing named');
  assert.equal(script, filterText(plan), 'the graph beside the argv is the graph the plan draws');
});

test('a drawn scene is filled with the background the kit states', (t) => {
  const plan = planRender({ dir: kitted(t) });
  const { args } = renderArgv({ plan });

  assert.equal(plan.brand.colors.background, KIT.colors.background, 'the plan carries the role');
  assert.ok(
    args.includes(`color=c=${KIT.colors.background}:s=720x1280:r=24:d=4`),
    'the closing card stands on the colour the kit wrote, not on a constant',
  );
});

test('a kit that states no background draws the colour this build has always used', (t) => {
  const silent = planRender({ dir: cardOnly(t) });
  const stated = planRender({ dir: kitted(t) });
  const fallback = 'color=c=black:s=720x1280:r=24:d=4';

  assert.deepEqual(silent.brand.colors, {}, 'the kit is here and says nothing about a colour');
  assert.deepEqual(silent.findings, [], 'a kit that names no colour is not a fault');
  assert.ok(renderArgv({ plan: silent }).args.includes(fallback), 'the drawn scene still has a fill');
  assert.equal(
    renderArgv({ plan: silent }).args.indexOf(fallback),
    renderArgv({ plan: stated }).args.indexOf(`color=c=${KIT.colors.background}:s=720x1280:r=24:d=4`),
    'the kit changes a value in one place, not the shape of the command',
  );
});

test('a card states its words in the rectangle the overlays measured', (t) => {
  const dir = typed(t);
  const plan = planRender({ dir });
  const script = filterText(plan);
  const [card] = plan.titles;

  assert.equal(card.scene, 'scene-03', 'the closing card is a layer of the plan');
  assert.deepEqual(
    card.rect,
    { x: 43, y: 585, width: 634, height: 60 },
    'the safe margin, and one line centred in the safe area this film gives it',
  );
  assert.ok(script.includes('drawtext=text=Try it today:fontfile='), script);
  assert.ok(script.includes('inter.ttf'), 'the type the kit names its file for');
  assert.ok(
    script.includes(
      `fontsize=${card.rect.height}:fontcolor=${KIT.colors.text}:x=${card.rect.x}:y=${card.rect.y}:expansion=none`,
    ),
    'the size, the colour and the corner are the ones the plan measured rather than constants',
  );
});

test('a project with no kit draws the card in the colour this build has always used', (t) => {
  const plan = planRender({ dir: cut(t) });
  const script = filterText(plan);

  assert.equal(plan.ok, true, 'a card is the film\'s, not the kit\'s');
  assert.ok(
    script.includes(`drawtext=text=Try it today:fontsize=60:fontcolor=${DRAWN_TEXT}:x=43:y=585:expansion=none`),
    script,
  );
  assert.equal(script.includes('fontfile='), false, 'and in the type the renderer keeps, because no kit named one');
});

test('a card that wraps is one drawtext per line, stacked down its rectangle', (t) => {
  const dir = typed(t);
  updateScene(dir, 'scene-03', { on_screen_text: 'Spring is here. Start free today.' });
  const script = filterText(planRender({ dir }));

  assert.ok(script.includes('drawtext=text=Spring is here.'), script);
  assert.ok(script.includes(':x=43:y=555:expansion=none,drawtext=text=Start free today.'), script);
  assert.ok(script.includes(':x=43:y=615:expansion=none'), 'the second line sits one line lower than the first');
});

test('a card that does not fit is reported and not drawn at all', (t) => {
  const dir = cut(t);
  updateScene(dir, 'scene-03', { on_screen_text: 'Supercalifragilisticexpialidocious' });

  const plan = planRender({ dir });

  assert.deepEqual(codes(plan), ['overlay-overflow']);
  assert.equal(plan.titles[0].placed, false);
  assert.equal(plan.titles[0].rect, null, 'there is no rectangle to draw it in');
  assert.equal(filterText(plan).includes('drawtext'), false, 'so no half of it is drawn');
});

// The box a theme draws grows by its margin on every side, so the rows are spaced by the type's height
// plus twice that margin - otherwise the row below paints over the descenders of the row above.
test('a boxed caption draws its rows further apart than its type is tall', (t) => {
  const dir = themed(t, { background: { color: 'background', margin: 0.25 } });
  const plan = planRender({ dir });
  const [cue] = plan.captions.cues;
  const script = filterText(plan);

  assert.equal(cue.line_height, 60, 'the type is drawn at the line height the shape solved for');
  assert.equal(cue.row_height, 90, 'and the rows sit the box margin apart on each side, so 15 more a side');
  assert.ok(script.includes('fontsize=60'), 'the graph draws the type at that size');
  assert.ok(script.includes(`y=${cue.rect.y + 90}`), 'and puts the second row a row below the first');
  assert.ok(script.includes(`y=${cue.rect.y + 180}`), 'and the third below that');
});

test('a preview draws the card inside the preview rather than below it', (t) => {
  const preview = planRender({ dir: typed(t), longEdge: PREVIEW_LONG_EDGE });
  const [card] = preview.titles;
  const script = filterText(preview);

  assert.equal(preview.frame.resolution, '270x480');
  assert.ok(
    card.rect.y + card.rect.height <= preview.frame.height,
    `the words land on the frame: ${JSON.stringify(card.rect)}`,
  );
  assert.ok(script.includes(`x=${card.rect.x}:y=${card.rect.y}:expansion=none`), script);
});

test('a caption theme draws the stroke, the box and the colour on every line it places', (t) => {
  const dir = themed(t, {
    position: 'top',
    color: 'accent',
    stroke: { color: 'background', width: 0.12 },
    background: { color: 'background', margin: 0.4 },
  });
  const plan = planRender({ dir });
  const script = filterText(plan);
  const lines = plan.captions.cues.reduce((total, cue) => total + cue.lines.length, 0);
  const times = (pattern) => (script.match(pattern) ?? []).length;

  assert.equal(plan.captions.theme.position, 'top', 'the plan reports the theme it drew');
  assert.ok(lines > 0, 'a cue per scene that says something, wrapped to the budget');
  assert.equal(times(/borderw=7/g), lines, 'one stroke per line, in the width the line height gives');
  assert.equal(times(/bordercolor=#0b1f3a/g), lines, 'in the role the theme names for it');
  assert.equal(times(/box=1:boxcolor=#0b1f3a:boxborderw=24/g), lines, 'and a box behind each line');
  assert.equal(times(/fontcolor=#f5a524/g), lines, 'the words in the colour the theme names');

  const cue = plan.captions.cues[0];
  assert.ok(cue.rect.y + cue.rect.height < plan.frame.height / 2, 'a top theme draws above the middle');
  assert.ok(script.includes(`x=${cue.rect.x}:y=${cue.rect.y}:expansion=none`), 'on the row it measured');
});

test('a kit that states no caption theme draws the options this build has always drawn', (t) => {
  const plan = planRender({ dir: withAudio(t) });
  const script = filterText(plan);
  const drawn = plan.captions.cues.reduce((total, cue) => total + cue.lines.length, 0);
  const cardLines = plan.titles.reduce((total, card) => total + card.lines.length, 0);

  assert.equal(plan.captions.theme.stated, false);
  assert.equal((script.match(/drawtext=/g) ?? []).length, drawn + cardLines, 'the captions and the card are drawn');
  assert.equal(script.includes('borderw='), false, 'with no stroke');
  assert.equal(script.includes('box=1'), false, 'and no box');
  assert.equal(script.includes(`fontcolor=${DRAWN_TEXT}`), true, 'in the colour this build has always used');
});

test('a cut that says no captions draws the card and none of the narration', (t) => {
  const plan = planRender({ dir: cut(t) });
  const script = filterText(plan);
  const cardLines = plan.titles.reduce((total, card) => total + card.lines.length, 0);

  assert.deepEqual(plan.captions.cues, [], 'nothing is placed when the edit data does not ask');
  assert.equal((script.match(/drawtext=/g) ?? []).length, cardLines, 'the card, and nothing else');
});

test('a preview draws the caption where the delivery draws it, at its own size', (t) => {
  const dir = themed(t, { position: 'center' });
  const preview = planRender({ dir, longEdge: PREVIEW_LONG_EDGE });
  const delivery = planRender({ dir });
  const across = (plan) => {
    const [cue] = plan.captions.cues;
    return { bottom: (cue.rect.y + cue.rect.height) / plan.frame.height, height: cue.rect.height / plan.frame.height };
  };

  assert.equal(preview.frame.resolution, '270x480');
  assert.ok(
    Math.abs(across(preview).bottom - across(delivery).bottom) < 0.01,
    'the band the theme moved to, in the frame it is drawn in',
  );
  assert.ok(Math.abs(across(preview).height - across(delivery).height) < 0.01);
  assert.ok(
    preview.captions.cues[0].rect.y + preview.captions.cues[0].rect.height <= preview.frame.height,
    'and inside the preview rather than below it',
  );
});

test('a kit that names fonts and no type is reported rather than drawn empty', (t) => {
  const dir = cut(t);
  writeBrandKit({ dir, kit: { fonts: [{ family: 12 }] } });

  const plan = planRender({ dir });

  assert.equal(plan.ok, false);
  assert.deepEqual(codes(plan), ['overlay-font-missing']);
  assert.equal(plan.findings[0].file, 'brands/default.yaml', 'the kit that has no type to name');
  assert.equal(plan.findings[0].field, 'fonts');
});

test('a kit that states an end card ends the film on it', (t) => {
  const dir = kitted(t);
  const plan = planRender({ dir });
  const rect = plan.brand.end_card.rect;

  assert.deepEqual(plan.findings, []);
  assert.equal(plan.duration_seconds, 20, 'the cut is sixteen seconds, and the card is held for four more');
  assert.deepEqual(plan.scenes.map((scene) => scene.id), [...IDS, END_CARD_SCENE]);
  assert.deepEqual(
    plan.scenes.at(-1),
    {
      id: END_CARD_SCENE,
      start_seconds: 16,
      duration_seconds: KIT.end_card.held_seconds,
      transition_in: 'cut',
      drawn: true,
      path: null,
      absolute: null,
      end_card: true,
      background: null,
    },
    'the card is a segment of the film, where the cut ended and for as long as the kit says',
  );
  assert.deepEqual(plan.joins.at(-1), { index: 3, kind: 'cut' }, 'joined the way the cut joins its own scenes');

  const { args, script } = renderArgv({ plan });

  assert.equal(args[args.lastIndexOf('-t') + 1], '20', 'the output is closed at the length the plan reports');
  assert.ok(
    script.includes(
      `drawtext=text=${KIT.end_card.text}:fontsize=${rect.height}:fontcolor=${KIT.colors.text}` +
        `:x=${rect.x}:y=${rect.y}:expansion=none`,
    ),
    `the card is drawn in the rectangle the kit placed and the text role it states: ${script}`,
  );
  assert.ok(script.includes('[x2][s3]concat=n=2:v=1:a=0[v]'), 'the card is appended by the join, not beside it');
});

test('an end card draws in the colours its own block states', (t) => {
  const dir = cut(t);
  writeBrandKit({
    dir,
    kit: { ...KIT, end_card: { ...KIT.end_card, background: '#101010', text_color: '#ff0000' } },
  });

  const { args, script } = renderArgv({ plan: planRender({ dir }) });

  assert.ok(
    args.includes('color=c=#101010:s=720x1280:r=24:d=4'),
    'the card stands on the background its own block names rather than on the kit\'s role',
  );
  assert.ok(script.includes('fontcolor=#ff0000'), 'and its words in the text colour it names');
  assert.ok(
    script.includes(`fontcolor=${KIT.colors.text}`),
    'while the card the cut places still draws in the role the kit states',
  );
});

test('a delivery counts the end card in its length and in its scenes', async (t) => {
  const dir = kitted(t);
  const exported = await exportProject({ dir, renderer: program(dir, WRITES) });

  assert.equal(exported.record.duration_seconds, 20, 'the record repeats the film the card lengthened');
  assert.deepEqual(exported.record.scenes.map((scene) => scene.id), [...IDS, END_CARD_SCENE]);
  assert.equal(exported.record.scenes.at(-1).duration_seconds, KIT.end_card.held_seconds);
});

test('a kit that states no end card ends where the cut ends', (t) => {
  const dir = kitted(t);
  assert.equal(planRender({ dir }).duration_seconds, 20);

  // The same project with the block taken off its kit: the length it planned before there was a card.
  writeBrandKit({ dir, kit: { colors: KIT.colors } });
  const plan = planRender({ dir });

  assert.deepEqual(plan.findings, []);
  assert.equal(plan.duration_seconds, 16);
  assert.deepEqual(plan.scenes.map((scene) => scene.id), IDS);
  assert.equal(plan.titles.length, 1, 'the card the cut places, and nothing after it');
  assert.equal(filterText(plan).includes(`text=${KIT.end_card.text}`), false, 'so nothing draws it');
});

test('a card with no words is not a segment the film ends on', (t) => {
  const dir = cut(t);
  writeBrandKit({ dir, kit: { end_card: { held_seconds: KIT.end_card.held_seconds } } });

  const plan = planRender({ dir });

  assert.deepEqual(plan.findings, [], 'a card that states no words is an absence, not a fault');
  assert.equal(plan.duration_seconds, 16, 'and a card nobody can read adds no seconds');
  assert.deepEqual(plan.scenes.map((scene) => scene.id), IDS);
});

test('a word a graph would read as its own is drawn as the word it is', (t) => {
  const dir = cut(t);
  updateScene(dir, 'scene-03', { on_screen_text: "It's 100%: free, today" });

  const script = filterText(planRender({ dir }));

  assert.ok(script.includes(String.raw`text=It\\\'s 100%\\: free\,:fontsize=60`), script);
  assert.ok(script.includes(',drawtext=text=today:fontsize=60'), 'the second line is its own drawtext');
  assert.ok(script.includes(':x=43:y=615:expansion=none[s2]'), script);
});

test('a film with no audio is muxed with no audio track at all', (t) => {
  const plan = planRender({ dir: cut(t) });
  const { args } = renderArgv({ plan });

  assert.ok(args.includes('-an'));
  assert.equal(args.includes('[a]'), false);
  assert.throws(() => renderArgv({ plan, renderer: 42 }), TypeError);
});

test('a preview is written beside the cut, and records nothing', async (t) => {
  const dir = cut(t);
  const rendered = await previewProject({ dir, renderer: program(dir, WRITES) });

  assert.equal(rendered.relative, PREVIEW_FILE);
  assert.ok(existsSync(join(dir, PREVIEW_FILE)));
  assert.equal(rendered.frame.resolution, '270x480', 'the film at a size a screen holds');
  assert.equal(rendered.duration_seconds, 16);
  assert.equal(existsSync(join(dir, EXPORTS_DIRECTORY)), false, 'a preview is not a delivery');
});

test('an export writes the delivery and the record of what it made', async (t) => {
  const dir = cut(t);
  const renderer = program(dir, WRITES);
  const exported = await exportProject({ dir, renderer });

  assert.equal(exported.relative, 'exports/vertical.mp4');
  assert.ok(existsSync(join(dir, 'exports/vertical.mp4')));
  assert.equal(exported.format, null, 'no format was named, so the shape is the project\'s');

  const record = recordOf(dir, 'vertical');
  assert.equal(record.schema_version, 2);
  assert.equal('format' in record, false, 'and the record writes no name nobody asked for');
  assert.equal(record.aspect_ratio, '9:16');
  assert.equal(record.resolution, '720x1280');
  assert.equal(record.fps, 24);
  assert.equal(record.renderer, renderer.command, 'the program that drew it, by name');
  assert.equal(record.software, softwareVersion());
  assert.match(record.software, /^clipspindle \d+\.\d+\.\d+$/, 'the version the package states');
  assert.equal(record.path, 'exports/vertical.mp4');
  assert.equal(record.duration_seconds, 16);
  assert.deepEqual(record.scenes.map((scene) => scene.id), IDS);
  assert.deepEqual(record.scenes.map((scene) => scene.duration_seconds), [5, 7, 4]);
  assert.equal('captions' in record, false, 'the cut turned captions off, so no file is owed');
});

test('a build that is not this package names the software it is', async (t) => {
  const dir = cut(t);
  await exportProject({ dir, renderer: program(dir, WRITES), software: 'clipspindle 9.9.9-rc1' });

  assert.equal(recordOf(dir, 'vertical').software, 'clipspindle 9.9.9-rc1');
});

test('a second export of the same cut writes the same record over the first', async (t) => {
  const dir = cut(t);
  const renderer = program(dir, WRITES);

  await exportProject({ dir, renderer });
  const first = readFileSync(join(dir, EXPORTS_DIRECTORY, 'vertical.yaml'), 'utf8');
  await exportProject({ dir, renderer });

  assert.equal(readFileSync(join(dir, EXPORTS_DIRECTORY, 'vertical.yaml'), 'utf8'), first, 'nothing is a clock');
  assert.deepEqual(readdirSync(join(dir, EXPORTS_DIRECTORY)), ['vertical.mp4', 'vertical.yaml']);
});

test('another format is another frame, and the record says which', async (t) => {
  const dir = cut(t);
  await exportProject({ dir, format: 'square', renderer: program(dir, WRITES) });

  const record = recordOf(dir, 'square');
  assert.equal(record.aspect_ratio, '1:1');
  assert.equal(record.resolution, '720x720');
  assert.ok(existsSync(join(dir, 'exports/square.mp4')));
});

test('the program is handed the plan, and the bytes are what it wrote', async (t) => {
  const dir = cut(t);
  await exportProject({ dir, renderer: program(dir, WRITES) });

  const argv = JSON.parse(readFileSync(join(dir, 'exports/vertical.mp4'), 'utf8'));
  assert.ok(argv.includes('-filter_complex'));
  assert.ok(argv.includes(join(dir, 'assets/generated/scene-01.mp4')), 'the clip the cut placed');
  assert.equal(argv.at(-1), join(dir, 'exports/vertical.mp4'), 'the output, at the end');
});

test('captions ride beside the delivery when the project asks for them', async (t) => {
  const dir = withAudio(t);
  await exportProject({ dir, renderer: program(dir, WRITES) });

  const path = join(dir, EXPORTS_DIRECTORY, `vertical${CAPTION_EXTENSION}`);
  assert.ok(existsSync(path));
  assert.match(readFileSync(path, 'utf8'), /^1\n00:00:00,000 --> 00:00:05,000\n/);
  assert.equal(recordOf(dir, 'vertical').captions, `exports/vertical${CAPTION_EXTENSION}`);
  assert.equal(srtText([]), '', 'no cue is no file');
});

test('a project that turned subtitles off gets picture and sound only', async (t) => {
  const dir = withAudio(t);
  setting(dir, 'subtitles', 'false');

  await exportProject({ dir, renderer: program(dir, WRITES) });

  assert.equal(existsSync(join(dir, EXPORTS_DIRECTORY, `vertical${CAPTION_EXTENSION}`)), false);
  assert.equal('captions' in recordOf(dir, 'vertical'), false);
});

test('a format no export can fill is refused, naming the ones that can', async (t) => {
  const dir = cut(t);

  await assert.rejects(
    () => exportProject({ dir, format: 'horizontal', renderer: program(dir, WRITES) }),
    (error) =>
      error instanceof ExportError &&
      /landscape, vertical, square, portrait, classic, tall/.test(error.message),
  );
  assert.equal(existsSync(join(dir, EXPORTS_DIRECTORY)), false);
});

test('an export is refused before the program runs when an asset is gone', async (t) => {
  const dir = cut(t);
  rmSync(join(dir, 'assets/generated/scene-02.mp4'));

  await assert.rejects(
    () => exportProject({ dir, renderer: program(dir, WRITES) }),
    (error) => error instanceof RenderError && /scene-02 visual\.source/.test(error.message),
  );
  assert.equal(existsSync(join(dir, 'exports/vertical.mp4')), false, 'nothing started, so nothing was written');
});

test('a program that fails is quoted, and the film it started is not kept', async (t) => {
  const dir = cut(t);

  await assert.rejects(
    () => exportProject({ dir, renderer: program(dir, FAILS) }),
    (error) =>
      error instanceof RenderError && /exited 1/.test(error.message) && /no such label/.test(error.message),
  );
  assert.equal(existsSync(join(dir, 'exports/vertical.mp4')), false);
  assert.equal(existsSync(join(dir, 'exports/vertical.yaml')), false, 'a record with no film is a promise');
});

// #8: a machine with the renderer and no fonts crashed inside `ffmpeg`, in another program's words, and
// the obvious reading of `Fontconfig error` is a broken build rather than an empty machine.
test('a renderer with no face is named as this build missing one', async (t) => {
  const dir = cut(t);

  await assert.rejects(
    () => exportProject({ dir, renderer: program(dir, NO_FACE_SAYS) }),
    (error) =>
      error instanceof RenderError &&
      /render-font-missing/.test(error.message) &&
      /scene-03 draws words/.test(error.message) &&
      /fonts\[\]\.path/.test(error.message),
    'the refusal names the finding, the scene that asked for type and the field that fixes it',
  );
});

test('a film with no words asks no machine for a face', (t) => {
  const dir = cut(t);
  updateScene(dir, 'scene-03', { on_screen_text: '' });

  const plan = planRender({ dir });
  const script = filterText(plan);

  assert.deepEqual(plan.titles, [], 'a scene with no card is not a layer');
  assert.equal(plan.captions.enabled, false, 'and this cut draws no caption');
  assert.equal(script.includes('drawtext'), false, 'so the graph carries no text filter at all');
  assert.equal(script.includes('fontfile='), false, 'and names no face, which is what a machine without one needs');
});

test('an earlier delivery survives a run that fails', async (t) => {
  const dir = cut(t);
  await exportProject({ dir, renderer: program(dir, WRITES) });
  const before = readFileSync(join(dir, 'exports/vertical.mp4'), 'utf8');

  await assert.rejects(() => exportProject({ dir, renderer: program(dir, FAILS) }));

  assert.equal(readFileSync(join(dir, 'exports/vertical.mp4'), 'utf8'), before, 'the last film that finished');
});

test('a program that exits 0 and writes nothing is refused', async (t) => {
  const dir = cut(t);

  await assert.rejects(
    () => exportProject({ dir, renderer: program(dir, SILENT) }),
    (error) => error instanceof RenderError && /exited 0 but wrote no file/.test(error.message),
  );
  assert.equal(existsSync(join(dir, 'exports/vertical.mp4')), false);
});

test('a machine with no such program is refused by name, before a film is written', async (t) => {
  const dir = cut(t);

  await assert.rejects(
    () => exportProject({ dir, renderer: 'no-such-renderer-clipspindle' }),
    (error) => error instanceof RenderError && /no program "no-such-renderer-clipspindle" is on this machine/.test(error.message),
  );
  assert.equal(existsSync(join(dir, 'exports/vertical.mp4')), false);
});

test('a program that never exits is a run that ends, and the run names what it gave up on', async (t) => {
  const dir = cut(t);
  // Three quarters of a second: long enough that the program's first line lands before the clock
  // does, which is what the quoting below is about, and short enough to sit in a suite.
  const started = Date.now();

  await assert.rejects(
    () => renderProject({ dir, path: 'exports/hanging.mp4', renderer: program(dir, HANGS), limitMs: 750 }),
    (error) => {
      assert.ok(error instanceof RenderError, 'the person who owns the project catches one family');
      assert.match(
        error.message,
        /^exports\/hanging\.mp4: .* did not finish within 750 ms - this run stopped it rather than wait; /,
        'the limit is in the sentence, and so is the render it stopped',
      );
      assert.match(error.message, /encoder: waiting for input/, 'and the last line the program printed');
      return true;
    },
  );

  assert.ok(Date.now() - started < 30_000, 'the run ended on its own limit rather than on the program exiting');
  assert.equal(existsSync(join(dir, 'exports/hanging.mp4')), false, 'a render that gave up leaves no film');
});

test('a run that hit its limit leaves the last film that finished where it was', async (t) => {
  const dir = cut(t);
  await exportProject({ dir, renderer: program(dir, WRITES) });
  const before = readFileSync(join(dir, 'exports/vertical.mp4'), 'utf8');

  await assert.rejects(
    () => renderProject({ dir, path: 'exports/vertical.mp4', renderer: program(dir, HANGS), limitMs: 200 }),
    RenderError,
  );

  assert.equal(readFileSync(join(dir, 'exports/vertical.mp4'), 'utf8'), before, 'an earlier delivery is not the run that gave up');
});

test('a limit that is not a number of milliseconds is the caller\'s bug, not the project\'s', async (t) => {
  const dir = cut(t);
  const renderer = program(dir, WRITES);

  for (const limitMs of [0, -1, Number.NaN, '200', Infinity]) {
    await assert.rejects(
      () => renderProject({ dir, renderer, limitMs }),
      (error) => error instanceof TypeError && /a render limit is a number of milliseconds/.test(error.message),
      `${String(limitMs)} is not a limit`,
    );
  }
});

test('the probe is the one the renderer names, or the one beside it', (t) => {
  const dir = workspace(t);
  mkdirSync(join(dir, 'bin'));
  for (const name of ['ffmpeg.exe', 'ffprobe.exe']) writeFileSync(join(dir, 'bin', name), 'not really a program');

  assert.deepEqual(
    findProbe({ dir, renderer: 'bin/ffmpeg.exe' }),
    { command: join(dir, 'bin', 'ffprobe.exe'), args: [] },
    'the probe of this install is the one beside the program that draws the film',
  );
  assert.deepEqual(
    findProbe({ dir, renderer: { command: 'ffmpeg', probe: 'a-probe-of-my-own' } }),
    { command: 'a-probe-of-my-own', args: [] },
    'a build that lives elsewhere names its own pair',
  );
});

test('a delivery is refused when the film it made is another shape than the one planned', async (t) => {
  const dir = cut(t);

  await assert.rejects(
    () => exportProject({ dir, renderer: program(dir, WRITES, MISSHAPEN) }),
    (error) =>
      error instanceof ExportError &&
      /the film is 640x1280 and the record would say 720x1280/.test(error.message),
  );
  assert.equal(
    existsSync(join(dir, EXPORTS_DIRECTORY, 'vertical.yaml')),
    false,
    'a record that disagrees with its film is worse than no record',
  );
});

test('a delivery is refused when the film runs more than one frame long', async (t) => {
  const dir = cut(t);

  await assert.rejects(
    () => exportProject({ dir, renderer: program(dir, WRITES, LONGER) }),
    (error) =>
      error instanceof ExportError &&
      /the film runs 16\.0833/.test(error.message) &&
      /the record would say 16s/.test(error.message) &&
      /more than one frame apart at 24 fps/.test(error.message),
  );
  assert.equal(existsSync(join(dir, EXPORTS_DIRECTORY, 'vertical.yaml')), false);
});

test('a delivery that measured as it was drawn writes the record', async (t) => {
  const dir = cut(t);
  const exported = await exportProject({ dir, renderer: program(dir, WRITES, MEASURES) });

  assert.equal(exported.record.resolution, '720x1280', 'the frame the probe read');
  assert.equal(exported.record.duration_seconds, 16, 'and the length it read');
  assert.ok(existsSync(join(dir, EXPORTS_DIRECTORY, 'vertical.yaml')), 'measured, and only then recorded');
});

test('a machine with no probe is refused before a render is spent', async (t) => {
  const dir = cut(t);
  const renderer = { command: process.execPath, args: [join(dir, 'renderer-plain.mjs')] };
  writeFileSync(join(dir, 'renderer-plain.mjs'), WRITES);

  // A `PATH` holding nothing at all: `ffprobe` is beside no `node`, and this is the machine a person
  // meets when they installed one half of the pair. Nothing is spawned with it - the refusal comes
  // before the render - so emptying it for one call costs the suite nothing.
  const known = process.env.PATH;
  process.env.PATH = join(dir, 'empty');
  try {
    await assert.rejects(
      () => exportProject({ dir, renderer }),
      (error) => error instanceof ExportError && /no program "ffprobe" is on this machine/.test(error.message),
    );
  } finally {
    if (known === undefined) delete process.env.PATH;
    else process.env.PATH = known;
  }

  assert.equal(existsSync(join(dir, EXPORTS_DIRECTORY)), false, 'nothing was rendered, so nothing was written');
});


// `review.require_approval_before_final_export` has been written into every project `init` made since
// the first release, and nothing read it: a person reading their own `project.yaml` was told something
// about the tool that was not true. These four are what reading it costs, and what it deliberately
// does not cost.

test('a delivery waits for a scene nobody has approved', async (t) => {
  const dir = cut(t);
  updateScene(dir, 'scene-02', { 'visual.status': 'needs_review' });

  await assert.rejects(
    () => exportProject({ dir, renderer: program(dir, WRITES) }),
    (error) => {
      assert.ok(error instanceof ExportError, 'a refusal the person can act on, not a crash');
      assert.match(error.message, /scene-02 is needs_review/);
      assert.match(error.message, /require_approval_before_final_export/, 'and the setting it is waiting on');
      return true;
    },
  );

  assert.equal(existsSync(join(dir, EXPORTS_DIRECTORY)), false, 'no frames were drawn to refuse it');
});

test('a take replaced under its approval waits as well', async (t) => {
  const dir = cut(t);
  writeFileSync(join(dir, 'assets/generated/scene-02.mp4'), 'a replaced take');

  await assert.rejects(
    () => exportProject({ dir, renderer: program(dir, WRITES) }),
    (error) => error instanceof ExportError && /scene-02 is stale/.test(error.message),
  );
});

test('a preview of the same film is not refused, because looking is how a person approves it', async (t) => {
  const dir = cut(t);
  updateScene(dir, 'scene-02', { 'visual.status': 'needs_review' });

  const previewed = await previewProject({ dir, renderer: program(dir, WRITES) });

  assert.equal(previewed.relative, PREVIEW_FILE, 'the cut a person watches before they decide');
});

test('a project that states the setting false, or states nothing, delivers what it always did', async (t) => {
  const dir = cut(t);
  updateScene(dir, 'scene-02', { 'visual.status': 'needs_review' });

  const file = join(dir, PROJECT_FILE);
  const stated = readFileSync(file, 'utf8');
  writeFileSync(file, stated.replace(/require_approval_before_final_export: true/, 'require_approval_before_final_export: false'));

  const exported = await exportProject({ dir, renderer: program(dir, WRITES) });
  assert.equal(exported.relative, 'exports/vertical.mp4', 'a project that said no is asked no further');

  // The same project with the block taken off the file: a project written before the key existed.
  writeFileSync(file, stated.replace(/^review:\n(?: {2}.*\n)+/m, ''));
  const older = await exportProject({ dir, renderer: program(dir, WRITES) });
  assert.equal(older.relative, 'exports/vertical.mp4', 'absence is a fact, not a refusal');
});