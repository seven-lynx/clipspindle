// The brand kit: the colours, the logo, the fonts, the end card and the caption theme a project draws
// in - named once, as a file, and applied by name wherever it is drawn.
//
// Six decisions hold the module together, and each is one a person would otherwise have to remember:
//
//   a kit is a file         `brands/<name>.yaml` holds the colours, the logo and font paths and the
//                           end card's words. Media is named by project-relative path and never
//                           copied into a structured file, so a kit travels with the project and a
//                           moved project still points at its own logo. `brands/` is created by this
//                           step, the way `exports/` is created by the step that writes into it.
//   a name, not a setting   applying a kit is `applyBrand({ dir, name })`, so one name draws one
//                           brand at every frame. An export format that carried its own copy of the
//                           colours would be a second opinion about one brand, and after one edit the
//                           two would disagree.
//   closed lists            `COLOR_ROLES` is what a kit may tint, `CAPTION_RANGES` what a theme's
//                           numbers may be and `DEFAULT_KIT` is the name a caller who names none
//                           gets. A role outside the list, a place no caption sits in and a number
//                           outside its range are reported rather than stored: a renderer draws
//                           what it knows, and a typo kept as a swatch would be a colour nobody
//                           ever sees.
//   the words are borrowed  a logo or a font that is not on disk is `asset-missing`, one that leaves
//                           the project is `asset-outside-project`, a card length that is not
//                           seconds is `duration-invalid` and a card too long is `overlay-overflow` -
//                           each with the sentence `src/project.js` or `src/overlays.js` already
//                           prints, so two reports never describe one file two ways. The reading is
//                           this module's, because `validateProject` reads the storyboard and the cut
//                           and a kit is neither.
//   reported, not cropped   an end card whose words do not fit the safe area comes back with every
//                           word it needs and no rectangle to draw in. A truncated card is a lie
//                           about what the video says, and a clipped one is the same lie drawn.
//   absence is a fact       a kit that names no accent has no accent, not a default one, and a kit
//                           that names no end card has none. Nothing is filled in with a value the
//                           file did not state, for the reason `src/status.js` reports an unset
//                           setting as unset.
//
// A card is drawn in the whole frame and a caption in the band, which is why the rectangle below is
// this module's own rather than the one `src/overlays.js` places captions in: the same lines,
// measured against a different area.
//
// The kit's shape is stated in `docs/formats.md` under "Brands": the file `brands/<name>.yaml`, the
// blocks `KIT_FIELDS` orders, the roles `COLOR_ROLES` closes, and one worked example a person copies.
// What this header states is why each of them is the way it is, so the doc and the module answer to
// each other rather than to two memories of one decision.
//
// This module reads no flag and no `process.argv`. The caller names the project directory; the CLI is

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative as relativeTo, resolve } from 'node:path';

import {
  CAPTION_POSITIONS,
  OVERLAY_PRESENCE,
  captionBand,
  defaultCaptionTheme,
  fontFile,
  overlayFrame,
  overlayTextWidth,
  wrapOverlayText,
} from './overlays.js';
import { readProject } from './project.js';
import { YamlError, parse, stringify, toValue } from './yaml.js';

/** Where a project's kits live: one `<name>.yaml` per kit, beside the files the project states. */
export const BRAND_DIRECTORY = 'brands';

/** The form a kit is written as. */
export const KIT_EXTENSION = '.yaml';

/** The kit a caller who names none draws in. */
export const DEFAULT_KIT = 'default';

/**
 * What a kit may tint, in the order the file prints it.
 *
 * Closed for the reason `VISUAL_TYPES` is: a renderer draws the roles it knows, so a role this list
 * does not hold is a value no frame would ever show.
 */
export const COLOR_ROLES = Object.freeze(['background', 'text', 'accent']);

/**
 * A colour a kit states, as the one form a renderer can draw without a lookup.
 *
 * Six hex digits rather than a name, because a name is a table somebody has to keep: `#0b1f3a` means
 * one thing everywhere, while `navy` means whatever a palette says it means today.
 */
export const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** The blocks a kit is written in, in the order the file prints them. */
const KIT_FIELDS = Object.freeze(['colors', 'logo', 'fonts', 'end_card', 'captions']);

/** The keys a `captions` block states, in the order `docs/formats.md` prints them. */
const CAPTION_KEYS = Object.freeze(['position', 'scale', 'color', 'stroke', 'background']);

/** The keys of the two blocks inside `captions`: what is drawn over the type, and what is behind it. */
const STROKE_KEYS = Object.freeze(['color', 'width']);
const BACKGROUND_KEYS = Object.freeze(['color', 'margin']);

/** The two blocks inside `captions`, what each states, and the order the file prints them. */
const THEME_BLOCKS = Object.freeze({ stroke: STROKE_KEYS, background: BACKGROUND_KEYS });

/**
 * The range each number of a caption theme is held to, by the field a report names it by.
 *
 * A theme is a proportion of the picture rather than a number of pixels: `scale` multiplies the line
 * height `src/overlays.js` solved for the shape, and the stroke width and the box's margin are fractions
 * of that height. So the same theme is as thick on a `16:9` film as on a `9:16` one, and a kit drawn at a
 * preview's size keeps the theme it wrote - which is what a number of pixels could not do.
 *
 * The ranges are the ones a caption stays readable inside: a scale under a half is type nobody can read
 * and one over two is a line the safe area cannot hold, a stroke wider than a quarter of the line eats
 * the letters it is drawn around, and a box margin over one line height turns a caption into a block.
 * Zero is a stated value for both - a stroke that is not drawn is a choice, not an absence.
 */
export const CAPTION_RANGES = Object.freeze({
  scale: Object.freeze({ min: 0.5, max: 2 }),
  'stroke.width': Object.freeze({ min: 0, max: 0.25 }),
  'background.margin': Object.freeze({ min: 0, max: 1 }),
});

/** A kit name is a word: a file name under `brands/`, and a key a caller can type. */
const WORD = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/**
 * The three words a report says about a file, taken from `src/overlays.js` rather than spelled again:
 * narration, music, a logo and a font are the same three answers, and a second vocabulary would let
 * two reports disagree about one file.
 */
const [PRESENT, MISSING, OUTSIDE] = OVERLAY_PRESENCE;

/**
 * A kit the project cannot hand back, and why.
 *
 * A refusal rather than a `TypeError`, for the split `src/backends/index.js` draws: a name no kit
 * carries, and a kit whose blocks are not blocks, are things the person who owns the project can see
 * and fix, while a directory that is not a path is a caller's bug and stays a `TypeError`.
 */
export class BrandError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'BrandError';
  }
}

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** A count a person reads: `1 colour`, `3 colours`. */
const plural = (value, word) => `${value} ${value === 1 ? word : `${word}s`}`;

/** A string a file states, trimmed, or `null` when what it states is nothing at all. */
function statedText(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Whether a value is a block of named fields, which is what every block of a kit has to be. */
function isBlock(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The name a caller asked for, or the refusal that says what a name may be. */
function kitName(name) {
  if (typeof name !== 'string' || !WORD.test(name)) {
    throw new BrandError(
      `${show(name)} is not a kit name - a kit is one word under ${BRAND_DIRECTORY}/, as ${DEFAULT_KIT}`,
    );
  }
  return name;
}

/** A kit's file, project-relative: what a report names and what a person opens. */
const kitFile = (name) => `${BRAND_DIRECTORY}/${name}${KIT_EXTENSION}`;

/** Whether a resolved path is a file that is really there. */
function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * What a report says about a file a kit names, in the three words `OVERLAY_PRESENCE` lists.
 *
 * A path that climbs out with `..` is `outside` rather than resolved and trusted, the ruling
 * `src/project.js` applies to every other media reference.
 */
function presenceOf(dir, path) {
  const absolute = resolve(dir, path);
  const back = relativeTo(dir, absolute);

  if (back.startsWith('..') || isAbsolute(back)) return OUTSIDE;
  return isFile(absolute) ? PRESENT : MISSING;
}

/**
 * A kit as data, or the refusal that says which block is not one.
 *
 * The shape is checked before anything is drawn from it, for the reason `readProject` refuses a file
 * the YAML subset will not read: a kit whose `colors` is one value is not a kit with one colour, and
 * a caller that read on would report a missing colour nobody asked for.
 */
function checked(relative, kit) {
  if (!isBlock(kit)) {
    throw new BrandError(
      `${relative} is not a kit - a kit names colors, a logo, fonts, an end card and a caption theme`,
    );
  }

  for (const block of ['colors', 'end_card', 'captions']) {
    if (kit[block] !== undefined && !isBlock(kit[block])) {
      throw new BrandError(`${relative}: ${block} is not a block - ${block} names fields, not one value`);
    }
  }

  for (const block of Object.keys(THEME_BLOCKS)) {
    if (kit.captions?.[block] !== undefined && !isBlock(kit.captions[block])) {
      throw new BrandError(
        `${relative}: captions.${block} is not a block - ${block} names fields, not one value`,
      );
    }
  }

  if (kit.logo !== undefined && typeof kit.logo !== 'string') {
    throw new BrandError(`${relative}: logo is not a path`);
  }

  if (kit.fonts !== undefined && (!Array.isArray(kit.fonts) || kit.fonts.some((font) => !isBlock(font)))) {
    throw new BrandError(`${relative}: fonts is not a list of fonts - each font names a family and a path`);
  }

  return kit;
}

/** Every kit the project holds, by name, in the order a listing gives them. */
export function listBrandKits({ dir } = {}) {
  const loaded = readProject(dir);

  let entries;
  try {
    entries = readdirSync(join(loaded.dir, BRAND_DIRECTORY), { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [];
    throw new BrandError(`${BRAND_DIRECTORY}: ${error.message}`, error);
  }

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(KIT_EXTENSION))
    .map((entry) => entry.name.slice(0, -KIT_EXTENSION.length))
    .filter((name) => name !== '')
    .sort();
}

/** The kit a name is, as it was written, or the `BrandError` that says which kits there are. */
function openKit(loaded, name) {
  const relative = kitFile(kitName(name));
  const path = join(loaded.dir, relative);

  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw new BrandError(`${relative}: ${error.message}`, error);

    const held = listBrandKits({ dir: loaded.dir });
    throw new BrandError(
      held.length === 0
        ? `no brand kit ${show(name)} - ${BRAND_DIRECTORY}/ holds no kit yet`
        : `no brand kit ${show(name)} - ${BRAND_DIRECTORY}/ holds ${held.join(', ')}`,
    );
  }

  try {
    return { name, path, relative, kit: toValue(parse(text)) };
  } catch (error) {
    if (error instanceof YamlError) throw new BrandError(`${relative}: ${error.message}`, error);
    throw error;
  }
}

/**
 * The kit the project holds under `name`, as the data it was written from.
 *
 * Returns `{ dir, name, path, relative, kit }`, where `relative` is what a report names. Throws
 * `BrandError` for a name no kit carries and for a kit whose blocks are not blocks, `ProjectError`
 * from `readProject` for a directory that is not a project, and `TypeError` for a dir that is not a
 * path.
 */
export function readBrandKit({ dir, name = DEFAULT_KIT } = {}) {
  const loaded = readProject(dir);
  const opened = openKit(loaded, name);
  return { dir: loaded.dir, ...opened, kit: checked(opened.relative, opened.kit) };
}

/**
 * Write a kit as text, creating `brands/` when this is the project's first.
 *
 * The blocks are written in the order `KIT_FIELDS` lists them and a field this build does not know
 * yet follows, so adding a block to a kit is never a silent drop - the same ruling `src/init.js`
 * makes for a setting a template names.
 *
 * Returns `{ dir, name, path, relative }`. Throws what `readBrandKit` throws, and `BrandError` for a
 * kit that is not a block of named blocks.
 */
export function writeBrandKit({ dir, name = DEFAULT_KIT, kit } = {}) {
  const loaded = readProject(dir);
  const relative = kitFile(kitName(name));
  const data = checked(relative, kit);

  const known = KIT_FIELDS.filter((field) => field in data);
  const added = Object.keys(data).filter((field) => !KIT_FIELDS.includes(field));
  const ordered = Object.fromEntries([...known, ...added].map((field) => [field, data[field]]));

  const path = join(loaded.dir, relative);
  mkdirSync(join(loaded.dir, BRAND_DIRECTORY), { recursive: true });
  writeFileSync(path, stringify(ordered));

  return { dir: loaded.dir, name, path, relative };
}

/**
 * A colour finding: a value that is not a colour, or a role no frame draws.
 *
 * One code for both, because the repair is the same - write a `#rrggbb` colour under a role a kit may
 * tint - and the message says which of the two went wrong.
 */
function colorFinding({ relative, field, role, value, reason }) {
  return {
    code: 'brand-color-invalid',
    file: relative,
    scene: null,
    field,
    role,
    value: value ?? null,
    message:
      reason === 'unknown-role'
        ? `${relative}: ${field} is not a colour a kit may name - a kit tints ${COLOR_ROLES.join(', ')}`
        : `${relative}: ${field} ${show(value)} is not a #rrggbb colour`,
  };
}

/** The colours a kit states, in role order, with every one that is not a colour reported. */
function colorLayer(kit, relative, findings) {
  const stated = kit.colors ?? {};
  const colors = {};

  for (const role of COLOR_ROLES) {
    if (!(role in stated)) continue;
    const value = stated[role];

    if (typeof value === 'string' && COLOR_PATTERN.test(value)) colors[role] = value;
    else findings.push(colorFinding({ relative, field: `colors.${role}`, role, value, reason: 'not-a-colour' }));
  }

  for (const role of Object.keys(stated)) {
    if (COLOR_ROLES.includes(role)) continue;
    const field = `colors.${role}`;
    findings.push(colorFinding({ relative, field, role, value: stated[role], reason: 'unknown-role' }));
  }

  return colors;
}

/** One colour a block states, or `null` when it states none - reported when it is not a colour. */
function statedColor(value, { relative, field, findings }) {
  if (value === undefined) return null;
  if (typeof value === 'string' && COLOR_PATTERN.test(value)) return value;

  findings.push(colorFinding({ relative, field, role: null, value, reason: 'not-a-colour' }));
  return null;
}

/** The finding a kit's file reference makes, in the words `src/project.js` prints for the same fault. */
function mediaFinding({ relative, field, path, presence }) {
  return {
    code: presence === OUTSIDE ? 'asset-outside-project' : 'asset-missing',
    file: relative,
    scene: null,
    field,
    path,
    message:
      presence === OUTSIDE
        ? `${relative}: ${field} ${show(path)} leaves the project - media is named by ` +
          'project-relative path'
        : `${relative}: ${field} ${show(path)} is not a file`,
  };
}

/** One file a kit names, as a report says it: the path as written, and whether the file is there. */
function referenced(dir, relative, field, path, findings) {
  const presence = presenceOf(dir, path);
  if (presence !== PRESENT) findings.push(mediaFinding({ relative, field, path, presence }));

  return { path, presence };
}

/** The logo a kit names, or `null` when it names none. */
function logoLayer(dir, kit, relative, findings) {
  const path = statedText(kit.logo);
  return path === null ? null : referenced(dir, relative, 'logo', path, findings);
}

/**
 * The fonts a kit names, each with the family it is drawn in and where its file is.
 *
 * A font that names a family and no path is a family a renderer may already have - `presence` is
 * `null`, which is not a fault, the way a project that names no brand directory has no kit.
 */
function fontLayer(dir, kit, relative, findings) {
  return (kit.fonts ?? []).map((font, index) => {
    const family = statedText(font.family);
    const path = statedText(font.path);

    if (path === null) return { family, path: null, presence: null };
    return { family, ...referenced(dir, relative, `fonts[${index}].path`, path, findings) };
  });
}

/** A card's length: a positive number of seconds, or `null` with the finding that says why not. */
function cardSeconds(value, relative, findings) {
  if (value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;

  findings.push({
    code: 'duration-invalid',
    file: relative,
    scene: null,
    field: 'end_card.held_seconds',
    duration: value ?? null,
    message: `${relative}: end_card held_seconds ${show(value)} is not a positive number of seconds`,
  });
  return null;
}

/** The rectangle a card's lines are drawn in: the safe width, centred in the frame. */
function cardRect(lineCount, frame) {
  const height = lineCount * frame.line_height;

  return {
    x: frame.margin,
    y: Math.round((frame.height - height) / 2),
    width: frame.width - frame.margin * 2,
    height,
  };
}

/** The finding that says a card's words do not fit, in the words `src/overlays.js` uses for a card. */
function cardOverflow({ relative, reason, overlong, lines, frame }) {
  return {
    code: 'overlay-overflow',
    file: relative,
    scene: null,
    field: 'end_card.text',
    reason,
    lines: lines.length,
    message:
      reason === 'word-too-long'
        ? `${relative}: end_card.text holds ${show(overlong)}, which is wider than one ` +
          `${frame.chars_per_line}-character line - a word is not broken, so the card is reported ` +
          'rather than cropped'
        : `${relative}: end_card.text needs ${lines.length} lines and the safe area holds ` +
          `${frame.max_lines} - the card is reported rather than cropped`,
  };
}

/**
 * The end card a kit names: its words, the lines they are drawn on, the rectangle they fill, how long
 * it is up, and the two colours it is drawn in - or, when the words do not fit, every word still
 * present, no rectangle, and the finding that says so.
 *
 * `null` when the kit names no card. A card that states no words is a card with no text rather than a
 * fault - absence is a fact - and the report says `placed` is false so nothing draws an empty card.
 */
function endCardLayer(kit, relative, frame, findings) {
  const block = kit.end_card;
  if (block === undefined) return null;

  const text = statedText(block.text);
  const background = statedColor(block.background, { relative, field: 'end_card.background', findings });
  const text_color = statedColor(block.text_color, { relative, field: 'end_card.text_color', findings });
  const held_seconds = cardSeconds(block.held_seconds, relative, findings);

  if (text === null) {
    return { text: null, lines: [], rect: null, placed: false, held_seconds, background, text_color };
  }

  const lines = wrapOverlayText(text, frame.chars_per_line);
  const overlong = lines.find((line) => overlayTextWidth(line) > frame.chars_per_line) ?? null;
  const reason = overlong !== null ? 'word-too-long' : lines.length > frame.max_lines ? 'too-many-lines' : null;
  const fits = reason === null;

  if (!fits) findings.push(cardOverflow({ relative, reason, overlong, lines, frame }));

  return {
    text,
    lines,
    rect: fits ? cardRect(lines.length, frame) : null,
    placed: fits,
    held_seconds,
    background,
    text_color,
  };
}

/**
 * The finding a caption theme makes: a key, a place, a colour or a number a kit cannot state.
 *
 * One code for the four, because the repair is one - write a key the theme holds, a place a caption
 * sits in, a role the kit's own `colors` block states, or a number inside the range `CAPTION_RANGES`
 * gives that field - and the message says which of them went wrong. The field is the path a person
 * edits, `captions.stroke.width` rather than `width`, because a theme names a colour in three places.
 */
function captionFinding({ relative, field, value, message }) {
  return {
    code: 'brand-caption-invalid',
    file: relative,
    scene: null,
    field,
    value: value ?? null,
    message,
  };
}

/** A number a theme states, held to the range its field is given - `fallback` when it states none. */
function themeNumber(value, { relative, field, fallback, findings }) {
  if (value === undefined) return fallback;

  const range = CAPTION_RANGES[field];
  if (typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max) {
    return value;
  }

  findings.push(
    captionFinding({
      relative,
      field: `captions.${field}`,
      value,
      message: `${relative}: captions.${field} ${show(value)} is outside the range ${range.min} to ${range.max}`,
    }),
  );
  return fallback;
}

/**
 * The role a theme draws part of a caption in - or `null` when it names none, or one this kit cannot.
 *
 * A role rather than a colour, so a theme cannot hold a second copy of a palette: `accent` is the accent
 * the kit states, and a kit that states no accent has none to name, which is the absence `colorLayer`
 * already reports. The message lists the roles the kit does state, because those are the words that
 * repair it.
 */
function themeRole(value, { relative, field, roles, findings }) {
  if (value === undefined) return null;

  const role = statedText(value);
  if (role !== null && roles.includes(role)) return role;

  findings.push(
    captionFinding({
      relative,
      field: `captions.${field}`,
      value,
      message:
        `${relative}: captions.${field} ${show(value)} is not a colour this kit states - ` +
        (roles.length === 0
          ? 'the colors block states none, so a theme can name none'
          : `a theme names a role the colors block states: ${roles.join(', ')}`),
    }),
  );
  return null;
}

/**
 * The caption theme a kit states: where a caption sits, the size its type is drawn at, and the colour,
 * stroke and box drawn with it.
 *
 * A kit that states no block is the theme this build draws without one - `defaultCaptionTheme`, the
 * lower third and the line height the shape solved for, with nothing drawn around the words - and
 * `stated` says which of the two a caller holds, so nothing has to tell "no theme" from "the theme that
 * happens to be the default" by comparing numbers.
 *
 * Every value is resolved against the frame the film is drawn in rather than kept as a fraction: the
 * band in the pixels of that picture, the line height the shape solved for multiplied by `scale`, and
 * the stroke and box margin as fractions of that height. That is what lets `docs/formats.md` state a
 * theme as a proportion of its type, and what makes the same theme as thick on a preview as on a
 * delivery.
 *
 * A fault is reported and the value it names is dropped, for the reason `colorLayer` drops a role it
 * cannot draw: the rest of the theme still places a caption, and a caption drawn in half a theme is
 * better than a film that will not render.
 */
function captionsLayer(kit, relative, colors, frame, findings) {
  const block = kit.captions;
  // A kit with no block is the theme this build draws without one, coloured by its own text role: the
  // one thing a theme borrows rather than states, because a caption with no colour of its own is drawn
  // in the film's words' colour.
  if (block === undefined) return { ...defaultCaptionTheme(frame), color: colors.text ?? null };

  const roles = Object.keys(colors);

  for (const key of Object.keys(block)) {
    if (CAPTION_KEYS.includes(key)) continue;
    findings.push(
      captionFinding({
        relative,
        field: `captions.${key}`,
        value: block[key],
        message:
          `${relative}: captions.${key} is not a field a caption theme states - ` +
          `a theme states ${CAPTION_KEYS.join(', ')}`,
      }),
    );
  }

  for (const [name, keys] of Object.entries(THEME_BLOCKS)) {
    for (const key of Object.keys(block[name] ?? {})) {
      if (keys.includes(key)) continue;
      findings.push(
        captionFinding({
          relative,
          field: `captions.${name}.${key}`,
          value: block[name][key],
          message:
            `${relative}: captions.${name}.${key} is not a field a caption theme states - ` +
            `${name} states ${keys.join(', ')}`,
        }),
      );
    }
  }

  const named = statedText(block.position);
  if (named !== null && !CAPTION_POSITIONS.includes(named)) {
    findings.push(
      captionFinding({
        relative,
        field: 'captions.position',
        value: named,
        message:
          `${relative}: captions.position ${show(named)} is not a place a caption sits - ` +
          `a caption sits at ${CAPTION_POSITIONS.join(', ')}`,
      }),
    );
  }

  const position = named !== null && CAPTION_POSITIONS.includes(named) ? named : 'bottom';
  const scale = themeNumber(block.scale, { relative, field: 'scale', fallback: 1, findings });
  const line_height = Math.max(1, Math.round(frame.line_height * scale));
  const color = themeRole(block.color, { relative, field: 'color', roles, findings });
  const stroke = {
    color: themeRole(block.stroke?.color, { relative, field: 'stroke.color', roles, findings }),
    width: themeNumber(block.stroke?.width, { relative, field: 'stroke.width', fallback: 0, findings }),
  };
  const background = {
    color: themeRole(block.background?.color, { relative, field: 'background.color', roles, findings }),
    margin: themeNumber(block.background?.margin, {
      relative,
      field: 'background.margin',
      fallback: 0,
      findings,
    }),
  };

  // A role the kit states, as the colour it states it in. Where the theme names no colour of its own the
  // film's text role answers, which is the one substitution a theme makes rather than a default it keeps.
  const drawn = (role, fallback) => (role === null ? fallback : colors[role]);

  return {
    position,
    scale,
    band: captionBand(frame.height, position),
    line_height,
    color: drawn(color, colors.text ?? null),
    stroke: { color: drawn(stroke.color, null), width: Math.round(line_height * stroke.width) },
    background: {
      color: drawn(background.color, null),
      margin: Math.round(line_height * background.margin),
    },
    stated: true,
  };
}

/** What the kit adds up to, in one sentence: the line that closes the report. */
function summarise({ name, colors, logo, fonts, end_card, findings }) {
  const parts = [
    plural(Object.keys(colors).length, 'colour'),
    logo === null ? 'no logo' : 'a logo',
    plural(fonts.length, 'font'),
    end_card === null ? 'no end card' : end_card.placed ? 'end card placed' : 'end card reported',
  ];

  if (findings.length > 0) parts.push(plural(findings.length, 'problem'));
  return `${name}: ${parts.join(', ')}`;
}

/**
 * Apply the kit the project holds under `name` to a frame.
 *
 * Returns `{ dir, name, relative, colors, logo, fonts, end_card, captions, findings, ok, summary }`:
 * the colours the kit states by role, the logo and the fonts with where each file is, the end card
 * placed in the frame, the caption theme resolved against that same frame, and every fault that keeps
 * one of them from being drawn. Nothing is written and nothing is copied - one kit, applied at whichever
 * frame a caller is drawing, which is what "by name across exports" buys: a second format asks again
 * rather than making a second kit.
 *
 * The frame is the project's own `output.resolution` unless a caller passes one, so an export that
 * renders a different size draws the same kit rather than a kit of its own.
 *
 * Findings come in a fixed order, so one change in a kit moves one line rather than shuffling the
 * report: the colours, then the logo, then each font, then the end card, then the caption theme.
 *
 * Throws `BrandError` for a name no kit carries and a kit whose blocks are not blocks, `OverlayError`
 * from `overlayFrame` for a project that states no usable resolution, `ProjectError` from
 * `readProject` for a directory that is not a project or a file that will not read, and `TypeError`
 * for a dir that is not a path.
 */
export function applyBrand({ dir, name = DEFAULT_KIT, frame = null } = {}) {
  const loaded = readProject(dir);
  const opened = openKit(loaded, name);
  const kit = checked(opened.relative, opened.kit);
  const findings = [];

  const colors = colorLayer(kit, opened.relative, findings);
  const logo = logoLayer(loaded.dir, kit, opened.relative, findings);
  const fonts = fontLayer(loaded.dir, kit, opened.relative, findings);
  // The card is placed in the frame the caller names, and in the project's own when it names none -
  // measured in the face the kit draws it in, so a card and the caption beside it are budgeted by the
  // same metrics rather than one by a measurement and the other by an estimate.
  const placed = frame ?? overlayFrame(loaded.project, { font: fontFile(fonts, loaded.dir) });
  const end_card = endCardLayer(kit, opened.relative, placed, findings);
  // The theme is resolved against the same frame the card is placed in, so a caption and the card that
  // closes the film are measured by one picture rather than two - and both by the face the kit names.
  const captions = captionsLayer(kit, opened.relative, colors, placed, findings);

  return {
    dir: loaded.dir,
    name,
    relative: opened.relative,
    colors,
    logo,
    fonts,
    end_card,
    captions,
    findings,
    ok: findings.length === 0,
    summary: summarise({ name, colors, logo, fonts, end_card, findings }),
  };
}
