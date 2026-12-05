// The two things a person does with a finished cut: watch it, and ship it.
//
// `preview` renders the cut at a size a screen can hold and writes it beside the cut - a rough cut to
// look at, not a deliverable - and `export` renders a delivery version into `exports/` and writes the
// record of what it made. Four decisions hold the module together:
//
//   the format is a frame   `EXPORT_FORMATS` maps `landscape`, `vertical`, `square`, `portrait`,
//                           `classic` and `tall` onto the six ratios `src/project.js` holds as
//                           `ASPECT_RATIOS`, in that list's order. The frame is the largest one of
//                           that shape the project's own resolution holds, so a project that says
//                           `720x1280` and asks for `vertical` gets exactly the frame it named. The
//                           list is closed, and its entries are frozen against a caller, for the
//                           reason `TEMPLATES` is. A delivery that names no format follows the
//                           project instead - absence means "the shape `project.yaml` states", the
//                           rule `planRender` states for the preview - so `preview` and `export` of
//                           one project are films of one shape, and `DEFAULT_FORMAT` answers only a
//                           project that states no shape a film can fill.
//   the record is the run  `exports/<name>.yaml` keeps the settings the render actually used -
//                           format, frame, rate, the program, the length - and the software version
//                           that made it, beside the film it describes. It is written from the plan the
//                           render drew from rather than from the flags, so a record and the film
//                           beside it cannot disagree. `format` is the name a caller asked for, or
//                           `null` when the project supplied the shape: a name invented for a shape
//                           nobody named would be the record claiming a request no one made.
//   version is a fact       the software version is read from this package's own `package.json`, not
//                           asked of a caller who would have to remember to pass it and would one day
//                           pass the wrong one. A build that is not this package may name its own.
//   no clock                nothing in the record is a timestamp, so exporting the same cut twice
//                           writes the same bytes. A record that moved every run would make every
//                           export a diff and the history unreadable.
//
// `exports/` is created here, by the step that writes into it, for the reason `src/init.js` gives for
// leaving it out: an empty directory nothing reads yet is a promise the tool cannot keep.
//
// No section owned an export record or a caption file until `## Exports` did: the doc states the
// record this module writes beside the film, the formats it may fill, and the caption file whose
// absence is stated rather than filled in, and `test/formats.test.js` holds the doc's keys and
// formats against this module's.
//
// This module reads no flag and no `process.argv`. The caller names the project directory and the
// program; the CLI is one caller of it, and a future GUI is a second caller rather than a second
// pipeline.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { SCHEMA_VERSION } from './formats.js';
import { readProject } from './project.js';
import {
  DEFAULT_RENDERER,
  DELIVERY_QUALITY,
  PREVIEW_FILE,
  PREVIEW_LONG_EDGE,
  PREVIEW_QUALITY,
  renderProject,
} from './render.js';
import { fromValue, stringify } from './yaml.js';

/** Where a delivery lands, at the directory `docs/formats.md` gives rendered deliverables. */
export const EXPORTS_DIRECTORY = 'exports';

/**
 * The format a delivery falls back to when the project states no shape a film can fill: `9:16`, the
 * shape `init` writes and the product-ad template starts in.
 *
 * It is not the answer for every flagless export any more - that is the project's own shape, read
 * below - and it is kept for the two projects a shape cannot be read off: one that states none, and
 * one whose `output.aspect_ratio` is refused by `validateProject` before either shape is drawn.
 */
export const DEFAULT_FORMAT = 'vertical';

/**
 * The formats a delivery may ask for, each as the ratio it fills: the six `src/project.js` holds as
 * `ASPECT_RATIOS`, under one name each and in that list's order.
 *
 * The values are that list and nothing else, so a shape a project may be composed for is a shape a
 * delivery may ask for: a cut stated in `4:5` is a cut delivered in `4:5`, and a ratio added to one
 * list and not the other fails `test/formats.test.js` rather than producing a film nobody can ship.
 * A format this map does not hold is one no export can fill, and this is where a name a caller types
 * becomes a frame.
 */
export const EXPORT_FORMATS = Object.freeze({
  landscape: '16:9',
  vertical: '9:16',
  square: '1:1',
  portrait: '4:5',
  classic: '4:3',
  tall: '3:4',
});

/** The extension a caption file beside a delivery carries. */
export const CAPTION_EXTENSION = '.srt';

/**
 * A delivery the project cannot have, and why.
 *
 * A refusal rather than a `TypeError`, for the split `src/backends/index.js` draws: a format no export
 * can fill is something the person who typed it can fix, while a directory that is not a path is a
 * caller's bug and stays a `TypeError` from the module underneath.
 */
export class ExportError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'ExportError';
  }
}

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** Refuse a format no export can fill, naming the ones an export can. */
function assertFormat(format) {
  if (!Object.hasOwn(EXPORT_FORMATS, format)) {
    throw new ExportError(
      `no export format ${show(format)} - an export delivers ${Object.keys(EXPORT_FORMATS).join(', ')}`,
    );
  }
}

/**
 * The name a ratio is delivered under: `4:5` is `portrait`.
 *
 * Every ratio a project may state is one of `EXPORT_FORMATS`' values, one name each, so this answers
 * for all six; the fallback is unreachable and is there so a caller reading this never has to know
 * that - a `null` name would put `exports/null.mp4` on a disk.
 */
function nameOf(ratio) {
  for (const [name, filled] of Object.entries(EXPORT_FORMATS)) {
    if (filled === ratio) return name;
  }

  return DEFAULT_FORMAT;
}

/**
 * The shape a delivery that names no format fills: the one `project.yaml` states, or `null` when it
 * states one no film can be drawn in.
 *
 * Read before the render rather than after it, because the film's name is made of it - `4:5` is
 * `exports/portrait.mp4` - and a name invented after the fact would rename a file that exists. A
 * project stating nothing usable is then delivered in `DEFAULT_FORMAT`, which is what the flagless
 * command has always done; a project stating a ratio this engine refuses is refused by
 * `validateProject`'s finding on `output.aspect_ratio`, before a frame of either shape is drawn.
 */
function shapeOf(dir) {
  const stated = readProject(dir).project?.output?.aspect_ratio;
  return typeof stated === 'string' && Object.values(EXPORT_FORMATS).includes(stated) ? stated : null;
}

/**
 * The version of the software that made a delivery: this package's name and the version it states.
 *
 * Read from `package.json` rather than passed in, because the record's job is to say what produced the
 * film and a caller who forgot the argument would leave it saying nothing. A build that is not this
 * package - a bundle, a fork, an installer - names its own version instead.
 */
export function softwareVersion() {
  const stated = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  return `${stated.name} ${stated.version}`;
}

/** A number padded to the width a caption timestamp holds. */
const pad = (value, width) => String(value).padStart(width, '0');

/** One time, as `HH:MM:SS,mmm`: the form a caption file is written in. */
function srtTime(seconds) {
  const total = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 1000));
  const whole = Math.floor(total / 1000);

  return [
    pad(Math.floor(whole / 3600), 2),
    pad(Math.floor(whole / 60) % 60, 2),
    pad(whole % 60, 2),
  ].join(':') + `,${pad(total % 1000, 3)}`;
}

/**
 * The captions of a film as one caption file: every cue in cut order, in the time it is on screen and
 * with the lines `src/overlays.js` already wrapped.
 *
 * A sidecar beside the picture rather than the only place a caption lives: `src/render.js` draws those
 * lines in the type the theme states, and this file carries the same ones in the seconds they are up,
 * for the players, upload forms and translators that read text rather than pixels.
 */
export function srtText(cues) {
  return cues
    .map(
      (cue, index) =>
        `${index + 1}\n${srtTime(cue.start_seconds)} --> ${srtTime(cue.end_seconds)}\n${cue.lines.join('\n')}\n`,
    )
    .join('\n');
}

/** The name a record keeps of the program that drew the film: the command, not its whole argv. */
function programName(renderer) {
  return typeof renderer === 'string' ? renderer : String(renderer?.command ?? '');
}

/**
 * The record as a file can hold it: a `null` line is one the run did not state, and the YAML subset
 * has no form for a `null` - so the line is left out rather than written empty, which is the rule
 * `src/logs.js` states for a line with nothing to say. The record a caller gets back keeps the
 * `null`, because `--json` is read by a program that can.
 */
function written(record) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null));
}

/**
 * The record of one delivery, as the file holds it: the settings the render used and the software that
 * made it, in a fixed key order, with no line for anything the run did not state.
 *
 * The scenes are the film's own order and the lengths it drew, not the cut's start times: a fade
 * overlaps two scenes, so the record says what the film is rather than what the schedule promised.
 * The caption file is a line only when one was written, because an export with captions off and an
 * export whose captions were empty are two different runs.
 */
function recordOf({ rendered, format, aspect_ratio, renderer, software, captions }) {
  return {
    schema_version: SCHEMA_VERSION,
    format,
    aspect_ratio,
    resolution: rendered.frame.resolution,
    fps: rendered.frame.fps,
    renderer: programName(renderer),
    software,
    path: rendered.relative,
    duration_seconds: rendered.duration_seconds,
    ...(captions === null ? {} : { captions }),
    scenes: rendered.scenes.map((scene) => ({ id: scene.id, duration_seconds: scene.duration_seconds })),
  };
}

/**
 * The caption file beside a delivery, or `null` when the run owes none.
 *
 * Owed when the project says `output.subtitles: true` and the cut turns captions on and there is at
 * least one cue: three absences, each with its own meaning, and none of them a file written empty.
 *
 * `name` is the delivery's name rather than the format a caller asked for, because a delivery that
 * followed the project's own shape has no format to be filed under.
 */
function writeCaptions({ rendered, name }) {
  if (rendered.subtitles !== true || !rendered.captions.enabled) return null;

  const cues = rendered.captions.cues;
  if (!Array.isArray(cues) || cues.length === 0) return null;

  const path = join(rendered.dir, EXPORTS_DIRECTORY, `${name}${CAPTION_EXTENSION}`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, srtText(cues));

  return `${EXPORTS_DIRECTORY}/${name}${CAPTION_EXTENSION}`;
}

/**
 * Render the cut of the project in `dir` as a preview: the whole film, at `PREVIEW_LONG_EDGE` on its
 * long edge, written to `edit/preview.mp4`.
 *
 * Returns what `renderProject` returned, and writes no record: a preview is a view of the cut rather
 * than a delivery, so nothing in the project claims it is one. The file it leaves is replaced by the
 * next preview rather than accumulating, which is why it lives beside the cut it was made from.
 *
 * Throws everything `renderProject` throws - a project with no cut, an asset that is gone, a caption
 * that would be cropped, a program that is not on this machine, a program that failed.
 */
export async function previewProject({ dir, renderer = DEFAULT_RENDERER } = {}) {
  const rendered = await renderProject({
    dir,
    longEdge: PREVIEW_LONG_EDGE,
    path: PREVIEW_FILE,
    renderer,
    quality: PREVIEW_QUALITY,
  });

  return {
    dir: rendered.dir,
    path: rendered.path,
    relative: rendered.relative,
    frame: rendered.frame,
    scenes: rendered.scenes,
    duration_seconds: rendered.duration_seconds,
    bytes: rendered.bytes,
  };
}

/**
 * Render the delivery version of the project in `dir`: in `format` when a caller names one, and in the
 * shape the project states when it does not - the rule `planRender` already holds the preview to, so
 * the two commands describe one film rather than two shapes of it.
 *
 * Returns `{ dir, name, format, aspect_ratio, path, relative, record, recordPath, captions, plan }`:
 * the name the delivery is filed under (`exports/<name>.mp4`, and the record beside it), the format
 * as it was asked for or `null` when the project supplied the shape, the ratio the film is drawn in,
 * the film, the record as it was written to `exports/<name>.yaml`, the caption file beside it or
 * `null`, and the plan the render drew from. A second export of the same cut writes the same record
 * over the first: the record is the run's, not a history of runs - a job record keeps its steps
 * because a resume needs them, and a delivery has nothing to resume.
 *
 * Throws `ExportError` for a format no export can fill, and everything `renderProject` throws for a
 * project that cannot be rendered: a delivery is a render first, and the record is written only after
 * the film is there.
 */
export async function exportProject({
  dir,
  format = null,
  renderer = DEFAULT_RENDERER,
  software = null,
} = {}) {
  const asked = format ?? null;
  if (asked !== null) assertFormat(asked);

  const aspect_ratio =
    asked === null ? (shapeOf(dir) ?? EXPORT_FORMATS[DEFAULT_FORMAT]) : EXPORT_FORMATS[asked];
  const name = asked ?? nameOf(aspect_ratio);

  const rendered = await renderProject({
    dir,
    aspect_ratio,
    path: `${EXPORTS_DIRECTORY}/${name}.mp4`,
    renderer,
    quality: DELIVERY_QUALITY,
  });

  const captions = writeCaptions({ rendered, name });
  const record = recordOf({
    rendered,
    format: asked,
    aspect_ratio,
    renderer,
    software: software ?? softwareVersion(),
    captions,
  });
  const recordPath = join(rendered.dir, EXPORTS_DIRECTORY, `${name}.yaml`);

  writeFileSync(recordPath, stringify(fromValue(written(record))));

  return {
    dir: rendered.dir,
    name,
    format: asked,
    aspect_ratio,
    path: rendered.path,
    relative: rendered.relative,
    record,
    recordPath,
    captions,
    plan: rendered,
  };
}