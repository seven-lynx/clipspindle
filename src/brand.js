// The brand kit: the colours, the logo, the fonts and the end card a project draws in - named once, as
// a file, and applied by name wherever it is drawn.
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
//   closed lists            `COLOR_ROLES` is what a kit may tint and `DEFAULT_KIT` is the name a
//                           caller who names none gets. A role outside the list is reported rather
//                           than stored: a renderer draws the roles it knows, and a typo kept as a
//                           swatch would be a colour nobody ever sees.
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

import { OVERLAY_PRESENCE, fontFile, overlayFrame, wrapOverlayText } from './overlays.js';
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
const KIT_FIELDS = Object.freeze(['colors', 'logo', 'fonts', 'end_card']);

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
      `${relative} is not a kit - a kit names colors, a logo, fonts and an end card`,
    );
  }

  for (const block of ['colors', 'end_card']) {
    if (kit[block] !== undefined && !isBlock(kit[block])) {
      throw new BrandError(`${relative}: ${block} is not a block - ${block} names fields, not one value`);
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
  const overlong = lines.find((line) => line.length > frame.chars_per_line) ?? null;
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
 * Returns `{ dir, name, relative, colors, logo, fonts, end_card, findings, ok, summary }`: the
 * colours the kit states by role, the logo and the fonts with where each file is, the end card
 * placed in the frame, and every fault that keeps one of them from being drawn. Nothing is written
 * and nothing is copied - one kit, applied at whichever frame a caller is drawing, which is what
 * "by name across exports" buys: a second format asks again rather than making a second kit.
 *
 * The frame is the project's own `output.resolution` unless a caller passes one, so an export that
 * renders a different size draws the same kit rather than a kit of its own.
 *
 * Findings come in a fixed order, so one change in a kit moves one line rather than shuffling the
 * report: the colours, then the logo, then each font, then the end card.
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

  return {
    dir: loaded.dir,
    name,
    relative: opened.relative,
    colors,
    logo,
    fonts,
    end_card,
    findings,
    ok: findings.length === 0,
    summary: summarise({ name, colors, logo, fonts, end_card, findings }),
  };
}
