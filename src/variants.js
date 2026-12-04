// Variation mode: alternate hooks, calls to action and individual scenes, recorded against the project
// they belong to rather than made by copying it.
//
// Five decisions hold the module together, and each is one a person would otherwise have to remember:
//
//   the file is the record   `edit/variants.yaml` sits beside `edit/rough-cut.yaml` because both are
//                            edit decisions about a storyboard that stays as its author left it. One
//                            project holds every alternate it has, so a third hook is one more entry
//                            rather than a third directory to keep in step.
//   a variant is derived     `planVariant` hands back the storyboard with the alternates applied and
//                            writes nothing at all: the scenes, their order, their ids and their
//                            lengths are the project's, and only the fields the variant names are
//                            different. That is what "without duplicating the project" means - a
//                            variant costs an entry, not a second copy of the brief, the storyboard
//                            and the cut, and the copy that drifts.
//   three kinds of target    `hook` is the first scene, `call-to-action` the last, and anything else
//                            is a scene id - the three a person names when they say which beat they
//                            want to try another way. A role survives a scene being inserted; an id
//                            survives a scene being moved.
//   the storyboard's fields  `EDITABLE_SCENE_FIELDS` is imported rather than listed again, so a
//                            variant changes exactly what `updateScene` may change. `id` and a field
//                            outside the list stay a `TypeError`: no project can repair them, and a
//                            variant that renamed a scene would break every reference to it.
//   reported, not applied   a target the storyboard no longer holds is a finding that names the ids
//                            the file does hold, and the variant's other targets still apply. A
//                            project that still reads is worth reporting on.
//
// A project with no variants file has no variants - not an empty file, and not a fault - for the
// reason `src/project.js` treats a project halfway through planning as a state rather than an error.
//
// This module reads no flag and no `process.argv`. The caller names the project directory; the CLI is
// one caller of it, and a future GUI is a second caller rather than a second pipeline.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { STORYBOARD_FILE, readProject, sceneLabel } from './project.js';
import { EDITABLE_SCENE_FIELDS } from './storyboard.js';
import { YamlError, parse, stringify, toValue } from './yaml.js';

/** Where a project's alternates live: one file beside the cut, because both are edit decisions. */
export const VARIANTS_FILE = 'edit/variants.yaml';

/**
 * The targets a variant may name by role, in the order a report lists them.
 *
 * Closed, and short: a role is a scene a person means rather than a scene they counted, so the list
 * is the opening beat and the closing one. Every other target is a scene id the storyboard holds.
 */
export const VARIANT_TARGETS = Object.freeze(['hook', 'call-to-action']);

/** A variant name is a word: a key in the file, and a name a caller can type. */
const WORD = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/**
 * A variant a project cannot read, or one it will not apply, and why.
 *
 * A refusal rather than a `TypeError`, for the split `src/backends/index.js` draws: a name no variant
 * carries and a file whose blocks are not blocks are things the person who owns the project can see
 * and fix, while a field no edit may change is a caller's bug and stays a `TypeError`.
 */
export class VariantsError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'VariantsError';
  }
}

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** A count a person reads: `1 field`, `3 fields`. */
const plural = (value, word) => `${value} ${value === 1 ? word : `${word}s`}`;

/** Whether a value is a block of named fields, which is what a variant and its targets have to be. */
function isBlock(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The name a caller asked for, or the refusal that says what a name may be. */
function variantName(name) {
  if (typeof name !== 'string' || !WORD.test(name)) {
    throw new VariantsError(
      `${show(name)} is not a variant name - a variant is one word in ${VARIANTS_FILE}, as alt-hook`,
    );
  }
  return name;
}

/** The field a variant may change, or the `TypeError` that says why no variant may change it. */
function checkField(field) {
  if (field === 'id') {
    throw new TypeError('a scene id is not an edit - a rough cut, a job and a log line all refer to it');
  }
  if (!EDITABLE_SCENE_FIELDS.includes(field)) {
    throw new TypeError(`"${field}" is not a field an edit may change; ${EDITABLE_SCENE_FIELDS.join(', ')} are`);
  }
}

/** The fields one target names, or the refusal that says why a variant has to name at least one. */
function checkPatch(relative, variant, target, fields) {
  if (!isBlock(fields) || Object.keys(fields).length === 0) {
    throw new VariantsError(
      `${relative}: variant ${show(variant)} target ${show(target)} names no field - ` +
        'a variant changes a field at a time, as narration',
    );
  }

  for (const field of Object.keys(fields)) checkField(field);
  return fields;
}

/** The variants a file holds, or the refusal that says which block is not one of them. */
function checkedVariants(relative, data) {
  const variants = isBlock(data) ? data.variants : undefined;
  if (variants === undefined) return {};

  if (!isBlock(variants)) {
    throw new VariantsError(`${relative}: variants is not a block - each variant is a name under it`);
  }

  for (const [variant, targets] of Object.entries(variants)) {
    if (!isBlock(targets)) {
      throw new VariantsError(
        `${relative}: variant ${show(variant)} is not a block - a variant names the scenes it changes`,
      );
    }

    for (const [target, fields] of Object.entries(targets)) checkPatch(relative, variant, target, fields);
  }

  return variants;
}

/** The variant a name is, or the refusal that says which variants the file holds. */
function variantFor(variants, name) {
  const held = Object.keys(variants);

  if (!held.includes(name)) {
    throw new VariantsError(
      held.length === 0
        ? `no variant ${show(name)} - ${VARIANTS_FILE} holds none`
        : `no variant ${show(name)} - ${VARIANTS_FILE} holds ${held.join(', ')}`,
    );
  }

  return variants[name];
}

/** The scenes a storyboard holds, in storyboard order. */
function statedScenes(storyboard) {
  return Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];
}

/** Which scene a target names: `hook` is the first, `call-to-action` the last, else an id. */
function indexOf(scenes, target) {
  if (target === 'hook') return scenes.length === 0 ? -1 : 0;
  if (target === 'call-to-action') return scenes.length - 1;
  return scenes.findIndex((scene, index) => sceneLabel(scene, index) === target);
}

/** Set one dotted field on a copy of a scene, creating the block a scene does not carry yet. */
function setPath(scene, keys, value) {
  const [head, ...rest] = keys;

  if (rest.length === 0) {
    scene[head] = value;
    return;
  }

  if (!isBlock(scene[head])) scene[head] = {};
  setPath(scene[head], rest, value);
}

/** The finding that says a variant names a scene this storyboard does not hold. */
function targetFinding({ name, target, scenes }) {
  const held = scenes.map((scene, index) => sceneLabel(scene, index));

  return {
    code: 'variant-target-missing',
    file: VARIANTS_FILE,
    variant: name,
    target,
    message:
      `${VARIANTS_FILE}: variant ${show(name)} names ${show(target)}, which is neither ` +
      `${VARIANT_TARGETS.join(' nor ')} nor a scene this storyboard holds ` +
      `(${held.length === 0 ? 'none' : held.join(', ')})`,
  };
}

/** The variants a project holds, read from the file beside its cut. */
function openVariants(loaded) {
  const path = join(loaded.dir, VARIANTS_FILE);

  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { path: null, relative: VARIANTS_FILE, variants: {} };
    throw new VariantsError(`${VARIANTS_FILE}: ${error.message}`, error);
  }

  let data;
  try {
    data = text.trim() === '' ? null : toValue(parse(text));
  } catch (error) {
    if (error instanceof YamlError) throw new VariantsError(`${VARIANTS_FILE}: ${error.message}`, error);
    throw error;
  }

  return { path, relative: VARIANTS_FILE, variants: checkedVariants(VARIANTS_FILE, data) };
}

/** What a variant changes, in one sentence: the line that closes the report. */
function summarise({ name, changes, findings }) {
  const scenes = new Set(changes.map((change) => change.scene));
  const parts = [`${plural(scenes.size, 'scene')} changed`, plural(changes.length, 'field')];

  if (findings.length > 0) parts.push(plural(findings.length, 'problem'));
  return `${name}: ${parts.join(', ')}`;
}

/**
 * The variants the project holds, by name.
 *
 * Returns `{ dir, path, relative, variants }`, where `path` is `null` when the project has written
 * none - the state `assembleProject` reports the same way. A project with no variants file has no
 * variants rather than a fault: `init` writes no alternates, and an alternate is something a person
 * records when they want one.
 *
 * Throws `VariantsError` for a file the YAML subset will not read or a variant that names no field,
 * `ProjectError` from `readProject` for a directory that is not a project, and `TypeError` for a dir
 * that is not a path.
 */
export function readVariants({ dir } = {}) {
  const loaded = readProject(dir);
  return { dir: loaded.dir, ...openVariants(loaded) };
}

/**
 * Write one variant into the project's variants file, keeping the ones already there.
 *
 * `patch` is the shape the file holds - `{ hook: { narration: '…' }, 'scene-03': { … } }` - so
 * recording an alternate is one call and never a rewrite of the project. Returns
 * `{ dir, name, path, relative, targets }`: the file it was recorded in, and the targets the variant
 * now names.
 *
 * Throws `VariantsError` for a name that is not a word and a target that names no field, `TypeError`
 * for a field no edit may change, and what `readVariants` throws.
 */
export function recordVariant({ dir, name, patch } = {}) {
  const loaded = readProject(dir);
  const variant = variantName(name);
  const changes = patch ?? {};

  if (!isBlock(changes) || Object.keys(changes).length === 0) {
    throw new TypeError('a variant needs at least one target to change');
  }
  for (const [target, fields] of Object.entries(changes)) {
    checkPatch(VARIANTS_FILE, variant, target, fields);
  }

  const held = openVariants(loaded);
  const existing = held.variants[variant] ?? {};
  const merged = { ...existing };

  for (const [target, fields] of Object.entries(changes)) {
    merged[target] = { ...(existing[target] ?? {}), ...fields };
  }

  const path = join(loaded.dir, VARIANTS_FILE);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, stringify({ variants: { ...held.variants, [variant]: merged } }));

  return { dir: loaded.dir, name: variant, path, relative: VARIANTS_FILE, targets: Object.keys(merged) };
}

/**
 * The storyboard the named variant describes: the project's own scenes, with the alternates applied.
 *
 * Returns `{ dir, name, relative, storyboard, changes, findings, ok, summary }`: the storyboard as
 * the variant reads it, in the order and with the ids and lengths the project gave it, the scenes and
 * fields that moved, and every target that could not be applied. Nothing is written - which is the
 * whole point: a caller that wants a second cut of the same film hands this to whatever draws one,
 * and the project stays the one project it was.
 *
 * A target the storyboard no longer holds is reported and skipped, so the alternates that do apply
 * still do: the finding names the ids the storyboard holds, because the target came from a person
 * editing scenes by hand.
 *
 * Throws `VariantsError` for a project with no storyboard, a name no variant carries and a file the
 * YAML subset will not read, `ProjectError` from `readProject` for a directory that is not a project
 * or a file that will not read, and `TypeError` for a dir that is not a path.
 */
export function planVariant({ dir, name } = {}) {
  const loaded = readProject(dir);

  if (loaded.storyboard === null) {
    throw new VariantsError(
      `${STORYBOARD_FILE} is not there - a variant is a second reading of scenes; plan first`,
    );
  }

  const variant = variantFor(openVariants(loaded).variants, variantName(name));
  const scenes = statedScenes(loaded.storyboard);
  const storyboard = structuredClone(loaded.storyboard);
  const changes = [];
  const findings = [];

  for (const [target, fields] of Object.entries(variant)) {
    const index = indexOf(scenes, target);

    if (index === -1) {
      findings.push(targetFinding({ name, target, scenes }));
      continue;
    }

    for (const [field, value] of Object.entries(fields)) {
      setPath(storyboard.scenes[index], field.split('.'), value);
      changes.push({ scene: sceneLabel(storyboard.scenes[index], index), field });
    }
  }

  return {
    dir: loaded.dir,
    name,
    relative: VARIANTS_FILE,
    storyboard,
    changes,
    findings,
    ok: findings.length === 0,
    summary: summarise({ name, changes, findings }),
  };
}
