// The film, as the plan a program draws it from: the frame, the scenes in cut order at the times the
// cut gave them, the narration and music underneath, and the captions a person wrote.
//
// `assemble` schedules the cut and `overlays` places what goes on top; this module is the one reader
// that turns both into something a renderer can execute, and the one caller of the program that does
// it. Eight decisions hold it together:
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
//   a card is drawn          the words a title card carries are placed by `src/overlays.js` and drawn
//                            here, one `drawtext` per line, in the rectangle that module measured and in
//                            the type the kit names - or in the renderer's own default for a project
//                            that names none, because a card is the film's rather than the kit's. A kit
//                            that names fonts and neither a file nor a family has no type to draw one
//                            in, so the plan reports it rather than the card going out empty.
//   the film ends on the card  a kit that states an end card adds one segment after the last scene,
//                            `held_seconds` long, joined the way a cut joins its own last scene. It
//                            is pushed into the plan before anything reads the length, so the length
//                            the plan reports, the `-t` that closes the output and the delivery
//                            record all count it rather than learning it afterwards. A kit that
//                            states no card, and a project that wrote no kit, end where the cut ends.
//   the fade has a length  a `fade` overlaps the two scenes it joins for `FADE_SECONDS`, at most half
//                            of the shorter one, so a scene of one second is not swallowed by its own
//                            transition. A film with a fade in it is therefore that much shorter than
//                            the cut's start times say, and `duration_seconds` reports what the film
//                            really is rather than what the schedule promised.
//   a length is a frame     the cut places every scene on a whole frame and states its length the same
//                            way, so this module counts frames rather than seconds: the joins sum
//                            integers, a fade is a whole number of them, and the length the plan
//                            reports is one division at the end. The seconds in the plan are that same
//                            grid read back, which is what lets a caption and its cue in the sidecar
//                            sit on the frame the picture cuts on.
//   nothing partial is kept like `src/backends/local.js`: a render that failed removes the output it
//                            started, so the file a person opens is always a film that finished. An
//                            export from an earlier run is left where it is, because comparing the
//                            next attempt against it is the point of exporting again.
//   a program has a limit    a render that has not finished within `DEFAULT_RENDER_LIMIT_MS` is stopped
//                            rather than waited out, and the refusal names the program, the limit and
//                            the last lines it printed. The value is a default a caller may name
//                            another one for, because nothing here knows what a stated-quality render
//                            of a feature-length cut takes on the machine in front of it - and a run
//                            that waits for a child which never exits is a window nobody can close,
//                            which is the worse of the two mistakes.
//
// The preview path, the program a render calls, the limit it is held to and the argv it builds are
// stated in `docs/formats.md` under `## Preview and render`, and the delivery record a finished export
// writes is stated once there under `## Exports`. `test/formats.test.js` holds the section to the files
// below, and fails if the record is printed a second time.
//
// This module reads no flag and no `process.argv`. The caller names the project directory and the
// program; the CLI is one caller of it, and a future GUI is a second caller rather than a second
// pipeline.

import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';

import { DRAWN_TYPES } from './assemble.js';
import { DEFAULT_KIT, BrandError, applyBrand, listBrandKits, readBrandKit } from './brand.js';
import { framesOf, sceneFrames, secondsOf, shownSeconds, startFrames } from './formats.js';
import { OverlayError, fontFile, overlayFrame, planOverlays } from './overlays.js';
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

/**
 * How long a render may run before this tree stops it: an hour.
 *
 * A render is minutes of work rather than the seconds a preview is, so a limit set near the length of
 * a delivery would kill a slow machine that was working; a wedged encoder, on the other hand, never
 * finishes at all, and waiting for one is the promise nobody can keep. An hour is past every film
 * this engine plans and short of forever, and it is a default a caller may name another value for:
 * nothing here can know what a stated-quality render of a feature-length cut takes on the machine in
 * front of it.
 */
export const DEFAULT_RENDER_LIMIT_MS = 60 * 60 * 1000;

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
 * The colour a card's words are drawn in when the kit states no `text` role of its own.
 *
 * `DRAWN_BACKGROUND`'s other half: a project that never wrote a kit has its cards drawn the way this
 * build always has, and a kit that is silent about the text role draws them in the same colour rather
 * than in one nobody named. Both go through `brandColor`, so the kit changes a value in one place.
 */
export const DRAWN_TEXT = 'white';

/**
 * The id of the segment a film ends on when the kit states an end card.
 *
 * A name rather than a position, because the card is the film's last segment wherever it is read: the
 * plan names it, `filterText` finds the words to draw on it by it, and the record of an export lists
 * it under it. It is not one of the cut's labels - those are the storyboard's - so a film's segments
 * stay told apart by the name each one has.
 */
export const END_CARD_SCENE = 'end-card';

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

/**
 * The frames a fade between two scenes lasts: `FADE_SECONDS` at the film's rate, and never more than
 * half of either scene.
 *
 * Whole frames, because a fade is a join on the same grid as the scenes it joins - a transition of
 * half a frame is one the encoder would place wherever it liked, and the total it leaves would drift
 * off the grid by a sliver at every fade in the film.
 */
function fadeFrames(before, after, fps) {
  const stated = framesOf(FADE_SECONDS, fps) ?? 0;
  return Math.max(0, Math.min(stated, Math.floor(before / 2), Math.floor(after / 2)));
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
 * A rectangle `src/overlays.js` measured, as the same rectangle in the frame this film is drawn in.
 *
 * That module places a card against the picture the project's ratio is fitted inside, which is the frame
 * an export is drawn in, while a preview is `scaleFrame`d down to `PREVIEW_LONG_EDGE` - so its own
 * numbers would put a line below the preview's frame. The two frames hold one shape, so the rectangle is
 * the same placement at another size, not a second opinion about where text sits.
 */
function scaleRect(rect, from, to) {
  const across = to.width / from.width;
  const down = to.height / from.height;

  return {
    x: Math.round(rect.x * across),
    y: Math.round(rect.y * down),
    width: Math.round(rect.width * across),
    height: Math.round(rect.height * down),
  };
}

/**
 * A length `src/overlays.js` measured in pixels, in the frame this film is drawn in.
 *
 * The same factor `scaleRect` applies, for the numbers that are not a rectangle: how tall a line of type
 * is and how far apart two rows sit. A preview that scaled the rectangle and not these would draw the
 * delivery's type inside the preview's box.
 */
function scalePixels(value, from, to) {
  return Math.round(value * (to.height / from.height));
}

/**
 * The finding that says a kit names fonts and states no type to draw a card in.
 *
 * The one case in which a card has no words on screen: a kit that names no font at all leaves the type
 * to the renderer's own, which is what a project that never wrote a kit has always had, while a kit
 * that names fonts and gives neither a file nor a family has said something about the type and said
 * nothing usable - the `src/brand.js` rule that absence is a fact, read the other way round.
 */
function missingFont(relative) {
  return {
    code: 'overlay-font-missing',
    file: relative,
    scene: null,
    field: 'fonts',
    message:
      `${relative}: fonts names neither a file nor a family - a card is drawn in the type a kit names, ` +
      'so the card is reported rather than drawn empty',
  };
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
 * times the cut gave them, the narration and music underneath, the cards the cut places and the
 * captions a person wrote, the brand kit the project keeps - applied to that frame by `applyBrand`, or
 * `null` for a project that wrote none - and every fault that keeps one of those from being drawn.
 *
 * The cards are the overlays report's own, with each placed rectangle scaled into the frame this film
 * is drawn in: `titles` is what `filterText` draws, so a preview draws the words inside the preview
 * rather than at the numbers the project's resolution measured.
 *
 * A kit that states an end card ends the film on it: the card is one more segment, `held_seconds` long
 * and joined the way the cut joins its own last scene, so `duration_seconds`, the `-t` a renderer
 * closes the output at and the record of an export all count it. A kit that states no card, and a
 * project that wrote no kit, append nothing and end where the cut ends.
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
    const start = startFrames(entry?.start_frame);
    const frames = sceneFrames(entry?.frames) ?? framesOf(durationOf(scene), fitted.fps);

    if (scene === undefined || id === null || start === null || frames === null) continue;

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
      start_frame: start,
      frames,
      start_seconds: shownSeconds(start, fitted.fps),
      duration_seconds: shownSeconds(frames, fitted.fps),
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

  // The joins, and the length the film really has, counted in frames: a fade overlaps the two scenes
  // it joins, so a film with fades in it is that much shorter than the schedule the cut wrote - and
  // because every number here is a frame, no join rounds and no sum drifts off the grid.
  const joins = [];
  let at = scenes[0].frames;

  scenes.forEach((scene, index) => {
    if (index === 0) return;

    if (scene.transition_in !== 'fade') {
      joins.push({ index, kind: 'cut' });
      at += scene.frames;
      return;
    }

    const overlap = fadeFrames(scenes[index - 1].frames, scene.frames, fitted.fps);
    joins.push({
      index,
      kind: 'fade',
      overlap: secondsOf(overlap, fitted.fps),
      offset: secondsOf(at - overlap, fitted.fps),
    });
    at = at - overlap + scene.frames;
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

  // The kit is read first, because the type it names is what a caption is measured in: `fontFile` is
  // the one rule for "the first font that names a file", and that file is what `drawtext` is handed
  // below, so the budget a caption is wrapped to and the size it is drawn at come from one file. The
  // read is guarded by `listBrandKits`, because a project that wrote no kit has none rather than a
  // fault while `applyBrand` refuses a name no file carries - `DEFAULT_KIT` is the name
  // `docs/formats.md` gives a caller who names none. The frame handed over is the one this film is
  // drawn in rather than the project's resolution, so a preview places the card that fits the preview.
  let brand = null;
  let typeFile = null;
  if (listBrandKits({ dir: loaded.dir }).length > 0) {
    try {
      typeFile = fontFile(readBrandKit({ dir: loaded.dir, name: DEFAULT_KIT }).kit?.fonts, loaded.dir);
      brand = applyBrand({
        dir: loaded.dir,
        name: DEFAULT_KIT,
        frame: overlayFrame({ output: { resolution: frame.resolution } }, { font: typeFile }),
      });
    } catch (error) {
      if (error instanceof BrandError) throw new RenderError(error.message, error);
      throw error;
    }
  }

  // The overlays are read, not recomputed: `src/overlays.js` owns where a caption sits and whether it
  // fits, and a plan that placed text a second way would be the second opinion its header refuses.
  // They are wrapped to the budget the kit's own type allows, and a project that wrote no kit gets the
  // estimate that module documents rather than a film whose captions were measured by nobody. The theme
  // is the kit's, resolved against the frame this film is drawn in, so the stroke and the box below are
  // the pixels this frame is drawn at - and `src/overlays.js` re-derives the band and the line height
  // for its own frame, the way a card's rectangle is scaled rather than placed twice.
  let overlays;
  try {
    overlays = planOverlays({ dir: loaded.dir, font: typeFile, theme: brand?.captions ?? null });
  } catch (error) {
    if (error instanceof OverlayError) throw new RenderError(error.message, error);
    throw error;
  }

  // Overlay findings before the kit's, the order this report has always made them in, even though the
  // kit is read first: one project's faults are one list rather than two runs' worth.
  for (const finding of overlays.findings) addFinding(finding);
  for (const finding of brand?.findings ?? []) addFinding(finding);

  // The cards ride the same report, moved into the frame this film is drawn in: the rectangle
  // `src/overlays.js` measured against the project's resolution is that module's answer, and
  // `filterText` draws it rather than measuring the words a second time.
  const titles = overlays.titles.map((layer) => ({
    ...layer,
    rect: layer.rect === null ? null : scaleRect(layer.rect, overlays.frame, frame),
    line_height: scalePixels(layer.line_height, overlays.frame, frame),
    row_height: scalePixels(layer.row_height, overlays.frame, frame),
  }));

  // The film ends where the kit says it does. The card is one more segment, pushed before anything
  // reads the length rather than added to the end of a render: `duration_seconds` below, the `-t`
  // `renderArgv` closes the output at and the record `src/export.js` writes all read that one number.
  // Its words are a layer of `titles` because that is what `filterText` draws, and its join is the
  // `cut` the loop above makes between two scenes - no second way to append a segment. Its length is
  // the kit's own, in the seconds the card states, because a brand is not a cut: what is counted in
  // frames here is the film the cut places, and the card is a segment appended after it.
  const cutEnd = shownSeconds(at, fitted.fps);
  const endCard = endCardSegment(brand, cutEnd);
  let total = cutEnd;

  if (endCard !== null) {
    scenes.push(endCard.scene);
    titles.push(endCard.layer);
    joins.push({ index: scenes.length - 1, kind: 'cut' });
    total = cutEnd + endCard.scene.duration_seconds;
  }

  // A card with no type to draw it in is the one absence a renderer cannot paint over, and a kit that
  // names fonts yet neither a file nor a family is the only way to reach it. Reported once, here, so a
  // film with three cards says `overlay-font-missing` once rather than once per card.
  const font = titleFont(brand);
  if (font === null && brand !== null && brand.fonts.length > 0 && titles.some((layer) => layer.placed)) {
    addFinding(missingFont(brand.relative));
  }

  const captions = {
    enabled: overlays.captions.enabled,
    // The lines ride the report the way the cards do, moved into the frame this film is drawn in: the
    // rectangle `src/overlays.js` measured against the project's resolution is that module's answer, and
    // `filterText` draws it rather than measuring the words a second time.
    cues: overlays.captions.cues.map((layer) => ({
      ...layer,
      rect: layer.rect === null ? null : scaleRect(layer.rect, overlays.frame, frame),
      line_height: scalePixels(layer.line_height, overlays.frame, frame),
      row_height: scalePixels(layer.row_height, overlays.frame, frame),
    })),
    // What those lines are drawn in: the theme the kit states, resolved by `src/brand.js` against this
    // frame, or the band and line height this build has always drawn with when no kit states one.
    theme: overlays.captions.theme,
    // Whether those lines were wrapped to a measurement of the kit's own type or to the estimate: a
    // film whose captions were placed by nobody's metrics is a different fact from one that was.
    measured: overlays.frame.measured,
  };
  const duration_seconds = round(total);
  const absolute = resolve(loaded.dir, path);

  const plan = {
    dir: loaded.dir,
    frame,
    scenes,
    joins,
    audio,
    titles,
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
 * A value as the filter graph carries it, escaped for both levels ffmpeg reads it at.
 *
 * `-filter_complex` is split into filters first - `,`, `;` and a bracket end one - and the filter then
 * splits its own options on `:`, so a value is read twice and each read has its own special characters:
 * `\`, `'` and `:` in the filter's words, and `\`, `'`, `;`, `,`, `[` and `]` in the graph's. A value
 * quoted once is unquoted by the first read and split by the second, which is how an apostrophe in a
 * card became a parse error until the graph was handed to a renderer and asked.
 *
 * Every value this module puts in a graph goes through here, so the two reads are escaped where the
 * graph is built rather than remembered in each option.
 */
function escapeGraph(value) {
  const filter = value.replace(/[\\':]/g, (character) => `\\${character}`);
  return filter.replace(/[\\';,[\]]/g, (character) => `\\${character}`);
}

/**
 * The type a card is drawn in, as the option `drawtext` takes - or `null` for a kit that names no font.
 *
 * The file is `fontFile`'s answer, the same one a caption's budget is measured in, so what wraps a
 * card is what draws it. Its separators become forward slashes on the way in: the graph reads a
 * backslash as an escape at both levels it parses, so a Windows path travels as `C:/dir/file.ttf` and
 * arrives as the file it names - which a renderer on this machine was asked, rather than assumed. A
 * family with no file is a type the renderer may already have, which `docs/formats.md` calls not a
 * fault, so it is named rather than refused.
 */
function titleFont(brand) {
  const fonts = Array.isArray(brand?.fonts) ? brand.fonts : [];
  const filed = brand === null ? null : fontFile(fonts, brand.dir);

  if (filed !== null) return `fontfile=${escapeGraph(filed.split('\\').join('/'))}`;

  const named = fonts.find((font) => typeof font.family === 'string' && font.family !== '');
  return named === undefined ? null : `font=${escapeGraph(named.family)}`;
}

/**
 * The segment a kit's end card is, and the layer that draws it - or `null` when the film ends on the
 * cut instead.
 *
 * A card is a segment rather than a fact the record learns afterwards: pushed into the plan before
 * anything reads the length, it is counted by `duration_seconds`, by the `-t` `renderArgv` closes the
 * output at and by the record `src/export.js` writes, so the three cannot disagree about it. It is
 * joined the way the cut joins its own last scene - a `cut`, the same `concat` - rather than by a rule
 * of its own, and a fade would make a card shorter than the seconds it is held.
 *
 * `null` for a card that is not placed: a kit that names no end card has none, and a card whose words
 * do not fit, or that states no words at all, is reported by `src/brand.js` and adds no seconds to a
 * film nobody could read.
 *
 * The colours the layer carries are what the card's own block states, or `null` where it states none,
 * so the two painters below fall back to the kit's roles and then to this build's constants - the
 * order `brandColor` keeps for every other layer.
 */
function endCardSegment(brand, start_seconds) {
  const card = brand?.end_card;
  if (card === null || card === undefined || !card.placed || card.rect === null) return null;

  const held = statedSeconds(card.held_seconds);
  if (held === null || held <= 0) return null;

  const start = round(start_seconds);

  return {
    scene: {
      id: END_CARD_SCENE,
      start_seconds: start,
      duration_seconds: held,
      transition_in: 'cut',
      drawn: true,
      path: null,
      absolute: null,
      end_card: true,
      background: card.background,
    },
    layer: {
      scene: END_CARD_SCENE,
      start_seconds: start,
      end_seconds: round(start + held),
      text: card.text,
      lines: card.lines,
      rect: card.rect,
      placed: true,
      text_color: card.text_color,
    },
  };
}

/**
 * The `drawtext` a placed layer becomes: one per line, in the rectangle `src/overlays.js` measured.
 *
 * A line rather than a layer because a newline cannot travel inside a filtergraph option - the graph
 * would have to carry a raw one - and because each line then lands on the row that module reserved for
 * it. The size a line is drawn at and the distance between two rows are two numbers a layer states, and
 * they are the same one until a theme's box asks for room the type does not need: a boxed caption draws
 * its type at the line height and puts its rows further apart, so no box paints over the line above it.
 * `expansion=none` because a card is words a person wrote - a `%` in one is a percent sign, not the start
 * of a template.
 *
 * `theme` is the caption theme, and the three options it can add are the whole of what a theme draws:
 * `borderw=` for the stroke, widened by `bordercolor=` when the kit names a role for it, and `box=1`
 * with `boxcolor=` and `boxborderw=` for the background behind the words. A card is drawn in none of
 * them - it is the film's own words rather than a caption's - so a caller that names no theme emits the
 * option list this build has always emitted, byte for byte, which is what keeps a project that states no
 * theme rendering as it did. A background with no colour resolved draws no box, because `drawtext` would
 * fill it with its own default rather than with a colour nobody named.
 */
function drawtexts(layer, { color, font, theme = null }) {
  const size = layer.line_height ?? Math.round(layer.rect.height / layer.lines.length);
  const row = layer.row_height ?? size;
  const stroke =
    theme === null || theme.stroke.width <= 0
      ? []
      : [
          `borderw=${theme.stroke.width}`,
          ...(theme.stroke.color === null ? [] : [`bordercolor=${escapeGraph(theme.stroke.color)}`]),
        ];
  const box =
    theme === null || theme.background.color === null
      ? []
      : [
          'box=1',
          `boxcolor=${escapeGraph(theme.background.color)}`,
          ...(theme.background.margin > 0 ? [`boxborderw=${theme.background.margin}`] : []),
        ];

  return layer.lines.map((line, index) =>
    `drawtext=${[
      `text=${escapeGraph(line)}`,
      ...(font === null ? [] : [font]),
      `fontsize=${size}`,
      `fontcolor=${escapeGraph(color)}`,
      ...stroke,
      ...box,
      `x=${layer.rect.x}`,
      `y=${layer.rect.y + index * row}`,
      'expansion=none',
    ].join(':')}`,
  );
}

/**
 * The filter graph a plan is drawn by: one chain per scene, the joins between them, and the audio mix.
 *
 * Every scene is fitted into the frame rather than cropped to it, and forced to the same pixel format
 * and rate, because `concat` and `xfade` refuse inputs that disagree about either. The first scene
 * fades up from black when the cut opens with a fade; every later fade is an `xfade`, and every later
 * cut is a `concat`. The last label is `[v]`, which is what `renderArgv` maps.
 *
 * A card is drawn on the scene that carries it rather than on the finished film, so its words are up
 * for exactly the seconds that scene is and a fade takes them up with the frame they sit on - no time
 * arithmetic, and nothing to go wrong when a fade shortens the film. The kit's end card is a scene of
 * its own for the same reason: the words are up for exactly the seconds the card is held, and the
 * segment that holds them is the one `duration_seconds` counts. A caption rides the scene it captions
 * on the same fact - a cue's window is its scene's, so a line is up for exactly the seconds that scene
 * is in the film, at whatever size the theme draws it.
 */
export function filterText(plan) {
  const { frame } = plan;
  const lines = [];
  const font = titleFont(plan.brand);
  const cards = new Map();
  const cues = new Map();

  // One card per scene: a drawn scene states one `on_screen_text`, and a layer that did not fit keeps
  // no rectangle to be drawn in - its `overlay-overflow` finding is the whole of what it says.
  for (const layer of plan.titles ?? []) {
    if (layer.placed && layer.rect !== null && !cards.has(layer.scene)) cards.set(layer.scene, layer);
  }

  // One caption per scene, on the same rule: a cue that did not fit is reported and not drawn. The cut's
  // captions are drawn here rather than by a `subtitles` filter, because where a line sits and what it is
  // drawn in are this plan's answers - the filter would place text a second way, and the sidecar
  // `src/export.js` writes stays the text a player or an upload form reads.
  for (const layer of plan.captions?.enabled === true ? plan.captions.cues : []) {
    if (layer.placed && layer.rect !== null && !cues.has(layer.scene)) cues.set(layer.scene, layer);
  }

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

    const card = cards.get(scene.id);
    if (card !== undefined) chain.push(...drawtexts(card, { color: layerColor(plan, card), font }));

    const cue = cues.get(scene.id);
    if (cue !== undefined) {
      // The theme's colour where it names one, and then the film's text role and this build's constant -
      // the one order `layerColor` keeps for every other layer of the film.
      const theme = plan.captions.theme ?? null;
      chain.push(...drawtexts(cue, { color: theme?.color ?? layerColor(plan, cue), font, theme }));
    }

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
 * The colour a layer's words are drawn in: the one the layer itself states, or the film's text role.
 *
 * A card the cut places states no colour of its own, so it is drawn in `brand.colors.text` and then in
 * `DRAWN_TEXT` - while the kit's end card names `background` and `text_color` for itself, and
 * `docs/formats.md` calls that card one "drawn in" the pair it states. Where the card states none, the
 * kit's roles answer, and where it is silent too, this build's constant does: one substitution, in the
 * order `brandColor` keeps, so a card is never drawn in a colour nobody named.
 */
function layerColor(plan, layer) {
  const stated = layer.text_color;
  return typeof stated === 'string' && stated !== '' ? stated : brandColor(plan, 'text', DRAWN_TEXT);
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
  const args = ['-y', '-hide_banner', '-loglevel', 'error'];

  for (const scene of plan.scenes) {
    if (scene.drawn) {
      // A drawn scene stands on the background the kit states, and the kit's end card on the one its
      // own block names - `brandColor` is what a segment that states neither is painted in.
      const background = scene.background ?? brandColor(plan, 'background', DRAWN_BACKGROUND);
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
 * A limit as a person reads it: the option is milliseconds, and the sentence about it is prose.
 *
 * The default is stated in hours because that is how long a render of a whole film is spoken about;
 * a caller who names a shorter one in a test sees the number it named, because a sentence that
 * rounded a 200 ms limit to "1 minute" would be a sentence about a different run.
 */
function limitWords(limitMs) {
  if (limitMs < 60_000) return `${limitMs} ms`;
  if (limitMs % 3_600_000 === 0) {
    const hours = limitMs / 3_600_000;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const minutes = Math.round(limitMs / 60_000);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/** A limit a caller names is a number of milliseconds, or it is the caller's own bug. */
function limitOf(limitMs) {
  if (typeof limitMs !== 'number' || !Number.isFinite(limitMs) || limitMs < 1) {
    throw new TypeError(`a render limit is a number of milliseconds, at least 1, not ${show(limitMs)}`);
  }
  return limitMs;
}

/**
 * What a renderer says when it has no face to draw the words with.
 *
 * `ffmpeg` builds its type through fontconfig, so a machine with the program and no fonts installed
 * answers a `drawtext` with `Fontconfig error: Cannot load default config file` and a non-zero exit -
 * another program's crash, in another program's words, for this build's own absence (#8). The patterns
 * are the ways that absence is spelled, because the message differs by platform and by build.
 */
const NO_FACE = /fontconfig|no fonts? (?:were )?found|cannot load default config/i;

/**
 * The scenes whose words a render will draw, in the order the plan holds them - or nothing for a film
 * with no type in it at all.
 *
 * The list is what turns a missing face into a sentence about a project rather than about a machine: a
 * card or a caption names the scene to look at, and a film that draws neither never asks a renderer for
 * a font, so it renders on a machine that has none.
 */
function drawnWords(plan) {
  const scenes = new Set();

  for (const layer of plan.titles ?? []) if (layer.placed) scenes.add(layer.scene);
  for (const layer of plan.captions?.enabled === true ? plan.captions.cues : []) {
    if (layer.placed) scenes.add(layer.scene);
  }

  return [...scenes];
}

/**
 * Run the program once, and settle when it exits - or stop it when it has had its hour.
 *
 * The last few lines it printed are kept, because a renderer's own words about a filter it would not
 * parse are what a person can act on, while an exit code on its own is a number nobody can. A command
 * this machine does not have is not the platform's `<command> is not recognized` - it is the refusal
 * that names the program and the way to point at another one.
 *
 * `limitMs` is the promise this function keeps that the old one could not: a program that never
 * exits is killed rather than waited for, and the run ends on its own terms with a refusal naming the
 * program and the limit. The kill is the whole of it - no second escalation - because a program that
 * will not die is a machine's problem rather than this tree's. What the program printed is read in
 * the `close` handler either way, so the words quoted are whole lines rather than a buffer cut in
 * half by the clock.
 */
function spawnProgram({ command, args, dir, id, limitMs, words = [] }) {
  return new Promise((settle, refuse) => {
    let said = '';
    let gaveUp = false;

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

    // The clock the program is held to. It is cleared wherever the run settles - an `error` and a
    // `close` both - because a timer still pending would keep the run, and a test's process, alive for
    // the whole of a limit after the answer was already known.
    const clock = setTimeout(() => {
      gaveUp = true;
      started.kill();
    }, limitMs);
    const stopClock = () => clearTimeout(clock);

    started.on('error', (error) => {
      stopClock();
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
      stopClock();

      // A program that finished as the clock fired is a render rather than a timeout: the race is
      // real, and the file it wrote is the one that was asked for.
      if (gaveUp && code !== 0) {
        refuse(
          new RenderError(
            `${id}: ${show(command)} did not finish within ${limitWords(limitMs)} - this run stopped it rather than wait; ${said === '' ? 'it said nothing' : said}`,
          ),
        );
        return;
      }

      if (code === 0) {
        settle();
        return;
      }
      refuse(
        new RenderError(
          words.length > 0 && NO_FACE.test(said)
            ? `${id}: render-font-missing - ${words.join(', ')} ${words.length === 1 ? 'draws' : 'draw'} ` +
              'words and this machine has no font to draw them in: name a face at fonts[].path in the ' +
              `kit, or install one. The renderer said: ${said}`
            : `${id}: ${show(command)} exited ${code} - ${said === '' ? 'it said nothing' : said}`,
        ),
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
 * `exports/` is then either the last film that finished or no film at all. A render stopped at its
 * limit is a render that failed, so it leaves the same nothing behind.
 *
 * `limitMs` bounds the program: a renderer that has not finished within it is killed, and the run is
 * refused with the program, the limit and the last lines it printed. `previewProject` and
 * `exportProject` keep the default, which is the hour `DEFAULT_RENDER_LIMIT_MS` states.
 *
 * Throws `RenderError` for everything `planRender` refuses, for a program that is not on the machine,
 * a non-zero exit, an exit that wrote nothing, a renderer that could not load a face while the film had
 * words in it, and a program that did not finish in time; `ProjectError` from `readProject`; and
 * `TypeError` for a renderer that is not a program, a dir that is not a path and a limit that is not a
 * number of milliseconds.
 */
export async function renderProject({
  dir,
  aspect_ratio = null,
  longEdge = null,
  path = PREVIEW_FILE,
  renderer = DEFAULT_RENDERER,
  quality = DELIVERY_QUALITY,
  limitMs = DEFAULT_RENDER_LIMIT_MS,
} = {}) {
  const plan = planRender({ dir, aspect_ratio, longEdge, path });

  if (!plan.ok) {
    throw new RenderError(plan.findings.map((finding) => finding.message).join('\n'));
  }

  const program = programOf(renderer);
  const limit = limitOf(limitMs);
  const existed = isFile(plan.path);
  const { args } = renderArgv({ plan, renderer: program, quality });

  try {
    mkdirSync(dirname(plan.path), { recursive: true });
    await spawnProgram({
      command: program.command,
      args,
      dir: plan.dir,
      id: plan.relative,
      limitMs: limit,
      words: drawnWords(plan),
    });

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

