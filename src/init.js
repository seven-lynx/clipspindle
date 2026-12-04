// `init` writes a project's opening state: the one file every later command reads, the brief a
// person fills in, and the directories the media will live under.
//
// Four decisions hold the module together:
//
//   the target is new        a directory that already holds anything is refused before a byte is
//                            written, so a half-made project never looks like a made one and a
//                            second run cannot quietly overwrite an afternoon's work
//   the catalog is closed    a template name outside `TEMPLATES` is refused with the list, for the
//                            reason `VISUAL_TYPES` is closed: a name the tool does not know is not
//                            a project it can plan
//   blank is the absence     no template means no `template` key, no `style.visual_direction` and no
//                            `storyboard.yaml`, not a second file shape to keep in step
//   a template seeds it      a template hands over the storyboard a brief would have been planned
//                            into: scenes, in order, with the words a person replaces. The first
//                            thing a project made from one has is something to edit, and `plan
//                            --overwrite` is the route back to a brief
//
// `project.yaml` is written from data through `src/yaml.js`, so what this module writes is the
// layout `docs/formats.md` demonstrates, and reading it back gives the data it was built from.
//
// This module reads no flag and no working directory of its own. The CLI names the directory the
// name is relative to, a future GUI names its own, and `src/` stays the product both of them call.

import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative as relativeTo, resolve } from 'node:path';

import { SCHEMA_VERSION } from './formats.js';
import { PROJECT_FILE, STORYBOARD_FILE } from './project.js';
import { TEMPLATES, storyboardFor } from './templates/index.js';
import { stringify } from './yaml.js';

/** The prose beside the settings: what the video is for, written by a person. */
export const BRIEF_FILE = 'brief.md';

/**
 * The directories a project is made of.
 *
 * `assets/graphics/brand/` is here because the `project.yaml` written below names it as
 * `style.brand_assets`, and `edit/` because `edit/rough-cut.yaml` is where an edit decision lands.
 * `exports/`, `jobs/` and `logs/` wait for the steps that write into them: an empty directory
 * nothing reads yet is a promise the tool cannot keep.
 */
export const ASSET_DIRECTORIES = Object.freeze([
  'assets/source',
  'assets/generated',
  'assets/audio',
  'assets/graphics',
  'assets/graphics/brand',
  'edit',
]);

/**
 * Every setting a project starts with, in the order `docs/formats.md` prints them.
 *
 * These are defaults, not decisions: the value a caller reads back is the value in the file, and a
 * template may replace any of them rather than add a layer under them.
 */
export const DEFAULTS = Object.freeze({
  language: 'en',
  target_duration_seconds: 30,
  output: Object.freeze({ aspect_ratio: '9:16', resolution: '720x1280', fps: 24, subtitles: true }),
  style: Object.freeze({ caption_theme: 'brand-default', brand_assets: 'assets/graphics/brand/' }),
  generation: Object.freeze({
    profile: 'low-memory',
    video_backend: 'local',
    max_parallel_jobs: 1,
    unload_model_after_job: true,
  }),
  review: Object.freeze({ require_approval_before_final_export: true }),
});

/**
 * A directory `init` will not write into, and why.
 *
 * A refusal rather than a finding: nothing was created, so there is no project to report on, and
 * the caller's job is to pick a name rather than to read a list.
 */
export class InitError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'InitError';
  }
}

/** The last segment of a name: the directory that gets created, and the title's raw material. */
const lastSegment = (name) => name.split(/[\\/]/).filter((part) => part !== '').pop() ?? '';

/** A name as the title a person reads: `spring-launch` is "Spring launch". */
function titleFromName(name) {
  const words = lastSegment(name).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The directory a name asks for, or a refusal.
 *
 * A name is a directory to create beside the caller, so an absolute one is a different request and
 * one that climbs out with `..` is refused rather than resolved - the same ruling `src/project.js`
 * applies to a media path, for the same reason: a path that leaves is not one the tool vouches for.
 */
function targetFor(name, cwd) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new InitError('a project needs a name: the directory to create');
  }

  const trimmed = name.trim();
  if (isAbsolute(trimmed)) {
    throw new InitError(
      `${trimmed}: a name is a directory to create, not a path from the root - run init from where it should go`,
    );
  }

  const target = resolve(cwd, trimmed);
  const back = relativeTo(cwd, target);
  if (back === '') {
    throw new InitError(`"${trimmed}" is the directory init is being run in; name the new directory to create`);
  }
  if (back.startsWith('..') || isAbsolute(back)) {
    throw new InitError(`${trimmed}: a name stays inside the directory init is run in`);
  }
  return target;
}

/** Refuse a target `init` may not write into, before anything is written. */
function refuseOccupied(target) {
  let entries;
  try {
    entries = readdirSync(target);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    if (error.code === 'ENOTDIR') throw new InitError(`${target} is a file, not a directory`, error);
    throw new InitError(`${target}: ${error.message}`, error);
  }

  if (entries.length === 0) return;

  const shown = entries.slice(0, 3).join(', ');
  const rest = entries.length > 3 ? `, and ${entries.length - 3} more` : '';
  throw new InitError(
    `${target} already holds ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} (${shown}${rest}) - ` +
      'init writes a new project, so name an empty directory or one that does not exist yet',
  );
}

/** The fields of `style`, in the order `docs/formats.md` lists them. */
const STYLE_FIELDS = ['visual_direction', 'caption_theme', 'brand_assets'];

/** The fields of `output`, in the same order the doc lists them. */
const OUTPUT_FIELDS = ['aspect_ratio', 'resolution', 'fps', 'subtitles'];

/**
 * One block of `project.yaml` settings: a template's opinion replaces the default field by field,
 * and the order stays the doc's.
 *
 * Without this, a template's key would be appended where the merge put it and the written file
 * would read differently from the example it claims to follow. A field this list does not know yet
 * is kept and printed after the ones it does, so adding a setting to a template - `output` for the
 * feature guide, or a style setting neither template names yet - is never a silent drop.
 */
function blockData(fields, defaults, chosen) {
  const merged = { ...defaults, ...(chosen ?? {}) };
  const known = fields.filter((key) => key in merged);
  const added = Object.keys(merged).filter((key) => !fields.includes(key));
  return Object.fromEntries([...known, ...added].map((key) => [key, merged[key]]));
}

/** The `project.yaml` data for a name, from the defaults and the template's own opinions. */
function projectData({ title, template }) {
  const chosen = template === null ? null : TEMPLATES[template];

  return {
    schema_version: SCHEMA_VERSION,
    title,
    ...(template === null ? {} : { template }),
    language: DEFAULTS.language,
    target_duration_seconds: chosen?.target_duration_seconds ?? DEFAULTS.target_duration_seconds,
    output: blockData(OUTPUT_FIELDS, DEFAULTS.output, chosen?.output),
    style: blockData(STYLE_FIELDS, DEFAULTS.style, chosen?.style),
    generation: { ...DEFAULTS.generation },
    review: { ...DEFAULTS.review },
  };
}

/**
 * The brief a project starts with: the sections a planner reads, empty enough to be a prompt.
 *
 * A template contributes one sentence - what a brief for that kind of video is asking - and the
 * skeleton is the same either way, so filling one in never means learning a second shape.
 */
function briefText({ title, template }) {
  const chosen = template === null ? null : TEMPLATES[template];

  return [
    `# ${title}`,
    '',
    'The brief ClipSpindle plans from. `init` writes the skeleton; the person who owns the video',
    'fills it in, and every later command reads it rather than guessing at it.',
    '',
    '## What this is',
    '',
    chosen ? chosen.summary : 'What the video says, in one or two sentences.',
    '',
    '## Audience',
    '',
    'Who is it for, and what do they already know?',
    '',
    '## Constraints',
    '',
    'What it has to include or avoid: length, brand, legal, footage that does not exist yet.',
    '',
  ].join('\n');
}

/**
 * Create a project at `join(cwd, name)`.
 *
 * Returns `{ dir, title, template, files, directories }` - the absolute directory, the title it
 * derived, the template it used or `null`, and what it wrote, project-relative, so a caller prints
 * the run rather than describing it. `files` is in the order `docs/formats.md` lists the tree, and
 * carries `storyboard.yaml` only when the template seeded one: a blank project has no storyboard,
 * because there is nothing yet that anyone said about its scenes.
 *
 * `cwd` is required because the engine resolves nothing against a working directory of its own: a
 * caller that cannot say where the project goes has nothing to create.
 */
export function initProject({ name, cwd, template = null } = {}) {
  if (typeof cwd !== 'string' || cwd === '') {
    throw new TypeError('initProject needs cwd: the directory `name` is relative to');
  }
  if (template !== null && !Object.hasOwn(TEMPLATES, template)) {
    throw new InitError(
      `no template "${template}" - the templates there are ${Object.keys(TEMPLATES).join(', ')}`,
    );
  }

  const root = resolve(cwd);
  const dir = targetFor(name, root);
  refuseOccupied(dir);

  const title = titleFromName(name);

  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, PROJECT_FILE), stringify(projectData({ title, template })));
  writeFileSync(join(dir, BRIEF_FILE), briefText({ title, template }));

  // The storyboard goes last, so a written file is never half a project: the settings and the brief
  // it answers to are already on disk by the time the scenes arrive.
  const files = [PROJECT_FILE, BRIEF_FILE];
  const storyboard = storyboardFor({ title, template });
  if (storyboard !== null) {
    writeFileSync(join(dir, STORYBOARD_FILE), stringify(storyboard));
    files.push(STORYBOARD_FILE);
  }

  for (const relative of ASSET_DIRECTORIES) mkdirSync(join(dir, relative), { recursive: true });

  return {
    dir,
    title,
    template,
    files,
    directories: [...ASSET_DIRECTORIES],
  };
}
