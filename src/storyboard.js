// The storyboard is the document a person edits: the scenes in the order they play, each one a unit
// of work on its own.
//
// Three decisions hold the module together, and each is a reason this is not part of
// `src/project.js`:
//
//   the data and the tree   `readProject` hands back plain data, which is how the rest of the
//                           engine reads a project. An edit needs the tree underneath, because the
//                           promise `docs/formats.md` makes - revising one scene leaves the lines
//                           around it where the author put them - is kept by changing one scalar -
//                           and the file's own revision - and printing the file back from the tree it
//                           was read as.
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

import { APPROVAL_KEY, REVISION_KEY, SCHEMA_VERSION, bumpedRevision, revisionOf, revisionValue } from './formats.js';
import { STORYBOARD_FILE, approvalFor, versionRefusal } from './project.js';
import { YamlError, fromValue, parse, stringify, toValue } from './yaml.js';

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

/**
 * Write a storyboard as data, at the path and in the layout `docs/formats.md` demonstrates - stamped
 * with the revision one past the one the file it replaces states.
 *
 * The revision a file cannot state is no revision to have moved past: a storyboard the subset will
 * not read is one `plan --overwrite` is the way back from, so it is replaced rather than thrown over.
 */
export function writeStoryboard(dir, data) {
  const root = resolve(dir);
  const path = join(root, STORYBOARD_FILE);

  const { schema_version: version, ...rest } = data ?? {};
  const ordered = {
    ...(version === undefined ? {} : { schema_version: version }),
    [REVISION_KEY]: bumpedRevision(heldRevision(path)),
    ...rest,
  };

  writeFileSync(path, stringify(ordered));
  return { dir: root, path, relative: STORYBOARD_FILE };
}

/** The revision the storyboard at `path` states, or `null` when it is not there or will not read. */
function heldRevision(path) {
  try {
    return revisionOf(toValue(parse(readFileSync(path, 'utf8'))));
  } catch {
    return null;
  }
}

/**
 * Read the storyboard's tree - the nodes, not the plain data - or `null` when there is no file.
 *
 * Absent is a caller's decision, the same way it is in `src/project.js`: a project halfway through
 * planning has no storyboard yet, and an edit on one is a refusal that says so rather than a crash.
 *
 * A file stating a `schema_version` this build does not read is refused in `src/project.js`'s words,
 * for the reason it is refused there: an edit prints the tree back, so writing a version 2 file from
 * this build's understanding of it would drop the fields it does not have a name for.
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
    const tree = parse(text);
    const refused = versionRefusal(STORYBOARD_FILE, toValue(tree));
    if (refused !== null) throw new StoryboardError(refused);
    return { dir: root, path, tree };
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
 * was found. Returns `{ dir, path, relative, scene, fields, approval, revision }`: what moved, where
 * it lives, the digest and the size the write recorded when the scene ended `ready` (or `null`), and
 * the revision the write left behind.
 *
 * A `revision` in the options is the one the caller read, and the write states one past it. A caller
 * that names one the file has moved past is refused, naming both numbers and the scenes the file
 * holds now; a caller that names none is an edit made without a read - `set`, a plan, a variant - and
 * is taken as it is, because there is nothing for it to have moved past.
 *
 * A scene id no scene carries is a `StoryboardError` naming the ids the file does hold, because the
 * id came from a person. A field outside `EDITABLE_SCENE_FIELDS`, an edit of `id`, and an empty
 * patch are a `TypeError`: no project can repair them.
 */
export function updateScene(dir, id, patch, { revision } = {}) {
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

  // The edit is sound; what is left is whether this caller read the file it is about to replace,
  // asked last for the reason `writeTimeline` asks it last.
  const holds = revisionOf(toValue(opened.tree));
  if (revision !== undefined && revisionValue(revision) !== holds) {
    throw new StoryboardError(staleRevision(revision, holds, scenes.length));
  }

  const stamped = bumpedRevision(toValue(opened.tree));
  for (const field of fields) setField(scene, field.split('.'), changes[field]);
  setRevision(opened.tree.body, stamped);
  const approval = recordApproval(opened.dir, scene);

  writeFileSync(opened.path, stringify(opened.tree));
  return {
    dir: opened.dir,
    path: opened.path,
    relative: STORYBOARD_FILE,
    scene: id,
    fields,
    approval,
    revision: stamped,
  };
}

/**
 * The approval the write leaves behind, or `null` when the scene ends in a state that records none.
 *
 * An approval is a fact about a file, so it is written by the same edit that says the file is the one
 * the scene asked for - `ready` - and read from the scene the edit just produced, so a patch that
 * names a new `visual.source` and `visual.status` together (`src/import.js` does) approves the file it
 * just pointed at rather than the one that was there. A scene moved off `ready` loses any approval it
 * carried, because the word no longer holds, and a scene that names no file to approve records
 * nothing: `approvalFor` answers `null` and the report already has a sentence for why.
 *
 * Two numbers, in `docs/formats.md`'s words: the digest of the file and its size. `readProject` reads
 * them back against the disk and answers `stale` or `needs_review` when they no longer hold.
 *
 * This is a consequence of the edit rather than a field the caller named, which is why it is not on
 * `fields`: that list is what the caller asked to change, the way `revision` is not on it either.
 */
function recordApproval(dir, scene) {
  const visual = mapAt(scene, 'visual');
  if (visual === null) return null;

  if (scalarAt(visual, 'status') !== 'ready') {
    dropEntry(visual, APPROVAL_KEY);
    return null;
  }

  const held = approvalFor(dir, scalarAt(visual, 'source'));
  if (held === null) {
    dropEntry(visual, APPROVAL_KEY);
    return null;
  }

  setBlock(visual, APPROVAL_KEY, held);
  return held;
}

/** The entry a map carries under `key`, or `undefined` when it carries none. */
function entryOf(map, key) {
  return map?.entries.find((entry) => entry.key.value === key);
}

/** The scalar a map states under `key`, as text, or `null` when it states none. */
function scalarAt(map, key) {
  const entry = entryOf(map, key);
  return entry?.value.kind === 'scalar' ? String(entry.value.value) : null;
}

/** The block a map holds under `key`, or `null` when it holds none. */
function mapAt(map, key) {
  const entry = entryOf(map, key);
  return entry?.value.kind === 'map' ? entry.value : null;
}

/** Remove the entry a map holds under `key`, if it holds one: the shape of a fact that stopped being. */
function dropEntry(map, key) {
  const at = map?.entries.findIndex((entry) => entry.key.value === key) ?? -1;
  if (at !== -1) map.entries.splice(at, 1);
}

/** Set a block-valued entry on a map, replacing the one that is there rather than leaving two. */
function setBlock(map, key, value) {
  const replacement = createdEntry(key, value, map.indent);
  const at = map.entries.findIndex((entry) => entry.key.value === key);

  if (at === -1) map.entries.push(replacement);
  else map.entries[at] = replacement;
}

/**
 * The sentence an edit naming a revision the storyboard has moved past earns.
 *
 * The same shape as the cut's, in this file's own words: the two numbers, and how much the file
 * holds now, so the person reading it can tell a stale page from an old script.
 */
function staleRevision(named, holds, count) {
  const scenes = count === 1 ? 'scene' : 'scenes';
  return (
    `${STORYBOARD_FILE}: revision ${named} is not the revision the file holds (${holds ?? 'none'}) - ` +
    `the storyboard holds ${count} ${scenes} now; read it again`
  );
}

/**
 * The revision a write leaves, in the second line `docs/formats.md` prints it: under `schema_version`,
 * which is where a reader looks for the version of the file it is holding.
 *
 * A storyboard a person typed carries no `schema_version`, and there the key goes first: a file this
 * tool has written states its revision before anything else rather than after the scenes.
 */
function setRevision(body, revision) {
  if (body === null || body?.kind !== 'map') return;

  const at = body.entries.findIndex((entry) => entry.key.value === REVISION_KEY);

  if (at === -1) {
    const version = body.entries.findIndex((entry) => entry.key.value === 'schema_version');
    body.entries.splice(version + 1, 0, createdEntry(REVISION_KEY, revision, body.indent));
    return;
  }

  const replacement = scalarFor(REVISION_KEY, revision);
  const entry = body.entries[at];
  if (entry.value.kind !== 'scalar') {
    entry.value = replacement;
    return;
  }

  entry.value.value = replacement.value;
  entry.value.type = replacement.type;
  entry.value.style = replacement.style;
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


