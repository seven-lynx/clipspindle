// The planner: a brief becomes a draft storyboard, and nothing is generated on the way.
//
// A model is deliberately not in this path. The first storyboard is derived from the brief a person
// wrote - its beats, in its words, in its order - so the draft can be read, edited and then filled
// scene by scene with whatever backend a later step brings. A planner that needed a model to repeat
// what the brief already says would add a second place to look when the draft is wrong, and would
// put a GPU in front of the first thing the tool does.
//
// Four decisions hold the module together:
//
//   the brief is the input    `brief.md`, in the shape `init` writes it: a title and three sections,
//                             of which `## What this is` is the prose the planner reads. Audience
//                             and constraints are context a person wrote, not beats - only the
//                             section that says what happens becomes scenes.
//   a beat is a scene         one sentence of that section, in order. A paragraph of four sentences
//                             is four scenes, so revising a scene is revising a sentence rather than
//                             a wall of narration.
//   time is shared out        the project's `target_duration_seconds` is divided between the beats in
//                             proportion to their length, every scene getting at least a second, and
//                             the shares add up to the target exactly rather than drifting past it.
//   a refusal, not a guess    a brief that is still what `init` wrote, a section that is missing, and
//                             more beats than the target can hold at a second each are refused with
//                             the two changes that would fix them. A storyboard written over a brief
//                             nobody filled in would look like a plan.
//
// `docs/formats.md` is the contract the data answers to: every scene this module writes uses a
// documented `visual.type`, carries `status: planned`, and names no media - a planned scene has not
// been given a file yet. The brief this module reads is stated under `## The brief`, with the one
// section that becomes scenes and the three refusals held beside it by `test/formats.test.js`.
//
// This module reads no flag and no working directory of its own. The caller names the project
// directory, the CLI is one caller of it, and a future GUI is a second caller rather than a second
// pipeline.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BRIEF_FILE, DEFAULTS } from './init.js';
import { STORYBOARD_FILE, readProject } from './project.js';
import { draftStoryboard, sceneId, writeStoryboard } from './storyboard.js';
import { TEMPLATES } from './templates/index.js';

/** The one section the planner reads. The other two are context, and become no scene. */
export const BRIEF_SECTION = 'What this is';

/** What `init` puts under that heading while nobody has filled the brief in. */
const SKELETON = 'What the video says, in one or two sentences.';

/** How much of a sentence fits on screen before it stops being something a person reads at a glance. */
export const SCREEN_TEXT_LIMIT = 48;

/** What a scene is for, by where it sits: the first promises, the last asks, the rest show. */
const PURPOSES = Object.freeze({
  first: 'Opening hook',
  middle: 'Show the point',
  last: 'Call to action',
});

/**
 * A brief the planner will not read, and the change that would let it.
 *
 * A refusal, not a `TypeError`: an unfilled brief, a missing section and a target too short for the
 * beats are all something the person who owns the project can fix in one edit.
 */
export class PlanError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'PlanError';
  }
}

/**
 * The brief split into its heading and its sections.
 *
 * A `Map` from section name to the lines under it, in the order the file writes them, with a list
 * marker and the indentation around it dropped - the prose is what a person meant, and the bullet is
 * how they typed it. No markdown library is involved and none is needed: the file `init` writes is a
 * heading and three sections, and a construct outside that shape is read as more prose rather than
 * refused, because a brief is the person's writing and not a format this tool owns.
 *
 * @param {string} text the whole of `brief.md`
 * @returns {{title: string | null, sections: Map<string, string[]>}}
 */
export function splitBrief(text) {
  const brief = { title: null, sections: new Map() };
  let open = null;

  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (line === '') continue;

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading !== null) {
      const name = heading[2].trim();
      if (heading[1] === '#' && brief.title === null) {
        brief.title = name;
        open = null;
        continue;
      }
      open = name;
      if (!brief.sections.has(name)) brief.sections.set(name, []);
      continue;
    }

    if (open !== null) brief.sections.get(open).push(line.replace(/^[-*]\s+/, ''));
  }

  return brief;
}

/**
 * The beats of the section the planner reads: one sentence each, in the order they were written.
 *
 * A paragraph is joined before it is split, so a sentence that wraps across two lines in the file is
 * one beat rather than two halves of one. Sentence endings are the three marks prose uses; anything
 * else - an abbreviation, a decimal - stays inside the beat it belongs to.
 */
export function beatsOf(brief) {
  const prose = (brief.sections.get(BRIEF_SECTION) ?? []).join(' ');
  return prose
    .split(/(?<=[.!?])\s+/)
    .map((beat) => beat.trim())
    .filter((beat) => beat !== '');
}

/** The words `init` leaves under the heading, so a brief nobody filled in is not read as prose. */
function placeholders() {
  return [SKELETON, ...Object.values(TEMPLATES).map((template) => template.summary)];
}

/** The target the project asks for, or the built-in default a project without one inherits. */
function effectiveTarget(project) {
  const chosen = project?.target_duration_seconds;
  if (typeof chosen === 'number' && Number.isFinite(chosen) && chosen > 0) return Math.floor(chosen);
  return DEFAULTS.target_duration_seconds;
}

/**
 * A beat as the text a scene puts on screen: the sentence without its full stop, cut at a word
 * boundary short enough to read at a glance, and never a dangling comma where it was cut.
 */
function screenTextOf(beat) {
  const text = beat.replace(/[.!?]+$/, '').trim();
  if (text.length <= SCREEN_TEXT_LIMIT) return text;

  const cut = text.slice(0, SCREEN_TEXT_LIMIT);
  const boundary = cut.lastIndexOf(' ');
  return (boundary === -1 ? cut : cut.slice(0, boundary)).replace(/[,;:]$/, '');
}

/**
 * The target divided between the beats, in whole seconds that add up to it exactly.
 *
 * Each share follows its beat's length, then the largest fractions take the seconds left over; a
 * scene that came out under a second is lifted to one, and a total pushed past the target by those
 * lifts is taken back from the longest scene. The caller has already refused a brief with more beats
 * than seconds, so every loop below finishes with every scene holding at least one.
 */
function shares(beats, target) {
  const weights = beats.map((beat) => beat.split(/\s+/).length);
  const counted = weights.reduce((carried, weight) => carried + weight, 0);
  const exact = weights.map((weight) => (weight / counted) * target);
  const seconds = exact.map((value) => Math.max(1, Math.floor(value)));

  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);

  let left = target - seconds.reduce((carried, value) => carried + value, 0);
  for (let step = 0; left > 0; step += 1) {
    seconds[order[step % order.length].index] += 1;
    left -= 1;
  }
  while (left < 0) {
    seconds[seconds.indexOf(Math.max(...seconds))] -= 1;
    left += 1;
  }

  return seconds;
}

/** What the scene at `index` is for, by where it sits in a storyboard of `count` scenes. */
function purposeOf(index, count) {
  if (index === 0) return PURPOSES.first;
  if (count > 1 && index === count - 1) return PURPOSES.last;
  return PURPOSES.middle;
}

/**
 * One scene: what it says, how long it lasts, and what fills it.
 *
 * The last scene of a storyboard is a `title_card` - type on a background, drawn at assembly time,
 * with no media file behind it - because a closing line is the one beat that is written rather than
 * filmed. Every other scene is a `generated_video`, which carries the prompt a backend will be asked
 * for: the beat itself, with the project's visual direction after it when the project has one.
 */
function sceneFor({ beat, index, count, seconds, direction }) {
  const scene = {
    id: sceneId(index),
    duration_seconds: seconds,
    purpose: purposeOf(index, count),
    narration: beat,
    on_screen_text: screenTextOf(beat),
  };

  const last = count > 1 && index === count - 1;
  scene.visual = last
    ? { type: 'title_card', status: 'planned' }
    : { type: 'generated_video', prompt: direction === null ? beat : `${beat} ${direction}`, status: 'planned' };

  return scene;
}

/**
 * The storyboard a brief asks for, as data: no file is read and none is written.
 *
 * `project` is `project.yaml` as `readProject` hands it over, or `null` for a caller that has only a
 * brief. The title written is the project's own when the project names one and the brief's heading
 * otherwise; when neither names one the storyboard carries no `title` line at all.
 *
 * Throws `PlanError` for a brief the planner will not read - no section, no words in it, still the
 * skeleton `init` wrote, or more beats than the target has seconds - and `TypeError` when it is
 * handed something that is not the text of a brief.
 */
export function planBrief({ brief, project = null } = {}) {
  if (typeof brief !== 'string') throw new TypeError('planBrief needs brief: the text of brief.md');

  const parsed = splitBrief(brief);
  const prose = (parsed.sections.get(BRIEF_SECTION) ?? []).join(' ').trim();

  if (!parsed.sections.has(BRIEF_SECTION)) {
    throw new PlanError(
      `brief.md has no "## ${BRIEF_SECTION}" section - it is where the planner reads the beats from`,
    );
  }
  if (prose === '') {
    throw new PlanError(
      `brief.md: "## ${BRIEF_SECTION}" holds no words - a scene is a sentence about what happens`,
    );
  }
  if (placeholders().includes(prose)) {
    throw new PlanError(
      `brief.md is still what init wrote - fill in "## ${BRIEF_SECTION}" with the beats the video should show`,
    );
  }

  const beats = beatsOf(parsed);
  const target = effectiveTarget(project);
  if (beats.length > target) {
    throw new PlanError(
      `brief.md holds ${beats.length} beats and target_duration_seconds is ${target} - every scene needs ` +
        'at least a second, so shorten the brief or raise target_duration_seconds in project.yaml',
    );
  }

  const seconds = shares(beats, target);
  const direction =
    typeof project?.style?.visual_direction === 'string' ? project.style.visual_direction : null;

  return draftStoryboard({
    title: typeof project?.title === 'string' && project.title !== '' ? project.title : parsed.title,
    scenes: beats.map((beat, index) =>
      sceneFor({ beat, index, count: beats.length, seconds: seconds[index], direction }),
    ),
  });
}

/** The brief a project directory holds, or the refusal that says there is none. */
function readBrief(dir) {
  try {
    return readFileSync(join(dir, BRIEF_FILE), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new PlanError(`${dir}: no ${BRIEF_FILE} - init writes one, and a plan is a reading of it`);
    }
    throw new PlanError(`${BRIEF_FILE}: ${error.message}`, error);
  }
}

/**
 * Plan the project in `dir`: read its brief, write `storyboard.yaml`, and say what was written.
 *
 * A storyboard that is already there is refused unless `overwrite` is true. The file is the thing a
 * person edits, and a plan that quietly replaced it would throw away what makes it theirs.
 *
 * Returns `{ dir, path, relative, title, scenes, overwritten }` so a caller prints the run rather
 * than describing it, and `overwritten` tells the truth about what the file was before.
 *
 * Throws `ProjectError` from `readProject` when `dir` is not a usable project, and `PlanError` for a
 * storyboard in the way, a missing brief, or a brief the planner will not read.
 */
export function planProject({ dir, overwrite = false } = {}) {
  const loaded = readProject(dir);
  const existing = existsSync(join(loaded.dir, STORYBOARD_FILE));

  if (existing && overwrite !== true) {
    throw new PlanError(
      `${STORYBOARD_FILE} is already there - a plan replaces it only when told to, because the file ` +
        'is the one a person edits',
    );
  }

  const data = planBrief({ brief: readBrief(loaded.dir), project: loaded.project });
  const written = writeStoryboard(loaded.dir, data);

  return {
    dir: loaded.dir,
    path: written.path,
    relative: written.relative,
    title: data.title ?? null,
    scenes: data.scenes,
    overwritten: existing,
  };
}


