// The overlays (`src/overlays.js`): what is drawn over the rough cut - narration, music, captions,
// title cards and the brand kit - where each one sits and when. The fixtures are projects `init`
// wrote, `plan` planned and `assemble` cut, with the `audio` and `captions` blocks a person adds to
// their edit data afterwards, so the layers placed are the ones the engine really leaves behind.
//
// The states a test has to stage are the ones a person reaches on a machine nobody runs a test on: a
// narration file deleted between the run that made it and the render, a path that points out of the
// project, a project that never turned captions on, a narration longer than the safe area holds, and a
// word no line is wide enough for.
//
// The budget a caption is wrapped to is measured in the type the kit names, and the tree ships no
// font: the measured half of this file reads the first face the machine has - Windows, Linux and
// macOS are all listed - and skips rather than failing where there is none. The half that never skips
// is the estimate, so the numbers a project with no kit plans are proved on every machine.
//
// The shape a frame is measured in is the ratio the project states, so the table here is six ratios in
// two boxes apiece: a caption does not get more cramped because the pixels are, and a portrait frame
// that planned 17 characters a line planned a sentence in four of them.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { openSync } from 'fontkit';

import { assembleProject } from '../src/assemble.js';
import { initProject } from '../src/init.js';
import {
  CAPTION_ADVANCE,
  CAPTION_BAND,
  CAPTION_BANDS,
  CAPTION_LINE_HEIGHT,
  CAPTION_MAX_CHARS,
  CAPTION_MIN_CHARS,
  CARD_BANDS,
  FONT_SAMPLE,
  OVERFLOW_REASONS,
  OVERLAY_PRESENCE,
  OverlayError,
  SAFE_MARGIN,
  captionBand,
  cardBand,
  fontFile,
  measureAdvance,
  overlayFrame,
  overlayTextWidth,
  planOverlays,
  wrapOverlayText,
} from '../src/overlays.js';
import { planProject } from '../src/planner.js';
import {
  ASPECT_RATIOS,
  PROJECT_FILE,
  ProjectError,
  ROUGH_CUT_FILE,
  readProject,
  validateProject,
} from '../src/project.js';
import { ASSET_PRESENCE } from '../src/status.js';
import { updateScene } from '../src/storyboard.js';

/** A temporary directory, removed when the test ends. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clipspindle-overlays-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * The faces a machine that runs this suite may have: three Windows ships, two a Linux runner carries,
 * and two macOS has. A measured budget needs a font, and the tree ships none - a fixture font in this
 * repository would be bytes under a licence nobody here can grant - so the tests read the machine's
 * own face and say so in the file rather than half-proving a number against a built-in.
 */
const SYSTEM_FONTS = [
  'C:/Windows/Fonts/arial.ttf',
  'C:/Windows/Fonts/segoeui.ttf',
  'C:/Windows/Fonts/tahoma.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  '/Library/Fonts/Arial.ttf',
];

/** The fonts the machine has, in the order above, so a test can ask for the first or the first two. */
const systemFonts = () => SYSTEM_FONTS.filter((path) => existsSync(path));

/** The first font on this machine, or the test skipped: there is nothing to measure without one. */
function systemFont(t) {
  const [path] = systemFonts();
  if (path === undefined) {
    t.skip('no system font on this machine, so a measured budget has nothing to read');
    return null;
  }
  return path;
}

/**
 * A line's width in pixels, read from the file rather than from any average: the sum of its glyphs'
 * advance widths over the face's units per em, times the line height the frame chose. This is what the
 * renderer's `drawtext` will put on one row, so a line wider than the usable width is the crop the
 * whole budget exists to avoid.
 */
function linePixels(path, line, lineHeight) {
  const opened = openSync(path);
  const font = Array.isArray(opened.fonts) ? opened.fonts[0] : opened;
  const total = [...line].reduce(
    (sum, character) => sum + font.glyphForCodePoint(character.codePointAt(0)).advanceWidth,
    0,
  );

  return (total / font.unitsPerEm) * lineHeight;
}

/** The width a frame leaves between its margins: the pixels a line of text may fill. */
function usable(frame) {
  return frame.width - frame.margin * 2;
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
 * `title_card` placed from its words, and three lengths the test chose, so a start time is `0`, `5`
 * or `12` and a caption runs from one to the next.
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
 * The cut with blocks after it, the way a person edits their own edit data: `assemble` carries the
 * blocks it does not own, so writing them here is what a re-assemble would keep.
 */
function edit(dir, yaml) {
  const path = join(dir, ROUGH_CUT_FILE);
  const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n').replace(/\n*$/, '\n');
  writeFileSync(path, `${text}${yaml}`);
}

/** An audio file under `assets/audio/`, written so the project names something that is there. */
function audioFile(dir, name) {
  const relative = `assets/audio/${name}`;
  mkdirSync(join(dir, 'assets/audio'), { recursive: true });
  writeFileSync(join(dir, relative), `not really audio: ${name}`);
  return relative;
}

/** `style.brand_assets` as a person could have edited it in `project.yaml`. */
function brandAssets(dir, value) {
  const path = join(dir, PROJECT_FILE);
  const text = readFileSync(path, 'utf8');
  writeFileSync(path, text.replace(/brand_assets: .*/, `brand_assets: "${value}"`));
}

/** The text of every finding, in the order the report made them. */
const codes = (report) => report.findings.map((finding) => finding.code);

test('the words and the geometry a placement is made of are the closed lists it exports', () => {
  assert.deepEqual(OVERLAY_PRESENCE, ASSET_PRESENCE, 'the three words `status` uses about one file');
  assert.deepEqual(OVERFLOW_REASONS, ['too-many-lines', 'word-too-long'], 'the two ways text does not fit');

  for (const list of [OVERLAY_PRESENCE, OVERFLOW_REASONS]) {
    assert.ok(Object.isFrozen(list), 'a caller cannot append a word to the list');
    assert.equal(new Set(list).size, list.length, 'no word is listed twice');
  }

  assert.ok(SAFE_MARGIN > 0 && SAFE_MARGIN * 2 < 0.5, 'the margins leave most of the frame to the picture');
  assert.ok(Object.isFrozen(CAPTION_BAND), 'the band is a fact, not a setting a caller may rewrite');
  assert.ok(CAPTION_BAND.top > 0 && CAPTION_BAND.top < CAPTION_BAND.bottom, 'a band has a top under its bottom');
  assert.ok(CAPTION_BAND.bottom <= 1, 'and sits inside the frame');
  assert.ok(CAPTION_LINE_HEIGHT > 0, 'a line takes some of the height');
  assert.ok(CAPTION_LINE_HEIGHT <= CAPTION_BAND.bottom - CAPTION_BAND.top, 'and one line fits the band');
  assert.ok(CAPTION_ADVANCE > 0 && CAPTION_ADVANCE < 1, 'a glyph takes a part of a line, not all of it');
  assert.ok(CAPTION_MIN_CHARS >= 20, 'a line holds at least the characters a caption style sheet asks for');
  assert.ok(CAPTION_MAX_CHARS > CAPTION_MIN_CHARS, 'and there is a ceiling above the floor to state the range');
  assert.ok(FONT_SAMPLE.length > 1 && FONT_SAMPLE.includes(' '), 'the sample is letters and the space between them');
  assert.equal(new Set(FONT_SAMPLE).size, FONT_SAMPLE.length, 'and no character of it is measured twice');
});

test('the frame is the picture the project\'s shape is drawn in, and the line budget the safe area holds', (t) => {
  const dir = planned(t);
  const { project } = readProject(dir);

  assert.deepEqual(overlayFrame(project), {
    width: 720,
    height: 1280,
    aspect_ratio: '9:16',
    margin: 43,
    band: { top: 794, bottom: 1152 },
    line_height: 60,
    advance: CAPTION_ADVANCE,
    chars_per_line: 20,
    max_lines: 5,
    measured: false,
  }, 'a project whose kit names no font plans a smaller line, so a portrait frame reaches the floor');

  const landscape = overlayFrame({ output: { resolution: '1280x720', aspect_ratio: '16:9' } });
  assert.equal(landscape.chars_per_line, 54, 'a wider frame holds more characters on a line');
  assert.equal(landscape.max_lines, 5, 'and as many lines, because the band is a fraction of the height');
  assert.equal(landscape.measured, false, 'and reports that nothing measured it');

  assert.throws(() => overlayFrame({ output: { resolution: '720' } }), (error) => {
    assert.ok(error instanceof OverlayError, 'a frame that is not WIDTHxHEIGHT is a refusal, not a finding');
    assert.match(error.message, /output\.resolution "720" is not WIDTHxHEIGHT/);
    return true;
  });
  assert.throws(() => overlayFrame({}), /output\.resolution is missing/);
});

/**
 * The pair every ratio plans, in the two boxes a project is written in: the picture the ratio is fitted
 * inside, the line height solved for it, and the characters and lines that follow.
 *
 * Written out rather than derived, because this is the trade the segment exists to make and a test that
 * recomputed it would agree with whatever the module did. A ratio answers the same budget at either
 * resolution - `1080x1920` and `1920x1080` are two boxes for one shape - and where the two rows differ
 * by one it is a margin or a line height rounded up, which is why both are written here.
 */
const SHAPES = [
  { ratio: '16:9', box: '1080x1920', picture: '1080x606', line_height: 33, chars: 55 },
  { ratio: '16:9', box: '1920x1080', picture: '1920x1080', line_height: 59, chars: 55 },
  { ratio: '9:16', box: '1080x1920', picture: '1080x1920', line_height: 91, chars: 20 },
  { ratio: '9:16', box: '1920x1080', picture: '606x1080', line_height: 51, chars: 20 },
  { ratio: '1:1', box: '1080x1920', picture: '1080x1080', line_height: 59, chars: 30 },
  { ratio: '1:1', box: '1920x1080', picture: '1080x1080', line_height: 59, chars: 30 },
  { ratio: '4:5', box: '1080x1920', picture: '1080x1350', line_height: 74, chars: 24 },
  { ratio: '4:5', box: '1920x1080', picture: '864x1080', line_height: 59, chars: 24 },
  { ratio: '4:3', box: '1080x1920', picture: '1080x810', line_height: 45, chars: 40 },
  { ratio: '4:3', box: '1920x1080', picture: '1440x1080', line_height: 59, chars: 41 },
  { ratio: '3:4', box: '1080x1920', picture: '1080x1440', line_height: 79, chars: 23 },
  { ratio: '3:4', box: '1920x1080', picture: '810x1080', line_height: 59, chars: 23 },
];

test('every ratio plans a caption line at the floor or above it, whichever box it is written in', () => {
  assert.deepEqual(
    [...new Set(SHAPES.map((shape) => shape.ratio))],
    ASPECT_RATIOS,
    'the table holds every ratio a project may state, in the order the module holds them',
  );

  for (const shape of SHAPES) {
    const frame = overlayFrame({ output: { resolution: shape.box, aspect_ratio: shape.ratio } });
    const where = `${shape.ratio} in ${shape.box}`;

    assert.equal(`${frame.width}x${frame.height}`, shape.picture, `${where} is drawn in the picture of its own shape`);
    assert.equal(frame.line_height, shape.line_height, `${where} solves one line height`);
    assert.equal(frame.chars_per_line, shape.chars, `${where} plans one budget`);
    assert.ok(frame.chars_per_line >= CAPTION_MIN_CHARS, `${where} plans ${shape.chars}, under the floor`);
    assert.ok(frame.max_lines >= 5, `${where} keeps the five lines the band held before`);
    assert.ok(
      frame.band.bottom - frame.max_lines * frame.line_height >= frame.band.top,
      `${where} stacks a full band of lines inside the band`,
    );
    assert.ok(frame.margin > 0 && frame.margin * 2 < frame.width, `${where} keeps its margin`);
  }
});

test('a portrait box is the one that had to shrink, and a landscape one keeps the type it had', () => {
  const portrait = overlayFrame({ output: { resolution: '1080x1920', aspect_ratio: '9:16' } });
  const landscape = overlayFrame({ output: { resolution: '1920x1080', aspect_ratio: '16:9' } });

  assert.ok(
    portrait.line_height < Math.round(portrait.height * CAPTION_LINE_HEIGHT),
    'a 9:16 frame draws smaller type than the size a frame is read at, because 17 characters is a corset',
  );
  assert.equal(
    landscape.line_height,
    Math.round(landscape.height * CAPTION_LINE_HEIGHT),
    'a 16:9 frame keeps it: it is already past the ceiling, and its five lines are worth more than its size',
  );
  assert.ok(landscape.chars_per_line > CAPTION_MAX_CHARS, 'which is why the ceiling moves no type');
});

test('a film is measured in the shape it states, not in the box the shape is written in', () => {
  const portraitShape = overlayFrame({ output: { resolution: '1080x1920', aspect_ratio: '9:16' } });
  const landscapeShape = overlayFrame({ output: { resolution: '1080x1920', aspect_ratio: '16:9' } });
  const boxOnly = overlayFrame({ output: { resolution: '1080x1920' } });

  assert.equal(landscapeShape.height, 606, 'a 16:9 film in a portrait box is a 16:9 picture inside it');
  assert.equal(landscapeShape.chars_per_line, 55, 'and is wrapped to the budget a landscape frame holds');
  assert.ok(
    landscapeShape.chars_per_line > portraitShape.chars_per_line,
    'the same pixels in two shapes are two budgets, which the box alone could not have said',
  );

  assert.equal(boxOnly.aspect_ratio, null, 'a project that states no ratio states none');
  assert.equal(boxOnly.line_height, portraitShape.line_height, 'and is measured in the box it does state');
  assert.equal(boxOnly.chars_per_line, portraitShape.chars_per_line);
});

test('overlay text is wrapped on whole words, and no word is dropped or broken', () => {
  assert.deepEqual(
    wrapOverlayText('Meet a clearer way to organize your work.', 17),
    ['Meet a clearer', 'way to organize', 'your work.'],
    'a line ends at the last word that fits',
  );

  const text = 'Find the details you need, right when you need them.';
  const lines = wrapOverlayText(text, 17);
  assert.ok(lines.every((line) => line.length <= 17), 'no line is over the budget');
  assert.equal(lines.join(' '), text, 'and every word is still there, in order');

  assert.deepEqual(
    wrapOverlayText('Supercalifragilisticexpialidocious', 10),
    ['Supercalifragilisticexpialidocious'],
    'a word wider than the budget is left whole rather than split',
  );
  assert.deepEqual(wrapOverlayText('   ', 17), [], 'whitespace is not a line');
  assert.deepEqual(wrapOverlayText(undefined, 17), [], 'and neither is a scene that says nothing');
  assert.throws(() => wrapOverlayText('a', 0), TypeError, 'a budget of zero is a caller\'s bug');
  assert.throws(() => wrapOverlayText('a', 2.5), TypeError);
});

// A caption in a script that puts no space between its words used to arrive as one line and be refused,
// because the wrap broke at whitespace and there was none to break at. A line now breaks between the
// characters of a script written that way, by the columns a full-width glyph costs, and never where a
// pair that belongs together would be split.
test('a run in a script that puts no space between its words is broken between characters', () => {
  // Thirty characters, no space: the sentence the issue reports, against a budget of twenty columns.
  const japanese = 'これは日本語のキャプションです。単語の間には空白がありません。';
  const lines = wrapOverlayText(japanese, 20);

  assert.ok(lines.length > 1, 'the sentence is more than one line');
  assert.ok(
    lines.every((line) => overlayTextWidth(line) <= 20),
    'every line fits the budget, in the columns a wide glyph costs',
  );
  assert.equal(lines.join(''), japanese, 'and no character is dropped, added or moved');
  assert.ok(
    lines.slice(1).every((line) => !/^[、。」）]/.test(line)),
    'no line starts with a closer, which belongs to the character before it',
  );

  assert.equal(overlayTextWidth('漢字'), 4, 'a full-width glyph costs two columns rather than one');
  assert.equal(overlayTextWidth('ab'), 2, 'and a Latin one costs one');

  // Thai breaks between characters too, and a mark stays with the character it is drawn over.
  const thai = 'ภาษาไทยไม่เว้นวรรคระหว่างคำ';
  const broken = wrapOverlayText(thai, 12);
  assert.equal(broken.join(''), thai, 'nothing is dropped');
  assert.ok(broken.every((line) => overlayTextWidth(line) <= 12), 'and every line fits');
  assert.ok(
    broken.slice(1).every((line) => !/^[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/.test(line)),
    'no line begins with a mark, which is drawn over the character before it',
  );

  // Korean is written with spaces, so its words stay whole: the list is of scripts, not of everything
  // that is not English.
  assert.deepEqual(
    wrapOverlayText('안녕하세요 여러분 반갑습니다', 12),
    ['안녕하세요', '여러분', '반갑습니다'],
    'a Korean word is never split',
  );
});

test('a film whose words are written that way is planned rather than refused', (t) => {
  const dir = cut(t);
  const wording = 'これは日本語のキャプションです。単語の間には空白がありません。';
  updateScene(dir, 'scene-01', { narration: wording });
  updateScene(dir, 'scene-03', { on_screen_text: wording });
  edit(dir, 'captions:\n  enabled: true\n');

  const report = planOverlays({ dir });

  assert.deepEqual(codes(report), [], 'a caption the wrap can break is not a fault to report');
  const cue = report.captions.cues[0];
  assert.equal(cue.placed, true, 'the caption has a rectangle to be drawn in');
  assert.ok(
    cue.lines.every((line) => overlayTextWidth(line) <= report.frame.chars_per_line),
    'and every line fits the frame it was measured against',
  );
  assert.equal(cue.lines.join(''), wording, 'with the whole sentence still there');
  assert.equal(report.titles[0].placed, true, 'and so does the card, by the same rule');
});

test('the narration and the music are placed from the edit data, with where each file is', (t) => {
  const dir = cut(t);
  const narration = audioFile(dir, 'narration.wav');
  const music = audioFile(dir, 'bed-music.wav');
  edit(dir, ['audio:', `  narration: "${narration}"`, `  music: "${music}"`, '  music_gain_db: -18', ''].join('\n'));

  const report = planOverlays({ dir });

  assert.equal(report.dir, dir);
  assert.deepEqual(report.audio, {
    narration: { field: 'audio.narration', path: narration, presence: 'present', gain_db: null },
    music: { field: 'audio.music', path: music, presence: 'present', gain_db: -18 },
  }, 'the gain is the one the edit data names, and only the music bed has one');
  assert.deepEqual(report.findings, [], 'every file it places is there');
  assert.equal(report.ok, true);
});

test('a project that names no audio has no audio rows, and nothing to report about it', (t) => {
  const dir = cut(t);

  const report = planOverlays({ dir });

  assert.deepEqual(report.audio, { narration: null, music: null }, 'absence is a fact, not an empty row');
  assert.deepEqual(report.findings, []);
});

test('narration that is not there is reported in the words validate already used', (t) => {
  const dir = cut(t);
  edit(dir, 'audio:\n  narration: "assets/audio/narration.wav"\n');

  const report = planOverlays({ dir });
  const borrowed = validateProject(readProject(dir)).find((finding) => finding.code === 'asset-missing');

  assert.equal(report.audio.narration.presence, 'missing');
  assert.deepEqual(report.findings, [borrowed], 'the finding is validate\'s own, not a second wording of it');
  assert.equal(report.ok, false);
});

test('a file that leaves the project is outside rather than trusted', (t) => {
  const dir = cut(t);
  edit(dir, 'audio:\n  narration: "../narration.wav"\n');

  const report = planOverlays({ dir });

  assert.equal(report.audio.narration.presence, 'outside');
  assert.deepEqual(codes(report), ['asset-outside-project']);
  assert.match(report.findings[0].message, /leaves the project/);
});


test('a caption is placed for every scene that says something, where the cut placed it', (t) => {
  const dir = cut(t);
  edit(dir, 'captions:\n  enabled: true\n');

  const report = planOverlays({ dir });
  const cues = report.captions.cues;

  assert.equal(report.captions.enabled, true);
  assert.equal(report.captions.language, 'en', 'the project language when the cut names none');
  assert.deepEqual(
    report.captions.theme.band,
    report.frame.band,
    'a project with no kit is drawn in the band this build has always used',
  );
  assert.equal(report.captions.theme.stated, false, 'and says the theme was not stated');
  assert.deepEqual(cues.map((cue) => cue.scene), IDS, 'in the order the cut plays them');
  assert.deepEqual(cues.map((cue) => cue.start_seconds), [0, 5, 12], 'starting where the cut starts each scene');
  assert.deepEqual(cues.map((cue) => cue.end_seconds), [5, 12, 16], 'and ending where its length ends it');

  const first = cues[0];
  assert.equal(first.text, BEATS[0], 'the words are the scene\'s narration, as written');
  assert.deepEqual(first.lines, ['Meet a clearer way', 'to organize your', 'work.']);
  assert.equal(first.placed, true);
  assert.deepEqual(first.rect, { x: 43, y: 972, width: 634, height: 180 }, 'three lines stacked on the band');

  assert.deepEqual(report.findings, [], 'nothing about this project stops a layer being drawn');
});

test('captions are burnt in only when the edit data says so', (t) => {
  const off = cut(t);
  const report = planOverlays({ dir: off });

  assert.equal(report.captions.enabled, false, 'a project that says nothing has no captions on screen');
  assert.deepEqual(report.captions.cues, [], 'and no cue to draw');
  assert.deepEqual(codes(report), [], 'nor a fault to report about the captions it was not asked for');
});

test('a scene with no narration gets no caption, however long the rest of the film is', (t) => {
  const dir = cut(t);
  updateScene(dir, 'scene-02', { narration: '' });
  edit(dir, 'captions:\n  enabled: true\n');

  const report = planOverlays({ dir });

  assert.deepEqual(report.captions.cues.map((cue) => cue.scene), ['scene-01', 'scene-03']);
});

test('the language the cut names wins over the project\'s', (t) => {
  const dir = cut(t);
  edit(dir, 'captions:\n  enabled: true\n  language: "de"\n');

  assert.equal(planOverlays({ dir }).captions.language, 'de');
});

test('a scene drawn from its own words is a card, and a scene with media behind it is not', (t) => {
  const dir = cut(t);

  const report = planOverlays({ dir });

  assert.deepEqual(report.titles.map((title) => title.scene), ['scene-03'], 'the closing title card');
  const card = report.titles[0];
  assert.equal(card.text, 'Try it today');
  assert.deepEqual(card.lines, ['Try it today']);
  assert.equal(card.start_seconds, 12);
  assert.equal(card.end_seconds, 16);
  assert.equal(card.placed, true);
  assert.deepEqual(
    card.rect,
    { x: 43, y: 585, width: 634, height: 60 },
    'one line, centred in the safe area a film with no caption gives it',
  );
});

// A scene a template writes carries both, so the two are drawn in the room the other leaves and never
// on top of each other. The report is the whole proof: a renderer draws the rectangle it states, so a
// rectangle that does not reach the caption is a card the caption cannot print through.
test('a card and a caption are drawn in different rooms', (t) => {
  const dir = cut(t);
  edit(dir, 'captions:\n  enabled: true\n');

  const report = planOverlays({ dir });
  const card = report.titles[0];
  const cue = report.captions.cues.find((row) => row.scene === 'scene-03');

  assert.deepEqual(card.rect, { x: 43, y: 406, width: 634, height: 60 }, 'centred in the room above the band');
  assert.ok(card.rect.y + card.rect.height <= cue.rect.y, 'and ending where the caption begins');
  assert.deepEqual(codes(report), [], 'so neither is reported: both fit the picture');
});

test('a caption at the top leaves the card the room below it', (t) => {
  const dir = cut(t);
  edit(dir, 'captions:\n  enabled: true\n');
  const frame = overlayFrame(readProject(dir).project);
  const theme = {
    position: 'top',
    scale: 1,
    band: captionBand(frame.height, 'top'),
    line_height: frame.line_height,
    color: null,
    stroke: { color: null, width: 0 },
    background: { color: null, margin: 0 },
    stated: true,
  };

  const report = planOverlays({ dir, theme });
  const card = report.titles[0];
  const cue = report.captions.cues.find((row) => row.scene === 'scene-03');

  assert.equal(card.rect.y, 764, 'centred in the room the band leaves below it');
  assert.ok(card.rect.y >= cue.rect.y + cue.rect.height, 'so the card follows the caption rather than sitting on it');
});

test('a card is centred in the safe area of a film that draws no caption', (t) => {
  const dir = cut(t);

  const report = planOverlays({ dir });
  const card = report.titles[0];
  const room = cardBand(report.frame.height, null);

  assert.equal(card.rect.y + card.rect.height / 2, Math.round((room.top + room.bottom) / 2), 'the middle of its room');
});

// The table is derived from the bands rather than stated beside them, so this is the check that stops a
// band edit from putting a card back on top of a caption.
test('a card keeps out of the caption band it is derived from', () => {
  for (const [position, band] of Object.entries(CAPTION_BANDS)) {
    const room = CARD_BANDS[position];

    assert.ok(room, `${position} gives a card a room of its own`);
    assert.ok(
      room.bottom <= band.top || room.top >= band.bottom,
      `${position}: the card's room ${room.top}-${room.bottom} does not overlap the band ${band.top}-${band.bottom}`,
    );
    assert.ok(room.bottom > room.top, `${position}: and it is a room rather than a line`);
  }

  assert.deepEqual(CARD_BANDS.none, { top: 0.06, bottom: 0.9 }, 'a film with no caption gives the card the safe area');
});

/** A caption theme as a kit resolves one, with the box margin a test wants to try. */
function boxedTheme(frame, margin) {
  return {
    position: 'bottom',
    scale: 1,
    band: captionBand(frame.height, 'bottom'),
    line_height: frame.line_height,
    color: null,
    stroke: { color: null, width: 0 },
    background: { color: null, margin },
    stated: true,
  };
}

// The box is drawn behind each line and grows by its margin on every side, so rows one line height apart
// would overlap by twice it and the row below would paint over the descenders of the row above.
test('a boxed caption spaces its rows by what the box costs', (t) => {
  const dir = cut(t);
  edit(dir, 'captions:\n  enabled: true\n');
  const frame = overlayFrame(readProject(dir).project);

  const report = planOverlays({ dir, theme: boxedTheme(frame, 15) });
  const cue = report.captions.cues[0];

  assert.equal(cue.line_height, 60, 'the type is the size the frame solved for');
  assert.equal(cue.row_height, 90, 'and a row is the type plus twice the box margin');
  assert.equal(cue.rect.height, cue.lines.length * 90, 'so the block it fills is as tall as its rows');
  assert.equal(cue.rect.y + cue.rect.height, captionBand(frame.height, 'bottom').bottom, 'still on the band');
});

test('a box that spends band rows reports a caption it no longer holds', (t) => {
  const dir = cut(t);
  edit(dir, 'captions:\n  enabled: true\n');
  updateScene(dir, 'scene-01', { narration: 'Meet a clearer way to organize your work, wherever it happens.' });
  const frame = overlayFrame(readProject(dir).project);

  const plain = planOverlays({ dir, theme: boxedTheme(frame, 0) });
  const boxed = planOverlays({ dir, theme: boxedTheme(frame, 15) });

  assert.equal(plain.captions.cues[0].lines.length, 4, 'four rows of this narration');
  assert.equal(plain.captions.cues[0].placed, true, 'which the band holds when nothing is boxed');
  assert.deepEqual(codes(boxed), ['overlay-overflow'], 'and three do not, once a box needs its room');
  assert.equal(boxed.findings[0].reason, 'too-many-lines');
});

test('text too long for the safe area is reported, and every word of it is kept', (t) => {
  const dir = cut(t);
  const long =
    'Find the details you need, right when you need them, wherever you are working: on the train, ' +
    'at a desk, or somewhere in between.';
  updateScene(dir, 'scene-01', { narration: long });
  edit(dir, 'captions:\n  enabled: true\n');

  const report = planOverlays({ dir });
  const cue = report.captions.cues[0];

  assert.equal(cue.text, long, 'the caption is the narration, whole');
  assert.equal(cue.lines.join(' '), long, 'and every word of it is on a line of its own');
  assert.ok(cue.lines.length > report.frame.max_lines, 'it needs more lines than the band holds');
  assert.equal(cue.placed, false, 'so a renderer has nothing to draw it in');
  assert.equal(cue.rect, null, 'no rectangle, because a rectangle here would be a crop');

  assert.deepEqual(codes(report), ['overlay-overflow']);
  const [finding] = report.findings;
  assert.equal(finding.scene, 'scene-01');
  assert.equal(finding.field, 'narration');
  assert.equal(finding.reason, 'too-many-lines');
  assert.equal(finding.lines, cue.lines.length);
  assert.match(finding.message, /reported rather than cropped/);

  assert.equal(report.captions.cues[1].placed, true, 'the scene after it is unaffected');
});

test('a word wider than a line is reported rather than broken in two', (t) => {
  const dir = cut(t);
  const long = 'Supercalifragilisticexpialidocious is not a word a caption line holds.';
  updateScene(dir, 'scene-01', { narration: long });
  edit(dir, 'captions:\n  enabled: true\n');

  const report = planOverlays({ dir });

  assert.deepEqual(report.captions.cues[0].lines[0], 'Supercalifragilisticexpialidocious', 'the word is whole');
  assert.equal(report.captions.cues[0].placed, false);
  assert.deepEqual(codes(report), ['overlay-overflow']);
  assert.equal(report.findings[0].reason, 'word-too-long');
  assert.match(report.findings[0].message, /Supercalifragilisticexpialidocious/);
});

test('a card too long for the room it has is reported as a card, not as a caption', (t) => {
  const dir = cut(t);
  updateScene(dir, 'scene-03', {
    // More than the safe area holds, now that a card is no longer squeezed into a caption's band.
    on_screen_text: Array.from({ length: 20 }, () => 'Try it today, and bring the whole team along').join(' '),
  });

  const report = planOverlays({ dir });

  assert.deepEqual(codes(report), ['overlay-overflow']);
  assert.equal(report.findings[0].field, 'on_screen_text');
  assert.match(report.findings[0].message, /the card is reported rather than cropped/);
  assert.equal(report.titles[0].placed, false);
});


test('the brand kit is the directory the project names, listed project-relative', (t) => {
  const dir = cut(t);

  const bare = planOverlays({ dir });
  assert.deepEqual(bare.brand, {
    directory: 'assets/graphics/brand',
    presence: 'present',
    assets: [],
  }, 'a project with no logo yet still has the directory init wrote');

  writeFileSync(join(dir, 'assets/graphics/brand/wordmark.svg'), '<svg/>');
  writeFileSync(join(dir, 'assets/graphics/brand/logo.svg'), '<svg/>');

  const report = planOverlays({ dir });
  assert.deepEqual(report.brand.assets, [
    'assets/graphics/brand/logo.svg',
    'assets/graphics/brand/wordmark.svg',
  ], 'the files under it, in one order a caller can depend on');
  assert.deepEqual(codes(report), []);
});

test('a brand kit that is not there lists nothing, and one that leaves the project is reported', (t) => {
  const missing = cut(t);
  rmSync(join(missing, 'assets/graphics/brand'), { recursive: true, force: true });

  const absent = planOverlays({ dir: missing });
  assert.equal(absent.brand.presence, 'missing');
  assert.deepEqual(absent.brand.assets, []);
  assert.deepEqual(codes(absent), [], 'a project without a logo is not a project with a fault');

  const outside = cut(t);
  brandAssets(outside, '../brand/');

  const report = planOverlays({ dir: outside });
  assert.equal(report.brand.presence, 'outside');
  assert.deepEqual(report.brand.assets, [], 'a path that leaves the project is not listed from there');
  assert.deepEqual(codes(report), ['asset-outside-project']);
  assert.match(report.findings[0].message, /style\.brand_assets "\.\.\/brand" leaves the project/);
});

test('a project that names no brand directory has no kit at all', (t) => {
  const dir = cut(t);
  brandAssets(dir, '');

  const report = planOverlays({ dir });

  assert.deepEqual(report.brand, { directory: null, presence: null, assets: [] }, 'absence is a fact');
  assert.deepEqual(codes(report), []);
});

test('a project with nothing to place an overlay over is refused', (t) => {
  const uncut = planned(t);
  assert.throws(() => planOverlays({ dir: uncut }), (error) => {
    assert.ok(error instanceof OverlayError, 'no cut is a refusal a person can fix by assembling');
    assert.match(error.message, /edit\/rough-cut\.yaml holds no scene .* assemble first/);
    return true;
  });

  const bare = initProject({ name: 'bare', cwd: workspace(t) }).dir;
  assert.throws(() => planOverlays({ dir: bare }), (error) => {
    assert.ok(error instanceof OverlayError);
    assert.match(error.message, /storyboard\.yaml is not there .* plan first/);
    return true;
  });

  assert.throws(() => planOverlays({ dir: workspace(t) }), ProjectError, 'a directory that is not a project');
  assert.throws(() => planOverlays({}), TypeError, 'a dir that is not a path is the caller\'s bug');
});

test('the report closes with what was placed, in the words a person reads', (t) => {
  const dir = cut(t);
  edit(dir, 'audio:\n  narration: "assets/audio/narration.wav"\ncaptions:\n  enabled: true\n');

  const report = planOverlays({ dir });

  assert.equal(report.summary, '3 captions, 1 title card, narration, 1 problem', 'the narration is missing');
  assert.equal(report.ok, false);
  assert.deepEqual(codes(report), ['asset-missing']);

  const quiet = planOverlays({ dir: cut(t) });
  assert.equal(quiet.summary, 'captions off, 1 title card, no audio', 'and a project with nothing on top');
  assert.equal(quiet.ok, true);
});


test('a caption is measured in the font the caller names, and every line it gets fits', (t) => {
  const path = systemFont(t);
  if (path === null) return;

  const dir = cut(t);
  edit(dir, 'captions:\n  enabled: true\n');

  const report = planOverlays({ dir, font: path });
  const { frame } = report;
  const usable = frame.width - frame.margin * 2;

  assert.equal(frame.measured, true, 'the budget was read from the file rather than assumed');
  assert.ok(frame.advance > 0 && frame.advance < 1, 'a glyph takes a part of a line, whichever face it is');
  assert.equal(frame.advance, measureAdvance(path), "the advance is the file's own, summed over the sample");
  assert.ok(
    frame.chars_per_line >= CAPTION_MIN_CHARS,
    'and the line height was solved in that face, so a portrait frame reaches the floor in the type it draws',
  );
  assert.equal(
    frame.chars_per_line,
    Math.max(1, Math.floor(usable / (frame.line_height * frame.advance))),
    'the budget is the width divided by what a glyph of that face costs',
  );
  assert.ok(
    Math.abs(frame.chars_per_line - usable / (frame.line_height * frame.advance)) < 1,
    'and it is within one character of what those widths allow',
  );

  const cue = report.captions.cues[0];
  assert.deepEqual(cue.lines, wrapOverlayText(cue.text, frame.chars_per_line), 'the words are wrapped to it');
  for (const line of cue.lines) {
    const pixels = linePixels(path, line, frame.line_height);
    assert.ok(pixels <= usable, `${JSON.stringify(line)} is ${Math.round(pixels)}px of a ${usable}px line`);
  }
  assert.equal(cue.placed, true, 'so the caption is drawn rather than reported');
  assert.deepEqual(codes(report), [], 'and a font that measured the words is not a fault');
});

test('two faces budget a line differently, so the number follows the file', (t) => {
  const [first, second] = systemFonts();
  if (first === undefined || second === undefined) {
    return t.skip('one font on this machine, so there is nothing to compare it against');
  }

  const dir = cut(t);
  const one = planOverlays({ dir, font: first }).frame;
  const two = planOverlays({ dir, font: second }).frame;

  assert.notEqual(one.advance, two.advance, 'two faces, two averages');

  for (const frame of [one, two]) {
    assert.equal(
      frame.chars_per_line,
      Math.max(1, Math.floor(usable(frame) / (frame.line_height * frame.advance))),
      'and each budget is the usable width divided by the average of the face it was measured in',
    );
  }
});

test('a font collection is read as the face a renderer would draw', (t) => {
  const collection = ['C:/Windows/Fonts/msgothic.ttc', '/System/Library/Fonts/Helvetica.ttc'].find(existsSync);
  if (collection === undefined) return t.skip('no font collection on this machine');

  const advance = measureAdvance(collection);

  assert.ok(advance > 0 && advance < 1, 'a collection answers with its first face rather than nothing');
});

test('a font that is not there, or is not a font, keeps the estimate and says so', (t) => {
  const dir = cut(t);
  mkdirSync(join(dir, 'assets/graphics/brand'), { recursive: true });
  const relative = 'assets/graphics/brand/inter.ttf';
  const absolute = join(dir, relative);
  const estimated = overlayFrame(readProject(dir).project);

  const absent = planOverlays({ dir, font: absolute });

  assert.equal(absent.frame.measured, false, 'a path with nothing at it measured nothing');
  assert.equal(absent.frame.advance, CAPTION_ADVANCE, 'so the budget is the one this build always planned');
  assert.equal(absent.frame.chars_per_line, estimated.chars_per_line);
  assert.deepEqual(codes(absent), [], "a font that is not there is not this module's complaint");

  writeFileSync(absolute, 'not really a font');

  const junk = planOverlays({ dir, font: absolute });

  assert.equal(junk.frame.measured, false, 'and a file that is not a font is the same absence');
  assert.equal(junk.frame.chars_per_line, estimated.chars_per_line);
  assert.deepEqual(codes(junk), []);
  assert.equal(measureAdvance(absolute), null);
  assert.equal(measureAdvance(''), null, 'and no path measures nothing rather than throwing');
  assert.equal(measureAdvance(undefined), null);
});

test('the type a kit names is the first font that states a file', (t) => {
  const dir = workspace(t);

  assert.equal(fontFile([{ family: 'Inter' }], dir), null, 'a family alone is a type the renderer may have');
  assert.equal(fontFile([], dir), null);
  assert.equal(fontFile(undefined, dir), null);
  assert.equal(
    fontFile([{ family: 'Inter' }, { family: 'Mono', path: 'assets/mono.ttf' }], dir),
    join(dir, 'assets/mono.ttf'),
    'the first font with a file, made absolute against the project',
  );
  assert.throws(() => fontFile([{ path: 'mono.ttf' }]), TypeError, "a dir that is not a path is the caller's bug");
});

