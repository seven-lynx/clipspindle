#!/usr/bin/env node
// The command line: one thin adapter over `src/`, and nothing else.
//
// Every verb reads and writes its project through the engine - `init` maps its flags onto
// `initProject`, `plan` onto `planProject`, `validate` onto `validate`, `status` onto `status`,
// `generate` onto `backendFor` and `runJob`, `job` onto `readJob` and `readLog`, `cancel` onto
// `requestCancel`, `assemble` onto `assembleProject`, `timeline` onto `timelineOf` and
// `writeTimeline`, `variant` onto `readVariants`, `recordVariant` and `planVariant`, `brand` onto
// `listBrandKits`, `readBrandKit`, `applyBrand` and `writeBrandKit`, `preview` onto `previewProject`, `export` onto
// `exportProject` - so this file stays short on purpose. The engine is the product, `gui/` is a
// second caller of it, and neither one is a second pipeline.
//
// The verb table is the interface's twin. `gui/server.js` answers the same actions over HTTP -
// project, job, run, cancel, timeline read and write, preview - and each row here reaches the
// function that route reaches, with the same argument. That is what lets a script drive a whole
// project on a machine the interface was never opened on: init, plan, validate, generate, assemble,
// timeline, preview, export.
//
// Exit codes: 0 the verb did its work, 1 it refused for a reason a person can fix (a target that
// already holds files, a template that is not there, a directory that is not a project, a project
// with faults in it, a job that cannot run, an edit the cut cannot honour, a render that failed), 2
// the command line itself did not make sense. The three are kept apart because a script has to tell
// "it did it" from "the project says no" from "you typed it wrong".
//
// `main` is async because three verbs are: `generate` awaits a job, and `preview` and `export` await
// a render. Nothing else about the adapter changes - the engine still reads no `process.argv`.

import { readFileSync } from 'node:fs';

import { AssembleError, assembleProject } from '../src/assemble.js';
import { BackendError } from '../src/backends/index.js';
import { backendFor } from '../src/backends/select.js';
import {
  BRAND_DIRECTORY,
  BrandError,
  applyBrand,
  listBrandKits,
  readBrandKit,
  writeBrandKit,
} from '../src/brand.js';
import {
  EXPORT_FORMATS,
  EXPORTS_DIRECTORY,
  ExportError,
  exportProject,
  previewProject,
} from '../src/export.js';
import { BudgetError, GenerationError } from '../src/generate.js';
import { InitError, initProject } from '../src/init.js';
import { DEFAULT_JOB, JOB_ID, JobError, readJob, runJob } from '../src/jobs.js';
import { requestCancel } from '../src/jobs/cancel.js';
import { LogError, readLog, renderLog } from '../src/logs.js';
import { OverlayError } from '../src/overlays.js';
import { PlanError, planProject } from '../src/planner.js';
import { ProfileError } from '../src/profiles.js';
import {
  ProjectError,
  STORYBOARD_FILE,
  approvalFor,
  readProject,
  sceneLabel,
} from '../src/project.js';
import { DEFAULT_RENDERER, RenderError } from '../src/render.js';
import { render, status } from '../src/status.js';
import { StoryboardError, updateScene } from '../src/storyboard.js';

import { TEMPLATES } from '../src/templates/index.js';
import { TimelineError, timelineOf, writeTimeline } from '../src/timeline.js';
import { validate } from '../src/validate.js';
import { VariantsError, planVariant, readVariants, recordVariant } from '../src/variants.js';
import { YamlError, parse, toValue } from '../src/yaml.js';

/** The command line was wrong: nothing was attempted, so nothing was refused. */
class UsageError extends Error {}

const USAGE = `Usage: clipspindle <command> [options]

Commands:
  init <name>         Create a project: project.yaml, brief.md, the media directories, and a
                      template's storyboard.yaml.
  plan [dir]          Draft storyboard.yaml from the brief in brief.md.
  validate [dir]      Report what stands between a project and a run.
  status [dir]        Name the project, the setting that won in each layer, and each scene's asset.
  generate [dir]      Fill the scenes a job still owes, recording what produced each asset.
  approve [dir] <scene>
                      Approve a scene's asset: record the digest and the size of the file it names.
  job [dir]           Read a job's record and log: its state, its steps and what it tried.
  cancel [dir]        Ask a running job to stop at its next step.
  assemble [dir]      Build edit/rough-cut.yaml from the scenes that have an asset.
  timeline [dir]      Read the cut in film order, or rewrite it with --scenes.
  variant [dir]       Read the alternates edit/variants.yaml holds, apply one with --name, or record
                      one from a patch file with --record.
  brand [dir]         Read the kits brands/ holds - one row per kit with the file it lives in and the
                      blocks it states - apply one to the frame with --name, or write one from a file
                      with --write.
  preview [dir]       Render the cut at preview size, to edit/preview.mp4.
  export [dir]        Render a delivery version of the cut, into exports/.

Every verb that takes [dir] reads the project in this directory when it is left out.

Options:
  --template <name>   init: start from a template rather than a blank project. Templates: ${Object.keys(TEMPLATES).join(', ')}
  --overwrite         plan: replace a storyboard that is already there.
  --job <name>        generate, job, cancel: the run to fill, read or stop. Default: ${DEFAULT_JOB}.
  --max-seconds <n>   generate: refuse a run whose scenes would spend more than this many seconds.
                      Absent: no budget.
  --scenes <list>     timeline: write the cut - the ids in the order the film plays them, each with
                      an optional \`@seconds\` start: "scene-02@4.5,scene-01,scene-03".
  --revision <n>      timeline: the revision of the cut this write replaces - the number the read
                      printed. Absent: a write of a cut that states none, which a cut already
                      rewritten here or by the page is not.
  --name <name>       variant, brand: apply the named alternate, or the named kit to the frame, in
                      memory - its findings, what it moved or placed, and the summary that counts it.
  --record <name>     variant: record an alternate under this name, from the targets --patch names.
  --patch <file>      variant: the YAML file whose block of targets a recorded alternate takes.
  --write <name>      brand: write a kit under this name, from the blocks --file states.
  --file <file>       brand: the YAML file whose blocks a written kit takes.
  --format <name>     export: the delivery to render; naming none delivers the shape project.yaml
                      states. Formats: ${Object.keys(EXPORT_FORMATS).join(', ')}.
  --renderer <cmd>    preview, export, validate: the program that draws the frames - validate reports
                      a machine that does not have it. Default: ${DEFAULT_RENDERER}.
  --json              plan, validate, status, generate, approve, job, assemble, timeline, variant,
                      brand, preview, export: print the report as data rather than as text.
  -h, --help          Print this and stop.

Exit codes: 0 done, 1 refused, 2 usage.`;

/**
 * Split arguments into flags and positional values.
 *
 * A flag takes the next argument as its value unless it carries one with `=`, a flag in `booleans`
 * is on or off and takes none, and a flag the verb does not take is a usage error rather than a value
 * passed on - a typo that silently becomes the default is the expensive kind. The refusal names the
 * verb, because a caller that mistyped a flag needs to be told which command it does not belong to.
 *
 * A flag is matched in the spelling a person types - `max-seconds`, hyphen and all - because that is
 * the spelling a refusal has to print back, and it is read under its camel-case name, because that is
 * how a verb's own code reaches it: `flags.maxSeconds`.
 */
function parseFlags(argv, takes, verb, booleans = []) {
  const flags = {};
  const positionals = [];
  const allowed = [...takes, ...booleans];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
      continue;
    }
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }

    const [raw, inline] = arg.slice(2).split('=');
    if (!allowed.includes(raw)) {
      throw new UsageError(
        allowed.length === 0
          ? `${verb} takes no options; --${raw} is not one`
          : `no --${raw} here; ${verb} takes ${allowed.map((name) => `--${name}`).join(', ')}`,
      );
    }

    const key = raw.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());

    if (booleans.includes(raw)) {
      if (inline !== undefined) {
        throw new UsageError(`--${raw} takes no value; ${verb} reads it as a flag that is on or off`);
      }
      flags[key] = true;
      continue;
    }

    if (inline !== undefined) {
      flags[key] = inline;
      continue;
    }

    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`--${raw} needs a value`);
    flags[key] = value;
    index += 1;
  }

  return { flags, positionals };
}

/** A value as a message shows it: a string quoted, anything else as itself. */
function show(value) {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** Seconds as a person reads them: milliseconds at most, the way `gui/app.js` prints them. */
function seconds(value) {
  return `${Math.round(value * 1000) / 1000}s`;
}

/** One line from the parts that are there, at the two spaces `src/logs.js` writes its own with. */
function line(...parts) {
  return parts
    .filter((part) => part !== null && part !== undefined && part !== '')
    .map(String)
    .join('  ');
}

/**
 * What a run will cost, as the one line printed before it starts.
 *
 * A number the backend did not state is said in words rather than printed as `0`: the fold keeps the
 * absence (`src/generate.js`), and a person reading "no duration stated" knows to ask for one, where
 * "0s" would answer a question nobody asked.
 *
 * `max_seconds` is the budget the invocation stated, and the last clause says what became of it. A
 * budget with no total to hold it against is said rather than dropped: a run that printed nothing
 * about the budget would look like one that was held to it and met it.
 */
function costLine(cost, max_seconds = null) {
  const count = cost.scenes.length === 1 ? 'scene' : 'scenes';
  return line(
    `generate: ${cost.scenes.length} ${count} to fill`,
    cost.duration_seconds === null ? 'no duration stated' : `${seconds(cost.duration_seconds)} estimated`,
    cost.memory_mb === null ? 'no memory stated' : `${cost.memory_mb} MB peak`,
    budgetClause(cost, max_seconds),
  );
}

/** What the budget did, as the last clause of that line, or `null` when the run was given none. */
function budgetClause(cost, max_seconds) {
  if (max_seconds === null) return null;

  return cost.duration_seconds === null
    ? 'no budget applied - no scene stated a cost'
    : `within --max-seconds ${max_seconds}`;
}

/**
 * The refusal a budget under the queue gets, in the words the flag is spelled in.
 *
 * `src/generate.js` states the fact and the two numbers; this adds the flag, which is the command
 * line's vocabulary rather than the engine's, and the one adjustment that is a number rather than
 * an instruction. The total rounded up is the smallest budget that would admit the queue, so a
 * person who follows the sentence is not refused a second time by a fraction.
 */
function budgetRefusal(error) {
  return (
    `${error.message} - raise --max-seconds to ${Math.ceil(error.duration_seconds)} or more, ` +
    'or fill fewer scenes'
  );
}

/**
 * The job a verb was asked for: the name a flag states, or the one a run files itself under.
 *
 * Checked here rather than left to `src/jobs.js`, because a name typed at a prompt is the command
 * line's mistake: the engine answers a name that is not a file name with a `TypeError`, which is how
 * it tells a developer's bug from a project's refusal, and a stack trace is not what a person who
 * mistyped `--job` needs. The pattern is imported from the engine so there is one copy of the rule.
 */
function jobName(flags) {
  const job = flags.job ?? DEFAULT_JOB;
  if (!JOB_ID.test(job)) {
    throw new UsageError(`--job names the record's file - a bare word such as "generate", not ${show(job)}`);
  }
  return job;
}

/**
 * `--max-seconds` as the budget a run is given: whole seconds, or `null` when the flag is absent.
 *
 * Whole seconds because a budget is a decision rather than a measurement, while the total it is held
 * against is a sum of estimates with fractions in it: a budget of 12.5 would refuse a queue of 12.6
 * and admit one of 12.4, which are two runs nobody could tell apart from the number they typed. A
 * budget of `0` is stated rather than read as absent - a person who wants nothing generated on a
 * machine that is busy means exactly that, and the refusal names the scenes it did not fill.
 */
function maxSeconds(flags) {
  const stated = flags.maxSeconds;
  if (stated === undefined) return null;
  if (!/^\d+$/.test(stated)) {
    throw new UsageError(`--max-seconds is a whole number of seconds, not ${show(stated)}`);
  }

  return Number(stated);
}

/**
 * `--scenes` as the list `writeTimeline` takes: ids in film order, each with an optional start.
 *
 * The order of the list is the order of the film, so one flag carries the whole edit; `@4.5` says
 * where a scene begins and an entry without one keeps the time the file already states. A list that
 * does not parse is the command line's mistake rather than the project's, so it is a `UsageError` -
 * the same split `parseFlags` draws for a flag the verb does not take.
 */
function scenesFrom(list) {
  return list.split(',').map((entry) => {
    const [id, start, ...rest] = entry.split('@');

    if (id.trim() === '' || rest.length > 0) {
      throw new UsageError(`--scenes: ${show(entry)} is not "scene-id" or "scene-id@seconds"`);
    }

    if (start === undefined) return { id: id.trim() };

    const at = Number(start);
    if (start.trim() === '' || !Number.isFinite(at) || at < 0) {
      throw new UsageError(`--scenes: ${show(entry)} states no start a film can begin at`);
    }

    return { id: id.trim(), start_seconds: at };
  });
}

/**
 * `--revision` as the number a write names: the revision the read printed, and not a guess at one.
 *
 * A value that is not a whole revision is the command line's mistake rather than the project's, so
 * it is a `UsageError` - the split `scenesFrom` draws for a list that does not parse. Absent stays
 * absent: a write of a cut that states no revision names none.
 */
function revisionFrom(stated) {
  if (stated === undefined) return undefined;

  const revision = Number(stated);
  if (!/^\d+$/.test(stated) || revision < 1) {
    throw new UsageError(`--revision is the number the read printed, a whole one from 1, not ${show(stated)}`);
  }

  return revision;
}

/**
 * The patch a `--patch` file states, read with the same reader the project's own files go through.
 *
 * A file the YAML subset will not read is the person's file rather than the project's, and it is
 * still a refusal rather than a stack trace: the `YamlError` leaves as a `VariantsError` naming the
 * path, which `REFUSALS` holds, so the run exits 1 and the sentence carries the line number. A path
 * that is not there is the other mistake - a path typed at a prompt is the command line's - so that
 * one is a `UsageError` naming the flag, the split `jobName` draws for `--job`. An empty file parses
 * to `null`, and `recordVariant` is what refuses it, in its own words.
 */
function patchFrom(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new UsageError(`--patch names the file a variant is read from - there is no ${show(path)}`);
    }
    throw error;
  }

  try {
    return text.trim() === '' ? null : toValue(parse(text));
  } catch (error) {
    if (error instanceof YamlError) throw new VariantsError(`${show(path)}: ${error.message}`, error);
    throw error;
  }
}

/**
 * The kit a `--file` states, read with the same reader the project's own files go through.
 *
 * The split is `patchFrom`'s, for its reason: a file the YAML subset will not read is the person's
 * file rather than the project's, so the `YamlError` leaves as a `BrandError` naming the path, which
 * `REFUSALS` holds - the run exits 1 and the sentence carries the line number. A path that is not
 * there is the other mistake, so that one is a `UsageError` naming the flag. An empty file parses to
 * `null`, and `writeBrandKit` is what refuses it, in `checked`'s own words.
 */
function kitFrom(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new UsageError(`--file names the file a kit is read from - there is no ${show(path)}`);
    }
    throw error;
  }

  try {
    return text.trim() === '' ? null : toValue(parse(text));
  } catch (error) {
    if (error instanceof YamlError) throw new BrandError(`${show(path)}: ${error.message}`, error);
    throw error;
  }
}

/**
 * `recordVariant`, with the one refusal the engine leaves to a caller turned into one a person can act
 * on.
 *
 * A field no edit may change is a `TypeError` inside `src/variants.js`, because that is how the engine
 * tells a developer's bug from a project's refusal - and a patch is a file a person wrote, so the
 * sentence has to reach them under `VariantsError` and exit 1 rather than as a stack trace. The engine
 * keeps its `TypeError`; the adapter is where a written file stops being a developer's argument.
 */
function recordAlternate({ dir, name, patch }) {
  try {
    return recordVariant({ dir, name, patch });
  } catch (error) {
    if (error instanceof TypeError) throw new VariantsError(error.message, error);
    throw error;
  }
}

/**
 * The revision a cut states, as the line that prints it - and nothing when the file states none,
 * which is a cut written before the key or one `assemble` rebuilt from the assets.
 */
function revisionNote(timeline) {
  return timeline.revision === null ? '' : `, revision ${timeline.revision}`;
}

/**
 * The cut as a person reads it: the file, how long it runs, and a row per scene in film order.
 *
 * The read and the write print the same rows - a written timeline is a read one with a "written"
 * line in front - so the two cannot describe the same file two ways. An entry the file holds and
 * this page cannot draw is printed with the reason `src/timeline.js` gave, and the storyboard's
 * scenes the cut does not hold are named last, because those are the ones a re-assemble would place.
 */
function timelineRows(timeline) {
  const count = timeline.scenes.length === 1 ? 'scene' : 'scenes';

  return [
    timeline.scenes.length === 0
      ? `${timeline.relative}: no scene yet - assemble the project first`
      : `${timeline.relative}: ${timeline.scenes.length} ${count}, ${seconds(timeline.duration_seconds)}${revisionNote(timeline)}`,
    ...timeline.scenes.map(
      (scene, index) =>
        `  ${line(String(index + 1), scene.id, seconds(scene.start_seconds), seconds(scene.duration_seconds), scene.transition_in, scene.type)}`,
    ),
    ...timeline.skipped.map((scene) => `  ${line(scene.id, scene.reason)}`),
    ...(timeline.unplaced.length === 0
      ? []
      : [`  ${line('unplaced', `${timeline.unplaced.join(', ')} - assemble places a scene whose asset is there`)}`]),
  ];
}

/**
 * The alternates a project holds, as a person reads them: the file, and a row per variant naming the
 * targets it changes.
 *
 * A project with no variants file prints the state rather than a heading over nothing, because
 * `readVariants` reports that as a state and not a fault. The names are padded because a variant is a
 * word a person types back into a flag, and a column of them is the list to type from.
 */
function variantRows(report) {
  const names = Object.keys(report.variants);

  if (names.length === 0) {
    return [`${report.relative}: no variant yet - a project records one when it wants a second reading of a scene`];
  }

  const count = names.length === 1 ? 'variant' : 'variants';
  const width = names.reduce((widest, name) => Math.max(widest, name.length), 0);

  return [
    `${report.relative}: ${names.length} ${count}`,
    ...names.map((name) => `  ${name.padEnd(width)}  ${Object.keys(report.variants[name]).join(', ')}`),
  ];
}

/**
 * The alternate a flag applied, as a person reads it: every target the storyboard no longer holds, a
 * row per field that moved, and the sentence `planVariant` closes with.
 *
 * The order is `validate`'s - findings' messages first, then the rows, then the summary - because a
 * variant that only mostly applied has to be met by the problem before the count of what it did. The
 * row pairs are the same shape `timeline` prints, so a scene and a field read the same everywhere.
 */
function variantPlan(planned) {
  return [
    ...planned.findings.map((finding) => finding.message),
    ...planned.changes.map((change) => `  ${line(change.scene, change.field)}`),
    planned.summary,
  ];
}

/**
 * The kits a project holds, as a person reads them: one row per kit naming the file it lives in and
 * the blocks that kit states.
 *
 * A project with no `brands/` prints the state rather than a heading over nothing, because
 * `listBrandKits` answers an empty list there and not a fault - the ruling `variantRows` follows. The
 * rows keep the order the listing gives them and the names are padded, because a kit is a word a
 * person types back into `--name` and a column of them is the list to type from.
 */
function brandRows(kits) {
  if (kits.length === 0) {
    return [`${BRAND_DIRECTORY}/: no brand kit yet - a project keeps one when it wants the colours, logo and fonts drawn by name`];
  }

  const count = kits.length === 1 ? 'kit' : 'kits';
  const width = kits.reduce((widest, kit) => Math.max(widest, kit.name.length), 0);

  return [
    `${BRAND_DIRECTORY}/: ${kits.length} ${count}`,
    ...kits.map(
      (kit) => `  ${kit.name.padEnd(width)}  ${kit.relative}  ${Object.keys(kit.kit).join(', ')}`,
    ),
  ];
}

/**
 * The end card as one row: the words it says, the lines they fill, the rectangle they are drawn in,
 * and how long it is held.
 *
 * A card with no words says so rather than printing `"null"`, and a card that does not fit states no
 * rectangle because there is none - the finding that follows is where a reader learns why.
 */
function cardRow(card) {
  const rect =
    card.rect === null ? null : `rect ${card.rect.x},${card.rect.y} ${card.rect.width}x${card.rect.height}`;
  const held = card.held_seconds === null ? null : `held ${seconds(card.held_seconds)}`;

  return line(
    'end_card',
    card.text === null ? 'no words' : show(card.text),
    card.lines.length === 0 ? null : `lines ${card.lines.length}`,
    rect,
    held,
  );
}

/**
 * A kit applied to a frame, as a person reads it: a row per colour role the kit states, the logo and
 * each font with the file it names, the end card's words and the rectangle they were placed in, then
 * every finding's own sentence and the `summary` that counts what it did.
 *
 * A row is only ever something the file states. Absence is already a fact in the `summary` - `summarise`
 * says `no logo` and `no end card` - so nothing is invented for a field the kit left out, and a reader
 * is never sent looking for a rectangle that was never placed. The `relative` heads the block the way
 * `variantRows` heads its own, and the pairs sit at the two spaces `timeline` prints, so a kit, a cut
 * and a variant read the same everywhere.
 */
function brandPlan(applied) {
  const rows = [
    `${applied.relative}: ${applied.name}`,
    ...Object.entries(applied.colors).map(([role, value]) => `  ${line(`colors.${role}`, value)}`),
  ];

  if (applied.logo !== null) rows.push(`  ${line('logo', applied.logo.path, applied.logo.presence)}`);

  applied.fonts.forEach((font, index) => {
    rows.push(`  ${line(`fonts[${index}]`, font.family, font.path, font.presence)}`);
  });

  if (applied.end_card !== null) rows.push(`  ${cardRow(applied.end_card)}`);

  // The findings keep the order `applyBrand` reports them in - the colours, the logo, each font, the
  // card - so one change in a kit moves one line rather than shuffling the report.
  return [...rows, ...applied.findings.map((finding) => finding.message), applied.summary];
}

/** The verbs a caller may name, and what each does with the arguments after it. */
const COMMANDS = {
  init: {
    summary: 'Create a project: project.yaml, brief.md, the media directories, and a template\'s storyboard.yaml.',
    run(argv) {
      const { flags, positionals } = parseFlags(argv, ['template'], 'init');
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length !== 1) {
        throw new UsageError('init takes one name: the directory to create');
      }

      const made = initProject({
        name: positionals[0],
        cwd: process.cwd(),
        template: flags.template ?? null,
      });

      const from = made.template === null ? '' : ` from the ${made.template} template`;
      process.stdout.write(
        [
          `Created "${made.title}" in ${made.dir}${from}`,
          ...made.files.map((file) => `  ${file}`),
          ...made.directories.map((dir) => `  ${dir}/`),
          '',
        ].join('\n'),
      );
      return 0;
    },
  },
  plan: {
    summary: 'Draft storyboard.yaml from the brief in brief.md.',
    run(argv) {
      const { flags, positionals } = parseFlags(argv, [], 'plan', ['json', 'overwrite']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('plan takes at most one directory: the project to plan');
      }

      const planned = planProject({
        dir: positionals[0] ?? process.cwd(),
        overwrite: flags.overwrite === true,
      });

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(planned, null, 2)}\n`);
        return 0;
      }

      // The scenes are the report: one line each, in the order they will play, so a person can see
      // what the brief became before opening the file. The closing line says what to do next in
      // words that stay true - the storyboard is text, and nothing has been generated yet.
      const width = planned.scenes.reduce((widest, scene) => Math.max(widest, scene.id.length), 0);
      const count = planned.scenes.length;

      process.stdout.write(
        [
          `${planned.overwritten ? 'Replanned' : 'Planned'} ${count} ${count === 1 ? 'scene' : 'scenes'} in ${planned.path}`,
          ...planned.scenes.map(
            (scene) =>
              `  ${scene.id.padEnd(width)}  ${String(scene.duration_seconds).padStart(2)}s  ` +
              `${scene.visual.type}  ${scene.visual.status}`,
          ),
          '',
          `${planned.relative} is text: edit it before anything is generated.`,
          '',
        ].join('\n'),
      );
      return 0;
    },
  },
  validate: {
    summary: 'Report what stands between a project and a run.',
    run(argv) {
      const { flags, positionals } = parseFlags(argv, ['renderer'], 'validate', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('validate takes at most one directory: the project to check');
      }

      // The report is data, so the lines below are the whole of the presentation: one message per
      // finding, in the order `validateProject` fixed and this module extended, and the sentence
      // that closes it. A clean project prints only that sentence, which is what one line means
      // here. `--json` prints the object itself, codes and all, which is what a script reads when it
      // wants to know which finding it is rather than read a sentence about it - and the exit code
      // is the verdict either way. `--renderer` is the same flag `preview` and `export` take, so the
      // program this report looks for is the one the next verb will start.
      const report = validate(positionals[0] ?? process.cwd(), {
        renderer: flags.renderer ?? DEFAULT_RENDERER,
      });

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
        return report.ok ? 0 : 1;
      }

      process.stdout.write(
        [...report.findings.map((finding) => finding.message), `${report.name}: ${report.summary}`, ''].join('\n'),
      );
      return report.ok ? 0 : 1;
    },
  },
  status: {
    summary: 'Name the project, the setting that won in each layer, and each scene\'s asset.',
    run(argv) {
      const { flags, positionals } = parseFlags(argv, [], 'status', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('status takes at most one directory: the project to describe');
      }

      // Status reports rather than judges, so the exit code is 0 once there is a report: `validate`
      // is the verb that turns a finding into a refusal. `--json` prints the object itself, which is
      // why the text below is a rendering of it and not a second pass over the project.
      const report = status(positionals[0] ?? process.cwd());

      process.stdout.write(flags.json ? `${JSON.stringify(report, null, 2)}\n` : `${render(report)}\n`);
      return 0;
    },
  },
  generate: {
    summary: 'Fill the scenes a job still owes, recording what produced each asset.',
    async run(argv) {
      const { flags, positionals } = parseFlags(argv, ['job', 'max-seconds'], 'generate', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('generate takes at most one directory: the project to fill');
      }

      const job = jobName(flags);
      const budget = maxSeconds(flags);
      const loaded = readProject(positionals[0] ?? process.cwd());

      // The backend a project asks for is one of its settings, and this is the read `runJob` makes
      // anyway: the selector turns the word `project.yaml` states into the object a run needs, so
      // this verb and the interface's `POST /api/job` hand `runJob` the same backend.
      const backend = backendFor(loaded.project, { dir: loaded.dir });

      let run;
      try {
        run = await runJob({
          dir: loaded.dir,
          backend,
          job,
          max_seconds: budget,
          // Printed as the fold lands rather than above the summary below: the point of a cost is
          // knowing it while the run can still be called off. `--json` prints the same numbers from the
          // report instead, so a caller reading data does not have to parse a line of prose.
          onCost: flags.json ? null : (cost) => process.stdout.write(`${costLine(cost, budget)}\n`),
        });
      } catch (error) {
        // A queue the budget cannot cover is the invocation's mistake rather than the project's, so
        // it is the code a flag gets and the sentence names the flag to raise. Nothing ran: the
        // refusal comes before the lock, the record and the first scene. `--json` carries it as a
        // finding instead of a sentence, so a script reads a code and the two numbers - and gets no
        // usage dump after it, which is not data.
        if (!(error instanceof BudgetError)) throw error;

        const finding = {
          code: 'generate-budget-exceeded',
          duration_seconds: error.duration_seconds,
          max_seconds: error.max_seconds,
          message: budgetRefusal(error),
        };

        if (flags.json) {
          process.stdout.write(`${JSON.stringify({ ok: false, findings: [finding] }, null, 2)}\n`);
          return 2;
        }

        throw new UsageError(finding.message);
      }

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(run, null, 2)}\n`);
        return 0;
      }

      // One line per step, the state the record closed in, and the two files a later run or a
      // person reading the history reaches for. A run that owed nothing writes nothing, so there is
      // no path to name and the first line says so.
      const made = run.steps.filter((step) => step.state === 'done').length;
      const count = run.steps.length === 1 ? 'step' : 'steps';

      process.stdout.write(
        [
          run.state === null
            ? `${job}: nothing owed`
            : `${job}: ${run.state} - ${made} of ${run.steps.length} ${count} made`,
          ...run.steps.map((step) => `  ${line(step.id, step.state, step.backend, step.model, step.reason)}`),
          ...(run.path === null ? [] : [`  ${run.relative}`, `  ${run.log}`]),
          '',
        ].join('\n'),
      );
      return 0;
    },
  },
  approve: {
    summary: "Approve a scene's asset: the file it names, recorded as the digest and the size it has.",
    run(argv) {
      const { flags, positionals } = parseFlags(argv, [], 'approve', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 2) {
        throw new UsageError(
          'approve takes a scene id, and a directory before it: the scene whose asset a person has looked at',
        );
      }

      // One positional is the scene in the project this directory holds, two are that scene in the
      // directory named first - the order every other verb reads its arguments in.
      const [first, second] = positionals;
      const scene = second ?? first;
      if (scene === undefined) {
        throw new UsageError('approve takes a scene id: the scene whose asset a person has looked at');
      }

      // The write records the two numbers itself, so what is left for this verb is the one case it
      // should not make: a scene with no file to approve. Reading first keeps a refusal from leaving a
      // `ready` line behind, and a scene the storyboard does not hold is left to `updateScene`, which
      // names the ids the file really carries.
      const dir = second === undefined ? process.cwd() : first;
      const loaded = readProject(dir);
      const held = (loaded.storyboard?.scenes ?? []).find((entry, index) => sceneLabel(entry, index) === scene);

      if (held !== undefined && approvalFor(dir, held?.visual?.source) === null) {
        throw new StoryboardError(
          `${STORYBOARD_FILE}: ${scene} names no media - there is nothing to approve; set visual.source, ` +
            'or import the file first',
        );
      }

      const approved = updateScene(dir, scene, { 'visual.status': 'ready' });

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(approved, null, 2)}\n`);
        return 0;
      }

      process.stdout.write(
        `approved: ${approved.scene} - ${approved.approval.digest}, ${approved.approval.bytes} bytes\n`,
      );
      return 0;
    },
  },
  job: {
    summary: "Read a job's record and log: its state, its steps and what it tried.",
    run(argv) {
      const { flags, positionals } = parseFlags(argv, ['job'], 'job', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('job takes at most one directory: the project to read');
      }

      // The project is read first for the reason every verb reads it: a directory that is not a
      // project is a refusal, not an answer that happens to be empty. The object printed as data is
      // the one `GET /api/job` answers with, so the two surfaces describe a run the same way.
      const loaded = readProject(positionals[0] ?? process.cwd());
      const job = jobName(flags);
      const state = {
        job,
        defaultJob: DEFAULT_JOB,
        record: readJob({ dir: loaded.dir, job }),
        log: readLog({ dir: loaded.dir, job }),
      };

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(state, null, 2)}\n`);
        return 0;
      }

      const steps = Array.isArray(state.record?.steps) ? state.record.steps : [];
      const made = steps.filter((step) => step.state === 'done').length;
      const count = steps.length === 1 ? 'step' : 'steps';

      process.stdout.write(
        [
          state.record === null
            ? `${job}: no run yet`
            : `${job}: ${state.record.state} - ${made} of ${steps.length} ${count} made`,
          ...steps.map((step) => `  ${line(step.id, step.state, step.backend, step.model, step.reason)}`),
          ...(state.log.length === 0 ? [] : ['', renderLog(state.log).trimEnd()]),
          '',
        ].join('\n'),
      );
      return 0;
    },
  },
  cancel: {
    summary: 'Ask a running job to stop at its next step.',
    run(argv) {
      const { flags, positionals } = parseFlags(argv, ['job'], 'cancel');
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('cancel takes at most one directory: the project whose job should stop');
      }

      // The request is the marker file `src/jobs/cancel.js` writes, so this answers long before the
      // run ends and the run it names may be a different process - which is the whole point of a
      // marker. The project is still read first, so a mistyped directory refuses instead of
      // scattering markers outside a project.
      const job = jobName(flags);
      const loaded = readProject(positionals[0] ?? process.cwd());
      const asked = requestCancel({ dir: loaded.dir, job });

      process.stdout.write(`${asked.relative} written - the run stops at its next step\n`);
      return 0;
    },
  },
  assemble: {
    summary: 'Build edit/rough-cut.yaml from the scenes that have an asset.',
    run(argv) {
      const { flags, positionals } = parseFlags(argv, [], 'assemble', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('assemble takes at most one directory: the project to cut');
      }

      const cut = assembleProject({ dir: positionals[0] ?? process.cwd() });

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(cut, null, 2)}\n`);
        return 0;
      }

      const count = cut.scenes.length === 1 ? 'scene' : 'scenes';

      process.stdout.write(
        [
          cut.path === null
            ? 'assemble: no scene has an asset yet'
            : `${cut.relative}: ${cut.scenes.length} ${count}, ${seconds(cut.duration_seconds)}`,
          ...cut.scenes.map(
            (scene, index) =>
              `  ${line(String(index + 1), scene.id, seconds(scene.start_seconds), seconds(scene.duration_seconds), scene.transition_in, scene.path)}`,
          ),
          ...cut.skipped.map((scene) => `  ${line(scene.id, scene.reason)}`),
          ...(cut.dropped.length === 0 ? [] : [`  ${line('dropped', cut.dropped.join(', '))}`]),
          '',
        ].join('\n'),
      );

      // A cut nothing was placed in is the project saying no rather than the verb failing: the
      // skipped lines are the report, and a script that asked for a cut has to tell that from a cut
      // it can preview. Measured on the file, not on the reason: an empty cut writes nothing.
      return cut.path === null ? 1 : 0;
    },
  },
  timeline: {
    summary: 'Read the cut in film order, or rewrite it with --scenes.',
    run(argv) {
      const { flags, positionals } = parseFlags(argv, ['scenes', 'revision'], 'timeline', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('timeline takes at most one directory: the project whose cut is read or written');
      }

      const dir = positionals[0] ?? process.cwd();

      // No `--scenes` is the read: the cut as the file states it, in the order it plays. `--scenes`
      // is the write: the ids as the film should play them, which `writeTimeline` refuses in the
      // file's own words when the cut cannot honour the edit - an id it does not hold, a scene
      // twice, a start no film can begin at.
      if (flags.scenes === undefined) {
        const timeline = timelineOf({ dir });

        if (flags.json) {
          process.stdout.write(`${JSON.stringify(timeline, null, 2)}\n`);
          return 0;
        }

        process.stdout.write(`${timelineRows(timeline).join('\n')}\n`);
        return 0;
      }

      const written = writeTimeline({
        dir,
        scenes: scenesFrom(flags.scenes),
        revision: revisionFrom(flags.revision),
      });

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(written, null, 2)}\n`);
        return 0;
      }

      const count = written.scenes.length === 1 ? 'scene' : 'scenes';

      process.stdout.write(
        [
          `${written.relative}: written - ${written.scenes.length} ${count}, ${seconds(written.duration_seconds)}${revisionNote(written)}`,
          ...timelineRows(written).slice(1),
          ...(written.dropped.length === 0 ? [] : [`  ${line('dropped', written.dropped.join(', '))}`]),
          '',
        ].join('\n'),
      );
      return 0;
    },
  },
  variant: {
    summary: 'Read the alternates edit/variants.yaml holds, apply one with --name, or record one with --record.',
    run(argv) {
      const { flags, positionals } = parseFlags(argv, ['name', 'record', 'patch'], 'variant', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('variant takes at most one directory: the project whose alternates are read');
      }

      const dir = positionals[0] ?? process.cwd();

      // One flag does one thing, and recording is the pair: `--record` without a file has nothing to
      // read, `--patch` without a name records nothing, and `--name` applies rather than writes - so a
      // line asking for two of them is refused before any of it is attempted, the way `parseFlags`
      // refuses a flag the verb does not take. Neither check opens a file: a mistyped line costs no I/O.
      if (flags.record !== undefined && flags.patch === undefined) {
        throw new UsageError('--record names the alternate a patch is recorded as; --patch says which file');
      }
      if (flags.patch !== undefined && flags.record === undefined) {
        throw new UsageError('--patch is the file --record reads - a patch records nothing without a name');
      }
      if (flags.record !== undefined && flags.name !== undefined) {
        throw new UsageError('variant applies an alternate with --name or records one with --record, never both');
      }

      // Recording is the one thing this verb writes, and the write is the engine's: the patch is the
      // block `edit/variants.yaml` holds, so `recordVariant` merges it and this row prints the file it
      // landed in - the "written" line `timeline --scenes` prints, for the same reason.
      if (flags.record !== undefined) {
        const written = recordAlternate({ dir, name: flags.record, patch: patchFrom(flags.patch) });

        if (flags.json) {
          process.stdout.write(`${JSON.stringify(written, null, 2)}\n`);
          return 0;
        }

        process.stdout.write(
          `${written.relative}: written - ${written.name} changes ${written.targets.join(', ')}\n`,
        );
        return 0;
      }

      // Without `--name` the verb reads the file; with it the verb applies one alternate and prints
      // what moved. Both readings are the engine's - `readVariants` decides what a variant is, and
      // `planVariant` decides what applying one means, including that nothing is written - so this row
      // adds the two ways of printing a report and the exit code, which is what `timeline` adds too.
      if (flags.name === undefined) {
        const report = readVariants({ dir });

        process.stdout.write(
          flags.json ? `${JSON.stringify(report, null, 2)}\n` : `${variantRows(report).join('\n')}\n`,
        );
        return 0;
      }

      const planned = planVariant({ dir, name: flags.name });

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(planned, null, 2)}\n`);
        return planned.ok ? 0 : 1;
      }

      // The exit code is the verdict, the way it is for `validate`: the alternates that still name a
      // scene apply, so the report is worth printing, and a script reading the code still learns that
      // this variant did not apply whole.
      process.stdout.write(`${variantPlan(planned).join('\n')}\n`);
      return planned.ok ? 0 : 1;
    },
  },
  brand: {
    summary: 'Read the kits brands/ holds, apply one to the frame with --name, or write one with --write.',
    run(argv) {
      const { flags, positionals } = parseFlags(argv, ['name', 'write', 'file'], 'brand', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('brand takes at most one directory: the project whose kits are read');
      }

      const dir = positionals[0] ?? process.cwd();

      // One flag does one thing, and writing a kit is the pair: `--write` without a file has nothing to
      // read, `--file` without a name writes nothing, and `--name` applies rather than writes - so a line
      // asking for two of them is refused before any of it is attempted, the way `parseFlags` refuses a
      // flag the verb does not take. None of the three opens a file: a mistyped line costs no I/O.
      if (flags.write !== undefined && flags.file === undefined) {
        throw new UsageError('--write names the kit a file is written as; --file says which file');
      }
      if (flags.file !== undefined && flags.write === undefined) {
        throw new UsageError('--file is the kit --write writes - a file writes nothing without a name');
      }
      if (flags.write !== undefined && flags.name !== undefined) {
        throw new UsageError('brand applies a kit with --name or writes one with --write, never both');
      }

      // Writing is the one thing this verb writes, and the write is the engine's: the file is the block
      // `brands/<name>.yaml` holds, so `writeBrandKit` orders it and this row prints the file it landed
      // in - the "written" line `timeline --scenes` and `variant --record` print, for the same reason.
      if (flags.write !== undefined) {
        const written = writeBrandKit({ dir, name: flags.write, kit: kitFrom(flags.file) });

        if (flags.json) {
          process.stdout.write(`${JSON.stringify(written, null, 2)}\n`);
          return 0;
        }

        process.stdout.write(`${written.relative}: written - ${written.name}\n`);
        return 0;
      }

      // Which kits there are is `listBrandKits`' answer and what each one states is `readBrandKit`'s,
      // so the rows and the `--json` report are the engine's own over the same files: this row adds
      // the padding and the exit code, the way `variant` adds them to `readVariants`. Nothing on this
      // path writes - the one write is the `--write` branch above.
      if (flags.name === undefined) {
        const kits = listBrandKits({ dir }).map((name) => readBrandKit({ dir, name }));

        process.stdout.write(
          flags.json ? `${JSON.stringify(kits, null, 2)}\n` : `${brandRows(kits).join('\n')}\n`,
        );
        return 0;
      }

      // `applyBrand` reads the project, opens the kit and places its card in the frame the project
      // states - one kit, applied in memory, so a second export size asks again rather than making a
      // second kit. The exit code is the verdict, the way it is for `validate` and `variant`: the
      // report is worth printing either way, and a script reading the code still learns that something
      // in this kit kept a renderer from drawing all of it.
      const applied = applyBrand({ dir, name: flags.name });

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(applied, null, 2)}\n`);
        return applied.ok ? 0 : 1;
      }

      process.stdout.write(`${brandPlan(applied).join('\n')}\n`);
      return applied.ok ? 0 : 1;
    },
  },
  preview: {
    summary: 'Render the cut at preview size, to edit/preview.mp4.',
    async run(argv) {
      const { flags, positionals } = parseFlags(argv, ['renderer'], 'preview', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('preview takes at most one directory: the project to preview');
      }

      // `previewTimeline` in `src/timeline.js` is this call with the default renderer, so the
      // preview a page watches through `POST /api/preview` and the one a script renders are the
      // same function over the same cut - and neither writes a delivery record.
      const preview = await previewProject({
        dir: positionals[0] ?? process.cwd(),
        renderer: flags.renderer ?? DEFAULT_RENDERER,
      });

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(preview, null, 2)}\n`);
        return 0;
      }

      process.stdout.write(
        `preview: ${preview.relative} - ${seconds(preview.duration_seconds)}, ${preview.bytes} bytes\n`,
      );
      return 0;
    },
  },
  export: {
    summary: 'Render a delivery version of the cut, into exports/.',
    async run(argv) {
      const { flags, positionals } = parseFlags(argv, ['format', 'renderer'], 'export', ['json']);
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('export takes at most one directory: the project to deliver');
      }

      // The format is the engine's closed list rather than one repeated here, so a name no export
      // can fill is refused with the names there are by `assertFormat` - the sentence the
      // interface's 400 carries for the same mistake. Naming none is not a default of this file's:
      // the delivery follows the shape the project states, and `exportProject` is where that is read.
      const exported = await exportProject({
        dir: positionals[0] ?? process.cwd(),
        format: flags.format ?? null,
        renderer: flags.renderer ?? DEFAULT_RENDERER,
      });

      if (flags.json) {
        process.stdout.write(`${JSON.stringify(exported, null, 2)}\n`);
        return 0;
      }

      process.stdout.write(
        [
          `${exported.relative} - ${seconds(exported.record.duration_seconds)}, ${exported.aspect_ratio}`,
          `  ${EXPORTS_DIRECTORY}/${exported.name}.yaml`,
          ...(exported.captions === null ? [] : [`  ${exported.captions}`]),
          '',
        ].join('\n'),
      );
      return 0;
    },
  },
};

/**
 * The engine's own refusals: each carries a sentence the person who owns the project can act on, so
 * the exit code says "the project says no" and stderr says which one. Anything else is a bug in this
 * file and is left to throw - the split `gui/server.js` draws between a 400 and a 500.
 */
const REFUSALS = [
  AssembleError,
  BackendError,
  BrandError,
  ExportError,
  GenerationError,
  InitError,
  JobError,
  LogError,
  OverlayError,
  PlanError,
  ProfileError,
  ProjectError,
  RenderError,
  StoryboardError,
  TimelineError,
  VariantsError,
];

/** Run one command line, returning the exit code rather than throwing at the caller. */
async function main(argv) {
  const [verb, ...rest] = argv;

  if (verb === undefined || verb === '-h' || verb === '--help') {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  if (!Object.hasOwn(COMMANDS, verb)) {
    process.stderr.write(`clipspindle: no command "${verb}"\n\n${USAGE}\n`);
    return 2;
  }

  try {
    // Awaited because three verbs are async - `generate` runs a job, `preview` and `export` render -
    // and one `await` on a number is the same number.
    return await COMMANDS[verb].run(rest);
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`clipspindle: ${error.message}\n\n${USAGE}\n`);
      return 2;
    }
    if (REFUSALS.some((Kind) => error instanceof Kind)) {
      process.stderr.write(`clipspindle: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

// Top-level await, so a script that reads `$?` gets the verb's own answer - including the answer of
// a run or a render that is still finishing when the line is read.
process.exitCode = await main(process.argv.slice(2));
