// The two things a person does with a finished cut: watch it, and ship it.
//
// `preview` renders the cut at a size a screen can hold and writes it beside the cut - a rough cut to
// look at, not a deliverable - and `export` renders a delivery version into `exports/` and writes the
// record of what it made. Five decisions hold the module together:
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
//                           render drew from rather than from the flags, and the film itself is
//                           measured against it first - the `ffprobe` that ships beside the renderer
//                           reads the frame and the length the file really carries, and a disagreement
//                           refuses the export - so a record and the film beside it cannot disagree
//                           even when an encoder did not draw what it was told to. `format` is the name
//                           a caller asked for, or `null` when the project supplied the shape: a name
//                           invented for a shape nobody named would be the record claiming a request
//                           no one made.
//   version is a fact       the software version is read from this package's own `package.json`, not
//                           asked of a caller who would have to remember to pass it and would one day
//                           pass the wrong one. A build that is not this package may name its own.
//   no clock                nothing in the record is a timestamp, so exporting the same cut twice
//                           writes the same bytes. A record that moved every run would make every
//                           export a diff and the history unreadable.
//   the delivery is approved `review.require_approval_before_final_export` is the project's own word
//                           about what a delivery needs, and this is the only place it is read: a
//                           scene a person has not approved, or one whose approval no longer names
//                           the file that is there, is a finding in the register every other refusal
//                           uses, so `validate` says it before a render starts and `export` refuses
//                           on it. A preview never asks, because looking at the film is how a person
//                           approves it.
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

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';

import { findCommand, isFile } from './backends/local.js';
import { SCHEMA_VERSION } from './formats.js';
import { PROJECT_FILE, STORYBOARD_FILE, readProject, sceneLabel } from './project.js';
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

/** The program that reads a film back: the probe that ships in the same install as the renderer. */
export const PROBE_PROGRAM = 'ffprobe';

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
 * The states a delivery waits on when the project asks for an approval before it.
 *
 * `needs_review` is an asset nobody has said they looked at - and, since an approval is what makes a
 * scene `ready`, it is also what a hand-typed `ready` reads as. `stale` is an approval that no longer
 * names the file that is there. Both are assets a person has not finished judging, which is the pair
 * `src/assemble.js` places and comments on; a delivery is the one place that is not enough.
 *
 * Closed, for the reason `TRANSITIONS` is: a state this list does not hold is one a delivery has no
 * opinion about, and adding a name to it is a decision rather than a typo.
 */
export const UNBLESSED_STATES = Object.freeze(['needs_review', 'stale']);

/**
 * The findings a project's review setting makes: the scenes a delivery would name that nobody has
 * approved, or whose approval no longer matches the file.
 *
 * `review.require_approval_before_final_export` has been written into every project `init` made and
 * nothing read it, which is worse than not having it: `project.yaml` told a person something about
 * the tool that was not true. This is where it is read, and it answers in the register every other
 * refusal uses - a finding, so `validate` prints it before a render is attempted and `export` refuses
 * on it - rather than in a second gate with a second sentence to drift.
 *
 * A preview never asks this function. A person has to be able to look at a film to approve it, and a
 * rule that forbids looking is a rule nobody follows; the setting is about the deliverable.
 *
 * The scenes are the ones the cut places, because those are the scenes the delivery names, and a scene
 * whose file is not there is left to the finding that is about the file: `asset-missing` says it in
 * the project's own report, and a render refuses it in its own words. A project that states the
 * setting `false`, and one written before the key existed, gets no findings at all: absence is a
 * fact, and both export exactly what they exported before this release.
 */
export function reviewFindings({ loaded } = {}) {
  const findings = [];
  if (loaded?.project?.review?.require_approval_before_final_export !== true) return findings;

  const scenes = new Map();
  const storyboard = Array.isArray(loaded?.storyboard?.scenes) ? loaded.storyboard.scenes : [];
  storyboard.forEach((scene, index) => {
    const source = scene?.visual?.source;
    scenes.set(sceneLabel(scene, index), {
      state: scene?.visual?.status ?? null,
      source: typeof source === 'string' && source !== '' ? source : null,
    });
  });

  const placed = Array.isArray(loaded?.roughCut?.scenes) ? loaded.roughCut.scenes : [];

  for (const scene of placed) {
    const id = typeof scene?.id === 'string' && scene.id !== '' ? scene.id : null;
    if (id === null) continue;

    const held = scenes.get(id);
    if (held === undefined || !UNBLESSED_STATES.includes(held.state)) continue;

    // An approval is about a file, so a scene whose file is not there is a finding about the file:
    // `asset-missing` names it in the project's own report and a render refuses it in its own words.
    // Saying "nobody approved this" of an asset nothing can find would be the second sentence for one
    // repair, which is the mistake this module's `findProbe` comment refuses in the same breath.
    if (held.source === null || !isFile(resolve(loaded.dir, held.source))) continue;

    findings.push({
      code: 'asset-not-approved',
      file: STORYBOARD_FILE,
      scene: id,
      state: held.state,
      message:
        `${STORYBOARD_FILE}: ${id} is ${held.state} - ${PROJECT_FILE} states ` +
        'review.require_approval_before_final_export, so a delivery waits on a scene a person approved',
    });
  }

  return findings;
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
function shapeOf(loaded) {
  const stated = loaded?.project?.output?.aspect_ratio;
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

/** The arguments a program carries ahead of its own: a renderer or a probe may be `{ command, args }`. */
function leadingArgs(program) {
  return Array.isArray(program?.args) ? program.args.map(String) : [];
}

/**
 * The program that reads a delivery back, or `null` when this machine has none.
 *
 * Three places, in the order a person would look. A `probe` a caller named on the renderer comes
 * first, because a build that lives elsewhere is a pair it names rather than one this engine can
 * guess. Then `ffprobe` beside the program that will draw the film: an install is one directory with
 * both in it, so the probe of the `ffmpeg` this project renders with is the one that can read what it
 * wrote. Then `ffprobe` on `PATH`, which is what finds a pair when the renderer was named by a name
 * rather than by a path - the `--renderer ffmpeg` a person types.
 *
 * Both walks are `findCommand` and `isFile` from `./backends/local.js`, so this is the same reading
 * of `PATH` a local run makes rather than a second one, and `src/validate.js` asks this function
 * rather than repeating the order.
 */
export function findProbe({ dir, renderer = DEFAULT_RENDERER } = {}) {
  const named = typeof renderer === 'object' && renderer !== null ? renderer.probe : undefined;
  if (named !== undefined && named !== null) {
    return { command: programName(named), args: leadingArgs(named) };
  }

  const drawn = findCommand(programName(renderer), { cwd: dir });
  if (drawn !== null) {
    const beside = join(dirname(drawn), PROBE_PROGRAM);
    for (const candidate of [`${beside}${extname(drawn)}`, beside]) {
      if (isFile(candidate)) return { command: candidate, args: [] };
    }
  }

  const onPath = findCommand(PROBE_PROGRAM, { cwd: dir });
  return onPath === null ? null : { command: onPath, args: [] };
}

/**
 * The argv a probe is handed: one film's frame and length, as JSON on its standard output.
 *
 * `stream=width,height:format=duration` is one `-show_entries` with two sections, which is the form
 * every `ffprobe` since the first one reads, and `-v error` keeps its chatter off the stream this
 * module parses.
 */
function probeArgv(file) {
  return [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height:format=duration',
    '-of',
    'json',
    file,
  ];
}

/**
 * Run the probe once, and keep what it printed.
 *
 * Its own reader rather than `src/render.js`'s: that one keeps the last lines a renderer wrote on its
 * error stream, because a renderer's failure is what it says, and this one keeps the standard output
 * it was asked for and refuses anything but a clean exit. Neither is the other's special case.
 */
function readFilm({ file, program, relative }) {
  return new Promise((settle, refuse) => {
    let out = '';
    let said = '';

    const started = spawn(program.command, [...program.args, ...probeArgv(file)], {
      cwd: dirname(file),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    started.stdout.setEncoding('utf8');
    started.stderr.setEncoding('utf8');
    started.stdout.on('data', (chunk) => {
      out += chunk;
    });
    started.stderr.on('data', (chunk) => {
      said += chunk;
    });

    started.on('error', (error) => {
      refuse(
        error.code === 'ENOENT'
          ? new ExportError(
              `${relative}: no program ${show(program.command)} is on this machine - a delivery is read ` +
                'back before its record is written',
              error,
            )
          : new ExportError(
              `${relative}: ${show(program.command)} would not start - ${error.message}`,
              error,
            ),
      );
    });

    started.on('close', (code) => {
      if (code === 0) {
        settle(out);
        return;
      }
      refuse(
        new ExportError(
          `${relative}: ${show(program.command)} exited ${code} - ${
            said.trim() === '' ? 'it said nothing' : said.trim()
          }`,
        ),
      );
    });
  });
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
 * What a probe said about one film: the frame it really fills and how long it really runs.
 *
 * A probe whose output is not the JSON it was asked for is a refusal rather than a measurement of
 * zero, because a number filled in here would be the record lying in a smaller way than the one this
 * measurement exists to catch.
 */
async function measureFilm({ rendered, probe }) {
  const out = await readFilm({ file: rendered.path, program: probe, relative: rendered.relative });

  let said;
  try {
    said = JSON.parse(out);
  } catch {
    throw new ExportError(
      `${rendered.relative}: ${show(probe.command)} did not answer with the film's frame and length - ` +
        `it said ${show(out.trim())}`,
    );
  }

  const [stream] = Array.isArray(said?.streams) ? said.streams : [];
  const width = Number(stream?.width);
  const height = Number(stream?.height);
  const duration_seconds = Number(said?.format?.duration);

  if (!Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(duration_seconds)) {
    throw new ExportError(
      `${rendered.relative}: ${show(probe.command)} read no frame and no length out of the film - ` +
        'a delivery has to be measurable',
    );
  }

  return { resolution: `${width}x${height}`, duration_seconds };
}

/**
 * Hold the film to what its record is about to claim: the frame equal, and the length within one
 * frame at the record's rate.
 *
 * The allowance is the frame grid's rather than a fudge: a container's duration is a float and the
 * last frame's presentation time is the sum of the ones before it, so a film that runs exactly the
 * length the plan asked for can still be reported a few milliseconds either side of it. Past that,
 * the export fails - a record that disagrees with its film is worse than no delivery, because
 * nothing downstream can see the difference.
 */
function assertDelivered({ rendered, measured }) {
  if (measured.resolution !== rendered.frame.resolution) {
    throw new ExportError(
      `${rendered.relative}: the film is ${measured.resolution} and the record would say ` +
        `${rendered.frame.resolution} - a delivery of another shape is not the one that was planned`,
    );
  }

  if (Math.abs(measured.duration_seconds - rendered.duration_seconds) > 1 / rendered.frame.fps) {
    throw new ExportError(
      `${rendered.relative}: the film runs ${measured.duration_seconds}s and the record would say ` +
        `${rendered.duration_seconds}s - more than one frame apart at ${rendered.frame.fps} fps`,
    );
  }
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
 * Throws `ExportError` for a format no export can fill, for a delivery the project's review setting
 * refuses - a scene a person has not approved, or one whose approval no longer names the file that is
 * there - for a machine with no probe to read the film back, and for a film whose frame or length is
 * not the one the record would claim; and everything `renderProject` throws for a project that cannot
 * be rendered: a delivery is a render first, the measurement second, and the record is written only
 * once both have happened.
 */
export async function exportProject({
  dir,
  format = null,
  renderer = DEFAULT_RENDERER,
  software = null,
} = {}) {
  const asked = format ?? null;
  if (asked !== null) assertFormat(asked);

  // The project is read once, because the shape a delivery fills and the review it waits on are two
  // questions about one project. The review is answered before the probe and the render, for the rule
  // the probe is resolved by below: nothing is discovered at the last step that could be discovered
  // at the first, and a delivery a person has not approved costs no frames to refuse.
  const loaded = readProject(dir);
  const waited = reviewFindings({ loaded });
  if (waited.length > 0) throw new ExportError(waited.map((finding) => finding.message).join('\n'));

  const aspect_ratio =
    asked === null ? (shapeOf(loaded) ?? EXPORT_FORMATS[DEFAULT_FORMAT]) : EXPORT_FORMATS[asked];
  const name = asked ?? nameOf(aspect_ratio);

  // The probe is resolved before the render, because a machine without one is a machine that cannot
  // deliver, and 15/03's rule is that nothing is discovered at the last step that could be discovered
  // at the first: this refuses before a render is spent rather than after it. A machine missing the
  // renderer too is left to the render, which names the program the person actually asked for - one
  // refusal, and the one they can act on first.
  const probe = findProbe({ dir, renderer });
  if (probe === null && findCommand(programName(renderer), { cwd: dir }) !== null) {
    throw new ExportError(
      `no program ${show(PROBE_PROGRAM)} is on this machine - an export reads the film it wrote back, ` +
        `so install it beside ${show(programName(renderer))}, or name one as the renderer's probe`,
    );
  }

  const rendered = await renderProject({
    dir,
    aspect_ratio,
    path: `${EXPORTS_DIRECTORY}/${name}.mp4`,
    renderer,
    quality: DELIVERY_QUALITY,
  });

  // The film is measured before its record is written, and a film that does not match refuses the
  // export: the numbers below are what every later reader trusts in place of opening the file.
  const measured = await measureFilm({ rendered, probe });
  assertDelivered({ rendered, measured });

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