# ClipSpindle

ClipSpindle is a local-first tool for turning a brief and a collection of assets into a reviewable,
editable video project. It coordinates planning, media generation, assembly and export behind one
engine, and gives that engine two callers: a command line, so a script can drive a whole project
from a brief to a delivery, and a local page, so a person can watch one.

It is built for the short, repeated videos - ads, product guides, tutorials, social clips - and a
scene does not have to come from a model. It can be generated video or an image, a screen recording,
footage that already exists, or a title card the tool draws.

**Core idea:** ClipSpindle manages the production workflow; generation models are replaceable
components within it.

## What a project is

A project is a directory of text, plus the media the text names - not a rendered video with a
project hidden inside it. That is what gets edited, diffed, reviewed and resumed from.

```text
spring-launch/
  project.yaml      settings: title, template, length, output shape, generation, review
  brief.md          what the video is for, in prose, written by a person
  storyboard.yaml   the scenes in order: the words, the timing, exactly one visual each
  assets/           source/, generated/, audio/, graphics/ - media, by project-relative path
  edit/             rough-cut.yaml and variants.yaml: the edit decisions, kept apart from the storyboard
  brands/           a kit per file: colours, a logo, fonts, an end card and the caption theme, drawn by name
  exports/ jobs/ logs/   written by the steps that fill them, not promised in advance
```

`docs/formats.md` is the contract for all of that: the schema version, the files a person writes,
the visual types and asset states the validator enforces, the closed list of aspect ratios, the
record a job leaves, and the YAML subset the reader accepts.

## Requirements

- Node 22 or newer. ClipSpindle is ESM, and it has one runtime dependency: `fontkit`, which reads
  the font a kit names so a caption is measured in the type it is drawn in rather than in a guess.
- `ffmpeg` and `ffprobe` on `PATH` for `preview` and `export`: the first draws the frames, and the
  second reads the delivery back so its record cannot claim a film nobody has. They ship as one
  install.
- Nothing else, and nothing leaves the machine: the page binds `127.0.0.1` and the tool opens no
  connection of its own.

A project that names `local` needs a model and a program that runs it, and the program is yours. The
tool hands it a task file and reads a fraction back, so a driver may be a wrapper around a composer
on this machine or around a rented endpoint - and the tool still opens no connection of its own,
because the program does. `docs/formats.md` gives one written out in full, to copy into a project
and run.

`SECURITY.md` says where to send a hole privately, and what counts as one.

## Get it

```powershell
git clone https://github.com/seven-lynx/clipspindle.git
cd clipspindle
npm ci
node bin/clipspindle.js --help
```

`npm ci` installs exactly the tree `package-lock.json` pins rather than resolving the range again;
`npm test` runs the suite, which reads the project's own files and needs no browser, no media and
no network.

`npm link` puts `clipspindle` on the `PATH` if you would rather type that than a path into `bin/`.

## Quickstart

A template is the fastest way to see the whole loop, because its storyboard is already written:

```powershell
node bin/clipspindle.js init spring-launch --template product-ad
node bin/clipspindle.js status spring-launch
node bin/clipspindle.js validate spring-launch
node bin/clipspindle.js assemble spring-launch
node bin/clipspindle.js preview spring-launch
```

`validate` answers `nothing to report`, `assemble` writes `edit/rough-cut.yaml` with the four scenes
in order, and `preview` renders thirty seconds to `edit/preview.mp4` - a real film of the template's
placeholder scenes, with no model and no imported media involved. `export spring-launch --format
vertical` writes `exports/vertical.mp4` and the record beside it.

The scenes a template writes say `TODO:` where its opinion ends and yours begins. To plan from your
own words instead, fill in `brief.md` (`## What this is` is the one section `plan` reads) and then:

```powershell
node bin/clipspindle.js plan spring-launch --overwrite
node bin/clipspindle.js generate spring-launch
node bin/clipspindle.js job spring-launch
```

One sentence of the brief becomes one scene and the target length is shared out between them;
`generate` fills the scenes a job still owes, writing down the backend and the model that produced
each file, so `status` can say later what is ready and what has moved on. `job` reads the record the
run left: one line per step, and every step it did not reach.

## Commands

Every action has a command, and each one is a thin verb over the engine in `src/`:

| Command | What it does |
|---|---|
| `init <name>` | Create a project: `project.yaml`, `brief.md`, the media directories, a template's storyboard. |
| `plan [dir]` | Draft `storyboard.yaml` from the brief in `brief.md`. |
| `validate [dir]` | Report what stands between a project and a run. |
| `status [dir]` | Name the project, the setting that won in each layer, and each scene's asset. |
| `generate [dir]` | Fill the scenes a job still owes, recording what produced each asset. |
| `approve <scene>` | Set a scene `ready` and record the digest and the size of the file it names, so an approval is a fact about bytes. Name the project first if it is not this directory. |
| `job [dir]` | Read a job's record and log: its state, its steps and what it tried. |
| `cancel [dir]` | Ask a running job to stop at its next step. |
| `assemble [dir]` | Build `edit/rough-cut.yaml` from the scenes that have an asset. |
| `timeline [dir]` | Read the cut in film order, or rewrite it with `--scenes`. |
| `variant [dir]` | Read the alternates `edit/variants.yaml` holds, apply one with `--name`, or record one from a patch file with `--record`. |
| `brand [dir]` | Read the kits `brands/` holds: one row per kit with its file and the blocks it states. |
| `preview [dir]` | Render the cut at preview size, to `edit/preview.mp4`. |
| `export [dir]` | Render a delivery version of the cut, into `exports/`, in one of `landscape`, `vertical`, `square`, `portrait`, `classic` or `tall`. |

`--json` prints any report as data rather than as text, which is what a script wants. The exit codes
keep "it did it" (`0`) apart from "the project says no" (`1`) and "you typed it wrong" (`2`), so a
script never has to read a sentence to find out which happened.

## The page

```powershell
node gui/server.js spring-launch
```

That serves the storyboard, the settings, the job and its log, the cut as a timeline you can reorder
and re-time - by dragging a row onto a frame, where it snaps to its neighbours, or by typing the
number - and a preview - over the same functions the command line calls, so the page is a second
caller of the engine rather than a second pipeline. The file it writes is the film the CLI previews
and exports, with the kit's colours, type, caption theme and end card drawn into it. `--port <n>`
picks a port; without one it asks for a free one and prints the URL.

## Status

Early, and specific about it: nothing is released, `package.json` stays at `0.0.0` until a first
release, and two gaps are worth knowing before you start.

- `generate` runs the backend `project.yaml` names. `mock` writes a deterministic placeholder per
  scene, which proves the pipeline without a GPU; `local` runs a program on this machine, and it
  needs two things the project states: the weights at `generation.local.model.file`, and the program
  at `generation.local.runtime.command`. A project that states neither is refused with the leaf it
  lacks, and `validate` names the file or the program this machine does not have.
- `preview` and `export` need playable media: imported footage, a finished local generation, or a
  drawn title card. A `mock` asset is a placeholder ffmpeg refuses - it proves the orchestration,
  not the picture.

## Test

```powershell
npm test
```

The suite reads tracked files only, so a clone has everything the gate needs and CI needs nothing
local. What a green run does not prove is worth the same honesty:

- **No program is called.** Every renderer test reads the argv a renderer would be handed, except
  `test/fixtures.test.js`, which runs the one this machine has. What covers it: that test on a
  machine with `ffmpeg`, and the published job, which installs the pair for exactly that.
- **No model is loaded.** A backend is proved against `mock` and against a script, never against
  weights. What covers it: a `local` generation run, which needs the two things `project.yaml`
  states - the weights and the program.
- **No connection is opened.** The page is served in-process and every test reads files. What
  covers it: nothing here, on purpose - a test that reached the network would be a gate that fails
  on a train.
- **No media is decoded.** Except the fixture film, which a program draws and measures. What
  covers it: `test/fixtures.test.js`, on a machine where the program exists.
- **No font is measured on a machine without one.** `test/overlays.test.js` skips the caption
  budget and `test/render.test.js` skips a caption wrapped in the kit's own type, where no system
  font is installed. What covers it: a machine with a font, which every desktop has.

## Licence

AGPL-3.0-only: use it, change it, sell it, host it. Section 13 adds one obligation - a modified
version offered to other people over a network has to offer them its source too. A hosted
ClipSpindle is something the author intends to build, and this keeps those terms in the code rather
than in a policy. Other terms can be arranged with the copyright holder.

Copyright (C) 2026 seven-lynx.
