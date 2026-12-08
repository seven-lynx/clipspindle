// What is drawn over the cut: the narration and music it plays, the captions of what is said, the
// cards drawn from their own words, and the brand kit the project names - each with the time it is on
// screen and the part of the frame it sits in.
//
// `assemble` writes the schedule; this module reads that schedule and the two files around it and
// says what goes on top of each scene. Five decisions hold it together, and each is one a person
// would otherwise have to remember:
//
//   read, not written       a placement is derived data. Writing it into `edit/rough-cut.yaml` would
//                           store a second copy of a fact that changes the moment the frame does,
//                           and the cut would then disagree with itself after one project.yaml edit.
//                           The cut stays the schedule plus the author's blocks; a renderer calls
//                           this the way `status` calls `readProject`.
//   presence is borrowed    whether narration, music and a brand file are on disk is read from the
//                           findings `validateProject` already made, the way `src/status.js` borrows
//                           it, so one command cannot call a file present while the other calls it
//                           missing - and the finding this module reports is that same finding, not a
//                           second opinion worded differently.
//   the schedule is assemble's  a cut entry with no start time, and a storyboard scene the cut does
//                           not hold, are not this module's complaint: `assemble` owns both, its
//                           report already says why a scene was left out, and the repair is to
//                           assemble again rather than to read one fault in two reports.
//   reported, not cropped   a caption or a card whose words do not fit the safe area is reported with
//                           every word it needs and no rectangle to draw in. A truncated line is a lie
//                           about what was said, and a clipped one is the same lie drawn.
//   absence is not a yes    captions are burnt in only when the edit data says `enabled: true`; a
//                           scene with no narration gets no caption; a project that names no brand
//                           directory is a project with no brand kit, not one whose kit is missing.
//
// The frame is geometry, and no doc owns it yet: the export-preset step is what gives caption-safe
// areas a section to answer to. Until then the numbers below are the ones this build places against,
// recorded as a debt here, so the next step changes a constant rather than hunting a number in a
// renderer.
//
// The shape of the frame is the ratio, not the box it is drawn in. `docs/formats.md` draws that line -
// the ratio is the shape a scene is composed for, `output.resolution` the frame it is drawn in - and a
// caption is placed against the picture, so a project that states `1080x1920` and asks for `16:9` is
// measured in the `16:9` picture `src/render.js` fits inside that box rather than in a portrait frame
// nothing is drawn in. The same rule then answers the same number at any resolution of that shape.
//
// The type follows the shape. A line is `CAPTION_LINE_HEIGHT` of the picture until that leaves it fewer
// characters than a caption's line reads at, and then it is the height that reaches `CAPTION_MIN_CHARS`
// - so a portrait frame gets smaller type than a landscape one and its band holds more lines rather
// than fewer. `CAPTION_MAX_CHARS` is the top of the range the floor is drawn from, and it deliberately
// moves nothing: a frame past it already holds type at the small end, and the lines it would cost to
// reach that ceiling are captions this build would refuse to draw.
//
// The band has three places. A kit may say a caption sits at the top of the picture, across the middle
// or on the lower third this build draws in, and each place is the same height - so a theme moves where
// a caption is and what it is drawn in, and never how much of it fits. `CAPTION_BANDS` is the three,
// `captionBand` turns one into the pixels of a picture, and `src/brand.js` resolves the rest of a theme
// from the kit that states it; `defaultCaptionTheme` is the theme a project that names none is drawn in.
//
// A card and a caption are two things, so they are drawn in two places. A scene may state both - every
// scene a template writes does - and two layers placed in one band are two layers painted over each
// other: the caption prints through the card and neither can be read. `CARD_BANDS` is the place a card
// gets, derived from the one the caption's band leaves rather than stated again, and the card is
// centred in what remains - so a film that captions its narration still puts its words on screen.
//
// What a glyph costs is measured rather than guessed. A kit names the file its type is drawn from,
// `src/render.js` already hands that file to `drawtext`, so `overlayFrame` reads it and sums the
// advance widths of the characters a sentence is made of. The caller names the file rather than this
// module looking one up, because a kit belongs to `src/brand.js` and that module reads
// `OVERLAY_PRESENCE` from here - the other direction would close a cycle neither survives. A frame
// computed with no file keeps `CAPTION_ADVANCE` and reports `measured: false`, so a project with no
// kit plans exactly the characters it plans today.
//
// This module reads no flag and no `process.argv`. The caller names the project directory; the CLI is
// one caller of it, and a future GUI is a second caller rather than a second pipeline.

import { readdirSync } from 'node:fs';
import { isAbsolute, join, relative as relativeTo, resolve } from 'node:path';

import { openSync } from 'fontkit';

import { DRAWN_TYPES } from './assemble.js';
import { framesOf, rateOf, sceneFrames, secondsOf, startFrames } from './formats.js';
import {
  PROJECT_FILE,
  ROUGH_CUT_FILE,
  STORYBOARD_FILE,
  readProject,
  sceneLabel,
  validateProject,
} from './project.js';

/**
 * What the report says about a file an overlay names, in the three words `src/status.js` uses.
 *
 * The same list rather than one of its own: narration, music and a brand file are media the project
 * names by path, so "on disk", "missing" and "outside the project" are the only three answers there
 * are, and a second vocabulary would let two reports disagree about one file.
 */
export const OVERLAY_PRESENCE = Object.freeze(['present', 'missing', 'outside']);

/** The frame's margin, left and right, as a fraction of its width: no text touches the edge. */
export const SAFE_MARGIN = 0.06;

/** The band overlay text is placed in: the lower third, as fractions of the frame's height. */
export const CAPTION_BAND = Object.freeze({ top: 0.62, bottom: 0.9 });

/**
 * The three places a caption may sit in the picture, the third being the band this build draws in.
 *
 * Closed for the reason `COLOR_ROLES` is in `src/brand.js`: a renderer places a caption in a band it
 * knows, so a place this list does not hold is a caption nobody would ever see. The names are the words
 * a kit writes, so the list is also the doc's.
 */
export const CAPTION_POSITIONS = Object.freeze(['top', 'center', 'bottom']);

/**
 * The band each place puts a caption in, as fractions of the picture's height.
 *
 * One height for all three, so a theme is a place and a style rather than a budget: the safe area holds
 * as many lines at the top as it does at the bottom, which is what keeps a theme from turning a caption
 * that fits into one that is reported. `top` begins at `SAFE_MARGIN` and `center` sits across the middle,
 * so no two bands touch and `bottom` is exactly the band this build has always placed text in.
 */
export const CAPTION_BANDS = Object.freeze({
  top: Object.freeze({ top: 0.06, bottom: 0.34 }),
  center: Object.freeze({ top: 0.36, bottom: 0.64 }),
  bottom: CAPTION_BAND,
});

/**
 * The place a card is drawn in, keyed by where the caption sits: everything that band leaves.
 *
 * Derived from `CAPTION_BANDS` rather than stated beside it, so the two cannot drift apart: each row is
 * the part of the picture the named band does not use, with the margin no text crosses kept at the outer
 * edge. `center` leaves two halves 0.30 and 0.26 of the height, and the card takes the upper one, because
 * a card is read before the words under it. `none` is a film that draws no caption at all: the card has
 * the whole safe area, centred in the picture, which is what a title card is.
 */
export const CARD_BANDS = Object.freeze({
  top: Object.freeze({ top: CAPTION_BANDS.top.bottom, bottom: CAPTION_BANDS.bottom.bottom }),
  center: Object.freeze({ top: CAPTION_BANDS.top.top, bottom: CAPTION_BANDS.center.top }),
  bottom: Object.freeze({ top: CAPTION_BANDS.top.top, bottom: CAPTION_BANDS.bottom.top }),
  none: Object.freeze({ top: CAPTION_BANDS.top.top, bottom: CAPTION_BANDS.bottom.bottom }),
});

/** One line of overlay text, as a fraction of the frame's height - the size a person reads it at. */
export const CAPTION_LINE_HEIGHT = 0.055;

/**
 * The fewest characters a caption's line may hold, and the most a line is worth holding.
 *
 * A caption style sheet asks for 20 to 32 characters a line because a narrower line drops a sentence
 * into four of them and turns the lower third into a wall of type; the floor is the bottom of the range
 * they all agree on, and a frame that cannot reach it at `CAPTION_LINE_HEIGHT` gets smaller type
 * instead. The ceiling is where a line has grown long enough that the type around it is already the
 * small end of the range: a `16:9` frame plans 54 characters and keeps them, because raising the type
 * to reach 42 costs it the two lines its band holds, and a caption that does not fit is a film this
 * build refuses to draw.
 */
export const CAPTION_MIN_CHARS = 20;
export const CAPTION_MAX_CHARS = 42;

/**
 * The width the average glyph takes, as a fraction of a line's height, until a font is read.
 *
 * The answer a frame falls back to when no font file is named, or the one a kit names is not on disk
 * or will not parse: a project with no kit plans exactly the characters it plans today. A renderer
 * holding real metrics may draw a line this estimate called short; what it may not do is crop one this
 * module called too long.
 */
export const CAPTION_ADVANCE = 0.52;

/**
 * The characters a budget is measured over: the space and the lower-case letters, which is what a
 * sentence is mostly made of.
 *
 * A fixed sample rather than the project's own words, because a budget belongs to the frame and the
 * type in it: a film wrapped scene by scene would give one frame as many answers as it has captions.
 * A face that maps no glyph for every character here - an icon font, a subset - is measured as
 * absence rather than as a smaller budget that looks like a measurement.
 */
export const FONT_SAMPLE = 'abcdefghijklmnopqrstuvwxyz ';

/** Why overlay text does not fit the safe area: more lines than the band holds, or a word too wide. */
export const OVERFLOW_REASONS = Object.freeze(['too-many-lines', 'word-too-long']);

/**
 * The scripts whose words are written without a space where a line may break, one key per script with
 * the ranges its characters sit in: Hiragana, Katakana, Han - the ideographs and their compatibility
 * block - and Thai.
 *
 * A caption is wrapped at the spaces between its words, so a run of one of these arrives with nowhere
 * to break and is broken between characters instead. The list is published rather than buried, because
 * a person planning a film in one of these languages should learn from `docs/formats.md` what the tool
 * will do with their words before they write them.
 *
 * Korean is not here, and it is the one that surprises people: Hangul is written with spaces between
 * its words, so its lines break the way an English one does and a run broken between characters would
 * be a run broken mid-word.
 */
export const BREAK_SCRIPTS = Object.freeze({
  Hiragana: '\u3041-\u3096',
  Katakana: '\u30A1-\u30FA\u30FC\uFF66-\uFF9D',
  Han: '\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF',
  Thai: '\u0E01-\u0E3A\u0E40-\u0E4E',
});

/** One character of a script that puts no space where its words may break. */
const BREAKS_INSIDE = new RegExp(`[${Object.values(BREAK_SCRIPTS).join('')}]`);

/**
 * The characters that take two columns of a line rather than one: the full-width scripts and the
 * punctuation and forms written beside them. Thai is not among them - it breaks between characters and
 * is drawn narrow - which is why the two lists are two.
 */
const WIDE =
  /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6B\uFF01-\uFF60\uFFE0-\uFFE6]/;

/** The characters drawn over or under the one before them rather than beside it: Thai's marks, a Latin accent. */
const MARK = /[\u0300-\u036F\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/;

/** The columns one character costs: two for a full-width glyph, none for a mark, one for the rest. */
function glyphWidth(character) {
  if (WIDE.test(character)) return 2;
  return MARK.test(character) ? 0 : 1;
}

/**
 * The characters a line may not begin with: the closers, which belong to the character before them, the
 * small kana that attach to the one before them, and Thai's combining marks and leading vowels, which
 * sit above, below or before the consonant they are read with.
 */
const STARTS_A_LINE_BADLY =
  /[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶゝゞ々ヽヾー、。，．・：；？！）］｝」』】〕〉》”’\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/;

/** The characters a line may not end with: the openers, and Thai's leading vowels, which begin their cluster. */
const ENDS_A_LINE_BADLY = /[「『【〔〈《（［｛“‘\u0E40-\u0E44]/;

/**
 * A placement the project cannot have, and why.
 *
 * A refusal rather than a `TypeError`, for the split `src/backends/index.js` draws: a project with no
 * plan, no cut or no frame is something the person who owns it can see and fix, while a directory
 * that is not a path is a caller's bug and stays a `TypeError`.
 */
export class OverlayError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'OverlayError';
  }
}

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** A number of seconds a timeline can place, or `null` when what the file states is not one. */
function statedSeconds(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A scene length: a positive number of seconds, or `null` when the scene states none. */
function durationOf(scene) {
  const value = statedSeconds(scene?.duration_seconds);
  return value !== null && value > 0 ? value : null;
}

/** A resolution as the two positive integers it states, or `null` when it states no frame. */
function frameSize(resolution) {
  if (typeof resolution !== 'string') return null;

  const match = /^(\d+)x(\d+)$/.exec(resolution);
  if (match === null) return null;

  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** A ratio as the number it states, `9:16` becoming `0.5625`, or `null` when it states no shape. */
function ratioOf(aspect_ratio) {
  if (typeof aspect_ratio !== 'string') return null;

  const match = /^(\d+):(\d+)$/.exec(aspect_ratio);
  if (match === null) return null;

  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? width / height : null;
}

/** The largest even number at or below `value`: an encoder needs both dimensions to be even. */
function even(value) {
  return Math.max(2, Math.floor(value / 2) * 2);
}

/**
 * The picture a project of `ratio` shape is drawn in: the largest even-pixel frame of that shape inside
 * the box `output.resolution` states, and the box itself when no shape is stated.
 *
 * The rule `src/render.js` fits a film with (`fitFrame`), restated here rather than imported because
 * that module reads this one and the arrow cannot point back - the same duplication `frameSize` above
 * already carries. It is what makes a caption belong to the picture: `1080x1920` asked for in `16:9` is
 * drawn in a `1080x606` band inside that box, and text measured against the box instead would be text
 * placed below the picture.
 */
function pictureFrame(size, ratio) {
  if (ratio === null) return size;

  const heightAtFullWidth = size.width / ratio;

  return heightAtFullWidth <= size.height
    ? { width: even(size.width), height: even(heightAtFullWidth) }
    : { width: even(size.height * ratio), height: even(size.height) };
}

/**
 * The height of one line of this picture's type, in pixels: the size a person reads it at, unless that
 * size leaves a line fewer characters than the floor.
 *
 * The frame that suffers is the portrait one: `CAPTION_LINE_HEIGHT` over a taller picture is a taller
 * line, so the same width holds fewer characters, and a `9:16` film wrapping at 17 characters is the
 * corset `overlay-overflow` arrives from. The answer is the type rather than the margin, which is why
 * text does not touch the edge, and rather than the band, which is where a thumb is: solve for the
 * height that puts a line at the floor, and the band holds more of the smaller lines.
 *
 * The advance is whichever one the frame will be drawn with, so the solve is in the face on disk rather
 * than in an average of it.
 */
function captionLineHeight({ usable, height, advance }) {
  const preferred = Math.round(height * CAPTION_LINE_HEIGHT);
  const fitted = Math.floor(usable / (preferred * advance));

  if (fitted >= CAPTION_MIN_CHARS) return preferred;

  return Math.max(1, Math.floor(usable / (CAPTION_MIN_CHARS * advance)));
}

/**
 * The file a kit draws its type from: the first font that names a path, made absolute.
 *
 * One rule in one place, because three callers ask it - `src/render.js` when it builds the
 * `fontfile=` option, `src/brand.js` when it places a card, and `overlayFrame` when it measures a
 * budget - and three answers would be three different types in one film. A font that names only a
 * family has no file: it is a type the renderer may already have, which `docs/formats.md` calls not a
 * fault, and it is not something this tree can measure.
 *
 * Throws `TypeError` for a dir that is not a path, since a path is what the answer is relative to.
 */
export function fontFile(fonts, dir) {
  const list = Array.isArray(fonts) ? fonts : [];
  const filed = list.find((font) => typeof font?.path === 'string' && font.path !== '');

  return filed === undefined ? null : resolve(dir, filed.path);
}

/**
 * The width an average glyph of `file` takes, as a fraction of the line's height - or `null` when
 * there is no number to have.
 *
 * Summed from the file rather than assumed: one advance width per character of `FONT_SAMPLE`, over
 * the face's own units per em. Every absence answers `null` instead of throwing, because a font is
 * media a person drops in: a path with nothing at it, a file that is not a font at all, a collection
 * with no face in it, and a face that maps no glyph for one of the sampled characters are all states
 * of a project rather than faults in this module.
 *
 * A collection (`.ttc`, which is what the system fonts on Windows are) is read as its first face,
 * which is the one a renderer reaches for when it is handed the file.
 */
export function measureAdvance(file) {
  if (typeof file !== 'string' || file === '') return null;

  try {
    const opened = openSync(file);
    const font = Array.isArray(opened?.fonts) ? opened.fonts[0] : opened;
    const units = font?.unitsPerEm;

    if (typeof units !== 'number' || units <= 0) return null;

    let total = 0;
    for (const character of FONT_SAMPLE) {
      const point = character.codePointAt(0);
      if (!font.hasGlyphForCodePoint(point)) return null;
      total += font.glyphForCodePoint(point).advanceWidth;
    }

    const advance = total / FONT_SAMPLE.length / units;
    return Number.isFinite(advance) && advance > 0 ? advance : null;
  } catch {
    return null;
  }
}

/**
 * The band a caption sits in, in the pixels of a picture, for the place a theme names.
 *
 * Rounded here, once, so the numbers a report gives and the numbers a renderer draws are the same two: a
 * band computed twice is a rectangle a pixel away from the text inside it. A place no band answers for
 * falls back to `CAPTION_BAND`, which is what keeps a caller holding an unchecked theme drawing the
 * lower third rather than nothing at all - the refusal belongs to the kit, and `src/brand.js` reports it.
 */
export function captionBand(height, position) {
  const fractions = CAPTION_BANDS[position] ?? CAPTION_BAND;

  return {
    top: Math.round(height * fractions.top),
    bottom: Math.round(height * fractions.bottom),
  };
}

/**
 * The band a card sits in, in the pixels of a picture, for the place the caption sits - or for none.
 *
 * `position` is the theme's, or `null` for a film that draws no caption: the card then has the whole
 * safe area. A place no row answers for falls back to `none`, for the reason `captionBand` falls back to
 * the lower third - the refusal belongs to the kit, and a card drawn somewhere is a card a person can
 * see and correct.
 */
export function cardBand(height, position) {
  const fractions = CARD_BANDS[position ?? 'none'] ?? CARD_BANDS.none;

  return {
    top: Math.round(height * fractions.top),
    bottom: Math.round(height * fractions.bottom),
  };
}

/**
 * The frame an overlay is placed in: the picture the project's ratio is drawn in, the margin text keeps
 * from the sides, and the three numbers the safe area gives a line of text - how wide an average glyph
 * is, how many characters fit across one line, and how many lines the band holds.
 *
 * A frame is required, because a caption is placed against one: `output.resolution` that is not
 * `WIDTHxHEIGHT` is an `OverlayError` naming the field, which is a refusal a person can fix by writing
 * the value `init` writes. The picture is the largest frame of `output.aspect_ratio` that fits inside
 * it, so the numbers do not change when the pixels do; a project that states no ratio is measured in
 * the box it states, which is the one shape a resolution cannot get wrong.
 *
 * `font` is the file the type is drawn from, which the caller knows and this module does not: the
 * budget is measured in that face and the line height is solved in it, so a frame reports
 * `measured: true` for both. A frame computed without one keeps `CAPTION_ADVANCE` and says
 * `measured: false`. The advance is reported either way, because it is the number the wrapping comes
 * from and the next reader of this frame solves a line height from it.
 */
export function overlayFrame(project, { font = null } = {}) {
  const stated = project?.output?.resolution;
  const size = frameSize(stated);

  if (size === null) {
    const reason = 'a caption is placed against a frame, so the project has to state one, as 720x1280';
    throw new OverlayError(
      stated === undefined
        ? `${PROJECT_FILE}: output.resolution is missing - ${reason}`
        : `${PROJECT_FILE}: output.resolution ${show(stated)} is not WIDTHxHEIGHT - ${reason}`,
    );
  }

  const picture = pictureFrame(size, ratioOf(project?.output?.aspect_ratio));
  const margin = Math.round(picture.width * SAFE_MARGIN);
  const band = captionBand(picture.height, 'bottom');
  const usable = picture.width - margin * 2;
  const measured = font === null ? null : measureAdvance(font);
  const advance = measured === null ? CAPTION_ADVANCE : measured;
  const lineHeight = captionLineHeight({ usable, height: picture.height, advance });

  return {
    width: picture.width,
    height: picture.height,
    aspect_ratio: typeof project?.output?.aspect_ratio === 'string' ? project.output.aspect_ratio : null,
    margin,
    band,
    line_height: lineHeight,
    advance,
    chars_per_line: Math.max(1, Math.floor(usable / (lineHeight * advance))),
    max_lines: Math.max(1, Math.floor((band.bottom - band.top) / lineHeight)),
    measured: measured !== null,
  };
}

/**
 * The theme a project that names none is drawn in: the band this build has always placed captions in,
 * the line height the picture's shape solved for, and no colour, stroke or box of its own.
 *
 * Colour is the one absence worth spelling out. A caption is drawn in the film's text role and then in
 * the constant `src/render.js` keeps, resolved by that one painter for every layer - so a colour stated
 * here would be a second answer to a question the renderer already asks, and a project that wrote no kit
 * would stop rendering as it always has. `stroke.width` and `background.margin` are pixels, and zero is
 * the width a stroke that is not drawn has.
 *
 * `stated` is the fact a report needs: a kit that wrote no `captions` block and one that wrote the same
 * theme by hand place the same caption, and only one of them asked for it.
 */
export function defaultCaptionTheme(frame) {
  return {
    position: 'bottom',
    scale: 1,
    band: { ...frame.band },
    line_height: frame.line_height,
    color: null,
    stroke: { color: null, width: 0 },
    background: { color: null, margin: 0 },
    stated: false,
  };
}

/**
 * The frame a caption is wrapped and placed in: the picture's own numbers, moved by the theme.
 *
 * The two numbers a theme changes are derived from the frame at hand rather than read off the theme.
 * `position` picks a band and `scale` multiplies the line height the shape solved for, so a preview and
 * the delivery it is cut for place the same caption in the same place, proportionally - which is what
 * `src/render.js` already does with a card's rectangle, and what a theme resolved once against one frame
 * could not do.
 *
 * The characters a line holds and the lines a band holds follow from those two, because the type is the
 * budget: a theme that doubles the height of its lines gets half as many of them, which is the whole
 * point of a scale and the reason a caption that fits at one size is reported at another rather than
 * drawn past the edge. A box is the third: the box of a row grows by its margin on every side, so two
 * rows one line height apart overlap by twice it and the row below paints over the descenders of the row
 * above - the rows are spaced by the line height plus twice the margin, and the band holds fewer of them.
 * Everything else is the frame's, untouched - a card is placed in the frame rather than in a band, so the
 * theme belongs to the lines this returns and to nothing else.
 */
function captionFrame(frame, theme) {
  const usable = frame.width - frame.margin * 2;
  const lineHeight = Math.max(1, Math.round(frame.line_height * theme.scale));
  const band = captionBand(frame.height, theme.position);
  const rowHeight = lineHeight + 2 * Math.max(0, theme.background?.margin ?? 0);

  return {
    ...frame,
    band,
    line_height: lineHeight,
    row_height: rowHeight,
    chars_per_line: Math.max(1, Math.floor(usable / (lineHeight * frame.advance))),
    max_lines: Math.max(1, Math.floor((band.bottom - band.top) / rowHeight)),
  };
}

/**
 * The frame a card is wrapped and placed in: the picture's own numbers, with the room the caption leaves.
 *
 * The card keeps the picture's line height rather than the theme's `scale` - a theme is how the words
 * being said are drawn, and the title over them is the film's own - so a kit that shrinks its captions
 * leaves the card the size it was. What the room does decide is how many lines the card may hold: a card
 * that needs more is reported `overlay-overflow` rather than drawn over the caption it shares the scene
 * with, which is the same refusal a caption too long for its band gets.
 */
function cardFrame(frame, position) {
  const band = cardBand(frame.height, position);

  return {
    ...frame,
    band,
    max_lines: Math.max(1, Math.floor((band.bottom - band.top) / frame.line_height)),
  };
}

/**
 * How wide a run of text is, in the columns `chars_per_line` counts: one per narrow glyph, two per glyph
 * of a script that is drawn twice as wide.
 *
 * The budget is `usable / (line_height * advance)`, and the advance is the face's own average over
 * `FONT_SAMPLE` - a lower-case Latin one. A full-width glyph costs about two of those, so counting it as
 * one would put twenty characters on a line with room for ten.
 */
export function overlayTextWidth(text) {
  let width = 0;
  for (const character of String(text ?? '')) width += glyphWidth(character);
  return width;
}

/**
 * One run of characters, split into the pieces a line holds, for a script that puts no space where a
 * line may break.
 *
 * The break is chosen by the columns it costs and then moved back rather than taken: a closer belongs to
 * the character before it and an opener to the one after, so neither is left alone on a line. A budget
 * too small for even one character keeps one - a line that cannot be drawn is the caller's to report,
 * and a piece of nothing would drop the character instead of reporting it.
 */
function breakRun(run, chars_per_line) {
  const characters = [...run];
  const pieces = [];
  let from = 0;

  while (from < characters.length) {
    let kept = 0;
    let width = 0;

    while (from + kept < characters.length) {
      const next = width + glyphWidth(characters[from + kept]);
      if (next > chars_per_line) break;
      width = next;
      kept += 1;
    }

    if (kept === 0) kept = 1;

    // The pair that may not be split: a closer that cannot start the next line, or an opener left at
    // the end of this one. Moved back, never forward - a line that keeps one character too many is a
    // line that is reported, while one that moves forward can never end.
    while (
      kept > 1 &&
      ((from + kept < characters.length && STARTS_A_LINE_BADLY.test(characters[from + kept])) ||
        ENDS_A_LINE_BADLY.test(characters[from + kept - 1]))
    ) {
      kept -= 1;
    }

    pieces.push(characters.slice(from, from + kept).join(''));
    from += kept;
  }

  return pieces;
}

/**
 * Overlay text as the lines it is drawn on: whole words, never a word broken, never a word dropped - and
 * for the scripts that put no space between their words, broken between characters rather than refused.
 *
 * `chars_per_line` is the budget `overlayFrame` reports, in the columns a line holds. A Latin word wider
 * than the budget is left whole on a line of its own rather than split - a split word is not the word
 * the narration says - which is why the caller checks the lines it gets back instead of trusting them to
 * fit. A run of a script in `BREAK_SCRIPTS` has no space to be broken at, so it is broken between its
 * characters; a run of any other script that is wider than a line is still left whole, and reported.
 *
 * Throws `TypeError` for a budget that is not a positive whole number: that is a caller's bug rather
 * than a project's, and a budget of zero would silently produce no text at all.
 */
export function wrapOverlayText(text, chars_per_line) {
  if (!Number.isInteger(chars_per_line) || chars_per_line < 1) {
    throw new TypeError(`chars_per_line ${show(chars_per_line)} is not a positive whole number of characters`);
  }
  if (typeof text !== 'string') return [];

  const lines = [];
  let line = '';

  for (const word of text.split(/\s+/).filter((part) => part !== '')) {
    if (line !== '' && overlayTextWidth(`${line} ${word}`) <= chars_per_line) {
      line = `${line} ${word}`;
      continue;
    }
    if (line !== '') {
      lines.push(line);
      line = '';
    }

    // A run the line cannot hold: broken between its characters when its script allows that, and kept
    // whole - to be reported - when it does not.
    const pieces =
      overlayTextWidth(word) <= chars_per_line || !BREAKS_INSIDE.test(word)
        ? [word]
        : breakRun(word, chars_per_line);

    lines.push(...pieces.slice(0, -1));
    line = pieces[pieces.length - 1];
  }

  if (line !== '') lines.push(line);
  return lines;
}

/** The finding `validateProject` made about one media path, or `null` when it made none. */
function mediaFinding(findings, { file, scene, path }) {
  return (
    findings.find(
      (finding) =>
        (finding.code === 'asset-missing' || finding.code === 'asset-outside-project') &&
        finding.file === file &&
        finding.scene === scene &&
        finding.path === path,
    ) ?? null
  );
}

/** What a borrowed finding says about a file, in the words `OVERLAY_PRESENCE` lists. */
function presenceOf(finding) {
  if (finding === null) return 'present';
  return finding.code === 'asset-outside-project' ? 'outside' : 'missing';
}

/** The narration and the music bed the cut names, with where each file is and how loud it plays. */
function audioLayer(loaded, validateFindings) {
  const audio = { narration: null, music: null };
  const findings = [];

  for (const field of ['narration', 'music']) {
    const reference = loaded.roughCut?.audio?.[field];
    if (typeof reference !== 'string' || reference === '') continue;

    const borrowed = mediaFinding(validateFindings, { file: ROUGH_CUT_FILE, scene: null, path: reference });
    audio[field] = {
      field: `audio.${field}`,
      path: reference,
      presence: presenceOf(borrowed),
      gain_db: field === 'music' ? statedSeconds(loaded.roughCut?.audio?.music_gain_db) : null,
    };
    if (borrowed !== null) findings.push(borrowed);
  }

  return { audio, findings };
}

/** A project-relative path without the trailing slash: what a file under it is joined to. */
const withoutTrailingSlash = (path) => path.replace(/\/+$/, '');

/** A string a file states, trimmed, or `null` when the file states nothing. */
function statedText(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * The brand kit: the directory `style.brand_assets` names, and the files in it.
 *
 * `src/project.js` leaves this directory unresolved on purpose - it collects media files, and this is
 * a directory - so this is the step that resolves it, once, for every caller that draws a logo. A
 * project that names no directory has no kit (`presence` is `null`), and a kit directory that is not
 * there is a project without a logo rather than a fault: `init` writes the directory empty, so the
 * only place a missing one costs is this report, which says `missing` and lists nothing.
 */
function brandLayer(dir, project, findings) {
  const directory = statedText(project?.style?.brand_assets);

  if (directory === null) return { brand: { directory: null, presence: null, assets: [] }, findings };

  const named = withoutTrailingSlash(directory);
  const absolute = resolve(dir, named);
  const back = relativeTo(dir, absolute);

  if (back.startsWith('..') || isAbsolute(back)) {
    findings.push({
      code: 'asset-outside-project',
      file: PROJECT_FILE,
      scene: null,
      path: named,
      message:
        `${PROJECT_FILE}: style.brand_assets ${show(named)} leaves the project - ` +
        'media is named by project-relative path',
    });
    return { brand: { directory: named, presence: 'outside', assets: [] }, findings };
  }

  let entries;
  try {
    entries = readdirSync(absolute, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
      throw new OverlayError(`${PROJECT_FILE}: style.brand_assets ${show(named)}: ${error.message}`, error);
    }
    return { brand: { directory: named, presence: 'missing', assets: [] }, findings };
  }

  const assets = entries
    .filter((entry) => entry.isFile())
    .map((entry) => `${named}/${entry.name}`)
    .sort();

  return { brand: { directory: named, presence: 'present', assets }, findings };
}

/**
 * Whether captions are burnt in, in what language, and against which theme.
 *
 * `enabled` is `true` only when the edit data says so: absence is not a yes, which is the line
 * `docs/formats.md` draws by writing the block out in full in its example. The language the cut names
 * wins over the project's.
 *
 * The theme is the caller's, already resolved to the pixels a renderer draws, or the default this module
 * keeps for a project that names none: what a caption is drawn in is the kit's `captions` block, which
 * `src/brand.js` owns, and `style.caption_theme` is the label `init` writes and `status` reports rather
 * than a style - a string this module cannot draw is not a theme.
 */
function captionsLayer(loaded, theme) {
  const block = loaded.roughCut?.captions;

  return {
    enabled: block?.enabled === true,
    language: statedText(block?.language) ?? statedText(loaded.project?.language),
    theme,
  };
}

/**
 * The rectangle text is drawn in: the margin either side, and lines stacked on the band's bottom.
 *
 * A row is as tall as the frame says its rows are - the type's height, or that plus the room a theme's
 * box needs - so a boxed caption's lines are further apart and the block it fills is taller by the same
 * amount. The bottom of the block stays on the band's bottom either way, which is where a caption is
 * read from.
 */
function rectOf(lineCount, frame) {
  const height = lineCount * (frame.row_height ?? frame.line_height);

  return {
    x: frame.margin,
    y: frame.band.bottom - height,
    width: frame.width - frame.margin * 2,
    height,
  };
}

/**
 * The rectangle a card is drawn in: the margin either side, and its lines centred in the room it has.
 *
 * Centred rather than stacked on the band's bottom, because a card is a statement and a caption is a line
 * of speech: that difference is the whole reason the two have a place each, and a card pinned to the
 * bottom of its room would read as one more line said over the film.
 */
function centredRect(lineCount, frame) {
  const height = lineCount * frame.line_height;
  const room = frame.band.bottom - frame.band.top;

  return {
    x: frame.margin,
    y: frame.band.top + Math.round((room - height) / 2),
    width: frame.width - frame.margin * 2,
    height,
  };
}

/** The finding that says overlay text does not fit, in the words a person can act on. */
function overflowing({ id, field, reason, overlong, lines, frame }) {
  const noun = field === 'on_screen_text' ? 'card' : 'caption';

  return {
    code: 'overlay-overflow',
    file: STORYBOARD_FILE,
    scene: id,
    field,
    reason,
    lines: lines.length,
    message:
      reason === 'word-too-long'
        ? `${STORYBOARD_FILE}: ${id} ${field} holds ${show(overlong)}, which is wider than one ` +
          `${frame.chars_per_line}-character line - a word is not broken, so the ${noun} is reported ` +
          'rather than cropped'
        : `${STORYBOARD_FILE}: ${id} ${field} needs ${lines.length} lines and the safe area holds ` +
          `${frame.max_lines} - the ${noun} is reported rather than cropped`,
  };
}

/**
 * One run of text over one scene: the lines it is drawn on, the rectangle it fills and the time it is
 * up - or, when it does not fit, every word still present, no rectangle, and the finding that says so.
 *
 * `place` is how the lines are put in the room they have: a caption stacks up from the bottom of its band
 * and a card is centred in the room the band leaves, so the two never share a row. Both are handed the
 * frame the caller measured that room with, which is why the card's own `max_lines` is the card's.
 *
 * `placed` is the whole answer for a renderer: a layer it may draw, or one it may only report. Nothing
 * here shortens a string, so a caption a viewer would have seen only half of is a caption the person
 * who wrote it can see in full.
 */
function textLayer({ id, field, text, timing, frame, place = rectOf }) {
  if (typeof text !== 'string' || text.trim() === '') return { layer: null, finding: null };

  const lines = wrapOverlayText(text, frame.chars_per_line);
  const overlong = lines.find((line) => overlayTextWidth(line) > frame.chars_per_line) ?? null;
  const reason = overlong !== null ? 'word-too-long' : lines.length > frame.max_lines ? 'too-many-lines' : null;
  const fits = reason === null;

  return {
    layer: {
      ...timing,
      text,
      lines,
      rect: fits ? place(lines.length, frame) : null,
      placed: fits,
      // What a renderer needs that a rectangle cannot carry: the size the type is drawn at, and the
      // distance between two rows of it - the same number until a box asks for more room than the type
      // does, which is the one thing a caption can need and a card cannot.
      line_height: frame.line_height,
      row_height: frame.row_height ?? frame.line_height,
    },
    finding: fits ? null : overflowing({ id, field, reason, overlong, lines, frame }),
  };
}

/** The scenes of the storyboard by the label the cut refers to them by. */
function scenesById(storyboard) {
  const scenes = new Map();
  const list = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];

  list.forEach((scene, index) => scenes.set(sceneLabel(scene, index), scene));
  return scenes;
}

/** A count a person reads: `1 caption`, `3 captions`. */
const count = (value, word) => `${value} ${value === 1 ? word : `${word}s`}`;

/** What the overlays add up to, in one sentence: the line that closes the report. */
function summarise({ audio, captions, titles, findings }) {
  const named = ['narration', 'music'].filter((field) => audio[field] !== null);
  const parts = [
    captions.enabled ? count(captions.cues.length, 'caption') : 'captions off',
    count(titles.length, 'title card'),
    named.length === 0 ? 'no audio' : named.join(' and '),
  ];

  if (findings.length > 0) parts.push(count(findings.length, 'problem'));
  return parts.join(', ');
}

/**
 * Plan the overlays of the project in `dir`.
 *
 * Returns `{ dir, frame, audio, captions, titles, brand, findings, ok, summary }`: the frame the
 * numbers were computed against, the narration and music rows, the caption block with one cue per
 * scene that says something, one card per scene drawn from its own text, the brand kit, and every
 * fault that keeps a layer from being placed. Nothing is written - the report is what a renderer
 * draws from and what a person reads.
 *
 * `font` is the file the film's type is drawn from, which the caller reads from the kit: a caption is
 * wrapped to the budget that file's metrics allow, and a caller that names none gets the estimate and
 * `frame.measured: false`. A file that is not there is that same absence rather than a finding - the
 * kit's own report already says `asset-missing` about it.
 *
 * `theme` is the caption theme a caller resolved from the kit, which is `src/brand.js`'s reading of a
 * `captions` block: the band a caption sits in, the line height its type is drawn at, and the colour,
 * stroke and box around it. A caller that names none gets `defaultCaptionTheme` - this build's own band
 * and line height with nothing drawn around the words - so a project that wrote no kit plans the film it
 * has always planned.
 *
 * The cut decides which scenes are in the film and where each one starts; the storyboard decides what
 * a scene says and how long it lasts. A cut entry whose scene the storyboard no longer holds, and a
 * scene whose start or length is not a number, contribute nothing: `assemble` owns both facts, and its
 * own report already says why a scene was left out.
 *
 * Findings come in a fixed order, so one change in a project moves one line rather than shuffling the
 * report: the audio the cut names, then the brand kit, then each scene in cut order - its card, then
 * its caption.
 *
 * Throws `OverlayError` for a project with no storyboard, no cut or no frame, `ProjectError` from
 * `readProject` for a directory that is not a project or a file that will not read, and `TypeError`
 * for a dir that is not a path.
 */
export function planOverlays({ dir, font = null, theme = null } = {}) {
  const loaded = readProject(dir);

  if (loaded.storyboard === null) {
    throw new OverlayError(`${STORYBOARD_FILE} is not there - an overlay is placed over scenes; plan first`);
  }

  const scheduled = Array.isArray(loaded.roughCut?.scenes) ? loaded.roughCut.scenes : [];
  if (scheduled.length === 0) {
    throw new OverlayError(`${ROUGH_CUT_FILE} holds no scene - an overlay is placed over a cut; assemble first`);
  }

  const frame = overlayFrame(loaded.project, { font });
  const rate = rateOf(loaded.roughCut?.fps) ?? rateOf(loaded.project?.output?.fps);
  const findings = [];
  const audio = audioLayer(loaded, validateProject(loaded));
  findings.push(...audio.findings);

  const brand = brandLayer(loaded.dir, loaded.project, findings);
  // The theme is resolved before a cue is wrapped, because the lines a caption is drawn on are the
  // theme's: a scale is a size the wrapping follows rather than a size painted over words placed at
  // another one.
  const resolved = theme ?? defaultCaptionTheme(frame);
  const captions = captionsLayer(loaded, resolved);
  const captionPlacement = captionFrame(frame, resolved);
  // A card is placed in the room the caption's band leaves, and in the whole safe area when the film
  // draws no caption at all. The room is the film's rather than the scene's, so a card does not hop down
  // the picture because the scene beside this one happens to say nothing.
  const cardPlacement = cardFrame(frame, captions.enabled ? resolved.position : null);
  const scenes = scenesById(loaded.storyboard);
  const titles = [];
  const cues = [];

  for (const entry of scheduled) {
    const id = statedText(entry?.id);
    const scene = id === null ? undefined : scenes.get(id);
    const start = startFrames(entry?.start_frame);
    const frames = sceneFrames(entry?.frames) ?? framesOf(durationOf(scene), rate);

    if (scene === undefined || start === null || frames === null) continue;

    // The frame grid read back, rather than a millisecond rounded off it: a caption is up for exactly
    // the frames its scene is, so the cue the picture draws and the cue the sidecar states are the same
    // two numbers - which is what stops the words arriving a frame early on one scene and late on the next.
    const timing = {
      scene: id,
      start_seconds: secondsOf(start, rate),
      end_seconds: secondsOf(start + frames, rate),
    };

    if (DRAWN_TYPES.includes(scene?.visual?.type)) {
      const card = textLayer({
        id,
        field: 'on_screen_text',
        text: scene?.on_screen_text,
        timing,
        frame: cardPlacement,
        place: centredRect,
      });
      if (card.layer !== null) titles.push(card.layer);
      if (card.finding !== null) findings.push(card.finding);
    }

    if (captions.enabled) {
      const cue = textLayer({ id, field: 'narration', text: scene?.narration, timing, frame: captionPlacement });
      if (cue.layer !== null) cues.push(cue.layer);
      if (cue.finding !== null) findings.push(cue.finding);
    }
  }

  const report = {
    frame,
    audio: audio.audio,
    captions: { ...captions, cues },
    titles,
    brand: brand.brand,
    findings,
  };

  return { dir: loaded.dir, ...report, ok: findings.length === 0, summary: summarise(report) };
}

