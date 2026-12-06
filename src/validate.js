// `validate` is the first command whose whole job is to say where a project stands before any work
// is done: `init` made one, and this reads it back and reports, in one pass, every reason a run
// would stop.
//
// Three decisions hold the module together; the first two are already rulings of `src/project.js`:
//
//   a finding is not a refusal   what is wrong comes back as data and is printed, so one run
//                                reports a missing asset, a bad duration and an unsupported output
//                                at once - the split `readProject` and `validateProject` already make
//   a directory that is not one is a refusal   no `project.yaml`, or a file the YAML subset
//                                refuses, is a `ProjectError` naming the file: nothing was read, so
//                                there is no project to report on
//   the machine is the other half   what the project says is one question, and whether this machine
//                                can run it is another: a renderer that is not installed, the
//                                `ffprobe` that reads a delivery back, and a `local` job whose weights
//                                are gone or whose program is not there,
//                                are findings beside the rest, made before a render starts rather
//                                than one scene at a time. They are asked of the modules that refuse
//                                such a run - `./backends/local.js` for the model's pair,
//                                `./render.js` for the program it defaults to, and `./export.js` for
//                                the probe a delivery is measured with - so `validate` and a
//                                run cannot answer one question two ways, and they are marked as the
//                                machine's, so a caller can tell what the project has to change from
//                                what this computer has to install.
//
// The frame and the grid are asked too, because a project is not only its fields: a kit a render cannot
// draw, and a scene length no frame sits on, both stop a film without being wrong in the file a person
// would look at. `validate` asks the two modules that answer for them - `./brand.js` for the card and the
// caption theme, `./formats.js` for the rounding `assemble` makes - and prints their sentences rather
// than writing second copies of them.
//
// The sentences of the report live here rather than in a caller, so the command line and a future
// GUI say the same thing about the same project - the reason every finding already carries a
// `message` a caller prints verbatim.
//
// This module reads no flag and no working directory of its own. The CLI names the directory it was
// asked about, a future GUI names its own, and `src/` stays the product both of them call.

import { basename } from 'node:path';

import { BACKEND_NAME as LOCAL_NAME, absenceFor, findCommand } from './backends/local.js';
import { BRAND_DIRECTORY, BrandError, DEFAULT_KIT, KIT_EXTENSION, applyBrand, listBrandKits } from './brand.js';
import { PROBE_PROGRAM, findProbe, reviewFindings } from './export.js';
import { cutRate, framesOf, rateOf, secondsOf, shownSeconds } from './formats.js';
import { GENERATED_TYPES } from './generate.js';
import { OverlayError } from './overlays.js';
import { PROJECT_FILE, STORYBOARD_FILE, readProject, sceneLabel, validateProject } from './project.js';
import { DEFAULT_RENDERER } from './render.js';

/** A count a person reads: `1 problem`, `3 problems`. */
const plural = (value, word) => `${value} ${value === 1 ? word : `${word}s`}`;

/** A value as a message shows it: a string quoted, anything else as itself. */
function show(value) {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/**
 * Whether any scene of this storyboard asks a model for something.
 *
 * The one question that decides whether weights matter: a project of footage, cards and silence runs
 * on any machine, and a project with one `generated_video` scene needs a model before it can make a
 * film at all. A storyboard nobody wrote yet asks for nothing, which is the reading a project in its
 * first minute should get.
 */
function asksForAModel(storyboard) {
  const scenes = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];
  return scenes.some((scene) => GENERATED_TYPES.includes(scene?.visual?.type));
}

/**
 * What this machine lacks, as findings: the renderer every project needs, then the weights and the
 * program a `local` run loads - the order a run reaches them in.
 *
 * The renderer is asked of the project whatever backend it names, because preview and export are
 * what turn a cut into a film and they run whichever backend filled the scenes: a `mock` project
 * renders like any other, and a person who learns at `preview` that this machine has no program has
 * already planned, generated and cut the film. It is the program `src/render.js` refuses by name,
 * looked up the way it is started - by the same walk `generation.local.runtime.command` gets, so this
 * module reads `PATH` in no second way - and nothing is reported for a renderer the machine has.
 *
 * The probe that reads a delivery back is asked of `findProbe` in `./export.js`, for the same reason
 * and in the same place: an export refuses a machine it cannot measure a film on, so a person hears
 * it here before they have planned, generated and cut one. Only one of the pair is reported, because
 * one install holds both and a machine with neither has one repair.
 *
 * The pair is reported only for a project that names `local` and has a scene a model makes: a `mock`
 * run asks no model for anything, and a film of footage, cards and silence needs no weights, so a
 * finding about a pair nobody asked for is noise.
 *
 * A `local` project that states no `generation.local` block at all is reported for both absences,
 * because that is the state a project is in from `init` onward - the file names the backend and not
 * the pair, so nothing was ever generated and nothing could be - and a person should read it here
 * rather than from the first scene of a run. Both sentences are `./backends/local.js`'s, taken from
 * the function a refused run uses, so `validate` and a run cannot describe one absence two ways.
 *
 * And nothing is reported for a leaf `validateProject` has already named: a value that is not a
 * string is `generation-local-invalid`, and a person told to fix one field does not need a second
 * line about the same field. What is left is what this function exists for - a project that states
 * where its model and its program are and a machine that does not have them, and a project that
 * states neither.
 *
 * Every finding here says `scope: 'machine'`, which is what keeps a report of this computer apart
 * from a report of the project: a caller reading `--json` can print what its owner has to fix
 * without also asking for three settings this machine has to install.
 *
 * Paths are read the way a run reads them: `model.file` resolves against the project, as every
 * project path does, and both commands go to the one lookup that decides whether a program is there
 * - against the same directory the program is started in.
 */
function machineFindings({ dir, project, storyboard, renderer = DEFAULT_RENDERER }) {
  const findings = [];

  if (findCommand(renderer, { cwd: dir }) === null) {
    findings.push({
      code: 'renderer-missing',
      scope: 'machine',
      command: renderer,
      message:
        `no program ${show(renderer)} is on this machine - preview and export start it, so install ` +
        'it, or name another with --renderer',
    });
  } else if (findProbe({ dir, renderer }) === null) {
    // The probe is reported only for a machine that has the renderer, because the pair is one
    // install: a person told to install two programs is being told the same thing twice, and a
    // machine with neither has one repair. `findProbe` is what an export asks, so the report and the
    // refusal name the same absence rather than two.
    findings.push({
      code: 'renderer-probe-missing',
      scope: 'machine',
      command: PROBE_PROGRAM,
      message:
        `no program ${show(PROBE_PROGRAM)} is on this machine - export reads the film it wrote back ` +
        `before it writes the record, so install it beside ${show(renderer)}, or name one as the ` +
        "renderer's probe",
    });
  }

  if (project?.generation?.video_backend !== LOCAL_NAME) return findings;

  if (!asksForAModel(storyboard)) return findings;

  const local = project.generation.local;
  const { said, unset } = absenceFor({ dir, model: local?.model, runtime: local?.runtime });

  if (said.model !== undefined) {
    const field = 'generation.local.model.file';
    const file = local?.model?.file;
    const missing = unset.includes('model');

    findings.push({
      code: 'generation-model-missing',
      scope: 'machine',
      file: PROJECT_FILE,
      field,
      ...(missing ? {} : { path: file }),
      message: missing
        ? `${LOCAL_NAME}: ${said.model} - a ${LOCAL_NAME} run loads the weights it names, so name ${field}`
        : `${PROJECT_FILE}: ${field} ${show(file)} is not a file - a ${LOCAL_NAME} run loads the weights it names`,
    });
  }

  if (said.runtime !== undefined) {
    const field = 'generation.local.runtime.command';
    const command = local?.runtime?.command;
    const missing = unset.includes('runtime');

    findings.push({
      code: 'generation-runtime-unknown',
      scope: 'machine',
      file: PROJECT_FILE,
      field,
      ...(missing ? {} : { command }),
      message: missing
        ? `${LOCAL_NAME}: ${said.runtime} - a ${LOCAL_NAME} run starts the program it names, so name ${field}`
        : `${PROJECT_FILE}: ${field} ${show(command)} is not a program on this machine - a ` +
          `${LOCAL_NAME} run starts the program it names`,
    });
  }

  return findings;
}

/**
 * How far a scene's length may sit off the frame grid before it is worth a line: an entire frame at any
 * rate a project can state is milliseconds wide, so anything above this is a length no frame holds
 * rather than a float that lands a hair off `frames / fps`.
 */
const GRID_TOLERANCE = 1e-9;

/** The kit file a project draws in, as a report names it: the name a render reads it by. */
const DEFAULT_KIT_FILE = `${BRAND_DIRECTORY}/${DEFAULT_KIT}${KIT_EXTENSION}`;

/**
 * What the kit a project holds would stop: the findings `applyBrand` makes against the frame the project
 * states.
 *
 * A kit is named by convention rather than by path - `brands/default.yaml` is the one a render draws in -
 * so it is read here the way `planRender` reads it, guarded by `listBrandKits`, because a project that
 * wrote no kit has none rather than a fault.
 *
 * This is the register #10 asked for. A card's words are the one thing in a project that stops a render
 * without stopping a read: `brand` and `preview` both refuse an `end_card.text` 29 characters wide in a
 * frame whose widest line holds 20, and `validate` - the verb a person runs before planning, generating
 * and cutting - answered `nothing to report`. The sentence stays `applyBrand`'s own rather than a second
 * copy of it, so three commands cannot describe one card three ways.
 *
 * Two refusals are not findings here. A kit whose blocks are not blocks is what that refusal says, word
 * for word, under a code of this module's - the alternative is a `validate` that throws on a project a
 * person can open and fix. And a project that states no usable frame has already been named by
 * `validateProject`: a second line about one field is noise, the same ruling `machineFindings` makes
 * about a leaf somebody else has named.
 */
function kitFindings({ loaded }) {
  if (listBrandKits({ dir: loaded.dir }).length === 0) return [];

  try {
    return applyBrand({ dir: loaded.dir, name: DEFAULT_KIT }).findings;
  } catch (error) {
    if (error instanceof OverlayError) return [];
    if (error instanceof BrandError) {
      return [
        {
          code: 'brand-kit-invalid',
          file: DEFAULT_KIT_FILE,
          scene: null,
          message: error.message,
        },
      ];
    }
    throw error;
  }
}

/**
 * Scenes whose length no frame sits on: the rounding `assemble` makes, said before the cut is written.
 *
 * `assemble` puts every scene on a whole frame - `framesOf` rounds the storyboard's seconds once, at the
 * rate the cut states - and a length between two frames used to be rounded in silence: the storyboard
 * said 2.567 and the cut held 62 frames, 2.583, with nothing anywhere naming the difference (#9). A cut
 * is a grid of frames, so a length off it is a fact about the project rather than a fault in it, and the
 * finding says what was asked for and what the cut will hold rather than refusing either.
 *
 * The rate is the cut's when there is one - the rate `assemble` will round at - and the project's
 * otherwise, which is the rate a first `assemble` starts from. A project that states no usable rate and a
 * scene that states no length are `validateProject`'s findings already.
 */
function gridFindings({ loaded }) {
  const rate = cutRate(loaded.roughCut) ?? rateOf(loaded.project?.output?.fps);
  if (rate === null) return [];

  const scenes = Array.isArray(loaded.storyboard?.scenes) ? loaded.storyboard.scenes : [];
  const findings = [];

  scenes.forEach((scene, index) => {
    const seconds = scene?.duration_seconds;
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return;

    const frames = framesOf(seconds, rate);
    const drawn = secondsOf(frames, rate);
    if (frames === null || drawn === null || Math.abs(drawn - seconds) <= GRID_TOLERANCE) return;

    const id = sceneLabel(scene, index);
    const held = shownSeconds(frames, rate);

    findings.push({
      code: 'duration-off-grid',
      file: STORYBOARD_FILE,
      scene: id,
      field: 'duration_seconds',
      seconds,
      frames,
      drawn: held,
      message:
        `${STORYBOARD_FILE}: ${id} duration_seconds is ${seconds}s, which is not a whole number of ` +
        `frames at ${rate}fps - the cut holds ${frames} frame${frames === 1 ? '' : 's'}, ${held}s, and ` +
        'rounds the scene by exactly that much',
    });
  });

  return findings;
}

/**
 * Load the project in `dir` and say what stands between it and a run.
 *
 * Returns `{ dir, name, findings, ok, summary }`: the directory as `readProject` resolved it, its
 * last segment - what a line names - the findings unchanged so a caller can read a `code` as well as
 * print a `message`, whether there were none, and the one sentence that closes the report.
 *
 * The order is the one `validateProject` fixed, extended rather than interleaved: the project's own
 * settings, each scene, every media path in the order the files name it, then what the kit the project
 * holds would stop, then the scenes whose length no frame sits on, then what the project's review setting
 * refuses, and then what this machine does not have. Appending is what keeps one copy of that order - a
 * spliced list would be a second.
 * A finding the machine contributed says `scope: 'machine'`; one about the project says nothing,
 * which is this module's spelling of "the project's own" - and a scene a delivery waits on is the
 * project's, which is why `reviewFindings` keeps the register `render.js` uses rather than a shape of
 * its own.
 *
 * `renderer` is the program a render would start, defaulting to the one `src/render.js` defaults to:
 * the command line passes `--renderer` through, so `validate` and the render that follows it look for
 * the same program rather than for two.
 *
 * Throws `ProjectError` when `dir` is not a usable project, for the reason the header gives: a
 * directory the reader cannot hand back has no report to make.
 */
export function validate(dir, { renderer = DEFAULT_RENDERER } = {}) {
  const loaded = readProject(dir);
  const findings = [
    ...validateProject(loaded),
    ...kitFindings({ loaded }),
    ...gridFindings({ loaded }),
    ...reviewFindings({ loaded }),
    ...machineFindings({ ...loaded, renderer }),
  ];

  return {
    dir: loaded.dir,
    name: basename(loaded.dir),
    findings,
    ok: findings.length === 0,
    summary: findings.length === 0 ? 'nothing to report' : plural(findings.length, 'problem'),
  };
}
