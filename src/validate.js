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
// The sentences of the report live here rather than in a caller, so the command line and a future
// GUI say the same thing about the same project - the reason every finding already carries a
// `message` a caller prints verbatim.
//
// This module reads no flag and no working directory of its own. The CLI names the directory it was
// asked about, a future GUI names its own, and `src/` stays the product both of them call.

import { basename, resolve } from 'node:path';

import { BACKEND_NAME as LOCAL_NAME, findCommand, isFile } from './backends/local.js';
import { PROBE_PROGRAM, findProbe, reviewFindings } from './export.js';
import { PROJECT_FILE, readProject, validateProject } from './project.js';
import { DEFAULT_RENDERER } from './render.js';

/** A count a person reads: `1 problem`, `3 problems`. */
const plural = (value, word) => `${value} ${value === 1 ? word : `${word}s`}`;

/** A value as a message shows it: a string quoted, anything else as itself. */
function show(value) {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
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
 * The pair is reported only for a project that names `local`: a `mock` run asks no model for
 * anything, and a finding about weights nobody asked for is noise. Nothing is reported for a `local`
 * project that states no `generation.local` block at all, because that refusal belongs to
 * `backendFor` - saying it here as well would be one refusal too many for one repair.
 *
 * And nothing is reported for a leaf `validateProject` has already named: a value that is not a
 * string is `generation-local-invalid`, and a person told to fix one field does not need a second
 * line about the same field. What is left is the case this function exists for - a project that
 * states where its model and its program are, and a machine that does not have them.
 *
 * Every finding here says `scope: 'machine'`, which is what keeps a report of this computer apart
 * from a report of the project: a caller reading `--json` can print what its owner has to fix
 * without also asking for three settings this machine has to install.
 *
 * Paths are read the way a run reads them: `model.file` resolves against the project, as every
 * project path does, and both commands go to the one lookup that decides whether a program is there
 * - against the same directory the program is started in.
 */
function machineFindings({ dir, project, renderer = DEFAULT_RENDERER }) {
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

  const local = project.generation.local;

  const file = local?.model?.file;
  if (typeof file === 'string' && file !== '' && !isFile(resolve(dir, file))) {
    findings.push({
      code: 'generation-model-missing',
      scope: 'machine',
      file: PROJECT_FILE,
      field: 'generation.local.model.file',
      path: file,
      message:
        `${PROJECT_FILE}: generation.local.model.file ${show(file)} is not a file - ` +
        `a ${LOCAL_NAME} run loads the weights it names`,
    });
  }

  const command = local?.runtime?.command;
  if (typeof command === 'string' && command !== '' && findCommand(command, { cwd: dir }) === null) {
    findings.push({
      code: 'generation-runtime-unknown',
      scope: 'machine',
      file: PROJECT_FILE,
      field: 'generation.local.runtime.command',
      command,
      message:
        `${PROJECT_FILE}: generation.local.runtime.command ${show(command)} is not a program on ` +
        `this machine - a ${LOCAL_NAME} run starts the program it names`,
    });
  }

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
 * settings, each scene, every media path in the order the files name it, then what the project's
 * review setting refuses, and then what this machine does not have. Appending is what keeps one copy
 * of that order - a spliced list would be a second.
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
