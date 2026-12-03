// The storyboard is the document a person edits: the scenes in the order they play, each one a unit
// of work on its own.
//
// Three decisions hold the module together, and each is a reason this is not part of
// `src/project.js`:
//
//   the data and the tree   `readProject` hands back plain data, which is how the rest of the
//                           engine reads a project. An edit needs the tree underneath, because the
//                           promise `docs/formats.md` makes - revising one scene leaves the lines
//                           around it where the author put them - is kept by changing one scalar and
//                           printing the file back from the tree it was read as.
//   a closed field list     `EDITABLE_SCENE_FIELDS` is what an edit may name. `id` is not on it: a
//                           scene's id is what a rough cut, a job and a log line refer to, so
//                           renaming it here would break references this module cannot see.
//   absence is a fact       a scene that names no media has no `visual.source` line, and a project
//                           with no title writes no `title`. Nothing is filled in with a default,
//                           for the reason `src/status.js` reports an unset setting as unset.
//
// This module reads no flag and no working directory of its own. The caller names the project
// directory; `src/planner.js` writes the first storyboard, and a later step flips one scene's state
// through the same edit the CLI makes.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { SCHEMA_VERSION } from './formats.js';
import { STORYBOARD_FILE } from './project.js';
import { YamlError, fromValue, parse, stringify } from './yaml.js';

/** The scene fields an edit may name, dotted where the file nests them. `id` is deliberately out. */
export const EDITABLE_SCENE_FIELDS = Object.freeze([
  'duration_seconds',
  'purpose',
  'narration',
  'on_screen_text',
  'visual.type',
  'visual.prompt',
  'visual.source',
  'visual.status',
]);

/** The columns a scene is numbered to: `scene-01`, and `scene-100` when a brief outgrows it. */
const ID_DIGITS = 2;

/** A key the YAML subset writes without quotes, which is the only shape this module creates. */
const WORD = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/**
 * A storyboard that cannot be read, or an edit it will not make.
 *
 * A refusal rather than a `TypeError`, for the split `src/backends/index.js` draws: the scene id in
 * an edit is a word a person typed, while a field outside `EDITABLE_SCENE_FIELDS` is a caller that
 * asked for something the format has no room for.
 */
export class StoryboardError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'StoryboardError';
  }
}

/**
 * The id of the scene at `index`, counting from zero.
 *
 * `scene-01` rather than a number, because a number moves when a scene is reordered and an id does
 * not - and because a bare word is a file name, a job key and a log line without quoting.
 */
export function sceneId(index) {
  if (!Number.isInteger(index) || index < 0) {
    throw new TypeError(`sceneId needs a position from zero, not ${String(index)}`);
  }
  return `scene-${String(index + 1).padStart(ID_DIGITS, '0')}`;
}

/**
 * A storyboard's data, with the fields in the order `docs/formats.md` prints them.
 *
 * `title` is written only when a caller has one: a storyboard for a project that names no title is
 * a storyboard without a `title` line, not one carrying a name nobody chose.
 */
export function draftStoryboard({ title = null, scenes } = {}) {
  if (!Array.isArray(scenes) || scenes.length === 0) {
    throw new TypeError('a storyboard needs at least one scene - the format has no empty form');
  }
  return { schema_version: SCHEMA_VERSION, ...(title === null ? {} : { title }), scenes };
}

/** Write a storyboard as data, at the path and in the layout `docs/formats.md` demonstrates. */
export function writeStoryboard(dir, data) {
  const root = resolve(dir);
  const path = join(root, STORYBOARD_FILE);
  writeFileSync(path, stringify(data));
  return { dir: root, path, relative: STORYBOARD_FILE };
}

/**
 * Read the storyboard's tree - the nodes, not the plain data - or `null` when there is no file.
 *
 * Absent is a caller's decision, the same way it is in `src/project.js`: a project halfway through
 * planning has no storyboard yet, and an edit on one is a refusal that says so rather than a crash.
 */
export function readStoryboardTree(dir) {
  const root = resolve(dir);
  const path = join(root, STORYBOARD_FILE);

  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new StoryboardError(`${STORYBOARD_FILE}: ${error.message}`, error);
  }

  try {
    return { dir: root, path, tree: parse(text) };
  } catch (error) {
    if (error instanceof YamlError) throw new StoryboardError(`${STORYBOARD_FILE}: ${error.message}`, error);
    throw error;
  }
}

/** The scene mappings in file order, each one a scene. */
function sceneMaps(tree) {
  const body = tree?.body;
  if (body === null || body?.kind !== 'map') return [];

  const entry = body.entries.find((candidate) => candidate.key.value === 'scenes');
  if (entry === undefined || entry.value.kind !== 'seq') return [];

  return entry.value.items.filter((item) => item.value.kind === 'map').map((item) => item.value);
}

/** The id a scene mapping carries, or `null` when it names none. */
function idOf(map) {
  const entry = map.entries.find((candidate) => candidate.key.value === 'id');
  return entry?.value.kind === 'scalar' ? String(entry.value.value) : null;
}

/**
 * Change the fields of one scene, and write the file back from the tree it was read as.
 *
 * This is what "editable before any asset is generated" costs: the caller hands a patch of dotted
 * field names to values, `{ narration: '…', 'visual.status': 'ready' }`, and every other byte of the
 * file - a comment, a blank line, the quoting an author chose, the columns - is printed back as it
 * was found. Returns `{ dir, path, relative, scene, fields }`: what moved, and where it lives.
 *
 * A scene id no scene carries is a `StoryboardError` naming the ids the file does hold, because the
 * id came from a person. A field outside `EDITABLE_SCENE_FIELDS`, an edit of `id`, and an empty
 * patch are a `TypeError`: no project can repair them.
 */
export function updateScene(dir, id, patch) {
  const opened = readStoryboardTree(dir);
  if (opened === null) throw new StoryboardError(`${STORYBOARD_FILE} is not there - there is no scene to edit`);

  const changes = patch ?? {};
  const fields = Object.keys(changes);
  if (fields.length === 0) throw new TypeError('an edit needs at least one field to change');
  for (const field of fields) checkField(field);

  const scenes = sceneMaps(opened.tree);
  const scene = scenes.find((map) => idOf(map) === id);
  if (scene === undefined) {
    const held = scenes.map(idOf).filter((value) => value !== null);
    throw new StoryboardError(
      `${STORYBOARD_FILE} has no scene "${id}" - the scenes it holds are ${held.length === 0 ? 'none' : held.join(', ')}`,
    );
  }

  for (const field of fields) setField(scene, field.split('.'), changes[field]);

  writeFileSync(opened.path, stringify(opened.tree));
  return { dir: opened.dir, path: opened.path, relative: STORYBOARD_FILE, scene: id, fields };
}

/** The field an edit named, or the `TypeError` that says why no edit may name it. */
function checkField(field) {
  if (field === 'id') {
    throw new TypeError('a scene id is not an edit - a rough cut, a job and a log line all refer to it');
  }
  if (!field.split('.').every((key) => WORD.test(key))) {
    throw new TypeError(`"${field}" is not a field name`);
  }
  if (!EDITABLE_SCENE_FIELDS.includes(field)) {
    throw new TypeError(`"${field}" is not a field an edit may change; ${EDITABLE_SCENE_FIELDS.join(', ')} are`);
  }
}

/** Set one dotted field on a scene mapping, creating the entry a scene does not carry yet. */
function setField(map, keys, value) {
  const [head, ...rest] = keys;
  const entry = map.entries.find((candidate) => candidate.key.value === head);

  if (rest.length === 0) {
    if (entry === undefined) {
      map.entries.push(createdEntry(head, value, map.indent));
      return;
    }
    if (entry.value.kind !== 'scalar') {
      throw new TypeError(`${head} is a block in ${STORYBOARD_FILE}, so it cannot be set to one value`);
    }
    const replacement = scalarFor(head, value);
    entry.value.value = replacement.value;
    entry.value.type = replacement.type;
    entry.value.style = replacement.style;
    return;
  }

  const nested = rest.reduceRight((inner, key) => ({ [key]: inner }), value);

  if (entry === undefined) {
    map.entries.push(createdEntry(head, nested, map.indent));
    return;
  }
  if (entry.value.kind !== 'map') {
    throw new TypeError(`${head} is a value in ${STORYBOARD_FILE}, not a block an edit can go into`);
  }
  setField(entry.value, rest, value);
}

/** The scalar a value would be written as, or the `TypeError` saying the subset has no form for it. */
function scalarFor(name, value) {
  const node = fromValue(value);
  if (node.kind !== 'scalar') throw new TypeError(`${name} takes one value, not a block`);
  return node;
}

/** The entry `{ head: value }` would have been written as, at the column its block prints from. */
function createdEntry(head, value, indent) {
  const built = fromValue({ [head]: value });
  if (built.kind !== 'map' || built.entries.length !== 1) throw new TypeError(`${head} has no form here`);
  return atIndent(built, indent).entries[0];
}

/** The same node, with every block it holds moved to the column it will print at. */
function atIndent(node, indent) {
  if (node.kind === 'map' || node.kind === 'seq') {
    node.indent = indent;
    const children =
      node.kind === 'map'
        ? node.entries.map((entry) => entry.value)
        : node.items.map((item) => item.value);
    for (const child of children) atIndent(child, indent + 2);
  }
  return node;
}


