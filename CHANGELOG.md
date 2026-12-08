# Changelog

Every commit lands here, in the same commit, newest first within its group: what changed, what
proves it, and the commit it landed as. A commit that adds a module the command line does not
dispatch yet says "Engine only" rather than implying a command that does not exist.

The hash column reads `pending` until the commit exists, because a hash cannot be written before
there is one. One entry waits at a time, at the top of its group. The next commit that touches this
file fills it in, and a filled-in hash has to name a commit whose subject says what its entry says -
that agreement is what keeps this history honest rather than merely tidy.

Nothing is tagged yet: `package.json` stays at `0.0.0` until the first release, and that release
promotes the heading below to a version and a date.

## Unreleased

### Cross-cutting

- **pending** · 2026-12-08 · Give the merge commit its entry — the changelog check counts every
  commit, including one the forge makes, and that is the only kind no turn can write into: it does
  not exist until it is made. This entry records `4487a6b` beside the two it carries and stamps the
  last of them, so `main` passes the gate it landed under. No source or doc changes. Proved by
  `test/changelog.test.js`.

- **4487a6b** · 2026-12-08 · Merge pull request #6 from seven-lynx/feat/variation-mode — the merge
  that put segment 30 and the eleven before it on `main`: forty commits, thirty-four landed steps,
  green on both runners before it landed. It is a merge commit rather than a squash because a squash
  rewrites the hashes the stamped entries claim. It closed four issues segment 30 had already
  answered - #8, #9, #10 and #11 - and the two this turn paid, #7 and #4, whose fixes were on the
  branch and nowhere else. Its own entry is written after it rather than in it, for the reason
  above. Proved by `test/changelog.test.js`.

- **41e63c9** · 2026-12-08 · A line breaks where the script breaks — a caption was wrapped at the
  spaces between its words, which serves every script that puts one there and refuses the ones that
  do not: Japanese, Chinese and Thai arrive as a single run, so `wrapOverlayText` handed the whole
  sentence back as one line and `planOverlays` reported `overlay-overflow` with the reason
  `word-too-long`. A film whose words are Japanese had no caption this build could draw, and the
  report blamed the sentence rather than the wrap. Where a line may break is now a property of the
  script: `BREAK_SCRIPTS` lists the four a run is broken inside - Hiragana, Katakana, Han and Thai -
  and a closer, a small kana or a mark is never left at the start of a line, nor an opener at the
  end of one. The budget is counted in the columns a glyph costs, because `chars_per_line` is a
  budget in Latin advance widths and a full-width glyph is two of them: counting it as one would
  have put twenty characters on a line with room for ten. A Latin run with no space in it is still
  whole and still `word-too-long`, and Korean still breaks at its spaces, because Hangul is written
  with them.
  `src/overlays.js`, `src/brand.js`, `docs/formats.md`, `test/overlays.test.js`,
  `test/formats.test.js`. Proved by `test/overlays.test.js`. Closes #4.

- **c2b0c82** · 2026-12-08 · A lockfile pins the machine — `package.json` states one runtime
  dependency and nothing pinned it, so two clones of this repository at one commit could each
  install a different tree, and the one a film was rendered on was the one nobody could name.
  `npm ci` - the install that reads a lock and refuses when it disagrees with the manifest - could
  not be used at all, so the job that runs on every push resolved the range fresh, which is the
  weaker of the two. `package-lock.json` is now tracked, its root entry naming `clipspindle` at
  `0.0.0` with `fontkit` at the range the manifest states; the fence a reader copies and the job
  both install with `npm ci`; and `test/package.test.js` reads the two files against each other, so
  a lock that drifted from the manifest, or an install that stopped reading it, fails the suite.
  `package-lock.json`, `README.md`, `.github/workflows/ci.yml`, `test/package.test.js`. Proved by
  `test/package.test.js`. Closes #7.

- **a390d90** · 2026-12-06 · The batch moves inside the tree — the nine projects, their kits, their
  exports and the tools that cut them lived in a sibling folder outside this repository, which kept
  video out of the index only by keeping it somewhere the tree could not describe, and made the
  owner's home directory the record of where the programme stood. They now sit in `demos/`, one
  `.gitignore` line keeps the 73 MB out of every `git add -A`, and the batch's scripts resolve the
  command line from their own location rather than from an absolute path, so a clone anywhere cuts
  the same films. `.gitignore`, `demos/_tools/build-film.ps1`, `test/package.test.js`. Proved by
  `test/package.test.js`.

- **dbbb72d** · 2026-12-06 · Validate names the clip it lacks — a project could name `local` and
  state no `generation.local` block at all, and be told it had nothing to report: `init` writes
  exactly that file, so every film in the batch was one run away from discovering, scene by scene,
  that no model and no program were ever named. `validate` now answers for the pair a run needs
  whether the file states it or not, one finding per absence, and stops asking at all when no scene
  of the storyboard wants a picture - a film of footage, cards and silence needs no weights. The two
  sentences are the backend's own, from the function a refused run answers with, so `validate`
  and a run cannot describe one absence two ways; and the reported pair is now asked of the same
  lookup that answers a spawn, rather than a second `stat` here. `src/validate.js`,
  `src/backends/local.js`, `test/validate.test.js`. Proved by `test/validate.test.js`.

- **cf2e8ba** · 2026-12-06 · A driver speaks to the composer — the task contract was written
  from the engine's side only, and the program on the other side of it had never been written
  down, so the promise that a `local` project can make a clip was a paragraph rather than
  something a person could run. `docs/formats.md` now states both halves: what a program is
  handed, what it prints, where it writes - and then the program itself, in full, in Python 3
  with nothing to install. It asks the composer which files and nodes it has before building a
  graph, so a build that spells them differently is a sentence rather than a trace; it refuses
  with the port named when nothing is listening, which is the difference between a refusal and an
  hour of waiting; and a shot's frames are snapped to the window a Wan model counts in, out loud.
  A `reference` it cannot honour is refused rather than ignored, because a driver that drops a
  leaf is the lottery the segment exists to close. `README.md` says where the program sits in the
  promise that the tool opens no connection of its own. `docs/formats.md`, `README.md`,
  `test/formats.test.js`. Proved by `test/formats.test.js`.

- **a1a5eb1** · 2026-12-06 · Record the step the gate did not reach — `31/01` was recorded from
  its own `Verify:` before an entry describing it had been written, so the change and its entry
  landed one commit apart and the check that reads this file stopped on the one file whose only
  job is to describe work. This one names it after the step, stamps `00a321b`
  beside it, and records this commit. `CHANGELOG.md`. Proved by `test/changelog.test.js`.

- **00a321b** · 2026-12-06 · The task carries a shot — `settingsFor` handed a backend the six
  leaves a card is described by, and a scene that is shot was handed the same six: nothing said
  what the picture must not contain, how long it runs, which window of frames, which seed, or
  which picture it must stay, so a driver could only guess and the take was a lottery. The five
  leaves a shot states are merged in where the scene states one, and only there, because every
  record this tree writes, every placeholder the mock makes and every expectation derived from
  `settingsFor` is the object it was. `docs/formats.md` states the task beside the model pair
  that produces one, so a driver is written from the doc rather than from the module.
  `src/generate.js`, `docs/formats.md`, `test/generate.test.js`. Proved by `test/generate.test.js`.

- **0b244e6** · 2026-12-06 · A missing face is named — a card needs a face, and a machine that has
  `ffmpeg` and no fonts found out from the renderer: `"ffmpeg" exited 3221225477 - Fontconfig error:
  Cannot load default config file: File not found`, which reads like a broken build rather than an
  empty machine. Every other absent program is named before a render is spent -
  `renderer-missing`, `renderer-probe-missing` - and a missing face was the one absence that arrived
  as another program's exit code, because this build asked a renderer for type and never asked what
  it would draw it in. A render that fails while the graph draws words, and whose output says no
  face could be loaded, is now `render-font-missing`: it names the scenes whose cards or captions
  asked for type and the field that fixes it, `fonts[].path` in the kit, rather than quoting a crash
  nobody can act on. The other half of the issue is a guarantee this build already keeps and now
  proves: a film with no card and no caption emits no `drawtext` at all, so it asks no machine for a
  face and renders on one that has none. `src/render.js`, `docs/formats.md`, `test/render.test.js`.
  Proved by `test/render.test.js`. Closes #8.

- **4fc4d2a** · 2026-12-06 · A box keeps the line above — a caption theme may draw a `background`
  box behind its words, and `drawtexts` drew one per line with `boxborderw`, each line one line
  height below the last. A box grows by its margin on every side, so two rows that far apart
  overlapped by twice the margin, and the row below painted over the descenders of the row above -
  which is why none of the nine batch kits states a `captions` block at all. One rule fixes it, and
  it moves where the type's size is stated: a theme that draws a box spaces its rows by the line
  height plus twice its margin, so the boxes meet rather than overlap, and the band holds fewer rows
  by the same arithmetic that already decided how many it holds. A layer now states the size its
  type is drawn at and the distance between its rows - the same number until a box asks for more
  room than the type needs - and `drawtexts` draws `fontsize=` from the first and each row's `y=`
  from the second, rather than dividing the rectangle it was handed. `planRender` scales both into
  the frame a film is drawn in, so a preview is not drawn at the delivery's type. A caption that no
  longer fits is `overlay-overflow`, reported rather than drawn through the box above it.
  `src/overlays.js`, `src/render.js`, `docs/formats.md`, `test/overlays.test.js`,
  `test/render.test.js`. Proved by `test/render.test.js`.

- **c54fd26** · 2026-12-06 · Validate resolves the frame — `validate` is the verb a person runs
  before planning, generating and cutting a film, and about a kit that stops the render it said
  `nothing to report`: `brand` and `preview` both refused an `end_card.text` 29 characters wide in
  a frame whose widest line holds 20, and the report a person checked their project with never
  mentioned it. It was the same verb that said nothing about a scene length landing between
  frames, which `assemble` rounded once and left at that. Both are one hole - the frame a project
  will be drawn in - so `src/validate.js` appends two registers to the three it kept: the kit's,
  which `applyBrand` makes against the frame the project states, and the grid's, which `framesOf`
  makes against the rate. A card that cannot be drawn is reported in `applyBrand`'s own sentence,
  so three commands cannot describe one card three ways. A scene off the grid is
  `duration-off-grid`, naming the field, the seconds asked for and the frames the cut will hold.
  It is a fact rather than a refusal, because rounding is what a grid does. A kit whose blocks are
  not blocks is a finding rather than a crash, and a project that states no usable frame is left
  to the finding that already names it. `src/validate.js`, `docs/formats.md`,
  `test/validate.test.js`. Proved by `test/validate.test.js`. Closes #10 and #9.

- **a8a14e1** · 2026-12-06 · The card and the caption sit apart — `planOverlays` placed a scene's
  `on_screen_text` and its `narration` with one function, `rectOf`, which stacks lines on the
  caption band's bottom, and both layers were measured against the same frame. A scene that states
  both - every scene a template writes does - got a card and a caption at the same `y`, and
  the renderer drew the caption over the card, the two interleaving into a band nobody can read.
  Nine films were cut around it, each with its `on_screen_text` emptied or its captions left off,
  because a narration and a card could not share a scene. The two are different things and now get
  a place each: `CARD_BANDS` derives a card's room from `CAPTION_BANDS` rather than stating a
  second set of numbers - above the band when the caption sits at the bottom, below it when the
  caption sits at the top, the larger half when it sits in the middle, and the whole safe area when
  the film draws no caption at all - so a card cannot be placed on a caption again. `cardFrame`
  measures that room and the card's `max_lines` from it, `centredRect` centres the lines in it, and
  `textLayer` takes the placer as an argument, so a caption keeps stacking on its band and the card
  stops doing so. The room belongs to the film rather than to the scene: a card does not hop down
  the picture because the scene beside it happens to say nothing. A card that needs more lines than
  its room holds is still `overlay-overflow`, reported rather than drawn across a caption.
  `src/overlays.js`, `docs/formats.md`, `test/overlays.test.js`, `test/render.test.js`,
  `test/formats.test.js`. Proved by `test/overlays.test.js` and `test/render.test.js`. Closes #11.

- **a5a2f04** · 2026-12-06 · A person can approve — an approval is recorded by the write that sets
  a scene `ready`, and no verb a person runs reached that write: `generate` approves what a run
  drew, and the import module that would record somebody's choice of file has no caller in the
  command line or the page. So a `ready` line in a hand-edited storyboard read `needs_review` for
  good, and a delivery waited on it for ever - the file was there, somebody had watched it, and
  the tool had no way to be told. `approve [dir] <scene>` is that way: one `updateScene` call
  that records the digest and the size of the file the scene names and prints both, so the
  person can see what their word became. A scene with no media is refused before anything is
  written, naming the field to fix, and a scene id the storyboard does not hold keeps the
  reader's own sentence and its list of ids. `StoryboardError` joins the refusals the command
  line reports as a refusal rather than a crash, and the approval stays out of the `fields` the
  write reports, because it is what the status meant rather than a field somebody typed.
  `bin/clipspindle.js`, `README.md`, `docs/formats.md`, `test/cli.test.js`. Proved by
  `test/cli.test.js`.

- **d7ca645** · 2026-12-06 · An export asks the review setting it was given — `init` has written
  `review.require_approval_before_final_export: true` into every project it made and nothing ever
  read it, which is worse than not having the key: a person's own `project.yaml` told them something
  about the tool that was not true. It is read now, as a finding rather than a second gate, so the
  sentence has one home: a project that states it `true` refuses a delivery naming a scene that is
  `needs_review` or `stale` - the `asset-not-approved` finding - and because the finding is the
  register `validate` already prints, a person hears it before a render is attempted rather than
  after a film is drawn. `export` asks it before the probe and before a frame is drawn, for the
  rule the probe itself is resolved by. A preview is not a delivery and is not refused: a person
  has to watch the cut to approve it. A scene whose file is gone is left to `asset-missing`,
  which is the finding about the file rather than a second sentence about approval, and a project
  stating `false` or nothing at all exports exactly what it exported before. `src/export.js`,
  `src/validate.js`, `docs/formats.md`, `test/render.test.js`, `test/validate.test.js`,
  `test/formats.test.js`. Proved by `test/render.test.js`, `test/validate.test.js`.

- **4fac504** · 2026-12-06 · An approval belongs to the file it approved — `ready` was a word
  about a scene and named no file, so a re-rendered take, a replaced file or a deleted one left
  the storyboard telling a reader that somebody had approved it. The write that sets a scene
  `ready` records `visual.approval` now: the `sha256` of the file the scene names, spelled
  `sha256:<hex>`, and the bytes it had. `readProject` holds those two numbers against the disk,
  which is what turns the word into a fact - a file whose digest or size differs reads `stale`,
  a file that is gone reads `stale`, and a `ready` line carrying no approval reads
  `needs_review`, because a value a person typed is not a fact about bytes. Both numbers are read
  from the scene the edit produced, so a patch that names a source and a status together approves
  the file it just pointed at, and an approval is dropped when a scene leaves `ready`. The size is
  compared before the digest, so the common case is one `statSync` per approved scene rather than
  a whole file read, and a digest is read in chunks so a long take is never held in memory.
  `src/project.js`, `src/storyboard.js`, `src/formats.js`, `docs/formats.md`,
  `test/project.test.js`, `test/status.test.js`, `test/planner.test.js`. Proved by
  `test/project.test.js`.

- **7fb1074** · 2026-12-06 · Snap a drop to the frame and its neighbour — the page had no grid
  and no neighbours: a start was typed and a move was two buttons, so nine equal shots could not
  be put on the beat without placing every edge by hand, twice. The strip holds frames now, and
  has a grip: a drag is a distance in pixels, divided by the page's pixels per second and given one
  frame of slack, and `gui/snap.js` answers with the nearest edge within that reach - the zero, a
  neighbour's edge, or the end of the cut - or with the whole frame the gesture stopped on. The
  index is built when a gesture begins and left out of the row being dragged, so a drag of nine
  scenes costs what a drag of two does, and the same ten pixels snap the same way at every zoom
  because the threshold is a distance on the screen rather than a number of frames. What `Save`
  sends is `start_frame`, so the list the page writes is one `timeline --scenes` could have
  written, and the page's own copy of the two conversions is held to `src/formats.js` by
  `test/gui.test.js`. `gui/snap.js` (new), `gui/app.js`, `gui/index.html`, `gui/server.js`,
  `README.md`, `test/gui.test.js`. Proved by `test/gui.test.js`.

- **a854758** · 2026-12-06 · Place the cut on the frame grid — a scene was placed at a
  millisecond and drawn in frames, so the `-t` a render closed at and the `.srt` written from the
  same numbers disagreed with the film at every join, and the disagreement was one rounding per join
  rather than one per number. The cut states `fps` beside its `scenes` and each scene states a whole
  `start_frame` and `frames`, so `assemble` places scene *n* at the sum of the frames before it and
  there is no arithmetic left at a join: the sum of integers is an integer. `framesOf` is the one
  place a length or a start becomes one, which is what turns a scene of `0.1` seconds at 24 into 2
  frames rather than a float tail. The cut states its own rate, and `readProject` refuses one the
  project does not share - two rates are two grids - beside the version refusal and for the same
  reason: one door, so `status`, `validate`, `preview`, `export`, a run and the page say one
  sentence. `SCHEMA_VERSION` is `2`, and a cut at `1`, which stated seconds and no length of its
  own, is converted once on the way in by `convertCut`, at the rate the project states, with each
  length taken from the storyboard it names - so an older project opens as the film it always was
  and is written again on the grid. A fade is a whole number of frames too, and the caption cues and
  the plan's length come off the same grid, which is what makes a cue's in-point a frame boundary.
  `src/formats.js`, `src/project.js`, `src/assemble.js`, `src/timeline.js`, `src/render.js`,
  `src/overlays.js`, `docs/formats.md`, `test/assemble.test.js`, `test/timeline.test.js`,
  `test/formats.test.js`, `test/project.test.js`, `test/planner.test.js`, `test/templates.test.js`,
  `test/init.test.js`, `test/jobs.test.js`, `test/render.test.js`, `test/status.test.js`,
  `test/yaml.test.js`. Proved by `test/assemble.test.js` and `test/timeline.test.js`.

- **cbcff8b** · 2026-12-05 · A write names the revision it read — the cut was written whole from two
  places, `timeline --scenes` and the page's save, and neither said what it had read, so a person
  with both open lost the slower drag without a message. The cut and the storyboard carry a
  `revision` now: a write states the one it read, one more of it is stamped, and a write naming a
  revision the file has moved past - or naming none once the file states one - is refused with both
  numbers and the count of scenes the file holds now. `timeline --revision` is that number for a
  script. The interface answers the refusal with a 409 and the cut as it stands, and the page draws
  both, so a stale drag is a sentence and the real strip rather than an overwrite. `assemble` states
  no revision, because a cut rebuilt from the assets is a film no reader has held: a page that held
  the old one is refused and reads it again. `src/formats.js`, `src/timeline.js`,
  `src/storyboard.js`, `src/assemble.js`, `bin/clipspindle.js`, `gui/server.js`, `gui/app.js`,
  `docs/formats.md`, `test/timeline.test.js`, `test/gui.test.js`, `test/cli.test.js`,
  `test/formats.test.js`, `test/planner.test.js`, `test/generate.test.js`. Proved by
  `test/timeline.test.js`.

- **b753f4e** · 2026-12-05 · Refuse a schema this build does not know — `SCHEMA_VERSION` was stamped
  into every file this tree writes and compared with nothing, so a project from a build that knows a
  newer version was opened, planned, cut and written back: the unknown fields survived only because
  the rewrites carry `schema_version` forward, which kept the number honest while the file was
  rewritten from an out-of-date reading of it. `readProject` compares it now - a file stating a
  version above `1` is a `ProjectError` naming the version found and the one supported, and every
  caller goes through that one read, so `status`, `validate`, `preview`, `export`, a run and the
  page report the sentence without a rule of their own. A file at `1` or below reads as it did, and
  a file stating no version is read as `1`, because every writer here stamps one.
  `src/formats.js`, `src/project.js`, `docs/formats.md`, `test/project.test.js`,
  `test/formats.test.js`. Proved by `test/project.test.js`.

- **8780155** · 2026-12-05 · A backend that never answers is a call that fails — a `local` run
  settled on its program's `close` and nothing else, so a generator that stopped answering kept its
  scene in flight, the job open and `jobs/gpu.lock` held: the next run was refused for a job that
  had stopped being alive an hour earlier, and `retrying` had nothing to retry. A call is held to
  `DEFAULT_CALL_LIMIT_MS` now - an hour, taken by `createLocalBackend` as `limitMs` - and past it
  the child is killed and the call fails as a `BackendError` naming the scene, the limit and the
  lines the program printed. A failure rather than a stop, so the profile spends its `attempts` on
  it and the log names each try, while a person's cancel is still honoured once; the slot and the
  lock are let go by the `finally` that already ran. The two fixture programs that hang write their
  line with a synchronous write, so what they said is proved rather than raced against the kill.
  `src/backends/local.js`, `docs/formats.md`, `test/local-backend.test.js`, `test/formats.test.js`,
  `test/render.test.js`. Proved by `test/local-backend.test.js`.

- **58164c9** · 2026-12-05 · A program that never exits is a run that ends — `preview` and
  `export` waited on one thing: the renderer's `close`. A wedged encoder therefore left a promise
  nothing settled and a window nobody could close, because `kill()` was called nowhere in
  `src/render.js`. A render is held to `DEFAULT_RENDER_LIMIT_MS` now - an hour, stated beside
  `DEFAULT_RENDERER` and taken by `renderProject` as `limitMs` - and past it the child is killed
  and the run refuses with the file, the program, the limit and the last lines it printed. The
  kill changes where the answer comes from rather than when: the run still ends on `close`, so a
  refusal is never built from half a line, and a program that finished as the clock fired is a
  render rather than a timeout. `src/render.js`, `docs/formats.md`, `test/render.test.js`,
  `test/formats.test.js`. Proved by `test/render.test.js`.

- **14bafad** · 2026-12-05 · Name the last entry after the step it repeats — the entry for the
  segment's last step was written in its own words rather than in the step's title, so the check
  that pairs every commit with an entry saw one with none, and the segment gate stopped on the one
  file whose only job is to describe work. This one names it after the step, stamps `6d5abdf`
  beside it, and records this commit. `CHANGELOG.md`. Proved by `test/changelog.test.js`.


- **6d5abdf** · 2026-12-05 · The suite says what it does not run — the README said what the suite is
  and never what a green run leaves unproven, so a reader deciding whether to trust one had to read
  the headers of twenty-odd test files to find out, and a reader does not. It is a list now, each
  gap paired with what would cover it: no program is called except by the fixture film, no model is
  loaded, no connection is opened, no media is decoded, and no font is measured on a machine
  without one. The list is paired with the suite the way `docs/formats.md` is paired with the
  modules - `test/package.test.js` reads every test file for a `skip` and fails when one it finds
  is not named, so the list cannot drift behind the suite that made it true. It caught its own
  first draft: three files skip, not the two the step's prose implied. `README.md`,
  `test/package.test.js`. Proved by `test/package.test.js`.


- **609f3fd** · 2026-12-05 · Run the renderer once on a fixture film — every test of a render read
  the argv the renderer would be handed, because the renderer was a script the test wrote: real
  child processes, real quoting, real failure states on every platform, and not one filter graph
  parsed by the program that has to parse it. A face without the glyph, a `concat` of two scenes
  whose rates disagree and a `-t` that closes on zero frames all passed. `test/fixtures.test.js`
  runs the program: it exports two scenes built on a source `lavfi` makes out of a colour, a size,
  a rate and a length, so nothing binary enters the tree and nothing is downloaded, and it holds
  the delivery to a file that exists, holds bytes and lasts within one frame of the cut - measured
  by the probe rather than read from the record. A machine with no program skips and says what it
  did not prove, so the suite still exits 0 - the job installs the pair for that reason, and
  `docs/formats.md` states which half proves what. `test/fixtures.test.js`,
  `docs/formats.md`, `.github/workflows/ci.yml`. Proved by `test/fixtures.test.js`.


- **5e93601** · 2026-12-05 · Ask a better question — a report arrives as "it does not work", and
  the two facts that would make it answerable are the version and the command the person has
  already run to find the fault. The repository asked for neither, so the first round of every
  report was spent asking. Two forms and no more: a fault is asked for as the version, the
  command, what it printed and what was expected, all four required, so a report without them
  cannot be submitted; an idea is asked for as the command that got in the way and what the
  person was making, because a feature stated as a verb can be argued about and one stated as a
  feeling cannot. The blank issue is off, and the one report that must not be public is offered
  the private channel instead. `.github/ISSUE_TEMPLATE/bug_report.yml`,
  `.github/ISSUE_TEMPLATE/feature_request.yml`, `.github/ISSUE_TEMPLATE/config.yml`,
  `test/package.test.js`. Proved by `test/package.test.js`.


- **42b1812** · 2026-12-05 · Say how to report a hole — the tool runs a project's media through
  `ffmpeg` and serves a page over the same functions the command line calls, and a person who
  finds a way past that had nowhere to send it but a public issue, where a usable report is a
  usable exploit. `SECURITY.md` names the private advisory flow as the channel, lists what counts
  as a hole - a path out of the project, a command the project did not name, a page that serves
  something outside `gui/`, a secret read from another program's file - and what does not, so a
  reporter is not guessing about a loopback page or a model doing something the tool never asked
  for. It says what an answer looks like and by when. `README.md` points at it in the requirements,
  before the install step, because a policy nobody links is one nobody reads. `SECURITY.md`,
  `README.md`, `test/package.test.js`. Proved by `test/package.test.js`.


- **2c97e61** · 2026-12-05 · Run the suite on every push — `npm test` is the one check between a
  change and `main`, and it ran when somebody remembered to run it: the README already promised
  that a clone had everything the gate needed, and nothing acted on the promise. The workflow is
  that act - on a push and on a pull request, on `ubuntu-latest` and on `windows-latest`, on the
  Node major `engines` states, with no secret, no cache and no path that lives only in a local
  clone, so a path test that disagrees with itself across the two platforms fails on the platform
  it disagrees with rather than after a release. `test/package.test.js` holds the file to the
  promise from the other side: the events and their lack of a branch filter, the version read from
  `package.json` rather than repeated, both runners, the `npm test` step, and the three ways a job
  starts depending on one machine. `.github/workflows/ci.yml`, `test/package.test.js`.
  Proved by `test/package.test.js`.


- **e433cf2** · 2026-12-05 · Wrap the delivery entry at the house line length — three lines of the
  entry below ran past a hundred columns, which `test/changelog.test.js` reads as a failure, so the
  segment gate stopped on a file whose only job is to describe work. This one reflows them, and
  stamps `02ffe95` beside them in the same commit. Proved by `test/changelog.test.js`.


- **02ffe95** · 2026-12-05 · The delivery measures its own film — the record's frame, rate and
  length were the plan's arithmetic, so an encoder that ran out of room or a graph that dropped a
  scene left a record describing a film nobody had, and every later reader trusted it instead of
  opening the file. `exportProject` now asks the `ffprobe` that ships beside its `ffmpeg` for the
  width, the height and the duration of what it wrote, and holds them against the record it is
  about to write - the frame equal, the length within one frame at the record's rate - refusing
  with both numbers past that. The probe is resolved before the render, so a machine without one
  fails before it spends a render rather than after it, and `validate` names the same absence as
  `renderer-probe-missing` beside `renderer-missing`. `README.md` and `docs/formats.md` name the
  pair as one install. `src/export.js`, `src/validate.js`, `test/render.test.js`,
  `test/validate.test.js`, `test/formats.test.js`, `test/cli.test.js`. Proved by
  `test/render.test.js` and `test/validate.test.js`.


- **e87d811** · 2026-12-05 · Export the shape the project states — a delivery that named no format
  followed `DEFAULT_FORMAT`, so a project stating `4:5` was delivered as `9:16` while `preview` of
  the same project was `4:5`: two commands describing one film in two shapes, and neither saying so.
  `exportProject` now reads the shape off `project.yaml` before the render - the film's name is made
  of it, so a `4:5` project lands in `exports/portrait.mp4` - and keeps the format as it was asked
  for, or `null` where the project supplied the shape. The record writes no `format` line in that
  case, because the YAML subset has no form for a `null` and the shape is stated once in
  `aspect_ratio`; `--json` still reports `"format": null`. `src/export.js`, `bin/clipspindle.js`,
  `docs/formats.md`. Proved by `test/formats.test.js` and `test/render.test.js`.


- **6ba9a60** · 2026-12-05 · Give the step its entry, and stamp the one before — recording a step
  runs its `Verify:` and lands the work in the same command, so the commit carrying segment 16's
  first step existed before its entry could be written into it. This one records `6275bad` beside
  it and stamps `d4a9e84`, which was still reading `pending`. No source or doc changes beyond this
  file. Proved by `test/changelog.test.js`.

- **a4fc710** · 2026-12-05 · Restamp the entries the rebase moved — shipping the branch fetched a
  `main` that had moved, and the rebase that followed replayed thirteen commits onto it, so five
  entries named hashes that no longer exist. This one restamps them: the four steps of segment 13
  (`06b5e55`, `fa8dc81`, `fa0bf73`, `43ebbd9`) and `1c39126` for the docs step, and it records
  `815690a`, Merge pull request #3 from seven-lynx/feat/variation-mode, the commit no turn could
  write an entry for, because it did not exist until the forge made it. No source or doc changes
  beyond this file. Proved by `test/changelog.test.js`.

- **9a30133** · 2026-12-04 · Give the merge commit its entry — `gate --merge` landed the slice as a
  merge commit, and the changelog check counts every commit, including one the forge makes: that is
  the only kind no turn can write into, because it does not exist until it is made. This entry
  records `8cdc72c` beside the six it carries and stamps the last of them, so `main` passes the gate
  it landed under. No source or doc changes. Proved by `test/changelog.test.js`.

- **8cdc72c** · 2026-12-04 · Merge pull request #2 from seven-lynx/feat/clipspindle — the merge that
  put segment 10 and the nine before it on `main`, as a merge commit rather than a squash, because a
  squash rewrites the hashes the stamped entries claim. Nine segments, thirty-eight steps, all
  gated. Its own entry is written after it rather than in it, for the reason above.
  Proved by `test/formats.test.js`, which holds the six sections it carries.

- **91d62d2** · 2026-12-04 · Document the brief the planner reads — `docs/formats.md` grows
  `## The brief` ahead of `## project.yaml`, because it is the first file a person writes: the
  four parts `init` writes, `## What this is` as the one section that becomes scenes, how one
  sentence of it is one scene, how `target_duration_seconds` is shared out, and the three briefs
  `plan` refuses.
  `test/formats.test.js` holds the section to `BRIEF_FILE` and `BRIEF_SECTION`, and `PAID` gains
  `src/planner.js`, so a header that goes back to calling the brief undocumented fails the suite.
  `src/planner.js` names the section instead. Prose and doc only: no behaviour changes.
  Proved by `test/formats.test.js`.

- **5141c1b** · 2026-12-04 · Document the preview path and what a render call looks like —
  `docs/formats.md` grows `## Preview and render` in three subsections: the preview at
  `edit/preview.mp4`, drawn 480 pixels on its long edge at `veryfast` / `crf 30` and writing no
  record; the program and the argv `renderArgv` builds from the plan rather than from the flags; and
  the delivery record, named where it is stated rather than printed a second time.
  `test/formats.test.js` holds the section to `PREVIEW_FILE`, `PREVIEW_LONG_EDGE`, both qualities
  and `DEFAULT_RENDERER`, and fails if the record's key table appears outside `## Exports`.
  `src/render.js` stops calling the three a debt. Prose and doc only: no behaviour changes.
  Proved by `test/formats.test.js`.

- **d00a618** · 2026-12-04 · Document the line a log is made of — `docs/formats.md` grows `## Logs`,
  working one line of `logs/<job>.log` and stating the closed `LOG_EVENTS` list, that nothing in a
  line is a timestamp, that a log is appended rather than rewritten, and that an absent subject or
  detail stops a line rather than padding it. `test/formats.test.js` holds the event table against
  `LOG_EVENTS` and splits the worked line into its four fields, so a line naming an event the module
  never heard of fails. `src/logs.js` stops calling the shape a debt. Prose and doc only: no
  behaviour changes. Proved by `test/formats.test.js`.

- **65097f4** · 2026-12-04 · Document the profiles and the lock a run takes —
  `docs/formats.md` grows `## Profiles` in three subsections: the closed catalog of resource
  profiles in `PROFILE_NAMES` order, the three settings each name is a bundle of with a value per
  profile, and `jobs/gpu.lock` - one job name per line, stale by a finished record rather than by
  a clock. It says which settings a project overrides, that `attempts` is not one of them, and that
  a cancelled step is never retried. `test/formats.test.js` gains `tableRows` and holds the catalog
  against `PROFILE_NAMES`, each profile's bundle against `RESOURCE_PROFILES`, and the lock against
  `SLOT_FILE`. `src/profiles.js` stops calling the catalog and the lock a debt. Prose and doc only:
  no behaviour changes. Proved by `test/formats.test.js`.

- **7fd857a** · 2026-12-04 · Document the delivery record and the caption beside it —
  `docs/formats.md` grows `## Exports` in three subsections: the formats `--format` may name, in
  `EXPORT_FORMATS` order with the ratio each fills; the record `exports/<format>.yaml` keeps, its
  ten keys in `recordOf`'s order and no line for what the run did not state; and the caption file
  `exports/<format>.srt`, owed on three absences rather than written empty.
  `test/formats.test.js` holds the formats against `Object.keys(EXPORT_FORMATS)` and the record's
  keys against `recordOf`, read out of `src/export.js` as bytes the way the `PAID` table is, so a
  key added, dropped or reordered in either place fails. `src/export.js` stops calling both a debt.
  Doc and prose only: no behaviour changes. Proved by `test/formats.test.js`.

- **bfaf50d** · 2026-12-04 · Document the transitions a cut may name — `docs/formats.md` grows
  `## Transition types`, beside `## Visual types`: the closed list `TRANSITIONS` holds, in its
  order, with `cut` as the one every scene after the first joins with and `fade` as the one the
  first opens with out of nothing, and the note that a fade overlaps two scenes so
  `duration_seconds` reports the film rather than the schedule. `test/formats.test.js` holds the
  section's table against `TRANSITIONS` through `tableCells`, so a name one copy has and the other
  never heard of fails in either direction. `src/assemble.js` stops calling the list a debt the doc
  records nowhere, and `src/overlays.js` and `src/brand.js` stop citing it as the precedent for a
  debt of their own - theirs are still open. Prose and doc only: no behaviour changes. Proved by
  `test/formats.test.js`.

- **ff52e74** · 2026-12-04 · Keep only the debts that are debts — the three headers that cited a
  paid debt as the precedent for one still owed now name the section each waits for instead.
  `src/profiles.js` drops `JOB_DIRECTORY` and waits for `## Profiles`: the three names, the
  settings each one is a bundle of, and the lock file a run leaves in `jobs/`. `src/render.js`
  waits for `## Preview and render`: the preview path, the program a render calls and the argv
  it builds, and the delivery record a finished export writes. `src/export.js` waits for
  `## Exports`: the record beside the file, and the caption file whose absence is stated rather
  than filled in. `src/overlays.js` and `src/brand.js` keep their pointer to `TRANSITIONS`,
  because that debt is still open. `test/formats.test.js` grows `PAID` by the three entries and
  gives the column its truer name - the section its header answers to, paid or still owed - so
  a retired citation fails the suite. Comment text only: no behaviour changes. Proved by
  `test/formats.test.js` and `test/package.test.js`.


- **5f81f97** · 2026-12-04 · Say what the doc states — five headers stopped calling a debt the doc
  has paid, and kept the ones that are still debts. `src/project.js` no longer says
  `docs/formats.md` "names no list" of aspect ratios: `## Aspect ratios` carries the same six in the
  order `ASPECT_RATIOS` holds them, and `test/formats.test.js` holds the two copies against each
  other. `src/jobs.js` no longer says the doc "works no example of the record" - `## Job record`
  works `jobs/<job>.yaml`, which the same suite reads in the shape `writeJob` writes.
  `src/backends/local.js` no longer says `project.yaml` has no field for a model or a runtime:
  `generation.local.model` and `generation.local.runtime` are fields, given a section by
  `## Backends` and read by `src/backends/select.js`. `src/logs.js` keeps what is still true - no
  section prints a line of `logs/<job>.log` - and stops citing `JOB_DIRECTORY` in `src/jobs.js` as
  the model of an unpaid debt. `src/assemble.js` keeps `TRANSITIONS`' own debt and names the section
  it waits for, `## Transition types`, instead of pointing at the YAML subset header, which records
  no debt any more. `test/formats.test.js` grows the case that reads the five modules as bytes: the
  retired wording fails the suite, so a later session cannot re-introduce the claim the rest of the
  file disproves. Proved by `test/formats.test.js`.

- **98750e1** · 2026-12-04 · Say where the pair comes from — the doc half of the slice, and the
  half a reader trusts: `docs/formats.md`'s `## Backends` stops calling the pair a `local` run
  needs debt, and says where it comes from instead. `generation.local.model.file` is a project
  path resolved against the directory, `generation.local.runtime.command` a name on `PATH` or a
  path; an explicit option wins over the file and the file over nothing, both halves taken whole,
  so a caller who states one is never half-overruled by the file it was handed; and a machine that
  has the field and not the file, or the command and not the program, is `validate`'s question,
  answered with the field to fix. The sentence that a project moved to another machine is "asked
  for them again" goes with the debt paragraph, because it is not asked again: it is asked to fix
  one field. `## project.yaml` gains the same precedence in a clause, and `README.md`'s first
  Status gap becomes what is still true - a `local` run needs weights and a program, both stated
  in the project, and a project that states neither is refused with the leaf it lacks.
  `test/formats.test.js` holds the section against the two dotted fields
  `src/backends/select.js` reads and refuses by, so the doc cannot drop one while the code keeps
  reading it. Proved by `test/formats.test.js` and `test/package.test.js`.
- **6f2eb3a** · 2026-12-04 · Stamp the validate entry, and record the proof the run makes —
  `CHANGELOG.md` gains the entry for the commit that proved `generate` fills a scene from the pair
  `project.yaml` states, and fills in the hash the turn before it had to leave open - `b8f21c9`,
  whose subject that entry already repeated. One hash still reads `pending`, because a hash cannot
  be written before the commit that answers to it exists, and that commit is this one. Proved by
  `test/changelog.test.js`.
- **6440f7e** · 2026-12-04 · Fill a scene from a program — the proof the slice exists for, and the
  one a staged backend cannot stand in for: `generate` fills a scene from a program with nothing
  but `project.yaml` saying which. `test/generate.test.js` builds a project the tool made, names
  `generation.local` inside it - a model file of a few bytes, and `process.execPath` running a
  stub the test writes at `scripts/stub.mjs` - and calls the two functions the command line calls,
  `backendFor` and `runJob`, handing them no model and no program of their own. Both scenes end
  `ready` at `assets/generated/`, the record's steps name `backend: local` with the project's own
  `wan-2.1-1.3b`, and the bytes the program wrote carry that name too, so the fixture shows the
  pair travelling from the file to the program rather than being asserted at the seam it passes.
  The second test is the other half of the same promise: a stub that writes one line to stderr and
  exits 3 leaves the scene `failed` with the last line the program said as the reason, no asset
  and no partial file, which is a refusal a person can act on rather than a number nobody can. The
  stub is `.mjs` because a project with no `package.json` reads `.js` as CommonJS, and the runtime
  is the installed Node rather than a script with a shebang, so one fixture runs on Windows and on
  Linux with no shell. Proved by `test/generate.test.js`.

- **b8f21c9** · 2026-12-04 · Report what this machine is missing — `validate` asks the other
  question a run would stop on: whether this machine can run what the project states. A `local`
  project is reported with `generation-model-missing` when `generation.local.model.file` names a
  path that is not a file, and `generation-runtime-unknown` when
  `generation.local.runtime.command` is a command no directory on `PATH` holds - both told the way
  the media findings are told, with the path as the project spells it, and both silent for a `mock`
  project and for a `local` project that states no block at all, because a placeholder asks no
  machine for anything and `backendFor` is where that refusal belongs. `src/backends/local.js`
  exports the one lookup that answers it, `findCommand` with `isFile` beside it, rather than
  letting `src/validate.js` walk `PATH` a second time and answer differently the first time either
  one learned about a platform; that walk now takes the directory it answers against, so a command
  carrying a separator resolves against the project - the `cwd` the program is really started in -
  and the presence check and the run cannot disagree about a command written as
  `scripts/generate.py`. `validate` also gains `--json`, the report the engine already hands back
  as data and the one reporting verb that did not print it; the usage block names it, and the two
  tests that had asserted the refusal now prove the flag is per verb instead. Proved by
  `test/validate.test.js` and `test/local-backend.test.js`.

- **4d3f5e0** · 2026-12-03 · Read the pair from the project the selector is handed —
  `backendFor` no longer needs its caller to name the model and the program: with
  `{ model, runtime }` omitted it reads `generation.local`, resolving `model.file` against the
  project directory - relative when it carries no root, as written when it does, the ruling
  `src/project.js` applies to media already - and handing `runtime.command` on as written, because
  a name on `PATH` is the backend's question to walk, not this module's. An explicit option still
  wins, whole rather than field by field, so a caller is never half-overruled by the file it was
  handed. A project that names `local` and states neither leaf, with no option to stand in for it,
  is refused with the dotted fields it lacks - both in one sentence, the way `validateProject`
  reports its findings - instead of reaching a backend that could only say
  `no model file was named`, a sentence a person cannot act on.
  `src/backends/select.js` carries it, header to branch; `test/gui.test.js` follows the refusal one
  layer up, where the page shows the engine's words about the field rather than the machine's about
  a missing file. Proved by `test/backend-select.test.js` and `test/gui.test.js`.

- **36e5ed0** · 2026-12-03 · Name the model and the program a local run needs — `project.yaml` gains
  `generation.local`, the pair a `local` run needs, stated once: `model.name`, `model.file` as a
  project path, `runtime.command` as a name on `PATH` or a path, and `runtime.args`. Three of the
  leaves are settings, so `SETTING_PATHS` grows by them in the doc's order and `status` reports each
  with the layer that won; `args` is a block sequence and stays out of the settings table, because
  a list is not a leaf a layer decides, and a flow list is a construct the reader refuses: the
  worked example writes it one word to a line rather than `[...]`. `validateProject` gains the shape
  check as findings rather than a throw - `generation-local-invalid`, with the dotted `field` at
  fault, once per key, and `args` when it is not a list of words - so a project a person can repair
  is reported and the block still loads. No caller changes: the seam `backendFor` already has is
  what a later step fills from this block. Proved by `test/project.test.js` and
  `test/status.test.js`.

- **992bfad** · 2026-12-03 · Document the YAML subset the reader accepts — `docs/formats.md` gains
  `## The YAML subset` and the two tables under it: `### Read`, the eleven constructs the reader
  keeps and what it has to keep about each one (key order, the column a comment sits at, the escapes
  that read back as the same characters), and `### Refused`, the fourteen it turns down with the
  reason told in the round trip's terms - a construct the writer would not print back character for
  character is one the reader names instead of normalising, so `"b\/c"` is refused and the line
  ending is the one deliberate exception. `src/yaml.js` stops keeping the two lists in a header
  comment and exports them as `READ_CONSTRUCTS` and `REFUSED_CONSTRUCTS`, frozen, which is what the
  doc has to be checked against. `test/formats.test.js` imports both and holds each table against
  its array in order, so a construct added to one side and not the other fails the suite, with the
  `subsection` helper that reads one `### ` half of a `## ` section, and a closure test for the pair
  (frozen, no repeats, no name in both) - the parity the visual types and the asset states already
  have. Proved by `test/formats.test.js` and `test/yaml.test.js`.

- **8f9456f** · 2026-12-03 · Document the backends a project may name — `docs/formats.md` gains
  `## Backends`: the closed list behind `generation.video_backend`, `local` and `mock`, in the
  module's order and for the reason the visual types are closed, with a row each for an asset a
  model on this machine makes and for a placeholder made without one, a paragraph saying a project
  that names none is refused with the two there are rather than handed a default, and the debt
  stated as debt - a `local` run needs a model file and the program that runs it, no field in
  `project.yaml` carries either, so they are the caller's to hand over and a machine without them is
  refused with what is missing rather than with a stack trace. `test/formats.test.js` imports
  `BACKEND_NAMES` from `src/backends/select.js` and holds the doc's table against it, the parity the
  visual types, the asset states and the aspect ratios already have, plus the two claims a table
  cannot carry - the setting the list closes, and that neither half of a `local` run has a project
  field. Proved by `test/formats.test.js` and `test/backend-select.test.js`.

- **6b768b4** · 2026-12-03 · Document the job record a run writes — `docs/formats.md` gains `## Job
  record`, `## Step states` and `## Job states`: the `jobs/<job>.yaml` a run rewrites after each
  step so an interrupted run resumes at the scene it stopped on, worked as a record with its four
  always-present keys (`schema_version`, `job`, `state`, `steps`) and the seven a step may add and
  takes no line for when it has nothing to say (`backend`, `model`, `software`, `path`, `bytes`,
  `reason`, `settings`) - so an absent value is absent rather than a `null` a reader would take as a
  choice. The section says the seed is the job's name hashed with the scene's id, that a `done` step
  whose file went is work again, that a run which filled no step writes no record, and where `jobs/`
  sits among the directories the tool fills; the lede now tells the three files a person edits from
  what the tool leaves, which the README already promised and the doc had not said. Both state lists
  are closed tables in the module's order. `test/formats.test.js` reads the record with `parse` and
  `toValue` and holds it against `src/jobs.js` - the four keys in `writeJob`'s order, every further
  key on a step against the list `stepEntry` writes, and each state against the list that holds it -
  so a key or a state added to one side and not the other fails the suite, the parity the visual
  types and the asset states already have. The record is the doc's fourth worked example, so
  `test/yaml.test.js` counts four and round-trips it with the three project files. Proved by
  `test/formats.test.js` and `test/yaml.test.js`.

- **6bf63b6** · 2026-12-03 · Say what the project is, and licence it as AGPL-3.0 — `README.md` stops
  being a five-line note and becomes the page a stranger reads first: what the product is, what a
  project is on disk, the requirements, a quickstart that was run before it was written (a template
  project renders a thirty-second `edit/preview.mp4` with no model and no media), the eleven verbs,
  the page, and the two gaps that are still debts. `LICENSE` is AGPL-3.0 verbatim, taken from the
  licence's own source rather than retyped; `package.json` states `AGPL-3.0-only` in place of `MIT`
  and carries the one-line description the repository's About repeats, because a tool that may be
  sold or hosted wants terms a hosted fork has to answer to. `test/package.test.js` gains six tests
  that read the pair from both sides - the verbs in `bin/clipspindle.js`'s usage block against the
  README's table, the Node version and the no-dependency claim against `package.json`, the doc the
  README names against the tree, the licence id against `LICENSE`'s title, and no local-only path
  in a tracked page - so a front page that drifts from the command line fails the gate rather than
  the reader. Proved by `test/package.test.js`.

- **f435618** · 2026-12-03 · Document the aspect ratios the validator enforces — `docs/formats.md`
  gains `## Aspect ratios`: the six shapes `ASPECT_RATIOS` holds, in the module's order, with where
  the list is enforced (`output.aspect_ratio`) and the rule that a render fits the largest
  even-pixel frame of the shape inside `output.resolution` instead of cropping to another.
  `test/formats.test.js` reads that section as a table and holds it against `src/project.js` in both
  directions, so a ratio added to one side and not the other fails the suite - the parity the visual
  types and the asset states already have. Proved by `test/formats.test.js`.

- **14d6194** · 2026-12-03 · Record the storyboard interface and stamp the variation entry —
  `CHANGELOG.md` gains the group the GUI phase opens, with the entry for the commit that built the
  interface, and fills in the hash the previous turn had to leave open - a hash cannot be written
  before the commit that answers to it exists. Two debts are written down rather than fixed: the
  closed backend list has no section in `docs/formats.md`, and `project.yaml` cannot name the model
  or the program a `local` run needs. Proved by `test/changelog.test.js`.

- **611a4e1** · 2026-12-03 · Add a changelog and backfill every commit — `CHANGELOG.md` records
  every commit that landed before it, newest first and grouped by the phase each one served: what
  changed, which files carry it, and the test that proves it. `test/changelog.test.js` reads the
  file as a tracked file and holds it to its own shape, so an entry cannot lose its hash, its
  proof or the house line length without the gate saying so. Proved by `test/changelog.test.js`.

### 5. GUI

- **342477f** · 2026-12-03 · Keep the CLI available for automation — the command line gains the
  seven verbs the page offered as routes: `generate` (`backendFor` then `runJob`), `job` (`readJob`
  and `readLog`, printed as the object `GET /api/job` answers with), `cancel` (`requestCancel`),
  `assemble`, `timeline` (a read, and a write with `--scenes`), `preview` and `export` - so a
  script drives a whole project from a brief to a delivery without the page being open. `main`
  becomes `async` and awaits its verb; the engine's refusals (`AssembleError`, `BackendError`,
  `ExportError`, `GenerationError`, `JobError`, `LogError`, `ProfileError`, `RenderError`,
  `TimelineError`) exit 1, while a `--job` name that is not a file name and a `--scenes` list that
  will not parse exit 2 - "the project says no" stays apart from "you typed it wrong".
  `src/timeline.js` moves out of `gui/`, where the command line could only have reached it by
  importing the interface, and `gui/server.js`, `gui/app.js` and `test/timeline.test.js` follow it.
  `README.md` names the verbs that exist and the page that is no longer planned. Proved by
  `test/cli.test.js`.

- **45f0d11** · 2026-12-03 · Add preview and timeline to the GUI — `gui/timeline.js` is the cut as
  the interface moves it: `timelineOf` reports `edit/rough-cut.yaml` in film order, joined to the
  lengths the storyboard states; `writeTimeline` writes a reordered, retimed schedule back into
  that same file - carrying every block it does not own (`audio`, `captions`) and refusing an id
  the cut does not hold, a scene named twice, a start no film can begin at and a join nothing can
  draw; `previewTimeline` renders the cut to `edit/preview.mp4` and records no delivery. The order
  of the entries in the cut is the order `planRender` plays them, so the file the page writes is
  the film the CLI previews and exports. `gui/server.js` gains `GET`/`POST /api/timeline` and
  `POST /api/preview`, and a `TimelineError` or `RenderError` answers 400 in the engine's words
  rather than 500. `gui/app.js` draws a row per scene with a start field and an up/down handle,
  re-times the strip from zero on a move, writes it on `Save` and writes then renders it on
  `Preview`; `gui/index.html` gains the panel. Two debts are recorded rather than fixed:
  `assembleProject` still re-derives order from the storyboard, so re-assembling after a reorder
  resets it, and `README.md` still says the GUI is planned. Proved by `test/timeline.test.js` and
  `test/gui.test.js`.

- **219f704** · 2026-12-03 · Build the storyboard and job-status interface — `gui/server.js` is
  five literal routes over the engine, so the page has no pipeline of its own: `GET /api/project`
  is `status`, `GET /api/job` is `readJob` and `readLog`, `POST /api/job` is `runJob`,
  `POST /api/cancel` is `requestCancel`. There is no static handler to resolve a path, so a request
  cannot reach anything outside `gui/`. `gui/app.js` draws the settings, the scenes and their asset
  states from that one report and polls the job while a run is in flight, because the record and the
  log are written per step; `gui/index.html` holds the shell and the design tokens. `backendFor` in
  the new `src/backends/select.js` turns `generation.video_backend` into a backend, closing the list
  to `local` and `mock` and refusing a project that names neither instead of defaulting one - a
  sibling of `src/backends/index.js`, which both factories import and a selector inside it would
  cycle. `project.yaml` still has no field for a model or a runtime, so `local` reports what its
  machine is missing, and `docs/formats.md` has no section for the closed list; `gui/server.js`
  binds the loopback and has no token. All three are debts its headers record. Proved by
  `test/gui.test.js` and `test/backend-select.test.js`.

### 4. Reliability and templates

- **5c447d3** · 2026-12-04 · Document the brands directory — `docs/formats.md` grows `## Brands`
  between `## Variants` and `## Job record`, because a kit is the fourth file a person writes:
  the file `brands/<name>.yaml` as `BRAND_DIRECTORY` and `KIT_EXTENSION` spell it, `DEFAULT_KIT`
  as the name a caller who names none gets, the blocks `KIT_FIELDS` orders, the roles
  `COLOR_ROLES` closes with `COLOR_PATTERN` as the one form a colour may take, and one worked
  example a person copies - three colours by role, a logo, a font and an end card.
  `test/formats.test.js` reads the section by heading and holds it to the engine in both
  directions: the example written through `writeBrandKit` is the text the doc prints byte for
  byte, and read back through `readBrandKit` it is the tree the example states, with the block
  order read out of `src/brand.js` rather than restated. `test/yaml.test.js` counts the corpus it
  reads as six examples rather than five, and `src/brand.js` stops calling the section a debt and
  names it. Proved by `test/formats.test.js` and `test/yaml.test.js`.

- **4c145a5** · 2026-12-04 · Write a kit from a file - `brand --write <kit> --file
  <kit.yaml>` reads the file with the subset the project's own files go through, hands the tree to
  the engine, and prints the file it landed in: `brands/dusk.yaml: written - dusk`. The writing is
  still the engine's, which `test/cli.test.js` holds by comparing the bytes with `writeBrandKit`
  on a second project: `brands/` appears with the project's first kit, the blocks are ordered by
  `KIT_FIELDS`, a block this build does not know following rather than dropped, and the kit reads
  back through `readBrandKit` as the tree the file held. A file the subset will not read exits 1
  in a `BrandError` naming the path and the line, a file that is not a kit of named blocks exits 1
  in `checked`'s words, and `--write` alone, `--file` alone or either with `--name` is a usage
  error before any file is opened. `bin/clipspindle.js` gains `kitFrom` beside `patchFrom`, and the
  two flags in the usage block. Proved by `test/cli.test.js`.

- **85043ad** · 2026-12-04 · Apply a kit to a frame - `brand --name <kit>` is the verb `applyBrand`
  was waiting for: it opens the kit the project holds under that name, places its end card in the
  frame `output.resolution` states, and prints the report in the engine's words - the file and the
  kit, a row per colour role, the logo and each font with the file it names, and the card's words,
  the lines they fill and the rectangle they were placed in - then each finding's own sentence and
  the summary that counts what it placed. Nothing is written, which `test/cli.test.js` holds by
  comparing the project's bytes before and after, and a landscape project places the same card in a
  different rectangle, so a second export size asks again rather than making a second kit. The exit
  code is `applyBrand`'s `ok`: a logo deleted between the run that wrote the kit and the export
  exits 1 with the finding printed before the count, and `--json` prints the same object with the
  same verdict. `OverlayError` joins `REFUSALS` beside `BrandError`, which turns a project stating
  no usable resolution into `overlayFrame`'s sentence at exit 1 rather than a stack trace - for
  `preview` and `export` too, which reach the same frame. The flags that write a kit, `--write` and
  `--file`, stay the next step's: until they land `parseFlags` refuses one at exit 2, before any
  project is opened. `README.md` still describes the read alone, which the slice's docs step owns.
  Proved by `test/cli.test.js`.

- **875603a** · 2026-12-04 · Read the kits a project holds — `brand [dir]` is the first command to
  reach `src/brand.js`, which has held a kit since `1257e3e` and said in its header that the CLI is
  one caller of it: `listBrandKits` says which kits `brands/` holds and `readBrandKit` says what
  each one states, so a row per kit names the file it lives in and the blocks that kit declares,
  padded into a column to type back into a flag. A project that has kept none says so and exits 0,
  because `listBrandKits` answers an empty list there rather than a fault. `--json` prints the same
  reads as the array `listBrandKits` maps over `readBrandKit`, and `BrandError` joins `REFUSALS`, so
  a kit whose `colors` is one value exits 1 in the engine's sentence rather than as a stack trace.
  README's command table gains the row and its project tree names `brands/`, which
  `test/package.test.js` holds to the usage block in both directions. `applyBrand` and
  `writeBrandKit` stay engine-only: the flags that reach them - `--name` and `--write` - are the
  next two steps. Proved by `test/cli.test.js`.

- **9b97f06** · 2026-12-04 · Document the variants file — `docs/formats.md` gains `## Variants`
  between `## edit/rough-cut.yaml` and `## Job record`: the file `VARIANTS_FILE` names, one name per
  alternate under a single `variants` root, the two role targets in `VARIANT_TARGETS` order with a
  scene id for anything else, the eight fields `EDITABLE_SCENE_FIELDS` states with `id` out of the
  list, and `variant-target-missing` as a report rather than a refusal. `test/formats.test.js` holds
  both tables against the modules, counts the fourth block and writes the example into a project to
  read back through `readVariants` and apply through `planVariant`, so the file it prints is one the
  engine takes; `test/yaml.test.js` counts five blocks and round-trips the new one. The debt the
  entry for `1257e3e` recorded is paid, and nothing behaves differently. Proved by
  `test/formats.test.js`.

- **f44ea8c** · 2026-12-04 · Record an alternate from the command line — `variant [dir] --record
  <name> --patch <file>` is the first command to reach `recordVariant`: the file is read with
  `src/yaml.js` and the parsed block handed to the engine, so the patch a person writes is the shape
  `edit/variants.yaml` already holds and there is no second grammar to keep in step. It prints
  `edit/variants.yaml: written - <name> changes <targets>`, the "written" line `timeline --scenes`
  prints, and `--json` prints the `recordVariant` object. A field no edit may change arrives as the
  engine's `TypeError` and leaves as the same sentence under `VariantsError` - a patch is a file a
  person wrote, so a stack trace is not an answer, and the engine keeps its `TypeError` for a
  developer. A `--patch` path that is not there, `--record` without `--patch`, `--patch` without
  `--record`, and `--name` beside `--record` are `UsageError`s naming the flag; a file the subset
  will not read is a refusal carrying the line, never a trace. `bin/`'s header list, `USAGE` and
  README's row name the third thing the verb does. Proved by `test/cli.test.js`.

- **2652e6d** · 2026-12-04 · Apply a variant to the scenes — `variant [dir] --name <variant>` is
  the first command to reach `planVariant`: it prints the findings the engine reports, then one row
  per field the alternate moved, then the summary that counts them, in the order `validate` prints
  its report. It exits 1 when anything was reported rather than applied, because a script has to
  tell a variant that applied from one that only mostly did. The verb writes no file - a variant is
  the project's own scenes with the alternates applied, so the file it reads is the only one it
  touches - and `test/cli.test.js` holds that by reading the whole tree before and after. `--json`
  prints the `planVariant` object unchanged, held against the engine on the same project because
  nothing moved; `--name` joins `USAGE`, the header's list and README's table row, so `parseFlags`
  still refuses a `--name` a verb does not take, with the verb's name in the sentence. The three
  refusals - a name no variant carries, a project with no storyboard and a file the YAML subset
  will not read - are `VariantsError`'s, through the row step 01 put in `REFUSALS`. Proved by
  `test/cli.test.js`.

- **796cb50** · 2026-12-04 · Read the variants a project holds — `variant [dir]` is the first
  command to reach `src/variants.js`, which has held variation mode since `1257e3e` and said in
  its own header that the CLI is one caller of it: `readVariants` prints `edit/variants.yaml`
  with one row per variant and the targets it names, and a project that has recorded none says
  so and exits 0, because the engine calls that a state rather than a fault. `--json` prints the
  engine's report unchanged. `VariantsError` joins `REFUSALS` in `bin/clipspindle.js`, so a file
  the YAML subset will not read exits 1 with the engine's sentence instead of a stack trace.
  README's command table gains the row and its project tree names the file, which
  `test/package.test.js` already holds to the usage block in both directions. `planVariant` and
  `recordVariant` are still engine-only: the flags that reach them are the next two steps.
  Proved by `test/cli.test.js`.

- **1257e3e** · 2026-12-03 · Add variation mode and reusable brand settings — `src/brand.js` holds a
  kit as one file per name under `brands/`: `writeBrandKit`, `readBrandKit` and `listBrandKits`
  round-trip `colors`, `logo`, `fonts` and `end_card`, and `applyBrand` draws one by name at any
  frame, reporting a colour that is not `#rrggbb`, a logo or font that is not on disk, and a card
  too long for the safe area rather than cropping it. `src/variants.js` records alternates in
  `edit/variants.yaml` (`recordVariant`) and reads the storyboard back with them applied
  (`planVariant`), targeting `hook`, `call-to-action` or a scene id, so a second hook is an entry
  rather than a second project. `docs/formats.md` has no brand-kit or variants section yet, which
  both headers record as a debt. Proved by `test/variants.test.js`. Engine only: no command
  calls it.

- **f9ca5d5** · 2026-12-03 · Add a product-ad and a feature-guide template — the catalog is
  `src/templates/index.js` now: two frozen templates, each with its summary, style, output and
  beats, and `storyboardFor` gives every beat its `scene-01` id and a `placeholder` visual.
  `init` writes `storyboard.yaml` too, so a project starts with its scenes and its `TODO:` words
  in place (`src/init.js`), and `blockData` replaces `output` the way it replaced `style`.
  `docs/formats.md` gives the catalog the section it was owed. `test/changelog.test.js` now
  measures "newest" inside an entry's group, because `Cross-cutting` is pinned above the phases
  and no phase entry could ever be the first line of the file. Proved by `test/templates.test.js`.

- **b85b73d** · 2026-12-03 · Add job cancellation, logs, retries and resource profiles —
  `src/jobs/cancel.js` leaves a cancel request beside the job (`requestCancel`, `cancelRequested`,
  `cancelSignal`), `src/logs.js` writes and reads a per-job log (`openLog`, `readLog`,
  `renderLog`), and `src/profiles.js` turns `low-memory`, `balanced` and `quality` into
  `RESOURCE_PROFILES` with one GPU slot at `jobs/gpu.lock`. `openJob` on `src/jobs.js` seeds a
  fresh record. Proved by `test/reliability.test.js`. Engine only: no command calls it yet.

### 3. Assembly and export

- **6275bad** · 2026-12-05 · Name every shape the project can be — `ASPECT_RATIOS` is six and
  `EXPORT_FORMATS` was three, and nothing said the delivery side was the short one: a cut planned
  in `4:5`, `4:3` or `3:4` could be composed and could not be shipped in its own shape. The map
  holds all six now, under names the document already used - `portrait` for `4:5`, `classic` for
  `4:3`, `tall` for `3:4` - and in `ASPECT_RATIOS`' own order, so the two lists move together or
  not at all, and the refusal names the six that exist rather than the three that happened to.
  `docs/formats.md` states its formats table in that order with the shape each ratio stays in,
  `## Aspect ratios` says each of its six is also a delivery, and `README.md`'s `export` row names
  the six. `test/formats.test.js` holds the map's values against `ASPECT_RATIOS` itself, so a
  ratio added to one list and not the other fails the suite instead of producing a film nobody
  can request. Proved by `test/render.test.js`, which pins the six names and the refusal.

- **d4a9e84** · 2026-12-05 · Say what the machine lacks — `validate` could name the weights and
  the program a `local` run loads, and had no word for the renderer: the first person to learn
  that this machine cannot draw a film was the one running `preview`, with a plan, an asset per
  scene and a cut already made. `src/validate.js` now probes the program a render would start -
  the one `src/render.js` refuses by name, looked up by the walk
  `generation.local.runtime.command` already gets - and reports `renderer-missing` when it is
  not there. `validate` takes `--renderer`, so the flag that names another program reaches the
  check and the render both; and the probe is asked of every project rather than of the ones
  that name a local model, because a `mock` project renders like any other and the program is
  missing for both. Every finding this computer contributes says `scope: 'machine'`, which is
  what lets a caller reading `--json` print what its owner edits apart from what this machine
  installs. Proved by `test/validate.test.js`, which holds the finding against a PATH with no
  `ffmpeg` on it and its absence against a program that is a file, and leaves every other
  finding's wording where it was.

- **b5b2b69** · 2026-12-05 · Refuse a run over its budget — the total a run was priced at was
  printed and never acted on, so a queue nobody could afford still started. `generate --max-seconds
  <n>` states the budget as a whole number of seconds, and a fold over it stops the run with
  `BudgetError` before the first step. `src/generate.js` keeps the comparison in `priceRun`, which
  both `generateProject` and `runJob` price with, so the engine and the flag cannot answer one queue
  two ways; `runJob` asks it before the lock, the record and the log's `opened` line, which is what
  keeps a refused run from looking like one that started and stopped. The refusal is exit `2` and
  one sentence naming the total, the budget and the flag that raises it - `clipspindle: generate:
  26s to fill, over the budget of 5s - raise --max-seconds to 26 or more, or fill fewer scenes` -
  and `--json` carries the same fact as a `generate-budget-exceeded` finding, so a script reads two
  numbers rather than prose. A queue that states no cost is never refused, because a budget held
  against a `null` is not a budget met: `report.budget` and the cost line both say so (`no budget
  applied - no scene stated a cost`), where reading the absence as a zero would stop every run on a
  backend that declares nothing. `parseFlags` learns to read a hyphen in a flag name - matched as
  a person types it, read under its camel-case name - which no earlier flag needed. Proved by
  `test/generate.test.js` for the engine and `test/cli.test.js` for the exit code, the sentence and
  the untouched tree.

- **f0d4ce9** · 2026-12-05 · Ask before the queue — what a run costs was only ever visible after the
  fact: `estimate` had no caller anywhere in `src/`, so the first time a person learned what
  `generate` would take was when the assets were already on disk. `src/generate.js` now folds it
  before anything is queued (`costOf`): one `estimate` per scene, seconds summed because they are
  spent in turn, memory at its highest because it is held all at once, and `null` where a backend
  states nothing - `0` is this engine's spelling of "nothing declared", so printing it would be a
  measurement nobody made. The fold is `report.cost`, `onCost` is handed it the moment it lands,
  `src/jobs.js` forwards that callback, and `generate` prints the line above its summary while the
  run can still be called off, `--json` carrying the same numbers. A backend that cannot answer
  stops the run with no scene queued and no file written. Proved by `test/generate.test.js` and
  `test/jobs.test.js`; the printed line by `test/cli.test.js`.

- **cddc624** · 2026-12-05 · Restamp the entries the rebase moved — shipping the branch fetched
  `main` and rebased this one onto it, which rewrote every commit the entries named, so the hash
  column pointed at four subjects no file holds any more. The four hashes now name the commits
  their entries describe, `changelog.mjs --stamp` filled in the one that was still `pending`, and
  the merge the rebase brought with it is recorded below. No code moved: the entries say what they
  said, and the check that holds a hash to its subject is green again. Proved by
  `test/changelog.test.js`.

- **d72f82e** · 2026-12-05 · Document what a caption may say — the doc carried a kit's colours,
  logo, fonts and end card and reached captions only as the sidecar an export leaves behind, so a
  reader who wanted their narration at the top of the frame, in the kit's type, with a stroke
  behind it had nothing to read. `## Brands` gains `### The caption theme`: the five keys, the
  three places with the band each resolves to, the ranges `CAPTION_RANGES` holds, what a colour
  may name and what absence draws. A new `## Captions` beside `## Aspect ratios` states what a
  caption is, the shape-to-size rule with `CAPTION_MIN_CHARS` and `CAPTION_MAX_CHARS`, that a
  line is neither broken mid-word nor cropped, and the one script this build cannot serve - text
  that puts no spaces between its words is one line and `word-too-long` rather than a word split
  at a character. `### The caption file` says the sidecar rides beside a picture that carries the
  same lines, and `README.md` says a kit styles captions too. Proved by `test/formats.test.js`,
  which reads the worked example back and asserts it states every field `src/brand.js` accepts in
  the order the writer prints them, asserts the three places and the bands they resolve to are the
  ones `src/overlays.js` holds, and asserts the section states the floor, the ceiling and the
  whitespace limit the module implements.

- **0ec07d0** · 2026-12-05 · Draw the theme — `filterText` drew the cards and the end card and
  left every caption to the `.srt` sidecar, so the theme the previous step resolved had nothing
  to be drawn on. A cue is now a layer the graph draws, on the rule a card already keeps: the
  scene it captions draws it, in the rectangle `src/overlays.js` measured, so a line is up for
  exactly the seconds that scene is and a fade takes it up with the frame it sits on.
  `drawtexts` takes the theme and adds the three options a theme can: `borderw=` and
  `bordercolor=` for the stroke, in the width resolved from the line height, and `box=1` with
  `boxcolor=` and `boxborderw=` for the background. A caller with no theme - every card, and a
  kit that states no `captions` block - emits the option list this build has always emitted, so
  a project that never wrote a theme renders as it did. `src/overlays.js` derives the band and
  the line height from the theme's `position` and `scale` against the frame it is handed rather
  than reading the pixels a kit was resolved to, and `planRender` scales a cue's rectangle into
  the film's frame the way it scales a card's, so a preview draws the caption the delivery draws
  at its own size. `plan.captions` reports the theme beside its cues, and `src/export.js`'s
  caption file is now the sidecar beside the picture rather than the only place a caption lives.
  Proved by `test/render.test.js`, which draws a stated theme and counts a stroke, a box and a
  colour on every line, draws the same cut with no theme and asserts the lines carry none, and
  measures a preview against its delivery - and by the graph test, whose first scene now carries
  its caption before the fade takes the frame up.

- **5389cca** · 2026-12-05 · State a caption theme in the kit — `style.caption_theme` was a
  string `planOverlays` reported and nothing drew, so every caption landed on one band in one size
  with no colour, stroke or box around it. A kit now states a `captions` block: `position` - `top`,
  `center` or `bottom`, each a band `src/overlays.js` owns and each the same height, so a theme
  moves a caption without changing how much of it fits - `scale` on the line height the shape
  solved for, a `color` that names a role the kit's own `colors` block states, and `stroke` and
  `background` blocks whose width and margin are fractions of that line. `CAPTION_RANGES` is the
  range each number is held to, so a theme is a proportion of the picture rather than a pixel size
  that is wrong at another resolution. An unknown key, a place no caption sits in, a role the kit
  does not state and a number outside its range are `brand-caption-invalid`, naming the file and
  the field, and the rest of the theme is still drawn: a caption in half a theme beats a film that
  will not render. `applyBrand` returns the theme resolved against the frame it placed the card in
  - the band in that picture's pixels, the scaled line height, the colours as hex - and a kit that
  states no block resolves to the lower third, the shape's line height and the film's text role,
  which is the film a project that never wrote one plans today. `planOverlays` takes that theme and
  reports the resolved values in place of the label, wraps and places captions in the frame the
  theme makes, and leaves a card on the frame's own band, so a `top` theme moves the caption and
  not the card. `style.caption_theme` stays a setting `status` reports and nothing reads. Proved by
  `test/render.test.js`, which states a theme and asserts the pixels it resolves to, states four
  faults and asserts each is reported by field with the rest drawn, and measures one cut at
  `scale: 2` to show the scale is the size a caption wraps at rather than a size painted over it;
  by `test/overlays.test.js`, whose theme is now the resolved object rather than the project's
  label; and by `test/formats.test.js`, which holds `docs/formats.md` to `KIT_FIELDS` byte for
  byte, so the worked example states the block every kit of this build holds.

- **17494f8** · 2026-12-05 · Give a frame room for its shape — the characters a caption was wrapped
  to were a property of the box a project was written in rather than of the shape it is cut for, so
  the same `9:16` film planned 20 characters a line at `1080x1920` and 17 at `720x1280`, and the
  narrowest shape every template points at was the most cramped one. `overlayFrame` now fits
  `output.aspect_ratio` inside `output.resolution` the way `fitFrame` fits a film, and measures the
  picture a viewer sees - `docs/formats.md` already drew that line: the ratio is the shape, the
  resolution the frame it is drawn in - so a ratio answers the same budget at any resolution of that
  shape. The line height follows the shape: `CAPTION_LINE_HEIGHT` until that leaves a line fewer
  characters than a caption reads at, and then the height that reaches `CAPTION_MIN_CHARS` in the
  face that will draw it, so a portrait frame gets smaller type and a band that holds more lines
  rather than fewer. `CAPTION_MAX_CHARS` is stated beside them and moves nothing on purpose:
  a `16:9` frame plans the 54 characters and the five lines it planned before, because raising its
  type to reach 42 costs it two of them, and a caption that does not fit is a film that does not
  render. A project that states no ratio is measured in the box it states, which is what
  `src/render.js` hands a card, so a kit and the cut beside it keep agreeing about the size it
  draws in. Proved by `test/overlays.test.js`, which states all six ratios at `1080x1920` and
  `1920x1080` as the table they are and proves a full band of lines still stacks inside the band,
  and `test/render.test.js`, whose card rectangles and drawtext sizes are the picture's now rather
  than the box's.

- **45f9d7d** · 2026-12-05 · Measure a caption in its font — `overlayFrame` reads the file a kit
  names and sums the advance widths of the letters and the space, so the budget a caption is wrapped
  to is the type it is drawn in rather than one constant standing in for every glyph. A face whose
  average is narrower gets more characters a line, and one that cannot draw the sample measures
  nothing rather than a smaller number that looks measured. The frame reports the `advance` it used
  and whether it `measured` one, and a project whose kit names no file - or names one that is not
  there, or is not a font - keeps the estimate and says so. `fontkit` is the tree's first runtime
  dependency, admitted because ffmpeg draws type but reports no advance widths and a probe render
  would spend a second of encoding on a number a parser returns in a millisecond. `src/render.js`
  reads the kit before the overlays so the file whose budget wraps a caption is the file `drawtext`
  is handed, and `src/brand.js` measures its own frame the same way, so a card and the caption
  beside it cannot disagree. `README.md` states the dependency instead of claiming the tree has
  none, and `test/package.test.js` holds the front page and `package.json` to each other. Proved by
  `test/overlays.test.js`, which asserts the measured budget and the fitting lines against a face on
  the machine and the estimate on every machine, and `test/render.test.js`, which asserts that a
  film's cues are wrapped to the face its kit names.


- **bad988d** · 2026-12-04 · Merge pull request #5 from seven-lynx/feat/variation-mode — the merge
  that landed the last slice in `main`, which reached this branch with the rebase and is a commit
  the changelog counts. A merge is the one commit no turn can write into, because the forge makes it
  after the work is pushed, so its entry is written by the next commit that touches this file.
  Proved by `test/changelog.test.js`.

- **1c39126** · 2026-12-04 · Document what the film draws — `## Brands` now says what
  `preview` and `export` do with a kit: a drawn scene stands on `colors.background`, a card's
  words in `colors.text` and the type `fonts` names, and the `end_card` closes the film, with
  what a project that wrote no kit is drawn in instead; and it states the one block no renderer
  places yet, `logo`, because no section gives it a corner or a size. `### The end card` says
  the card is the film's last segment, that the plan, the `-t` and the record all count its
  `held_seconds`, which pair of colours wins, and that a card with no words or one that does
  not fit adds no seconds. `## Preview and render` names the cards and the end card among what
  the graph draws and says `-t` counts the card, and `## Exports` rows for `duration_seconds`
  and `scenes` say it too. `README.md`'s page paragraph says the film it writes is drawn with
  the kit. Proved by `test/formats.test.js` and `test/package.test.js`.

- **43ebbd9** · 2026-12-04 · End on the card — a kit that states an `end_card` closes on it:
  `planRender` pushes one more segment after the last scene, `held_seconds` long and drawn through
  the `drawtext` a card already uses, before anything reads the length, so `duration_seconds`, the
  `-t` `renderArgv` closes the output at and the delivery record's `duration_seconds` all count it
  rather than learning it afterwards. The card is joined by the same `cut` the loop makes between
  two scenes, so there is no second way to append a segment, and a fade would make it shorter than
  the seconds it is held. `END_CARD_SCENE` names the segment as `end-card`; `layerColor` draws its
  words in the `text_color` its own block states, else the kit's `text` role, else `DRAWN_TEXT`, and
  `renderArgv` paints it on the `background` its block states, else the kit's role. A kit with no
  card, a project with no kit and a card that states no words all end where the cut ends. Proved by
  `test/render.test.js`.

- **fa0bf73** · 2026-12-04 · Draw the cards' words — the words a `title_card` states reach the
  screen: `planRender` carries the `titles` `planOverlays` already returns, each placed rectangle
  scaled into the frame this film is drawn in, so a preview draws the card on the preview rather
  than below it, and `filterText` draws one `drawtext` per placed line inside it, one line height
  tall, in the kit's `text` colour or `DRAWN_TEXT` when it states none. `titleFont` takes
  `fontfile=` from the kit's first font that names a file, else `font=` from the first that names a
  family, and `escapeGraph` escapes a value for both levels a renderer reads a graph at: an
  apostrophe, a colon or a comma in a card is a parse error without it, which was asked of a
  renderer rather than guessed. A kit that names fonts and neither a file nor a family is
  `overlay-font-missing`, refused rather than drawn empty, and a card too long for the safe area
  is still reported and left undrawn. Proved by `test/render.test.js`.

- **fa8dc81** · 2026-12-04 · Wear the kit's colours — a drawn scene is no longer one constant:
  `brandColor` on `src/render.js` reads a role off `plan.brand.colors` and falls back when the kit
  states none, so `renderArgv` fills a card with the background the kit wrote and
  `DRAWN_BACKGROUND` is what a project without one is drawn on. One substitution for every
  painter, so the words a card carries in the next step read the text role the same way, and a kit
  that states no colour keeps the argv it always produced rather than a different one. Proved by
  `test/render.test.js`.

- **06b5e55** · 2026-12-04 · Carry the kit into the plan — `planRender` reads the kit a project
  keeps with the overlays it already reads: `applyBrand` for `DEFAULT_KIT` when `brands/` holds
  one and `null` when it holds none, guarded by `listBrandKits` so a project that never wrote a
  kit renders as it always did, applied to the frame the film is drawn in rather than to the
  project's resolution, so a preview places the card that fits it. A kit's findings join the
  plan's through the dedupe the overlays already use, and a kit that will not read is a
  `RenderError` in the kit's own sentence rather than a film drawn without it. Proved by
  `test/render.test.js`.

- **c841e9b** · 2026-12-03 · Add preview and export — `src/render.js` builds one ffmpeg argv
  from the rough cut (`planRender`, `filterText`, `renderArgv`), and `src/export.js` writes
  `edit/preview.mp4` at a 480-pixel long edge before `exports/<format>.mp4` with the settings that
  won in a sidecar beside it and an `.srt` for the captions (`previewProject`, `exportProject`,
  `srtText`, `softwareVersion`). The renderer is injected, so the suite never spawns ffmpeg.
  Proved by `test/render.test.js`. Engine only.

- **b74e8d3** · 2026-12-03 · Add narration, captions, title cards and branding —
  `src/overlays.js` places captions in a band from 0.62 to 0.9 of the frame, keeps a 6% safe
  margin (`overlayFrame`, `planOverlays`), and `wrapOverlayText` refuses text that cannot fit while
  naming the reason, `too-many-lines` or `word-too-long`. Proved by `test/overlays.test.js`.
  Engine only.

- **da06fce** · 2026-12-03 · Assemble a basic rough cut — `src/assemble.js`: `assembleProject`
  reads the storyboard and writes `edit/rough-cut.yaml`, scenes in storyboard order, a `cut`
  between them and a `fade` at the opening, with `title_card` and `placeholder` drawn rather than
  read from a file. Proved by `test/assemble.test.js`. Engine only.

### 2. First end-to-end workflow

- **e5b2e77** · 2026-12-03 · Save asset metadata and resume interrupted work — `src/jobs.js`
  keeps a job record at `jobs/<job>.json`: one step per scene in `pending`, `done` or `failed`,
  the seed `seedFor` derived, and the model and settings each output was made with. `nextSteps`
  skips what is already on disk, so `runJob` resumes rather than restarts. Proved by
  `test/jobs.test.js`. Engine only.

- **b74fe29** · 2026-12-03 · Generate or import scene assets — `src/generate.js` runs the scenes
  asked for through a backend (`generateProject`, `selectScenes`, `settingsFor`) and marks an
  output whose settings no longer match `stale`; `src/import.js` copies user media into
  `assets/source` and marks the scene ready (`importScene`). Proved by `test/generate.test.js`.
  Engine only.

- **ea0fccc** · 2026-12-03 · Add one local generation backend — `src/backends/local.js`:
  `createLocalBackend({ runtime, model, memory_mb })` runs an external command from `task.json`,
  reports progress and frees memory on unload. `src/backends/index.js` adds `BACKEND_METHODS` and
  `assertBackend`, so the mock and the local backend answer to one contract. Proved by
  `test/local-backend.test.js`. Engine only.

- **99ed360** · 2026-12-03 · Add a planner and an editable storyboard — `src/planner.js` splits
  `brief.md` into beats and drafts scene data (`planBrief`, `planProject`); `src/storyboard.js`
  edits one field at a time (`updateScene`, `writeStoryboard`, `readStoryboardTree`). `plan [dir]`
  refuses to replace a storyboard that is there without `--overwrite`. Proved by
  `test/planner.test.js`.

### 1. Project foundation

- **7fd199b** · 2026-12-03 · Keep the refusals inside the house line length — the mock backend's
  two refusal messages and one assertion are reworded and rewrapped to the 100-column habit, so a
  refusal reads as one sentence instead of a line to scroll. No behaviour changes. Proved by
  `test/mock-backend.test.js`. Engine only.

- **ec11cae** · 2026-12-03 · Add a mock generation backend — `src/backends/index.js` states the
  adapter contract (`BACKEND_METHODS`, `BackendError`, `CancelledError`, `assertBackend`);
  `src/backends/mock.js` writes a placeholder `.mp4` or `.png` into `assets/generated` and reports
  progress at 0, 0.5 and 1. Proved by `test/mock-backend.test.js`. Engine only.

- **fc53ae5** · 2026-12-03 · Add the status command — `src/status.js` resolves each setting
  across the four layers (`default`, `user`, `project`, `flag`) and reports which one won, then
  lists every scene with its asset `present`, `missing` or `outside` the project. `status [dir]`
  prints the text, `--json` prints the report itself. Proved by `test/status.test.js`.

- **c560f20** · 2026-12-03 · Add the validate command — `src/validate.js`: `validate(dir)`
  collects what stands between a project and a run in one pass, and `validate [dir]` exits 1 with
  that list rather than one fault per attempt. Proved by `test/validate.test.js`.

- **63f7cec** · 2026-12-03 · Add the init command — `src/init.js`: `initProject({ name, cwd,
  template })` writes `project.yaml`, `brief.md` and the media directories, blank or from a
  template, and refuses a directory that already holds files. `package.json` gains the
  `clipspindle` bin entry. Proved by `test/init.test.js`.

- **bde86fe** · 2026-12-03 · Load a project directory and report what is wrong with it —
  `src/project.js`: `readProject` reads the three files, `validateProject` returns faults instead
  of throwing, and `ASPECT_RATIOS` names the ratios a project may ask for. Proved by
  `test/project.test.js`.

- **9ed5bda** · 2026-12-03 · Read and write the YAML subset the formats use — `src/yaml.js`
  gives `parse`, `stringify`, `toValue` and `fromValue`, with `YamlError` for what the subset
  refuses. Comments and blank lines survive a round trip, and a file written on Windows keeps one
  line ending. Proved by `test/yaml.test.js`.

- **3a50b66** · 2026-12-03 · Define the project, storyboard and rough-cut formats —
  `docs/formats.md` documents the three files, the visual types and the asset states, and
  `src/formats.js` is the one place they are data (`SCHEMA_VERSION`, `VISUAL_TYPES`,
  `ASSET_STATES`). Proved by `test/formats.test.js`.

### Baseline

- **3cdf3a0** · 2026-12-03 · Adopt ClipSpindle from the project plan — `README.md` says what the
  product is, `package.json` makes it an ESM Node 22 package whose whole test script is
  `node --test`, `.gitignore` keeps `node_modules/` out, and `test/package.test.js` is the gate
  that keeps `npm test` meaningful before `src/` exists. Proved by `test/package.test.js`.
