// A scene filled from a file the user already has: the other half of "generate or import".
//
// `src/generate.js` asks a model for an asset and this module takes one. The difference is not the
// destination - both end with one `updateScene` - but what has to be true before a byte moves:
//
//   the file comes inside   media is named by project-relative path (`docs/formats.md`), so a file
//                           from a downloads folder is copied into `assets/source/` and the
//                           storyboard names the copy. A scene pointing at `C:\Users\...` is one the
//                           project stops being able to open the moment it is moved.
//   the type is declared   what is imported is a `source_video` or a `screen_recording`, the two
//                           types `docs/formats.md` places under `assets/source/`, and the
//                           declaration is checked against the file's extension: a `.txt` named as
//                           footage is a typo with a long tail. A `graphic` is a logo or an overlay
//                           layered over a scene rather than filling one, so it is not imported here.
//   nothing is guessed     a file that is not there, a name that would overwrite a different file
//                           and a scene id the storyboard does not hold are each refused before the
//                           copy. An import that half worked would leave a stray file and a scene
//                           claiming to be ready.
//   the person chose it     the scene ends `ready` rather than `needs_review`: choosing the file is
//                           the approval, and that state is for an asset nobody has looked at yet.
//
// Re-typing a scene is allowed - a generated scene replaced by footage the user shot instead is what
// "revision" means - and `visual.prompt` is left as found, because a prompt nobody regenerated is
// still what the scene would ask for next time.
//
// This module reads no flag and no working directory of its own: `file` is an absolute path, because
// resolving a relative one is the caller's job - the CLI against where it was run, a future GUI
// against the directory its file picker opened.

import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';

import { STORYBOARD_FILE, readProject, sceneLabel } from './project.js';
import { updateScene } from './storyboard.js';

/** Where a file the user supplied is copied, at the path `docs/formats.md` gives `source_video`. */
export const SOURCE_DIRECTORY = 'assets/source';

/**
 * The types an import may name, and the extensions each one is read from.
 *
 * Closed, for the reason `VISUAL_TYPES` is: a type outside this list is one the assembler does not
 * place from `assets/source/`, and an extension outside it is a file nothing downstream can open. A
 * container this release does not know is refused with the list rather than copied and left to fail
 * at assembly, which is a much more expensive place to find out.
 */
export const IMPORT_TYPES = Object.freeze({
  source_video: Object.freeze(['mp4', 'mov', 'mkv', 'webm']),
  screen_recording: Object.freeze(['mp4', 'mov', 'mkv', 'webm']),
});

/** An import the project cannot have, and the change that would let it happen. */
export class ImportError extends Error {
  constructor(message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'ImportError';
  }
}

/** A value as a message shows it: a string quoted, anything else as itself, nothing as a word. */
function show(value) {
  if (value === undefined) return 'nothing';
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** Whether a path is a file that is really there. */
function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Bring `file` into the project in `dir` as scene `id`'s asset.
 *
 * Returns `{ dir, scene, type, source, path, absolute, bytes, copied, fields }`: where the copy
 * landed as the project spells it, what the file was before the copy so a caller can print both, and
 * the storyboard fields the import changed. `copied` is false when the file was already the
 * project's own `assets/source/` entry, which is the one case where nothing is copied.
 *
 * Throws `ImportError` for a project with no storyboard, an id it does not hold, a type no import
 * may name, a file that is not there, an extension the type is not read from and a destination that
 * already holds a different file; `TypeError` for a missing `id`, a `file` that is not an absolute
 * path, and a directory that is not a project (`ProjectError` from `readProject`).
 */
export function importScene({ dir, id, file, type } = {}) {
  if (typeof id !== 'string' || id === '') {
    throw new TypeError('importScene needs id: the scene the file fills');
  }
  if (typeof file !== 'string' || file === '') {
    throw new TypeError('importScene needs file: the path of the media to bring into the project');
  }
  if (!isAbsolute(file)) {
    throw new TypeError(`${file}: an import names an absolute path - resolving a relative one is the caller's job`);
  }

  const loaded = readProject(dir);

  if (loaded.storyboard === null) {
    throw new ImportError(`${STORYBOARD_FILE} is not there - there is nothing to fill yet; plan first`);
  }

  const scenes = Array.isArray(loaded.storyboard.scenes) ? loaded.storyboard.scenes : [];
  const held = scenes.map((scene, index) => sceneLabel(scene, index));
  if (!held.includes(id)) {
    throw new ImportError(
      `${STORYBOARD_FILE} has no scene ${show(id)} - ` +
        `the scenes it holds are ${held.length === 0 ? 'none' : held.join(', ')}`,
    );
  }

  const extensions = Object.hasOwn(IMPORT_TYPES, type ?? '') ? IMPORT_TYPES[type] : null;
  if (extensions === null) {
    throw new ImportError(
      `${show(type)} is not a type a file is imported as - ${Object.keys(IMPORT_TYPES).join(' and ')} are, ` +
        'and a graphic is layered over a scene rather than filling one',
    );
  }

  const source = resolve(file);
  if (!isFile(source)) {
    throw new ImportError(`${source} is not a file - an import brings in media that exists`);
  }

  const extension = extname(source).slice(1).toLowerCase();
  if (!extensions.includes(extension)) {
    const found = extension === '' ? 'a file with no extension' : `a .${extension} file`;
    throw new ImportError(
      `${basename(source)} is ${found} - ${type} is imported from ` +
        `${extensions.map((one) => `.${one}`).join(', ')}`,
    );
  }

  const name = basename(source);
  const absolute = join(loaded.dir, SOURCE_DIRECTORY, name);
  const path = `${SOURCE_DIRECTORY}/${name}`;
  const inPlace = resolve(absolute) === source;

  if (!inPlace && isFile(absolute)) {
    throw new ImportError(
      `${path} already holds a file - bring ${name} in under another name, or point ${id} at the one ` +
        'that is there',
    );
  }

  if (!inPlace) {
    mkdirSync(dirname(absolute), { recursive: true });
    copyFileSync(source, absolute);
  }

  const edited = updateScene(loaded.dir, id, {
    'visual.type': type,
    'visual.source': path,
    'visual.status': 'ready',
  });

  return {
    dir: loaded.dir,
    scene: id,
    type,
    source,
    path,
    absolute,
    bytes: statSync(absolute).size,
    copied: !inPlace,
    fields: edited.fields,
  };
}
