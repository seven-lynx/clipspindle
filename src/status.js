// `status` is the read-out a person runs before they decide anything: what the project is, what each
// setting ended up being and which layer decided it, and every scene with the state of its asset.
//
// Five decisions hold the module together:
//
//   layers are data        `resolveSettings` takes an ordered list of `{ name, values }` and each
//                          setting climbs it, so the user-wide layer - which no step has given a
//                          file yet - is a caller's argument rather than a second copy of the merge
//                          living in the CLI. The layer is what this step owns; the path it will be
//                          read from belongs to the step that writes one.
//   the doc is the order   `SETTING_PATHS` is the order `docs/formats.md` prints, and
//                          `test/status.test.js` fails when the two disagree - the same parity
//                          `test/formats.test.js` keeps for the two closed lists.
//   absence is a fact      a setting no layer set is reported with no layer, never with the default
//                          it might have had, and a scene that names no media has no asset row at
//                          all. Status says what is, not what would have been.
//   presence is borrowed   whether a scene's asset is on disk is read from the findings
//                          `validateProject` already made, so a scene is `missing` in both commands
//                          or in neither; a second `statSync` here would be a second opinion.
//   status does not judge  a project with faults still prints and the exit code stays 0. `validate`
//                          owns the verdict, and `status` is what a person reads when they want to
//                          know what the project is rather than what is wrong with it.
//
// The report is data first: `--json` prints the object a future GUI will read, and the text is a
// rendering of that same object, so the two cannot drift apart.
//
// This module reads no file of its own choosing and no flag. `src/` is the engine, the CLI is one
// caller of it, and a future GUI is a second caller rather than a second pipeline.

import { basename } from 'node:path';

import { ASSET_STATES } from './formats.js';
import { DEFAULTS } from './init.js';
import { STORYBOARD_FILE, readProject, sceneLabel, validateProject } from './project.js';

/**
 * The precedence a setting climbs, lowest first: the last layer to hold a value is the one that won.
 *
 * `docs/formats.md` states the consequence - "a command-line flag wins for the one run, and the value
 * that won is printed rather than assumed" - with the built-in defaults underneath and the project's
 * own settings above them. The list is closed for the reason `VISUAL_TYPES` is: a layer name this
 * module has never heard of would silently reorder the report, so it is refused instead.
 */
export const LAYERS = Object.freeze(['default', 'user', 'project', 'flag']);

/**
 * The fields of `project.yaml` that are the project's identity rather than a setting anybody may
 * decide: they are read straight off the file, and a layer that overrode them would not be a layer
 * but a different project.
 */
export const IDENTITY_FIELDS = Object.freeze(['schema_version', 'title', 'template']);

/** Every setting a layer may decide, in the order `docs/formats.md` prints them. */
export const SETTING_PATHS = Object.freeze([
  'language',
  'target_duration_seconds',
  'output.aspect_ratio',
  'output.resolution',
  'output.fps',
  'output.subtitles',
  'style.visual_direction',
  'style.caption_theme',
  'style.brand_assets',
  'generation.profile',
  'generation.video_backend',
  'generation.local.model.name',
  'generation.local.model.file',
  'generation.local.runtime.command',
  'generation.max_parallel_jobs',
  'generation.unload_model_after_job',
  'review.require_approval_before_final_export',
]);

/**
 * What a scene's asset can be, as this module reports it.
 *
 * A closed list for the reason `ASSET_STATES` is one, and kept apart from it because these are not
 * the same fact: `stale` is a state a scene declares, while `outside` is where a file is - or rather
 * is not, since a path that leaves the project is one the tool never vouched for and so is neither
 * present nor missing.
 */
export const ASSET_PRESENCE = Object.freeze(['present', 'missing', 'outside']);

/** A count a person reads: `1 scene`, `3 scenes`. */
const count = (value, word) => `${value} ${value === 1 ? word : `${word}s`}`;

/** Values joined the way a tally reads: `3 scenes, 1 on disk, 1 missing`. */
const listJoined = (parts) => parts.join(', ');

/**
 * The leaves of one settings block, keyed by dotted path: `{ output: { fps: 24 } }` is `output.fps`.
 *
 * A `null` leaf is skipped rather than recorded, because `null` is how this engine spells "absent" -
 * the YAML subset refuses it in a file, so a layer built in memory is the only way to hand one over.
 * A flag arrives flat (`{ 'output.fps': 30 }`) and a project file arrives nested, and both find the
 * same key here.
 */
function flatten(values, prefix = '', leaves = new Map()) {
  if (values === null || typeof values !== 'object' || Array.isArray(values)) return leaves;

  for (const [key, value] of Object.entries(values)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (value === null || value === undefined) continue;
    if (typeof value === 'object' && !Array.isArray(value)) {
      flatten(value, path, leaves);
      continue;
    }
    leaves.set(path, value);
  }

  return leaves;
}

/**
 * The settings that won, and the layer each came from.
 *
 * `layers` is an ordered list of `{ name, values }`, lowest precedence first - the caller's job,
 * because where a user-wide file lives is not this module's ruling. Returns one row per
 * `SETTING_PATHS` entry, in that order: `{ path, value, layer }`, or `{ path, value: null,
 * layer: null }` when no layer set it.
 *
 * A layer this module does not know, a repeated layer, and a list that is out of precedence order
 * are all a `TypeError`: each of them would print a report that quietly disagrees with the rule it
 * claims to follow, which is the one thing a read-out may not do.
 */
export function resolveSettings(layers) {
  let climbed = -1;

  for (const layer of layers) {
    const rank = LAYERS.indexOf(layer?.name);
    if (rank === -1) {
      throw new TypeError(`no layer "${layer?.name}" - the layers there are ${LAYERS.join(', ')}`);
    }
    if (rank <= climbed) {
      throw new TypeError(`layer "${layer.name}" is out of order - a setting climbs ${LAYERS.join(' < ')}`);
    }
    climbed = rank;
  }

  const held = layers.map((layer) => flatten(layer.values));

  return SETTING_PATHS.map((path) => {
    for (let index = layers.length - 1; index >= 0; index -= 1) {
      if (held[index].has(path)) {
        return { path, value: held[index].get(path), layer: layers[index].name };
      }
    }
    return { path, value: null, layer: null };
  });
}

/**
 * One scene's row: what the file says about it, and whether the media it names is really there.
 *
 * `state` is what `visual.status` said, or `null` when the scene said nothing; `unrecognised` says
 * that a word was said and this build has no name for it - reported rather than assumed, and kept
 * apart from silence so a two-word difference in a file is not read as the same thing.
 */
function sceneRow(scene, index, findings) {
  const id = sceneLabel(scene, index);
  const visual = scene?.visual;
  const state = typeof visual?.status === 'string' ? visual.status : null;

  return {
    id,
    type: typeof visual?.type === 'string' ? visual.type : null,
    state,
    unrecognised: state !== null && !ASSET_STATES.includes(state),
    asset: assetRow(visual?.source, id, findings),
  };
}

/**
 * The asset a scene names, with where it is - or `null` when the scene names no media.
 *
 * A `placeholder` and a `title_card` carry no file, and a `generated_video` that is still `planned`
 * has not been given a path yet, so all three contribute nothing here too. Presence comes from the
 * findings `validateProject` made of the same project, which is why this module never stats a path
 * of its own: one command cannot then call a scene ready while the other calls it missing.
 */
function assetRow(source, id, findings) {
  if (typeof source !== 'string' || source === '') return null;

  const named = (code) =>
    findings.some(
      (finding) =>
        finding.code === code && finding.file === STORYBOARD_FILE && finding.scene === id && finding.path === source,
    );

  if (named('asset-outside-project')) return { path: source, presence: 'outside' };
  return { path: source, presence: named('asset-missing') ? 'missing' : 'present' };
}

/** What the scenes add up to, in one sentence: the line that closes the report. */
function summarise(scenes) {
  const presence = scenes.flatMap((scene) => (scene.asset === null ? [] : [scene.asset.presence]));
  const unrecognised = scenes.filter((scene) => scene.unrecognised).length;

  const parts = [count(scenes.length, 'scene')];
  if (unrecognised > 0) parts.push(`${count(unrecognised, 'scene')} with an unrecognised state`);

  if (presence.length === 0) parts.push('no media named yet');
  else {
    const words = { present: 'on disk', missing: 'missing', outside: 'outside the project' };
    for (const state of ASSET_PRESENCE) {
      const total = presence.filter((value) => value === state).length;
      if (total > 0) parts.push(`${total} ${words[state]}`);
    }
  }

  return listJoined(parts);
}

/**
 * Describe the project in `dir`.
 *
 * Returns `{ dir, name, title, template, schemaVersion, settings, scenes, summary }`: the directory
 * as `readProject` resolved it, the last segment of it - what a line names - the identity fields the
 * file carries (`null` when it names none), one row per setting with the layer that won it, one row
 * per scene with its asset, and the sentence that closes the report. Plain data throughout, so
 * `JSON.stringify` is the whole of what `--json` has to do.
 *
 * `user` and `flags` are the two layers nothing on disk supplies yet: a caller that has user-wide
 * settings or a flag for the run hands them over as data, and this module reports what won without
 * caring where it came from.
 *
 * Throws `ProjectError` when `dir` is not a usable project, for the reason `validate` does: a
 * directory the reader cannot hand back has no report to make.
 */
export function status(dir, { user = null, flags = {} } = {}) {
  const loaded = readProject(dir);
  const findings = validateProject(loaded);
  const scenes = Array.isArray(loaded.storyboard?.scenes) ? loaded.storyboard.scenes : [];
  const rows = scenes.map((scene, index) => sceneRow(scene, index, findings));

  return {
    dir: loaded.dir,
    name: basename(loaded.dir),
    title: typeof loaded.project?.title === 'string' ? loaded.project.title : null,
    template: typeof loaded.project?.template === 'string' ? loaded.project.template : null,
    schemaVersion: typeof loaded.project?.schema_version === 'number' ? loaded.project.schema_version : null,
    settings: resolveSettings([
      { name: 'default', values: DEFAULTS },
      { name: 'user', values: user },
      { name: 'project', values: loaded.project },
      { name: 'flag', values: flags },
    ]),
    scenes: rows,
    summary: summarise(rows),
  };
}

/** A value as a line shows it: a string quoted, anything else as itself, nothing as a dash. */
function show(value) {
  if (value === null || value === undefined) return '-';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** The width a column needs, so the one below it can line up. */
const widest = (texts) => texts.reduce((width, text) => Math.max(width, text.length), 0);

/**
 * The report as the text a person reads.
 *
 * Rendering, not deciding: every word here comes from the object `--json` prints, so a fact can only
 * be wrong in one place. The columns are padded to line up and every line is trimmed on the right,
 * because a terminal that wraps is one thing and a diff that shows trailing spaces is another.
 *
 * @param {object} report what `status` returned
 * @returns {string} the report, with no trailing newline
 */
export function render(report) {
  const head = report.title === null ? report.name : `${report.name}  ${show(report.title)}`;
  const identity = [
    ...(report.schemaVersion === null ? [] : [`schema_version ${report.schemaVersion}`]),
    ...(report.template === null ? [] : [`template ${show(report.template)}`]),
  ];

  const paths = report.settings.map((row) => row.path);
  const values = report.settings.map((row) => show(row.value));
  const pathWidth = widest(paths);
  const valueWidth = widest(values);

  const ids = report.scenes.map((row) => row.id);
  const types = report.scenes.map((row) => row.type ?? '-');
  const states = report.scenes.map((row) =>
    row.state === null ? '-' : row.unrecognised ? `${row.state} (unrecognised)` : row.state,
  );
  const idWidth = widest(ids);
  const typeWidth = widest(types);
  const stateWidth = widest(states);

  const lines = [head];
  if (identity.length > 0) lines.push(identity.join(', '));
  lines.push('', 'settings');
  report.settings.forEach((row, index) => {
    lines.push(`  ${paths[index].padEnd(pathWidth)}  ${values[index].padEnd(valueWidth)}  ${row.layer ?? 'unset'}`);
  });
  lines.push('', 'scenes');
  if (report.scenes.length === 0) lines.push('  none yet');
  report.scenes.forEach((row, index) => {
    const asset = row.asset === null ? '-' : `${show(row.asset.path)} ${row.asset.presence}`;
    lines.push(
      `  ${ids[index].padEnd(idWidth)}  ${types[index].padEnd(typeWidth)}  ${states[index].padEnd(stateWidth)}  ${asset}`,
    );
  });
  lines.push('', report.summary);

  return lines.map((line) => line.trimEnd()).join('\n');
}

