#!/usr/bin/env node
// The command line: one thin adapter over `src/`, and nothing else.
//
// Every verb reads and writes its project through the engine - `init` maps its flags onto
// `initProject`, `plan` onto `planProject`, `validate` onto `validate`, `status` onto `status` - so
// this file stays short on purpose. The engine is the product, a future GUI is a second caller of it,
// and neither one is a second pipeline.
//
// Exit codes: 0 the verb did its work, 1 it refused for a reason a person can fix (a target that
// already holds files, a template that is not there, a directory that is not a project, a project
// with faults in it), 2 the command line itself did not make sense. The three are kept apart
// because a script has to tell "the project says no" from "you typed it wrong".

import { InitError, initProject } from '../src/init.js';
import { PlanError, planProject } from '../src/planner.js';
import { ProjectError } from '../src/project.js';
import { render, status } from '../src/status.js';
import { TEMPLATES } from '../src/templates/index.js';
import { validate } from '../src/validate.js';

/** The command line was wrong: nothing was attempted, so nothing was refused. */
class UsageError extends Error {}

const USAGE = `Usage: clipspindle <command> [options]

Commands:
  init <name>         Create a project: project.yaml, brief.md, the media directories, and a
                      template's storyboard.yaml.
  plan [dir]          Draft storyboard.yaml from the brief in brief.md. Defaults to this directory.
  validate [dir]      Report what stands between a project and a run. Defaults to this directory.
  status [dir]        Name the project, the setting that won in each layer, and each scene's asset.

Options:
  --template <name>   init: start from a template rather than a blank project. Templates: ${Object.keys(TEMPLATES).join(', ')}
  --overwrite         plan: replace a storyboard that is already there.
  --json              status, plan: print the report as data rather than as text.
  -h, --help          Print this and stop.

Exit codes: 0 done, 1 refused, 2 usage.`;

/**
 * Split arguments into flags and positional values.
 *
 * A flag takes the next argument as its value unless it carries one with `=`, a flag in `booleans`
 * is on or off and takes none, and a flag the verb does not take is a usage error rather than a value
 * passed on - a typo that silently becomes the default is the expensive kind. The refusal names the
 * verb, because a caller that mistyped a flag needs to be told which command it does not belong to.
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

    const [rawKey, inline] = arg.slice(2).split('=');
    const key = rawKey.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    if (!allowed.includes(key)) {
      throw new UsageError(
        allowed.length === 0
          ? `${verb} takes no options; --${rawKey} is not one`
          : `no --${rawKey} here; ${verb} takes ${allowed.map((name) => `--${name}`).join(', ')}`,
      );
    }

    if (booleans.includes(key)) {
      if (inline !== undefined) {
        throw new UsageError(`--${rawKey} takes no value; ${verb} reads it as a flag that is on or off`);
      }
      flags[key] = true;
      continue;
    }

    if (inline !== undefined) {
      flags[key] = inline;
      continue;
    }

    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`--${rawKey} needs a value`);
    flags[key] = value;
    index += 1;
  }

  return { flags, positionals };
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
      const { flags, positionals } = parseFlags(argv, [], 'validate');
      if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (positionals.length > 1) {
        throw new UsageError('validate takes at most one directory: the project to check');
      }

      // The report is data, so the two lines below are the whole of the presentation: one message per
      // finding, in the order `validateProject` fixed, and the sentence that closes it. A clean
      // project prints only that sentence, which is what one line means here.
      const report = validate(positionals[0] ?? process.cwd());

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
};

/** Run one command line, returning the exit code rather than throwing at the caller. */
function main(argv) {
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
    return COMMANDS[verb].run(rest);
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`clipspindle: ${error.message}\n\n${USAGE}\n`);
      return 2;
    }
    if (error instanceof InitError || error instanceof PlanError || error instanceof ProjectError) {
      process.stderr.write(`clipspindle: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

process.exitCode = main(process.argv.slice(2));
