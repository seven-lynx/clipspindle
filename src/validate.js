// `validate` is the first command whose whole job is to say where a project stands before any work
// is done: `init` made one, and this reads it back and reports, in one pass, every reason a run
// would stop.
//
// Two decisions hold the module together, and both are already rulings of `src/project.js`:
//
//   a finding is not a refusal   what is wrong comes back as data and is printed, so one run
//                                reports a missing asset, a bad duration and an unsupported output
//                                at once - the split `readProject` and `validateProject` already make
//   a directory that is not one is a refusal   no `project.yaml`, or a file the YAML subset
//                                refuses, is a `ProjectError` naming the file: nothing was read, so
//                                there is no project to report on
//
// The sentences of the report live here rather than in a caller, so the command line and a future
// GUI say the same thing about the same project - the reason every finding already carries a
// `message` a caller prints verbatim.
//
// This module reads no flag and no working directory of its own. The CLI names the directory it was
// asked about, a future GUI names its own, and `src/` stays the product both of them call.

import { basename } from 'node:path';

import { readProject, validateProject } from './project.js';

/** A count a person reads: `1 problem`, `3 problems`. */
const plural = (value, word) => `${value} ${value === 1 ? word : `${word}s`}`;

/**
 * Load the project in `dir` and say what stands between it and a run.
 *
 * Returns `{ dir, name, findings, ok, summary }`: the directory as `readProject` resolved it, its
 * last segment - what a line names - the findings unchanged so a caller can read a `code` as well as
 * print a `message`, whether there were none, and the one sentence that closes the report.
 *
 * Throws `ProjectError` when `dir` is not a usable project, for the reason the header gives: a
 * directory the reader cannot hand back has no report to make.
 */
export function validate(dir) {
  const loaded = readProject(dir);
  const findings = validateProject(loaded);

  return {
    dir: loaded.dir,
    name: basename(loaded.dir),
    findings,
    ok: findings.length === 0,
    summary: findings.length === 0 ? 'nothing to report' : plural(findings.length, 'problem'),
  };
}
