// The film, as the plan a program draws it from: the frame, the scenes in cut order at the times the
// cut gave them, the narration and music underneath, and the captions a person wrote.
//
// `assemble` schedules the cut and `overlays` places what goes on top; this module is the one reader
// that turns both into something a renderer can execute, and the one caller of the program that does
// it. Five decisions hold it together:
//
//   a plan, then a program   the plan is data - `planRender` reads the project and says what the film
//                            is, with no program and no side effect - and `renderArgv` turns that data
//                            into the argv and filter graph a renderer runs. A report a person can
//                            read and a graph a program can execute are the same decisions stated
//                            twice, and the second one is derived from the first rather than from the
//                            project, so the two cannot describe different films.
//   ffmpeg is the default   the program is named by the caller and defaults to `DEFAULT_RENDERER`
//                            because there is one tool every machine that renders video has, and a
//                            caller with another one names it. A machine without it is refused by
//                            name, before anything is spawned or written.
//   reported, not invented  a scene the cut names and the storyboard no longer holds contributes
//                            nothing, exactly as `src/overlays.js` rules it: `assemble` owns that
//                            fact and says so in its own report. An asset that is missing, a path
//                            that leaves the project, and a caption that would be cropped are
//                            findings - and a plan with one is not `ok`, so the render refuses
//                            before the slow part rather than at minute two of an encode.
//   the fade has a length  a `fade` overlaps the two scenes it joins for `FADE_SECONDS`, at most half
//                            of the shorter one, so a scene of one second is not swallowed by its own
//                            transition. A film with a fade in it is therefore that much shorter than
//                            the cut's start times say, and `duration_seconds` reports what the film
//                            really is rather than what the schedule promised.
//   nothing partial is kept like `src/backends/local.js`: a render that failed removes the output it
//                            started, so the file a person opens is always a film that finished. An
//                            export from an earlier run is left where it is, because comparing the
//                            next attempt against it is the point of exporting again.
//
// The preview path, the program a render calls and the argv it builds are stated in `docs/formats.md`
// under `## Preview and render`, and the delivery record a finished export writes is stated once there
// under `## Exports`. `test/formats.test.js` holds the section to the files below, and fails if the
// record is printed a second time.
//
// This module reads no flag and no `process.argv`. The caller names the project directory and the
// program; the CLI is one caller of it, and a future GUI is a second caller rather than a second
// pipeline.

import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';

import { DRAWN_TYPES } from './assemble.js';
import { DEFAULT_KIT, BrandError, applyBrand, listBrandKits } from './brand.js';
import { OverlayError, overlayFrame, planOverlays } from './overlays.js';
import {
  PROJECT_FILE,
  ROUGH_CUT_FILE,
  STORYBOARD_FILE,
  readProject,
  sceneLabel,
  validateProject,
} from './project.js';

/**
 * The program this engine renders with, until a caller names another one.
 *
 * A name rather than a path: `ffmpeg` is looked up on `PATH`, which is how a person who installed it
 * expects to reach it. `renderer` also takes `{ command, args }` for a build that lives somewhere
 * else, or for a wrapper script of some kind.
 */
export const DEFAULT_RENDERER = 'ffmpeg';

/** Where a preview lands: beside the cut it was made from, because a preview is not a deliverable. */
export const PREVIEW_FILE = 'edit/preview.mp4';

/** The long edge a preview is rendered at: enough to judge a cut, small enough to encode often. */
export const PREVIEW_LONG_EDGE = 480;

/** How long a `fade` join lasts, before it is shortened to fit a scene shorter than it. */
export const FADE_SECONDS = 0.5;

/**
 * The colour a drawn scene - a title card, a placeholder - is filled with when the kit states no
 * background of its own.
 *
 * The kit wins where it speaks: `brand.colors.background` is what a card is painted in, and this is
 * the value a project that wrote no kit, or a kit that names no background, has always been drawn on.
 */
export const DRAWN_BACKGROUND = 'black';

/**
 * The extensions a still image can carry, so a still is held for its scene's length rather than
 * played as the single frame a file of one has.
 *
 * Read from the path the scene names, because a still and a clip are both "media" to every other
 * module and this is the one place that has to tell them apart.
 */
export const IMAGE_EXTENSIONS = Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']);

/** The two qualities a render runs at: what a person watches, and what a person ships. */
export const PREVIEW_QUALITY = Object.freeze({ preset: 'veryfast', crf: 30 });
export const DELIVERY_QUALITY = Object.freeze({ preset: 'medium', crf: 20 });

/** The decimals a time is held to: milliseconds, which is what a timeline can place. */
const PRECISION = 1000;

/** How much of a program's own words a refusal keeps: the last few lines, not the whole log. */
const SAID_LINES = 5;

/**
 * A film the project cannot have, and why.
 *
 * A refusal rather than a `TypeError`, for the split `src/backends/index.js` draws: a project with no
 * cut, an asset that is gone and a renderer that exited non-zero are things the person who owns the
 * project can see and act on, while a renderer that is not a program name is a caller's bug and stays
 * a `TypeError`.
 */
export class RenderError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'RenderError';
  }
}

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** A string a file states, trimmed, or `null` when the file states nothing. */
function statedText(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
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

/** Seconds as a timeline places them, so `0.1 + 0.2` is `0.3` and not `0.30000000000000004`. */
function round(value) {
  return Math.round(value * PRECISION) / PRECISION;
}

/** Whether a path is a file that is really there. */
function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** A frame's dimensions as the two positive integers a resolution states, or `null`. */
function frameSize(resolution) {
  if (typeof resolution !== 'string') return null;

  const match = /^(\d+)x(\d+)$/.exec(resolution);
  if (match === null) return null;

  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** A ratio as the number it states, `9:16` becoming `0.5625`, or `null`. */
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
 * The frame a film of this shape is drawn in: the largest even-pixel frame of `aspect_ratio` that fits
 * inside the box the project states.
 *
 * Fitting rather than cropping is the rule `src/overlays.js` keeps for text and this module keeps for
 * pictures: a project that says `720x1280` and asks for `16:9` gets the largest `16:9` frame that
 * fits in it, and nothing is thrown away to make a different shape. Both numbers are even, because an
 * encoder refused an odd one is a render that fails at its first frame.
 *
 * Throws `RenderError` for a project that states no usable frame or no usable rate, naming the field
 * the person can fix, and `TypeError` for a ratio that is not `WIDTH:HEIGHT`.
 */
export function fitFrame({ resolution, fps, aspect_ratio } = {}) {
  const size = frameSize(resolution);
  if (size === null) {
    const reason = 'a film is drawn into a frame, so the project has to state one, as 720x1280';
    throw new RenderError(
      resolution === undefined
        ? `${PROJECT_FILE}: output.resolution is missing - ${reason}`
        : `${PROJECT_FILE}: output.resolution ${show(resolution)} is not WIDTHxHEIGHT - ${reason}`,
    );
  }

  const ratio = ratioOf(aspect_ratio);
  if (ratio === null) {
    throw new RenderError(
      `aspect_ratio ${show(aspect_ratio)} is not WIDTH:HEIGHT - a frame of a shape an export can state is what a render fills`,
    );
  }

  const rate = statedSeconds(fps);
  if (rate === null || rate <= 0) {
    throw new RenderError(
      fps === undefined
        ? `${PROJECT_FILE}: output.fps is missing - a render is timed, so the project has to state a rate`
        : `${PROJECT_FILE}: output.fps ${show(fps)} is not a positive number of frames per second`,
    );
  }

  const heightAtFullWidth = size.width / ratio;
  const width = even(heightAtFullWidth <= size.height ? size.width : size.height * ratio);
  const height = even(heightAtFullWidth <= size.height ? heightAtFullWidth : size.height);

  return { width, height, fps: rate, aspect_ratio, resolution: `${width}x${height}` };
}

/**
 * The same frame, scaled so its long edge is `longEdge` pixels: a preview of a film, not a second
 * shape of it.
 *
 * The ratio is the frame's own, so a preview and the export it previews are the same picture at two
 * sizes, and a person who sees a caption crowd the edge in one sees it in the other.
 */
export function scaleFrame(frame, longEdge) {
  if (!Number.isFinite(longEdge) || longEdge <= 0) {
    throw new TypeError(`a preview needs a positive long edge, not ${show(longEdge)}`);
  }

  const scale = longEdge / Math.max(frame.width, frame.height);
  const width = even(frame.width * scale);
  const height = even(frame.height * scale);

  return { ...frame, width, height, resolution: `${width}x${height}` };
}

/**
 * The finding that says a scene's media is not where the storyboard says, by scene label.
 *
 * `validateProject` has already resolved every path against the project directory and decided
 * whether it is a file and whether it leaves the project, so the finding is what this module reads -
 * the way `src/assemble.js` borrows presence, so a scene is missing in both or in neither.
 */
function absentMedia(validated) {
  const absent = new Map();

  for (const finding of validated) {
    if (finding.code !== 'asset-missing' && finding.code !== 'asset-outside-project') continue;
    if (typeof finding.scene !== 'string' || absent.has(finding.scene)) continue;
    absent.set(finding.scene, finding);
  }

  return absent;
}

/** The scenes of the storyboard by the label the cut refers to them by. */
function scenesById(storyboard) {
  const scenes = new Map();
  const list = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];

  list.forEach((scene, index) => scenes.set(sceneLabel(scene, index), scene));
  return scenes;
}

/**
 * The finding `validateProject` made about one named file, or `null` when it made none.
 *
 * The path is compared as written rather than resolved, because the finding keeps the project's own
 * spelling of it - which is the spelling the two reports have to agree on.
 */
function findingOf(validated, { file, path }) {
  return (
    validated.find(
      (finding) =>
        (finding.code === 'asset-missing' || finding.code === 'asset-outside-project') &&
        finding.file === file &&
        finding.path === path,
    ) ?? null
  );
}

/** The identity of a finding: one file, one fault, whatever layer noticed it. */
function findingKey(finding) {
  return [finding.code, finding.file, finding.scene ?? '', finding.field ?? '', finding.path ?? ''].join('|');
}

/** A count a person reads: `1 scene`, `3 scenes`. */
const count = (value, word) => `${value} ${value === 1 ? word : `${word}s`}`;

/** What the plan adds up to, in one sentence: the line that closes the report. */
function summarise({ scenes, frame, duration_seconds, captions, findings }) {
  const parts = [
    `${count(scenes.length, 'scene')} at ${frame.resolution}`,
    `${duration_seconds}s`,
    captions.enabled ? 'captions on' : 'captions off',
  ];

  if (findings.length > 0) parts.push(count(findings.length, 'problem'));
  return parts.join(', ');
}

/**
 * The film the project in `dir` describes, as data: the frame it fills, its scenes in cut order at the
 * times the cut gave them, the narration and music underneath, the captions a person wrote, the brand kit
 * the project keeps - applied to that frame by `applyBrand`, or `null` for a project that wrote none - and
 * every fault that keeps one of those from being drawn.
 *
 * Nothing is rendered and nothing is written - the plan is what a caller reports, what `renderArgv`
 * executes and what `src/export.js` records. `aspect_ratio` defaults to the project's own, so a
 * preview is the film rather than a version of it in another shape; `longEdge` scales the frame down
 * for a preview, and `path` is the file the film would be written to.
 *
 * The cut decides which scenes are in the film and where each one starts; the storyboard decides what
 * a scene holds and how long it lasts. A cut entry whose scene the storyboard no longer holds
 * contributes nothing: `assemble` owns that fact and says so in its own report.
 *
 * Throws `RenderError` for a project with no storyboard, no cut, no frame, for a cut that names no
 * scene this film can draw, and for a kit that will not read; `ProjectError` from `readProject` for a
 * directory that is not a project or a file that will not read; and `TypeError` for a dir that is not a
 * path.
 */
export function planRender({ dir, aspect_ratio = null, longEdge = null, path = PREVIEW_FILE } = {}) {
  const loaded = readProject(dir);

  if (loaded.storyboard === null) {
    throw new RenderError(`${STORYBOARD_FILE} is not there - a film is drawn from scenes; plan first`);
  }

  const scheduled = Array.isArray(loaded.roughCut?.scenes) ? loaded.roughCut.scenes : [];
  if (scheduled.length === 0) {
    throw new RenderError(`${ROUGH_CUT_FILE} holds no scene - a film is drawn from a cut; assemble first`);
  }

  const ratio = statedText(aspect_ratio) ?? statedText(loaded.project?.output?.aspect_ratio);
  if (ratio === null) {
    throw new RenderError(`${PROJECT_FILE}: output.aspect_ratio is missing - a film fills a frame of one shape`);
  }

  const fitted = fitFrame({
    resolution: loaded.project?.output?.resolution,
    fps: loaded.project?.output?.fps,
    aspect_ratio: ratio,
  });
  const frame = longEdge === null ? fitted : scaleFrame(fitted, longEdge);

  const known = new Set();
  const findings = [];

  /** Add a finding once: a project with one missing file says so once, not once per layer. */
  const addFinding = (finding) => {
    const key = findingKey(finding);
    if (known.has(key)) return;
    known.add(key);
    findings.push(finding);
  };

  const validated = validateProject(loaded);
  const absent = absentMedia(validated);
  const byId = scenesById(loaded.storyboard);
  const scenes = [];

  for (const entry of scheduled) {
    const id = statedText(entry?.id);
    const scene = id === null ? undefined : byId.get(id);
    const start = statedSeconds(entry?.start_seconds);
    const duration = durationOf(scene);

    if (scene === undefined || id === null || start === null || duration === null) continue;

    const drawn = DRAWN_TYPES.includes(scene?.visual?.type);
    const named = statedText(scene?.visual?.source);

    if (!drawn) {
      const finding = absent.get(id) ?? null;
      if (finding !== null) {
        addFinding(finding);
        continue;
      }
      if (named === null) continue;
    }

    const transition = statedText(entry?.transition_in);

    scenes.push({
      id,
      start_seconds: round(start),
      duration_seconds: duration,
      transition_in: transition === 'fade' ? 'fade' : 'cut',
      drawn,
      path: drawn ? null : named,
      absolute: drawn ? null : resolve(loaded.dir, named),
    });
  }

  if (scenes.length === 0) {
    throw new RenderError(
      `${ROUGH_CUT_FILE} names no scene this film can draw - assemble again once the assets are there`,
    );
  }

  // The joins, and the length the film really has: a fade overlaps the two scenes it joins, so a film
  // with fades in it is that much shorter than the schedule the cut wrote.
  const joins = [];
  let at = scenes[0].duration_seconds;

  scenes.forEach((scene, index) => {
    if (index === 0) return;

    if (scene.transition_in !== 'fade') {
      joins.push({ index, kind: 'cut' });
      at = round(at + scene.duration_seconds);
      return;
    }

    const overlap = round(
      Math.min(FADE_SECONDS, scenes[index - 1].duration_seconds / 2, scene.duration_seconds / 2),
    );
    const offset = round(at - overlap);
    joins.push({ index, kind: 'fade', overlap, offset });
    at = round(offset + scene.duration_seconds);
  });

  const audio = { narration: null, music: null };
  for (const field of ['narration', 'music']) {
    const reference = statedText(loaded.roughCut?.audio?.[field]);
    if (reference === null) continue;

    const borrowed = findingOf(validated, { file: ROUGH_CUT_FILE, path: reference });
    if (borrowed !== null) {
      addFinding(borrowed);
      continue;
    }

    audio[field] = {
      path: reference,
      absolute: resolve(loaded.dir, reference),
      gain_db: field === 'music' ? statedSeconds(loaded.roughCut?.audio?.music_gain_db) : null,
    };
  }

  // The overlays are read, not recomputed: `src/overlays.js` owns where a caption sits and whether it
  // fits, and a plan that placed text a second way would be the second opinion its header refuses.
  let overlays;
  try {
    overlays = planOverlays({ dir: loaded.dir });
  } catch (error) {
    if (error instanceof OverlayError) throw new RenderError(error.message, error);
    throw error;
  }
  for (const finding of overlays.findings) addFinding(finding);

  // The kit is read for the reason the overlays are: `src/brand.js` decides what a kit states and where
  // its card sits, and a plan that placed a colour or a card a second way would be the opinion its header
  // refuses. The read is guarded by `listBrandKits`, because a project that wrote no kit has none rather
  // than a fault while `applyBrand` refuses a name no file carries - `DEFAULT_KIT` is the name
  // `docs/formats.md` gives a caller who names none. The frame handed over is the one this film is drawn
  // in rather than the project's resolution, so a preview places the card that fits the preview.
  let brand = null;
  if (listBrandKits({ dir: loaded.dir }).length > 0) {
    try {
      brand = applyBrand({
        dir: loaded.dir,
        name: DEFAULT_KIT,
        frame: overlayFrame({ output: { resolution: frame.resolution } }),
      });
    } catch (error) {
      if (error instanceof BrandError) throw new RenderError(error.message, error);
      throw error;
    }

    for (const finding of brand.findings) addFinding(finding);
  }

  const captions = { enabled: overlays.captions.enabled, cues: overlays.captions.cues };
  const duration_seconds = round(at);
  const absolute = resolve(loaded.dir, path);

  const plan = {
    dir: loaded.dir,
    frame,
    scenes,
    joins,
    audio,
    captions,
    brand,
    subtitles: loaded.project?.output?.subtitles === true,
    duration_seconds,
    path: absolute,
    relative: path,
    findings,
  };

  return { ...plan, ok: findings.length === 0, summary: summarise({ ...plan, findings }) };
}

/** Whether a scene's media is a still, held for the length of the scene rather than played. */
function imageInput(path) {
  return IMAGE_EXTENSIONS.includes(extname(path ?? '').toLowerCase());
}

/**
 * The audio inputs a plan plays, with the filter chain each one enters the mix through.
 *
 * Two files, both of them whole: `docs/formats.md` places one narration track and one music bed under
 * a cut, and a scene's own sound is not carried yet - the debt the header records, and the reason the
 * chain starts at the scene count rather than looking inside each clip for a stream it may not have.
 */
function audioTracks(plan) {
  const first = plan.scenes.length;
  const tracks = [];

  if (plan.audio.narration !== null) {
    tracks.push({ index: first, absolute: plan.audio.narration.absolute, chain: 'aresample=48000' });
  }
  if (plan.audio.music !== null) {
    const gain = plan.audio.music.gain_db;
    tracks.push({
      index: first + (plan.audio.narration === null ? 0 : 1),
      absolute: plan.audio.music.absolute,
      chain: `aresample=48000${gain === null ? '' : `,volume=${gain}dB`}`,
    });
  }

  return tracks;
}

/**
 * The filter graph a plan is drawn by: one chain per scene, the joins between them, and the audio mix.
 *
 * Every scene is fitted into the frame rather than cropped to it, and forced to the same pixel format
 * and rate, because `concat` and `xfade` refuse inputs that disagree about either. The first scene
 * fades up from black when the cut opens with a fade; every later fade is an `xfade`, and every later
 * cut is a `concat`. The last label is `[v]`, which is what `renderArgv` maps.
 */
export function filterText(plan) {
  const { frame } = plan;
  const lines = [];

  plan.scenes.forEach((scene, index) => {
    const chain = [
      `scale=${frame.width}:${frame.height}:force_original_aspect_ratio=decrease`,
      `pad=${frame.width}:${frame.height}:(ow-iw)/2:(oh-ih)/2`,
      'setsar=1',
      `fps=${frame.fps}`,
      `trim=duration=${scene.duration_seconds}`,
      'setpts=PTS-STARTPTS',
      'format=yuv420p',
    ];

    if (index === 0 && scene.transition_in === 'fade') {
      chain.push(`fade=t=in:st=0:d=${round(Math.min(FADE_SECONDS, scene.duration_seconds / 2))}`);
    }

    lines.push(`[${index}:v]${chain.join(',')}[s${index}]`);
  });

  if (plan.joins.length === 0) lines.push('[s0]null[v]');

  let held = '[s0]';
  plan.joins.forEach((join, position) => {
    const out = position === plan.joins.length - 1 ? '[v]' : `[x${position + 1}]`;
    const script = `[s${join.index}]`;
    lines.push(
      join.kind === 'fade'
        ? `${held}${script}xfade=transition=fade:duration=${join.overlap}:offset=${join.offset}${out}`
        : `${held}${script}concat=n=2:v=1:a=0${out}`,
    );
    held = out;
  });

  const tracks = audioTracks(plan);
  if (tracks.length === 1) {
    lines.push(`[${tracks[0].index}:a]${tracks[0].chain}[a]`);
  } else if (tracks.length > 1) {
    tracks.forEach((track, position) => lines.push(`[${track.index}:a]${track.chain}[a${position}]`));
    const inputs = tracks.map((track, position) => `[a${position}]`).join('');
    lines.push(`${inputs}amix=inputs=${tracks.length}:duration=longest[a]`);
  }

  return lines.join(';\n');
}

/**
 * The program a caller named, as the command and the arguments that preface its own.
 *
 * A string is the name of a program on `PATH`; an object is `{ command, args }` for a build that lives
 * somewhere else. Anything else is a `TypeError`: a renderer this engine cannot name is a caller's
 * bug, not a project's fault.
 */
function programOf(renderer) {
  if (typeof renderer === 'string' && renderer !== '') return { command: renderer, args: [] };

  const command = renderer?.command;
  if (typeof command === 'string' && command !== '') {
    return { command, args: Array.isArray(renderer.args) ? renderer.args.map(String) : [] };
  }

  throw new TypeError(
    `${show(renderer)} is not a renderer - name the program that draws the frames, as ${show(DEFAULT_RENDERER)}, or pass { command, args }`,
  );
}

/**
 * The colour a layer of the film is drawn in: the kit's own for that role, or `fallback` when the kit
 * states none.
 *
 * `plan.brand` is `null` for a project that wrote no kit, and `brand.colors` holds only the roles a
 * kit states - absence is a fact `src/brand.js` reports rather than fills in - so the substitution
 * happens here, once, for every painter: the background a card is filled with below, and the colour
 * the words on it are drawn in. A kit that says nothing about a role draws the value this build has
 * always used, which is what keeps a plan without a kit rendering byte for byte as it did.
 */
function brandColor(plan, role, fallback) {
  const stated = plan.brand?.colors?.[role];
  return typeof stated === 'string' && stated !== '' ? stated : fallback;
}

/**
 * The argv and filter graph a renderer is run with, derived from the plan and from nothing else.
 *
 * The inputs are the scenes in cut order - a drawn scene as a colour source of its own length, painted
 * in the background the kit states, a still held for its scene, a clip as it is - then the narration
 * and the music. The graph rides in the argv as one argument, because that is the form every ffmpeg
 * since the first one reads: the `-filter_complex_script` file form was removed in ffmpeg 8, and a
 * graph handed over as a path is a render that fails on the machine a person actually has. A film long
 * enough for the platform's argument limit is a debt this line accepts, and one a many-scene render
 * will pay.
 *
 * `-t` closes the output at the length the plan reports, which is what keeps a music bed longer than
 * the film from making a longer film. The script is returned as well as placed, so the graph can be
 * read without a program running.
 */
export function renderArgv({ plan, renderer = DEFAULT_RENDERER, quality = DELIVERY_QUALITY } = {}) {
  const program = programOf(renderer);
  const tracks = audioTracks(plan);
  const background = brandColor(plan, 'background', DRAWN_BACKGROUND);
  const args = ['-y', '-hide_banner', '-loglevel', 'error'];

  for (const scene of plan.scenes) {
    if (scene.drawn) {
      args.push(
        '-f',
        'lavfi',
        '-i',
        `color=c=${background}:s=${plan.frame.resolution}:r=${plan.frame.fps}:d=${scene.duration_seconds}`,
      );
      continue;
    }
    if (imageInput(scene.path)) args.push('-loop', '1', '-t', String(scene.duration_seconds));
    args.push('-i', scene.absolute);
  }

  for (const track of tracks) args.push('-i', track.absolute);

  const script = filterText(plan);
  args.push('-filter_complex', script, '-map', '[v]');
  if (tracks.length === 0) args.push('-an');
  else args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '192k');

  args.push(
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    quality.preset,
    '-crf',
    String(quality.crf),
    '-movflags',
    '+faststart',
    '-t',
    String(plan.duration_seconds),
    plan.path,
  );

  return { command: program.command, args: [...program.args, ...args], script: filterText(plan) };
}

/**
 * Run the program once, and settle when it exits.
 *
 * The last few lines it printed are kept, because a renderer's own words about a filter it would not
 * parse are what a person can act on, while an exit code on its own is a number nobody can. A command
 * this machine does not have is not the platform's `<command> is not recognized` - it is the refusal
 * that names the program and the way to point at another one.
 */
function spawnProgram({ command, args, dir, id }) {
  return new Promise((settle, refuse) => {
    let said = '';

    const keep = (text) => {
      said = `${said}\n${text}`.split('\n').filter((part) => part !== '').slice(-SAID_LINES).join('\n');
    };
    const listen = (chunk) => {
      for (const line of String(chunk).split('\n')) {
        if (line.trim() !== '') keep(line.trim());
      }
    };

    const started = spawn(command, args, {
      cwd: dir,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    started.stdout.setEncoding('utf8');
    started.stderr.setEncoding('utf8');
    started.stdout.on('data', listen);
    started.stderr.on('data', listen);

    started.on('error', (error) => {
      refuse(
        error.code === 'ENOENT'
          ? new RenderError(
              `${id}: no program ${show(command)} is on this machine - install it, or name another renderer as { command, args }`,
              error,
            )
          : new RenderError(`${id}: ${show(command)} would not start - ${error.message}`, error),
      );
    });

    started.on('close', (code) => {
      if (code === 0) {
        settle();
        return;
      }
      refuse(
        new RenderError(`${id}: ${show(command)} exited ${code} - ${said === '' ? 'it said nothing' : said}`),
      );
    });
  });
}

/**
 * Render the film the project in `dir` describes, into `path`.
 *
 * Returns the plan it drew with, plus `bytes`: what was written and how big it is. A plan that is not
 * `ok` is refused before the program is looked for, and the refusal is every finding's message, one
 * per line - the shape `validate` prints, because it is the same person reading.
 *
 * A render that failed removes the output it started and leaves an earlier one alone: the file in
 * `exports/` is then either the last film that finished or no film at all.
 *
 * Throws `RenderError` for everything `planRender` refuses, for a program that is not on the machine,
 * a non-zero exit and an exit that wrote nothing; `ProjectError` from `readProject`; and `TypeError`
 * for a renderer that is not a program and a dir that is not a path.
 */
export async function renderProject({
  dir,
  aspect_ratio = null,
  longEdge = null,
  path = PREVIEW_FILE,
  renderer = DEFAULT_RENDERER,
  quality = DELIVERY_QUALITY,
} = {}) {
  const plan = planRender({ dir, aspect_ratio, longEdge, path });

  if (!plan.ok) {
    throw new RenderError(plan.findings.map((finding) => finding.message).join('\n'));
  }

  const program = programOf(renderer);
  const existed = isFile(plan.path);
  const { args } = renderArgv({ plan, renderer: program, quality });

  try {
    mkdirSync(dirname(plan.path), { recursive: true });
    await spawnProgram({ command: program.command, args, dir: plan.dir, id: plan.relative });

    if (!isFile(plan.path)) {
      throw new RenderError(
        `${plan.relative}: ${show(program.command)} exited 0 but wrote no file - a render that made nothing is not a film`,
      );
    }

    return { ...plan, bytes: statSync(plan.path).size };
  } catch (error) {
    if (!existed) rmSync(plan.path, { force: true });
    throw error;
  }
}

