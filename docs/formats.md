# Project formats

A ClipSpindle project is a directory: three text files, and the media they name. The text is the
project - it is what gets edited, diffed, reviewed and resumed from - and a rendered video is one
output of it. A run writes two things beside them, and neither is a project file: a record of what
it filled, under `jobs/`, and a log of what it said, under `logs/`. The three files are the ones a
person edits; the rest is what the tool leaves.

All three are read by one reader, and it accepts a subset of YAML rather than the language (see The
YAML subset): a construct outside that subset is refused with the line that carried it, never
guessed at and never quietly rewritten.

```text
spring-launch/
  project.yaml
  brief.md
  storyboard.yaml
  assets/
    source/
    generated/
    audio/
    graphics/
  edit/
    rough-cut.yaml
  exports/
  jobs/
  logs/
```

Media lives under `assets/`, and a project file reaches it by project-relative path. No structured
file carries image, video or audio bytes: the tree stays readable and diffable, an asset can be
replaced without rewriting the scene that uses it, and a project survives being moved.

`exports/`, `jobs/` and `logs/` are written by the step that fills them: a render puts its file in
`exports/`, a run keeps its record and the profile's lock in `jobs/`, and its log in `logs/`. None of
them is part of the format, and a project that has never rendered, generated or logged is still a
project - so nothing there has to exist, and nothing there is promised to a second tool.

Schema version: `2`

That number is the version of the format, and every file a writer here stamps carries it. A reader
compares it: a file stating a version above `2` is refused by name, both numbers in the sentence,
because a project from a newer ClipSpindle holds fields this build has never seen and rewriting it
from this build's understanding would drop them. A version below `2` is read and filled forward, which
is sound only while the filling is additive - with one exception, and it is a unit rather than a field:
a cut at `1` stated its starts in seconds and left every length to the storyboard, so it is converted
to frames on the way in, and the section on `edit/rough-cut.yaml` states that in full. A file stating
no `schema_version` at all is a file a person typed, and it is read as version `2`: every writer stamps
one, so absence means hand-written rather than newer.

## The brief

`brief.md` is the first file a person writes and the only one a later command drafts from: `plan`
turns it into a storyboard, and nothing is generated on the way. `init` writes the skeleton, and the
shape is the same whichever template seeded it, so filling one in never means learning a second shape.

| Part | What it holds |
|---|---|
| `# <title>` | The video's name, as a person reads it in a listing. |
| `## What this is` | The prose the planner reads: one sentence per scene, in order. |
| `## Audience` | Who it is for, and what they already know. Context, and it becomes no scene. |
| `## Constraints` | What it has to include or avoid: length, brand, legal, footage that does not exist yet. Context, and it becomes no scene. |

### What the planner reads

`## What this is` is the one section that becomes scenes: one sentence of it is one scene, in the order
it is written, so a paragraph of four sentences is four scenes and revising a scene is revising a
sentence rather than a wall of narration. The other two sections are context a person wrote.

Time is shared out from the project's `target_duration_seconds`: divided between the beats in
proportion to their length, every scene getting at least a second, and the shares adding up to the
target exactly rather than drifting past it.

### What it refuses

`plan` refuses three briefs rather than drafting something that looks like a plan: a brief still
holding the skeleton `init` wrote, a brief with no `## What this is` section, and a brief whose beats
are more than the target can hold at a second each. Each refusal names the change that would fix it,
and `plan --overwrite` is the route back to a brief and a fresh draft.

## project.yaml

Project-wide settings: what the project is, how it should look, and what a job may spend. Every
scene and every command inherits these; a command-line flag wins for the one run, and the value that
won is printed rather than assumed. The same precedence reaches one layer down: an option a caller
passes to a run wins over the field here, whole rather than field by field.

```yaml
schema_version: 2
title: "Spring feature launch"
template: "product-ad"
language: "en"
target_duration_seconds: 30

output:
  aspect_ratio: "9:16"
  resolution: "720x1280"
  fps: 24
  subtitles: true

style:
  visual_direction: "bright, clear, product-focused"
  caption_theme: "brand-default"
  brand_assets: "assets/graphics/brand/"

generation:
  profile: "low-memory"
  video_backend: "local"
  local:
    model:
      name: "wan-2.1-1.3b"
      file: "assets/models/wan2.1-1.3b.safetensors"
    runtime:
      command: "python"
      args:
        - "scripts/generate.py"
  max_parallel_jobs: 1
  unload_model_after_job: true

review:
  require_approval_before_final_export: true
```

`generation.local` is the pair a `local` run needs, stated once: `model.name` is the name an asset's
record carries, `model.file` is the weights as a project path, `runtime.command` is the program that
runs them - a name on `PATH`, or a path - and `runtime.args` the words it is handed, in that order.
The first three are settings a layer may decide, so `status` reports them with the layer that won;
`args` is a block sequence, because a flow list is outside the subset, and it is read as written. A
project that names `mock` states none of it.

`review.require_approval_before_final_export` is the one setting in this file about a person rather
than a program: the Exports section below states what it refuses to deliver, and what it deliberately
does not.

## Templates

`init --template <name>` starts a project from one of these rather than from nothing. A template is
an opinion about the settings and about the scenes: `project.yaml` carries its length, look and
output shape, and `storyboard.yaml` is written already, with the scenes in the order the video tells
them. The list is closed - a name outside it is refused with the names there are - and it holds two.

- `product-ad` - a short advertisement: thirty seconds, vertical by default, and a hook, a promise,
  the feature that keeps it, and a call to action.
- `feature-guide` - a walk through one feature: a minute, sixteen by nine, and who the guide is for,
  the outcome, two steps of the interface, and where to read more.

Every scene a template writes is a `placeholder` in `planned` (see Visual types and Asset states), so
a project made from one validates and assembles before a model has been asked for anything. Its
words are marked `TODO:`: what a scene says, what it puts on screen and what it is for are the
template's opinion about the shape of the video, not its content, and replacing them is the first
edit a person makes.

Because a template fills the brief, there is nothing for `plan` to draft. `plan` refuses a
storyboard that is already there, and `plan --overwrite` is the route back to a brief and a draft
made from it.

## storyboard.yaml

The scenes, in the order they should play. Each scene carries a stable `id` - numbers move when a
scene is reordered, ids do not - the words that are said and shown, how long it lasts, and exactly
one `visual`.

A scene is a unit of work on its own: regenerating one does not touch its neighbours, and a scene
can be replaced without rebuilding the project.

```yaml
schema_version: 2
revision: 2
title: "Spring feature launch"
scenes:
  - id: scene-01
    duration_seconds: 5
    purpose: "Opening hook"
    narration: "Meet a clearer way to organize your work."
    on_screen_text: "A clearer way to work"
    visual:
      type: generated_video
      prompt: "A bright, uncluttered workspace, slow push in"
      status: planned
  - id: scene-02
    duration_seconds: 7
    purpose: "Show the feature"
    narration: "Find the details you need, right when you need them."
    visual:
      type: screen_recording
      source: "assets/source/feature-demo.mp4"
      status: ready
  - id: scene-03
    duration_seconds: 4
    purpose: "Call to action"
    on_screen_text: "Try it today"
    visual:
      type: placeholder
      status: planned
```

`revision` is the writing of the file rather than of a scene: the tool stamps one more of it each
time it rewrites the storyboard, and a caller that read the file states the number back when it
writes. A write naming a revision the file has moved past is refused - both numbers and the count of
scenes the file holds now in the sentence - so an edit made from a stale reading is a message rather
than a scene quietly restored. A file stating no `revision` is one written before the key existed: it
reads as it stands, and the first write the tool makes adds the number.

`ready` is the one state in a scene that is a person's word rather than a program's, so it carries the
two numbers that make the word checkable: `visual.approval.digest` is the `sha256` of the file the
scene names, written `sha256:<hex>`, and `visual.approval.bytes` is how many bytes that file had when
the approval was recorded. Every write that sets a scene `ready` records them - a `generate` run, an
import, and `approve [dir] <scene>`, which is the verb a person runs once they have watched the cut -
so approving takes no second step.

A file whose digest or size no longer matches is not the file that was approved, and the scene reads
`stale`: the asset is there, the approval is of something else, and a re-render, a replaced take or a
file copied over the old one is visible in the storyboard rather than hidden behind a word. A file
that is gone is not approved either. A `ready` line carrying no approval at all reads `needs_review`,
because a value a person typed is not a fact about bytes; the next write that sets the scene `ready`
records the two numbers, and until then a reader is told nobody has said they looked.

## edit/rough-cut.yaml

The edit decisions, kept apart from the storyboard so that revising one does not mean revising the
other: order and start frames, transitions, where audio goes, and whether captions are burned in. A
rough cut refers to scenes by id and never restates their content.

```yaml
schema_version: 2
revision: 3
fps: 24
storyboard: "storyboard.yaml"
scenes:
  - id: scene-01
    start_frame: 0
    frames: 120
    transition_in: "fade"
  - id: scene-02
    start_frame: 120
    frames: 168
    transition_in: "cut"
  - id: scene-03
    start_frame: 288
    frames: 96
    transition_in: "cut"
audio:
  narration: "assets/audio/narration.wav"
  music: "assets/audio/bed-music.wav"
  music_gain_db: -18
captions:
  enabled: true
  language: "en"
```

### The unit

A cut is placed on a grid, not on a clock. `fps` is the rate the film is drawn at, and every scene
states a whole `start_frame` and a whole `frames` counted at that rate - so scene *n* starts at the sum
of the frames before it, the sum is an integer, and no join rounds. The seconds above are read off the
schedule: scene three starts on frame 288, which is 12 seconds at 24.

`frames` is the scene's length as the film draws it, which is the storyboard's `duration_seconds` at
this rate, rounded once when `assemble` writes it. A storyboard length that is not a whole frame
therefore costs at most half a frame, once, rather than a sliver at every join after it. A scene that
should last longer is a storyboard edit and an `assemble`: the cut is the film's schedule, and a
retime here - a new `start_frame` - moves a scene rather than lengthening it.

A length no frame sits on is `duration-off-grid`, and `validate` is where it is said: the finding names
the scene, the seconds the storyboard asks for and the frames the cut will hold, so a storyboard that
says one length and a cut that draws another is a line a person reads before a render rather than a
difference they discover after one. It is a fact about the project rather than a fault in it - rounding
is what a grid does - so a length can stay as it is, knowing what it becomes.

`fps` is stated here as well as in `project.yaml` because two rates are two grids. A cut read by a
project that draws at another rate is refused rather than re-timed by the difference, with both
numbers in the sentence, and `assemble` writes the cut again at the rate the project states.

### A cut written before the grid

A cut at schema version `1` stated `start_seconds` and no length of its own, because a scene's length
was the storyboard's to say. It is read, not refused: `readProject` converts it once, in one stated
function, at the rate `project.yaml` states - each start multiplied by that rate and rounded once, and
each scene's `frames` taken from the storyboard the file names. Every reader sees the grid, so a page
and a `preview` cannot disagree about which one the film is on, and the next write stamps version `2`
and stores frames. Because a version 1 cut carries no length, its scenes take the storyboard's current
one on every read until it is written again.

### The revision

`revision` is what makes two writers on one cut a message rather than a lost drag. `timeline --scenes`
and the page's save both state the revision they read, every write of the cut stamps one more of it,
and a write naming a revision the file has moved past - or naming none once the file states one - is
refused, with both numbers and the count of entries the cut holds now. `timeline --revision` is that
number for a script. `assemble` writes no revision at all: a cut rebuilt from the assets is a film no
reader has held, so a page that held the old one is refused and reads the cut again rather than
sending the same list at it.

## Variants

`edit/variants.yaml` holds alternate hooks, calls to action and individual scenes, recorded against
the project they belong to rather than made by copying it. The file sits beside the cut because both
are edit decisions about a storyboard that stays as its author left it: one project holds every
alternate it has, so a third hook is one more entry rather than a third directory to keep in step.

`variant [dir]` reads it, `variant --name` applies one and `variant --record` adds one. A project
that has written none has no variants - not an empty file, and not a fault - so `variant` says the
project holds none and exits 0.

A variant is derived: `variant --name` hands back the project's own scenes, in the project's order,
with the project's ids and lengths, and only the fields the variant names are different. Nothing is
written, which is what "without duplicating the project" means - a variant costs an entry, not a
second copy of the brief, the storyboard and the cut, and the copy that drifts.

The file's one root key is `variants`; under it is one name per alternate, in the order the file
writes them. A name is one word - `alt-hook`, `short-cta` - and each variant is a block of targets.

### The targets

A target is one of the two roles below, or the id of a scene the storyboard holds. The roles come
first because a role is what a person means when they say which beat they want to try another way:

| Target | Which scene it names |
|---|---|
| `hook` | The first scene of the storyboard. |
| `call-to-action` | The last scene, by the same rule from the other end. |

A role survives a scene being inserted and an id survives a scene being moved, so which one a
variant names is a statement about the edit: `scene-02` says this scene, `hook` says whatever opens
the film.

### The fields

A target names the fields it changes, at least one, and each is a field an edit may change - the
list is `EDITABLE_SCENE_FIELDS` in `src/storyboard.js`, imported rather than stated a second time,
so a variant changes exactly what `updateScene` changes and a field outside the list is refused:

| Field | What a variant may change |
|---|---|
| `duration_seconds` | How long the scene lasts, in seconds. |
| `purpose` | What the scene is for. |
| `narration` | The words that are said. |
| `on_screen_text` | The words that are shown. |
| `visual.type` | Which of the visual types the scene is. |
| `visual.prompt` | What a model is asked for. |
| `visual.source` | The footage the scene points at, by project-relative path. |
| `visual.status` | What stands between the scene and a usable asset. |

`id` is not on the list and no variant may change it: a scene's id is what the rough cut, a job
and a log line refer to, so renaming it here would break references the variant cannot see.

A dotted field is one key with a dot in it, because a target's block is flat. The writer quotes a
key that is not a bare word, so a prompt is written `"visual.prompt": "A slower push in"`.

### A target the storyboard does not hold

A target the storyboard no longer holds is reported rather than refused: `variant-target-missing`
names the variant, the target and the ids the storyboard does hold, and the variant's other targets
still apply. `variant --name` exits 1 so a script sees the report: a project that still reads is
worth reporting on - the cut that lost a scene is the one that needs the report, not one the tool
will not open.

### The file

```yaml
variants:
  alt-hook:
    hook:
      narration: "Meet a calmer inbox."
    scene-02:
      duration_seconds: 9
  short-cta:
    call-to-action:
      on_screen_text: "Start free tomorrow."
```

Two alternates, the first naming two targets and the second one. A scene a variant does not name is
the scene the project wrote, so applying `alt-hook` above changes what `scene-01` says and how long
`scene-02` runs, and leaves everything else where the storyboard put it.

## Brands

`brands/<name>.yaml` is a kit: the colours, the logo, the fonts, the end card and the caption theme a
project draws in, named once as a file. `BRAND_DIRECTORY` and `KIT_EXTENSION` in `src/brand.js` are that
path - the directory and the form - and a name is one word, as a variant's is, so a third kit is one more
file rather than a setting edited in place.

`brand [dir]` reads the kits a project holds, `brand --name` applies one to the frame in memory, and
`brand --write <name> --file <kit.yaml>` writes one from a tree a person edited elsewhere. A kit draws
by name, so one name is one brand at every frame: an export format that carried its own copy of the
colours would be a second opinion about one brand, and after one edit the two would disagree. A project
that has written no kit has none - not an empty directory, and not a fault - so `brand` says so and
exits 0, and `DEFAULT_KIT` is the name a caller who names none gets.

`preview` and `export` draw that frame rather than a brand of their own: a drawn scene stands on
`colors.background`, a card's words are drawn in `colors.text` and in the type `fonts` names, the
`captions` theme draws the narration in the band it names, and the `end_card` closes the film. A project
that wrote no kit renders as this build always has - a black drawn scene, white type, the lower third for
a caption and no card - so a kit changes a value in one place and never the shape of the film. One block
is drawn by no renderer yet: `logo`, because no section of this doc states the corner it sits in or the
size it is drawn at.

The blocks are `colors`, `logo`, `fonts`, `end_card` and `captions`, in that order: `KIT_FIELDS` in
`src/brand.js`, which is the order the writer prints them, with a block this build does not know
following rather than dropped. A kit that states only some of them sets only those - nothing is filled
in with a value the file did not state, so a kit that names no accent has no accent, one that names
no end card ends without one, and one that states no `captions` block draws captions the way this build
always has.

### The colours

`colors` names a colour per role, and `COLOR_ROLES` is every role a renderer tints: `background`,
`text` and `accent`. A role outside that list is reported rather than stored - `brand-color-invalid`
names the field and the roles a kit may tint - because a renderer draws the roles it knows, and a typo
kept as a swatch is a colour nobody ever sees.

A colour is `COLOR_PATTERN`, six hex digits: `#0b1f3a` means one thing everywhere, while `navy` means
whatever the palette a renderer happens to hold says it means today. A value that is not a colour is
the same finding, and the message says which of the two went wrong.

### The logo and the fonts

`logo` is one path and `fonts` is a list of them, each font naming the `family` it is drawn in and the
`path` its file is at. Both are project-relative, the rule the storyboard's footage follows: media is
named by path and never carried in a structured file, so a kit travels with the project and a moved
project still points at its own logo.

A path that is not on disk is `asset-missing` and one that leaves the project is
`asset-outside-project`, in the sentences a scene's media gets. A font that names a family and no path
is a family the renderer may already have, which is not a fault.

### The end card

`end_card` is the card a video closes on, in the frame the project states: its `text`, the `background`
and `text_color` it is drawn in, and how long it is up, in `held_seconds`. A card length that is not a
positive number of seconds is `duration-invalid`.

Words that do not fit the safe area are `overlay-overflow`, reported with every word still there and
no rectangle to draw in - a truncated card is a lie about what the video says, and a clipped one is the
same lie drawn.

The card is a segment of the film rather than a note its record keeps: a kit that states one ends the
film on it, `held_seconds` long, joined the way the cut joins its own scenes. So the length the plan
reports, the `-t` a render is closed at and the record's `duration_seconds` all count it, and `scenes`
lists it as `end-card`. Its own `background` and `text_color` win where it states them; where it states
neither, the kit's `colors` roles answer, and a film drawn without a kit ends on this build's own
colours.

A card that states no words adds no seconds to the film, and neither does one whose words do not fit:
there is nothing to draw, so there is nothing to hold.

`validate` applies the kit to the frame the project states, so a card that cannot be drawn is that
verb's finding as well as `brand`'s refusal, in one sentence: the difference is that `brand` and
`preview` stop there, and `validate` goes on and reports the rest of the project beside it.

### The caption theme

`captions` is how the narration is drawn: where in the frame it sits, the size of its type, and the
colour, stroke and box around the words. A kit that states the block states a theme; a kit that states
none draws the film this build has always drawn.

| Key | What it states |
|---|---|
| `position` | Where the caption sits: `top`, `center` or `bottom`. |
| `scale` | The line height, as a multiple of the one the frame's shape solves for. |
| `color` | The role the words are drawn in, as `colors` names it. |
| `stroke` | `color` and `width`: the outline around each line, in a fraction of the line height. |
| `background` | `color` and `margin`: the box behind each line, its margin in a fraction of the line height. |

`position` is one of `CAPTION_POSITIONS` and nothing else, and each name is a band `CAPTION_BANDS` holds,
as fractions of the picture's height:

| Position | The band it resolves to |
|---|---|
| `top` | `0.06` to `0.34`: above the middle, under the margin no text crosses. |
| `center` | `0.36` to `0.64`: across the middle. |
| `bottom` | `0.62` to `0.9`: the lower third this build draws in when a kit says nothing. |

The three bands are the same height, so a theme moves a caption and never how much of it fits: the safe
area holds as many lines at the top of the picture as at the bottom. What it holds is measured at the
size the theme draws, which is the rule the section on captions states.

`scale` multiplies the line height the frame's shape solved for, and `stroke.width` and
`background.margin` are fractions of that height - so a theme is a proportion of its type rather than a
number of pixels that means one size at `720x1280` and another at `1080x1920`. `CAPTION_RANGES` is the
range each number is held to: `scale` between `0.5` and `2`, `stroke.width` between `0` and `0.25` of the
line, and `background.margin` between `0` and `1`. A key the theme does not hold, a `position` no caption
sits in, a number outside its range and a colour the kit does not state are `brand-caption-invalid`,
naming the file and the field, and the rest of the theme is still drawn - a caption in half a theme beats
a film that will not render.

A box costs the band rows, which is why `background.margin` is not free. The box is drawn behind each line
and grows by that margin on every side, so two rows one line height apart would overlap by twice it, and
the row below would paint over the descenders of the row above. Rows are spaced by the line height plus
twice the margin instead, and the band holds fewer of them: a caption that no longer fits is
`overlay-overflow`, reported rather than drawn through the box above it.

Every colour is a role the kit's own `colors` block states, never a hex of its own: one file owns the
palette, so `accent` is the accent that file names, and a kit that states no accent has none to name. A
theme that names no colour draws its words in `colors.text`, and one that states no `captions` block
draws the lower third at the size the shape solved for with nothing around the words - which is the film
a project that never wrote a theme plans today.

The box `drawtext` draws is a rectangle. A rounded card is not something a filter can express, so a theme
states the colour and the margin and this build draws no radius.

### The file

```yaml
colors:
  background: "#0b1f3a"
  text: "#ffffff"
  accent: "#f5a524"
logo: assets/graphics/brand/logo.svg
fonts:
  - family: Inter
    path: assets/graphics/brand/inter.ttf
end_card:
  text: "Spring is here. Start free today."
  held_seconds: 4
captions:
  position: center
  scale: 1.2
  color: text
  stroke:
    color: background
    width: 0.12
  background:
    color: background
    margin: 0.4
```

One kit, with every block a kit of this build holds: three colours by role, a logo and a font the
project holds, the card it ends on, and the theme its captions are drawn in. Written to
`brands/default.yaml` by `brand --write default --file`, it is the `default` kit `brand` draws without
being asked a name.

## Job record

`jobs/<job>.yaml` is the record of what a run did: one step per scene it was asked for, rewritten
after each step, so a run that is interrupted picks up at the scene it stopped on instead of asking
a model for one that is already on disk. The tool writes it and a person reads it - it is the
evidence of a run, not a setting for one.

```yaml
schema_version: 2
job: generate
state: running
steps:
  - id: scene-01
    state: done
    backend: mock
    model: mock-video-1
    software: unspecified
    path: assets/generated/scene-01.mp4
    bytes: 48213
    settings:
      duration_seconds: 5
      seed: 2205112432
  - id: scene-02
    state: pending
```

A record always has `schema_version`, the `job` it belongs to, its own `state` (see Job states) and
its `steps`, in that order. Every step names its `id` and its `state` (see Step states); everything
else a step may say is optional and takes no line at all when it has nothing to say, so the second
step above is two lines. An absent value is therefore absent rather than `null`: a line reading
`reason:` would be a reason nobody gave.

- `backend`, `model` and `software` - what made the asset, recorded per step rather than per job,
  because a run that was cut short may be resumed under something else.
- `path` and `bytes` - the file the step wrote, project-relative, and how large it is.
- `reason` - the backend's own words for a step that failed.
- `settings` - the block the backend was handed, seed included. The seed is not typed in: it is the
  job's name and the scene's id hashed together, so the same pair asks for the same asset on any
  machine, and a new idea is a new job name rather than a number to remember.

A job is named with a bare word, because the name is a file name: `generate` for a run of the whole
project, and `take-2` for a second attempt that should not overwrite the first. A `done` step whose
file is no longer on disk is work again - the record says what a run did, and the tree says what is
left of it. A run that filled no step writes no record at all, which is what keeps `jobs/` absent in
a project nobody has generated for.

## Step states

A record's step is in one of these and nothing else. It says what stands between the step and its
asset, and it is what lets an interrupted run resume without a second question to a model.

| State | What it says about the step |
|---|---|
| `pending` | Nothing has run for it: it was never started, or a stop left it alone. |
| `done` | The asset was made, and the step names the file it went to. |
| `failed` | The backend refused; `reason` carries its own words, and a resume retries the step. |

## Job states

A record's `state` is one of these and nothing else. It describes the run as a whole, where a step
state describes the one step.

| State | What it says about the run |
|---|---|
| `running` | The run opened the record and has not closed it: a resume picks it up where it stopped. |
| `complete` | Every step in the job is `done`. |
| `failed` | At least one step is `failed` and no stop was asked for; the rest are as the run left them. |
| `cancelled` | A stop was asked for and the run stopped; the step it stopped on is `pending`. |

## Visual types

A scene's `visual.type` is one of these and nothing else. The list is closed: a type that is not
here is not something the assembler knows how to place, and a file that names one is refused rather
than guessed at.

| Type | What it names |
|---|---|
| `generated_video` | Media a model makes from a prompt, written under `assets/generated/`. |
| `generated_image` | A still a model makes from a prompt, moving only if the edit says it should. |
| `source_video` | Footage the user supplied, referenced in place under `assets/source/`. |
| `screen_recording` | A capture of a real interface, a source video with its own expectations about scale and pacing. |
| `title_card` | Type on a background, drawn at assembly time, with no media file behind it. |
| `graphic` | A logo, a diagram or an overlay the user supplied, usually layered over another scene. |
| `placeholder` | The deliberately empty scene: it renders its on-screen text and carries no media yet. |

## Transition types

A scene's `transition_in` is one of these and nothing else. The list is closed for the reason the
visual types are: a transition it does not hold is one the renderer has no way to draw, so a cut that
names one is refused rather than rendered as something else.

| Transition | What it does |
|---|---|
| `cut` | The next scene starts where the last one ended: the transition every scene after the first joins with. |
| `fade` | The next scene arrives over the fade length, and the two scenes overlap by it: the transition the first scene opens with, because there is nothing before it to cut from. |

A film with a fade in it is therefore that much shorter than the cut's start times say, which is why
`duration_seconds` in the delivery record reports what the film really is rather than what the
schedule promised.

## Asset states

A scene's `visual.status` is one of these and nothing else. It says what stands between the scene
and a usable asset, and it is what makes a job resumable: a project reopened after a crash reports
the scenes that were finished, the ones that failed, and the ones that never started, without
re-running any of them.

| State | What it says about the scene's asset |
|---|---|
| `planned` | The scene says what it wants; no work has been queued for it. |
| `queued` | A job is waiting for the resources the profile allows. |
| `generating` | The job is running; a partial output may already be on disk. |
| `ready` | The asset exists, is the one the scene asked for, and carries the approval of the bytes it is. |
| `stale` | The asset exists but the scene has moved since - new prompt, new duration, new source - or the file is no longer the one its approval names, so it is usable and out of date. |
| `failed` | The job stopped with an error; the reason is in its log, and the scene can be retried on its own. |
| `needs_review` | The asset exists and a person has not approved it - no approval is recorded; export may wait on it. |

`ready` is the one state of the seven a reader checks rather than believes: the approval of
`## storyboard.yaml` is two numbers, and the reader holds them against the file before it answers. The
six that say nothing about bytes are read as the file spells them.

`stale` is not the same as having no asset: a file is there, and comparing the new work against it
is the point of regenerating rather than discarding. `planned` and `stale` are the two states a
`generate` run treats as work to do.

## Aspect ratios

`output.aspect_ratio` is one of these and nothing else. The list is closed: a ratio that is not here
is refused with the ones there are, rather than accepted and rendered into a frame nothing was
planned for. It is written in the order the module holds it, so the doc and the refusal name the
same six.

| Ratio | What it frames |
|---|---|
| `16:9` | Landscape: the shape a guide, a walkthrough or anything watched on a desktop is cut for. |
| `9:16` | Vertical: the default for a social clip, and the shape the `product-ad` template starts in. |
| `1:1` | Square: a feed post, with the least room for captions. |
| `4:5` | Portrait: a taller feed post - more room than square, less than vertical. |
| `4:3` | Landscape, older: footage or a capture that was not shot wide. |
| `3:4` | Portrait, taller than `4:5`: a poster, or a handset card that fills the screen. |

The ratio is the shape a scene is composed for; `output.resolution` is the frame it is drawn in, and
a render fits the largest even-pixel frame of that shape inside the resolution rather than cropping
the picture into another one. Each of the six is also a delivery, under one `--format` name apiece
(`Exports`), so a project stated in `4:5` is a film that can be planned in `4:5` and shipped in `4:5`.

## Captions

A caption is a scene's `narration`, drawn in the picture for exactly the seconds that scene is in the
film and wrapped to the frame the plan measured. `captions.enabled` is what turns it on and absence is
not a yes: a cut that says nothing draws no caption at all, and a scene that says nothing has none.
Where the lines sit and what they are drawn in is the kit's `captions` theme, stated under `## Brands`;
what they say is the scene's own words, unchanged.

The type follows the shape. A line is `CAPTION_LINE_HEIGHT` of the picture's height - `0.055`, the size
a person reads it at - until that leaves the line fewer characters than `CAPTION_MIN_CHARS` - `20`, the
bottom of the range caption style sheets agree on - and then the line height is the one that reaches it in
the face that will draw it, so a portrait frame gets smaller type and its band holds more lines rather
than fewer. `CAPTION_MAX_CHARS` is the ceiling that floor is drawn from and it moves nothing on purpose: a
`16:9` frame plans 54 characters and keeps them, because raising its type to reach 42 costs it the two
lines its band holds, and a caption that does not fit is a film that does not render.

Two rules keep a caption honest. A line is never broken mid-word: a word wider than the budget is left
whole on a line of its own, because a split word is not the word the narration says. And nothing is
cropped: a caption that needs more lines than the band holds, or holds a word wider than one line, is
reported `overlay-overflow` with every word still there and no rectangle to draw in.

A line breaks at the space between two words, and the budget is counted in columns rather than
characters: a full-width glyph - a kana, an ideograph, a full-width form - costs two, and a mark
drawn over the character it belongs to costs none, so a line with room for twenty Latin letters
holds ten of these. Four scripts put no space where a line may break, and a run of one of them is
broken between its characters rather than refused: `BREAK_SCRIPTS` in `src/overlays.js` lists them,
and they are Japanese and Chinese - Hiragana, Katakana and Han - and Thai. A character that belongs
to the one beside it is never left alone at an edge: a closer, a small kana or a mark (`、。」）` and
`ぁぃっゃゅょ`) does not begin a line, and an opener (`「『（`) does not end one. Korean is not on the
list, and it is the one that reads as an omission: Hangul is written with spaces between its words,
so its lines break the way an English one does. A run of any other script that has no space in it is
still one line, and is reported `word-too-long` rather than split.

A caption is drawn into the picture and written beside it. `output.subtitles: true` writes
`exports/<format>.srt` as well, because a player, an upload form and a translator read text rather than
pixels - the same cues, in the same seconds, with the same lines.

### A card and a caption

A scene may state both the words to show and the words to say, and every scene a template writes does:
`on_screen_text` is a card, `narration` is a caption. They are different things - a statement over the
picture, and what is being said under it - so they are drawn in different places, and one can never be
printed through the other. `CARD_BANDS` derives the card's place from the caption's band rather than
stating a second set of numbers:

| Caption position | The room a card is drawn in |
|---|---|
| `bottom` | `0.06` to `0.62`: the picture above the band. |
| `center` | `0.06` to `0.36`: the larger of the two halves the band leaves. |
| `top` | `0.34` to `0.9`: the picture below the band. |
| captions off | `0.06` to `0.9`: the whole safe area, which is what a title card has. |

The card is centred in that room and keeps the picture's line height, so a kit that scales its captions
leaves the title above them the size it was. The room belongs to the film rather than to the scene: a
card does not move because the scene beside it happens to say nothing. A card that needs more lines than
the room holds is `overlay-overflow` with `too-many-lines`, reported rather than drawn over the caption
it shares a scene with.

## Backends

`generation.video_backend` is one of these and nothing else. The list is closed for the reason the
visual types are: either the selector knows how to build one of these, or it does not, and a name it
never heard of would be a run with no object behind it. It is written in the order the module holds
it, so the doc and the refusal name the same two.

| Backend | What it makes |
|---|---|
| `local` | An asset from a model on this machine, run by the program that owns it, written under `assets/generated/`. |
| `mock` | A placeholder of the same shape, made without a model, so a project can be shaped, assembled and exported before anything has been generated. |

A project that names none is refused with the two there are, rather than handed a default: a
`project.yaml` with no `generation.video_backend` is a value nobody stated, and a run that quietly
picked one would be the same invention one layer down.

A `local` run needs two things, and `project.yaml` states both: the weights at
`generation.local.model.file`, a project path resolved against the directory the way every path
here is, and the program that runs them at `generation.local.runtime.command`, a name on `PATH` or
a path. An explicit option wins over the file, and the file over nothing: both halves are taken
whole rather than field by field, so a caller who states one is never half-overruled by the file it
was handed, and a project that states neither leaf is refused with the dotted fields it lacks. A
machine that has the field and not the file, or the command and not the program, is `validate`'s
question - it answers with the field to fix, `generation.local.model.file` for weights that are not
there and `generation.local.runtime.command` for a command it cannot find.

A `local` run's program is bounded the way a render's is. A generator that has not answered within `1`
hour is stopped, and the call fails naming the scene, the limit and the last lines the program
printed; an hour is generous for one scene and short of forever, which is the difference between a run
that reports a wedged model and a job that holds `jobs/gpu.lock` until somebody kills the process by
hand. That failure is retried the way any other failure is - a profile spends its `attempts` on it and
`logs/` names each try - because a model that answers on the second ask is not the same as one that
never answers. A stop a person asked for is not retried: it is honoured once, and the run says what it
kept rather than what it failed to make.

### What the task carries

A program is handed one task file, named in `argv`, as one JSON object: `backend`, `model`, `scene`,
`type`, `output` (absolute, so the program can write it from any directory), `path` (the same file
as the project spells it, so a line of the program's log is findable) and `settings` - what the run
was asked for. The program is started in the project directory, so a project-relative path in the
task resolves against the project it belongs to.

For a scene that states only a prompt, `settings` is the six leaves a card is described by: the
`prompt`, the scene's `duration_seconds`, the `resolution`, `aspect_ratio` and `fps` the project
settles for every scene, and the `profile` the run is under.

A scene that states a shot adds five leaves, and nothing else in the task changes:

```json
"settings": {
  "prompt": "a robot walks through a doorway, slow push in",
  "duration_seconds": 4,
  "resolution": "832x480",
  "aspect_ratio": "16:9",
  "fps": 16,
  "profile": "low-memory",
  "negative": "text, watermark, blurred limbs",
  "seconds": 4,
  "frames": 64,
  "seed": 2205112432,
  "reference": "assets/source/hound.png"
}
```

`negative` is what the picture must not contain, `seconds` how long the shot runs, `frames` the same
length as the window a model counts in, `seed` the seed it is asked for with so a take can be
repeated, and `reference` the picture the shot must stay, as a project path. The block is the scene's
`visual.shot`: a scene with no shot is written with none, and a card is one - which is why the six
leaves remain the whole of what a card asks a backend for.

A leaf the scene does not state is `null` rather than an invented default, this engine's spelling of
absent, so a driver reads `null` as "nobody said" instead of a value somebody chose. A scene that
states no shot carries no leaf of one at all, so a project written before shots existed produces the
task it always did, leaf for leaf.

### A driver

The other half of that contract is a program, and it is not part of this tree: `src/` never imports it
and opens no connection of its own (R7), and a driver is where a model actually lives (R9). A project
names it the way it names its weights - `generation.local.model.name` and `model.file` for the weights,
`generation.local.runtime.command` and `runtime.args` for the program, which `## project.yaml` states.

The program is handed one path in `argv`: the task file. It prints progress as one JSON object per
line, `{"fraction": 0.5}`, and anything else it prints is its own words - kept, and quoted back if it
fails. It writes the clip to the `output` path the task names and exits 0; any other exit is the run's
sentence, `scene-01: the program exited 1 - <the lines it printed>`.

The leaves it reads are the task's own: `prompt` and `negative`, the `seconds` or `frames` the shot
runs, the `fps` those frames are counted at, the `resolution` or `aspect_ratio` the picture is drawn at,
the `seed` it is asked for with, the `reference` it must stay, the `duration_seconds` a scene plays and
the `profile` the run is under. Every one of them arrives for every scene, so a card and a shot reach
the same program through one contract.

A composer that is not listening is a refusal rather than a timeout. The run stops a program that has
not answered within the hour, and a refused connection needs no hour: the program says what it could
not reach and exits, so a person reads a port instead of waiting for a limit.

The program below speaks to a composer already running on this machine - a ComfyUI install with a
text-to-video model in it - and needs nothing installed beside Python 3: it is the standard library
only. It asks the composer which files and nodes it has before building a graph, so a build that names
them differently is a sentence rather than a stack trace, and it reads every leaf it needs from the
task. Put it in the project as `scripts/comfy_driver.py`, name it in `project.yaml`, and it is a `local`
run like any other.

```python
#!/usr/bin/env python3
"""Shoot one task with a local composer: a task file in argv, a fraction per line, the clip at the path.

Named by project.yaml as generation.local.runtime, with the weights at generation.local.model. Python 3
and the standard library only. The composer is http://127.0.0.1:8188 unless COMFY_URL says otherwise;
COMFY_MODEL, COMFY_CLIP and COMFY_VAE name a file when the composer has more than one of a kind, and
COMFY_STEPS and COMFY_CFG are the two knobs a slow card turns down.
"""

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

COMPOSER = os.environ.get("COMFY_URL", "http://127.0.0.1:8188").rstrip("/")
STEPS = int(os.environ.get("COMFY_STEPS", "25"))
CFG = float(os.environ.get("COMFY_CFG", "6.0"))


def said(fraction):
    """Progress: one JSON object per line, which is the only line the run reads as progress."""
    sys.stdout.write(json.dumps({"fraction": round(fraction, 3)}) + "\n")
    sys.stdout.flush()


def say(line):
    """A sentence: the run keeps it, and quotes it back if this program fails."""
    sys.stderr.write(line + "\n")
    sys.stderr.flush()


def refuse(line):
    say(line)
    sys.exit(1)


def get(path):
    with urllib.request.urlopen(COMPOSER + path, timeout=60) as answer:
        return json.load(answer)


def post(path, body):
    data = json.dumps(body).encode("utf-8")
    request = urllib.request.Request(COMPOSER + path, data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=120) as answer:
        return json.load(answer)


def composer():
    """What this composer can do, or the refusal a person reads when it is not listening."""
    try:
        return get("/object_info")
    except urllib.error.URLError as error:
        refuse(
            "the composer at %s is not listening - start it, or name another with COMFY_URL (%s)"
            % (COMPOSER, error.reason)
        )


def choices(info, node, field):
    """The names a loader offers: its combo input, as the composer lists it."""
    held = info.get(node, {}).get("input", {}).get("required", {}).get(field)
    return list(held[0]) if isinstance(held, list) and held and isinstance(held[0], list) else []


def choose(info, node, field, env, hints):
    """The one file a loader must load, or a refusal naming the choice a person has to make."""
    offered = choices(info, node, field)
    if not offered:
        refuse("%s: this composer offers no %s - put the file in ComfyUI/models and start it again" % (node, field))

    stated = os.environ.get(env)
    if stated:
        if stated not in offered:
            refuse("%s: %s names %r and the composer has %s" % (node, env, stated, ", ".join(offered)))
        return stated

    matched = [name for name in offered if all(hint and hint.lower() in name.lower() for hint in hints)]
    if len(matched) != 1:
        refuse("%s: the composer has %s - name the one to use with %s" % (node, ", ".join(offered), env))
    return matched[0]


def fit(info, node, inputs):
    """Only the inputs this build declares: a field it names differently is dropped, not refused."""
    declared = info.get(node, {}).get("input", {})
    allowed = set(declared.get("required", {})) | set(declared.get("optional", {}))
    return {name: value for name, value in inputs.items() if name in allowed}


def frame(settings):
    """The frame to shoot: the resolution the project states, or its ratio at a 480p long edge."""
    stated = (settings.get("resolution") or "").lower().replace("*", "x")
    parts = [part.strip() for part in stated.split("x")]
    if len(parts) == 2 and all(part.isdigit() for part in parts):
        return int(parts[0]), int(parts[1])

    ratio = [part.strip() for part in (settings.get("aspect_ratio") or "16:9").split(":")]
    if len(ratio) != 2 or not all(part.isdigit() for part in ratio):
        return 832, 480

    wide, tall = int(ratio[0]), int(ratio[1])
    if wide >= tall:
        return int(480 * wide / tall) // 16 * 16, 480
    return 480, int(480 * tall / wide) // 16 * 16


def window(task, fps):
    """The frames to shoot, snapped to the window a Wan VAE counts in: four frames and the one."""
    settings = task["settings"]
    stated = settings.get("frames")
    seconds = settings.get("seconds")

    if isinstance(stated, (int, float)) and stated >= 5:
        frames = int(stated)
    elif isinstance(seconds, (int, float)) and seconds > 0:
        frames = int(round(seconds * fps))
    else:
        frames = 81

    snapped = frames - ((frames - 1) % 4)
    if snapped != frames:
        say("%s: %d frames is not a window a Wan model counts in - shooting %d, which is %.2fs at %dfps"
            % (task["scene"], frames, snapped, snapped / fps, fps))
    return snapped


def graph(task, info):
    """The graph a shot becomes, in the words this composer's own nodes use."""
    settings = task["settings"]
    scene = task["scene"]

    prompt = settings.get("prompt")
    if not isinstance(prompt, str) or prompt.strip() == "":
        refuse("%s: the task carries no prompt, so there is nothing to shoot" % scene)

    reference = settings.get("reference")
    if isinstance(reference, str) and reference.strip() != "":
        refuse("%s: this driver shoots text alone, and the task states a reference (%s) - a text-to-video "
               "model cannot stay a picture; name a driver that builds an image-to-video graph"
               % (scene, reference))

    weights = os.path.basename(task.get("model") or "")
    model = choose(info, "UNETLoader", "unet_name", "COMFY_MODEL", [weights])
    clip = choose(info, "CLIPLoader", "clip_name", "COMFY_CLIP", ["umt5"])
    vae = choose(info, "VAELoader", "vae_name", "COMFY_VAE", ["wan"])

    if "CreateVideo" not in info or "SaveVideo" not in info:
        refuse("%s: this composer has no CreateVideo and SaveVideo, so it cannot write the mp4 a scene "
               "names - update ComfyUI, or write a driver for the saver it does have" % scene)

    fps = int(settings.get("fps") or 16)
    width, height = frame(settings)
    frames = window(task, fps)
    seed = settings.get("seed")
    seed = int(seed) if isinstance(seed, (int, float)) else int(time.time()) % (2 ** 32)

    say("%s: %dx%d, %d frames at %dfps, %d steps" % (scene, width, height, frames, fps, STEPS))

    return {
        "1": {"class_type": "UNETLoader",
              "inputs": fit(info, "UNETLoader", {"unet_name": model, "weight_dtype": "default"})},
        "2": {"class_type": "CLIPLoader", "inputs": fit(info, "CLIPLoader", {"clip_name": clip, "type": "wan"})},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": vae}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": settings.get("negative") or "", "clip": ["2", 0]}},
        "6": {"class_type": "EmptyHunyuanLatentVideo",
              "inputs": {"width": width, "height": height, "length": frames, "batch_size": 1}},
        "7": {"class_type": "KSampler",
              "inputs": {"model": ["1", 0], "positive": ["4", 0], "negative": ["5", 0], "latent_image": ["6", 0],
                         "seed": seed, "steps": STEPS, "cfg": CFG, "sampler_name": "uni_pc",
                         "scheduler": "simple", "denoise": 1.0}},
        "8": {"class_type": "VAEDecode", "inputs": {"samples": ["7", 0], "vae": ["3", 0]}},
        "9": {"class_type": "CreateVideo", "inputs": {"images": ["8", 0], "fps": fps}},
        "10": {"class_type": "SaveVideo",
               "inputs": {"video": ["9", 0], "filename_prefix": "clipspindle/" + scene,
                          "format": "mp4", "codec": "h264"}},
    }


def main():
    if len(sys.argv) < 2:
        refuse("a driver is handed one task file, and the path arrives in argv")

    with open(sys.argv[1], "r", encoding="utf-8") as handle:
        task = json.load(handle)

    scene = task.get("scene")
    output = task.get("output")
    if not isinstance(scene, str) or not isinstance(output, str):
        refuse("the task names no scene and no output path - a driver is handed both")

    said(0)
    info = composer()
    nodes = graph(task, info)

    try:
        queued = post("/prompt", {"prompt": nodes, "client_id": uuid.uuid4().hex})
    except urllib.error.HTTPError as error:
        refuse("%s: the composer refused the graph - %s" % (scene, error.read().decode("utf-8", "replace")))

    prompt_id = queued.get("prompt_id")
    if not prompt_id:
        refuse("%s: the composer accepted no graph - %s" % (scene, json.dumps(queued)))

    said(0.05)

    # A composer reports its steps on a socket rather than over HTTP, so the fraction while it works is
    # this program's estimate from the work it asked for. That is why it is stated here, and why the
    # number a film cares about is the one the run records when the clip lands.
    expected = max(30.0, (task["settings"].get("frames") or 81) * STEPS * 0.35)
    started = time.time()
    shown = 0.05
    while True:
        time.sleep(2)
        held = get("/history/" + prompt_id).get(prompt_id)
        if held:
            break
        fraction = min(0.95, 0.05 + 0.9 * (time.time() - started) / expected)
        if fraction - shown >= 0.05:
            said(fraction)
            shown = fraction

    status = held.get("status") or {}
    if status.get("status_str") == "error":
        refuse("%s: the composer failed the graph - %s" % (scene, json.dumps(status.get("messages") or [])[-2000:]))

    written = [item for node in (held.get("outputs") or {}).values()
               for items in node.values() if isinstance(items, list)
               for item in items if isinstance(item, dict) and item.get("filename")
               and item.get("type") == "output"]
    if not written:
        refuse("%s: the composer finished and named no file - %s" % (scene, json.dumps(held.get("outputs") or {})))

    item = written[0]
    query = urllib.parse.urlencode(
        {"filename": item["filename"], "subfolder": item.get("subfolder", ""), "type": item.get("type", "output")}
    )
    with urllib.request.urlopen(COMPOSER + "/view?" + query, timeout=300) as answer:
        data = answer.read()

    if data[:4] == b"\x1aE\xdf\xa3":
        refuse("%s: the composer wrote webm and the scene's asset is an mp4 - name the format on its saver" % scene)

    os.makedirs(os.path.dirname(output) or ".", exist_ok=True)
    with open(output, "wb") as handle:
        handle.write(data)

    say("%s: %d bytes at %s" % (scene, len(data), task.get("path") or output))
    said(1)


if __name__ == "__main__":
    main()
```

## Profiles

`generation.profile` names a bundle of resource settings, not a guarantee about a machine: a profile
is a promise made to the person running the tool, and what fits on the disk and the GPU in front of
them is the backend's to say. An 8 GB target makes one GPU-heavy job at a time the default.

### The profiles

The list is closed for the reason the templates are: a profile the tool does not know is not a run it
can schedule, so it is refused with the three there are rather than guessed at. `low-memory` is what
a project that states none is read as, at the value `init` writes.

| Profile | What it asks of the machine |
|---|---|
| `low-memory` | One GPU-heavy job at a time, the model unloaded when the run ends, one retry. |
| `balanced` | One GPU-heavy job at a time, the model kept warm, two retries. |
| `quality` | One GPU-heavy job at a time, the model kept warm, three retries. |

### The settings

Each name is a bundle of three settings, and the project wins over two of them:

| Setting | `low-memory` | `balanced` | `quality` |
|---|---|---|---|
| `max_parallel_jobs` | 1 | 1 | 1 |
| `attempts` | 2 | 3 | 4 |
| `unload_model_after_job` | true | false | false |

A `project.yaml` that states `max_parallel_jobs` or `unload_model_after_job` gets what it states, and
one that states neither inherits the profile's. `attempts` is not a project setting: a retry is the
run's promise about a failed step rather than a value a file carries, and a step that was cancelled is
never retried - a person asking a job to stop gets a stopped job, not one with another attempt to go.

### The lock file

`jobs/gpu.lock` is how one GPU-heavy job at a time is kept between two processes: a file rather than a
variable, because the command line and the page are separate processes, and a file outlives the one
that made it. It holds one bare job name per line and no YAML: the lock is not project data - it is
one process telling the next which job is in flight - so it holds nothing a person edits.

A run takes the lock and writes its job name; it releases the lock when the run ends, leaving the
other names where they were. A lock naming a job whose record in `jobs/<job>.yaml` is finished is
stale rather than held, and staleness is read from the record a job left rather than from a timestamp:
the caller is told which names have gone stale instead of the reader trusting the file. A release
that finds no lock is not a failure, because a run that never took the machine owes nothing back.

## Logs

A run leaves `logs/<job>.log`: one line per thing that happened, in the order it happened. A `failed`
scene's reason is in its log, and a resumed run writes after the run before it rather than over it.

```text
03  done  scene-01  assets/generated/scene-01.mp4
```

A line carries a number, an event, a subject and a detail, so the line above says a step made a file
without a second file to join against.

### The events

| Event | What it says happened |
|---|---|
| `opened` | The run took the job and opened its log. |
| `stepped` | The run began a step. |
| `done` | A step finished, and the detail names what it left. |
| `retried` | A step failed and was tried again, as far as the profile's `attempts` allow. |
| `failed` | A step stopped with an error. |
| `cancelled` | A stop was asked for, and the run stopped. |
| `closed` | The run closed the job. |

The list is closed for the reason the visual types are: a reader greps for these words, so an event a
call site invented is a word no reader knows to look for.

### What a line does not carry

Nothing in a line is a timestamp: the same project run twice writes the same bytes, so a test can
compare a log and two machines can diff one. The number is the order, and it says where one run ended
and the next began, because a log is appended rather than rewritten - a job record is written whole
because a resume reads the whole of it.

A line with no subject, or with no detail, writes what it has rather than a `null` placeholder. A
detail with no subject is a caller's bug and is refused, because the detail is about the subject.

## Exports

`export` renders a delivery into `exports/` and writes the record of what it made beside the film.
The directory is created by the step that writes into it, for the reason `init` leaves it out of a
new project: a directory nothing reads yet is a promise the tool cannot keep.

### Before a delivery

`review.require_approval_before_final_export` is the project's own word about what a delivery needs,
and a project that states it `true` - which is what `init` writes - delivers nothing while a scene the
cut places is `needs_review` or `stale`: nobody has approved that asset, or the file is not the one
the approval names. The finding is `asset-not-approved`, one line per scene, so `validate` says it
before a render is attempted and `export` refuses on it rather than drawing frames nobody asked for.

A preview is not a delivery, and the setting does not reach it: `edit/preview.mp4` is written whatever
the scenes say, because a person has to be able to watch the cut to approve it, and a rule that
forbids looking is a rule nobody follows. A project stating the key `false`, and one written before
the key existed, exports exactly what it exported before this release.

### Formats

`--format` is one of these, nothing else, or nothing at all. A format this table does not hold is
refused with the ones it does, rather than rendered into a frame nothing was planned for. A delivery
that names no format is drawn in the shape `project.yaml` states - the rule the preview already
follows, because absence means the project's own rather than a shape of the command's - so `preview`
and `export` of one project are two films of one shape. The one project delivered in the shape
`vertical` fills, with nobody asking for it, is a project that states no shape a film can fill.

The six are the six ratios a project may state, one name each and in the same order, so a shape a
project may be composed for is a shape a delivery may ask for: a cut stated in `4:5` is a cut
delivered in `4:5`, and a ratio that reached one list alone would be a delivery nobody can request.

A delivery is filed under a name, and it is the format's name when one was named and the shape's
name when the project supplied it: a `4:5` project delivered without a flag lands in
`exports/portrait.mp4`, with `portrait` every place below that reads `<format>`.

| Format | What it fills |
|---|---|
| `landscape` | `16:9`, a guide, a walkthrough or anything watched on a desktop. |
| `vertical` | `9:16`, a social clip, the shape `init` writes and the product-ad template starts in - and the answer for a project that states no shape of its own. |
| `square` | `1:1`, a feed post, with the least room for captions. |
| `portrait` | `4:5`, a taller feed post - more room than square, less than vertical. |
| `classic` | `4:3`, footage or a capture that was not shot wide. |
| `tall` | `3:4`, a poster, or a handset card that fills the screen. |

### The record

`exports/<format>.yaml` keeps the settings the render actually used, in this order, with no line for
anything the run did not state. It is read off the render rather than off the flags, and the film
itself is read back before the record is written - the section below says what an export measures and
what it refuses - so a record and the film beside it cannot disagree. It carries no timestamp
either: exporting the same cut twice writes the same bytes.

| Key | What it holds |
|---|---|
| `schema_version` | The version of the project format the record was written under. |
| `format` | The name from the table above that the delivery was asked for, and no line at all when the project supplied the shape. |
| `aspect_ratio` | The shape the film is in: the ratio that name fills, or the ratio `project.yaml` states. |
| `resolution` | The frame the render drew, as a width and a height. |
| `fps` | The frame rate the film was drawn at. |
| `renderer` | The command that drew it, not its whole argv. |
| `software` | The name and version of this tool, read from `package.json` rather than passed in. |
| `path` | Where the film sits, project-relative. |
| `duration_seconds` | What the film really is rather than what the cut's start times promised: a fade overlaps two scenes and makes the film that much shorter, and a kit's end card makes it the `held_seconds` the card is up. |
| `scenes` | One line per segment, in the film's order, each with the `id` it had and the `duration_seconds` it drew - the kit's end card included, as `end-card`. |

A `captions` line joins the record only when a caption file was written, because an export with
captions off and an export whose captions were empty are two different runs. A `format` line is
written the same way: a delivery that followed the project's shape was asked for no format, the YAML
subset has no form for a `null`, and the shape is already stated once in `aspect_ratio` - so that
line is left out rather than written empty. The `--json` report of the same run says
`"format": null`, because a program reading it can tell the two apart and the file cannot.

A second export of the same cut writes over the first record rather than appending to it: the record
is the run's, not a history of runs. A job record keeps its steps because a resume needs them; a
delivery has nothing to resume.

### The caption file

`exports/<format>.srt` is written beside the film, and it is owed only when the project says
`output.subtitles: true`, the cut turns captions on, and there is at least one cue. Those are three
absences with three meanings, and none of them is a file written empty. It is the sidecar beside a
picture that already carries the same lines - `## Captions` says what those lines are and how they are
wrapped - because a player, an upload form and a translator read text rather than pixels, and the film
alone would leave each of them with nothing to read.

## Preview and render

One renderer is called twice: `preview` draws the whole cut at a size a person can scrub, and `export`
draws a delivery. It reads no flag and no working directory of its own - the caller names the project
directory and the program - which is why the command line and the page share it rather than each
holding a pipeline of its own.

### The preview

`edit/preview.mp4` is where a preview lands, beside the cut it was made from, at `480` pixels on its
long edge and encoded `veryfast` at `crf 30`. It is not a deliverable and writes no record: nothing in
the project claims the file is one, and the next preview replaces it rather than accumulating beside
it.

### The program and its argv

`ffmpeg` is the default program, looked up on `PATH` the way a person who installed it expects; a
project may name another command, with its own leading arguments, for a build that lives elsewhere.

`ffprobe` is the second half of that install, and it is what an export measures with. It is looked
for in three places, in this order: a probe the caller named on the renderer, which is how a build
that lives elsewhere names its own pair; `ffprobe` beside the program that draws the film, because
an install is one directory with both in it; and then `ffprobe` on `PATH`. A machine with `ffmpeg`
and no `ffprobe` is refused before a render is spent rather than after it, and `validate` reports
the same absence as a machine finding, so a person hears it before they plan, generate and cut a
film.

A render is bounded rather than open-ended. A program that has not finished within `1` hour - the
default limit, which a caller may name another value for - is stopped, and the render fails naming the
file, the program, the limit and the last lines the program printed. The hour is set above the minutes
a delivery takes rather than near them: a renderer that has stopped responding never finishes on its
own, and a slow machine that is still working should not be killed for being slow. A run that hit the
limit is a run that failed, so it leaves the same nothing behind - the output it started goes, an
earlier export stays where it is - and because the run ends on the program's output closing rather
than on the clock, the lines quoted in the refusal are whole ones rather than a buffer cut in half.

A renderer that cannot load a face is this build's absence rather than the renderer's crash. A machine
with `ffmpeg` and no fonts installed answers a `drawtext` with `Fontconfig error: Cannot load default
config file` and a non-zero exit, which reads like a broken build rather than an empty one; the refusal
is `render-font-missing` instead, naming the scenes whose words the graph draws and the field that fixes
them, `fonts[].path` in the kit. A film with neither a card nor a caption emits no `drawtext` at all, so
it asks no machine for a face and renders on one that has none.

The film is read back before its record is written, and the two numbers that matter are held against
the plan: the frame must be the one the record would state, and the length must be within one frame
at the record's rate. The allowance is the frame grid's rather than a fudge - a container's duration
is a float, and the last frame's presentation time is the sum of the ones before it - and beyond it
the export fails rather than write a record a film does not answer to. `preview` is not measured: it
writes no record and claims nothing.

The argv is built from the plan rather than from the flags: one input per scene - a colour for a drawn
scene, a still looped for its length for an image - one input per audio track, a `-filter_complex`
graph that fits every frame to the ratio and draws the fades, the words on a card and the kit's end
card, `-map [v]`, and the output last. A film with no audio track is encoded `-an`; one with a track
maps `[a]` at `aac` `192k`.
The video is `libx264` in `yuv420p`, `+faststart`, closed at the length the plan reports with `-t` - a
length that counts the cut, the fades and the card - so a music bed longer than the film cannot make a
longer film. A delivery encodes `medium` at `crf 20`.

A render that fails removes the output it started, so the file a person opens is always a film that
finished. An export from an earlier run is left where it is, because comparing the next attempt
against it is the point of exporting again.

### What the suite renders

The rest of the renderer's tests read the argv it would be handed. `test/render.test.js` runs a script
written into the project, which is what proves the graph's text, the quoting of a failure and every
state a run can end in, on every platform, without a video tool installed anywhere the suite runs.

`test/fixtures.test.js` runs the program itself, because a graph is a claim until something parses it.
The film it exports is built out of nothing: a source made by `lavfi`'s colour input, which takes the
same colour, size, rate and length a drawn scene is given, so no binary media enters the repository and
nothing is downloaded to make one. It then states that the delivery exists, holds bytes, and lasts
within one frame of the length the cut asks for - measured by the probe rather than read from the
record, so a record is not the witness to its own claim.

On a machine with no `ffmpeg` that test skips and says what it did not prove, and the suite still exits
0. That is what keeps `npm test` a gate a stranger can run. The published job is where the graph is
parsed on every push, and it installs the pair for exactly that reason.

### The delivery record

A finished export writes it, and it is stated once, under `## Exports`: the film, the record beside it
and the caption file are one delivery, and this section is where the film is drawn rather than where
its record is read.

## The YAML subset

The three files are YAML in a subset, and the subset is closed. A construct outside it is refused
with the line that carried it, and never guessed at. That is not strictness for its own sake: a
`generate` run flips a scene's `visual.status` inside a `storyboard.yaml` a person hand-edited, so
the reader has to give that file back as it found it. `stringify(parse(text))` is the same text,
down to the quoting the author chose, the blank lines between sections and any comment they left,
because a file that came back reformatted is a whole-file diff in which nobody can see the one word
that changed.

The one exception is the line ending, and it is deliberate: `\r\n` is read as `\n`, so a tree
checked out with `core.autocrlf` on Windows does not diff every line of every project file.

### Read

| Construct | Written as | What the reader keeps |
|---|---|---|
| `block mappings` | `key: value`, one space after the colon | The key order, and the column each key starts at. |
| `block sequences` | `- value`; `- key: value` when the dash carries the item's first key | The item order, and whether the dash carried the key. |
| `nested blocks` | a mapping or a sequence inside either one | Which of the two each level is, and the column it sits at. |
| `plain scalars` | `unquoted text` | The characters as written: one that carries `: ` or ` #` has to be quoted, because the subset reads those as structure. |
| `double-quoted scalars` | `"text"` | The quotes, and the escapes that read back as the same two characters: `\"`, `\\`, `\n`, `\t`, `\r`, `\0`. |
| `single-quoted scalars` | `'text'`, with `''` for an apostrophe | The quotes, so a value that carries one comes back with one. |
| `integers and decimals` | `42`, `-1`, `0.5` | The number as written; nothing else that looks numeric is coerced, and a leading zero is refused rather than trimmed. |
| `booleans` | `true`, `false` | The boolean, in the lowercase the writer prints. |
| `comments` | `# a line of its own` | The line, in the place and at the column the author put it. |
| `blank lines` | an empty line | The line, wherever the author left one. |
| `windows line endings` | `\r\n` | Read as `\n` and written back as `\n`, the exception below. |

### Refused

| Construct | Written as | Why it is refused |
|---|---|---|
| `tab indentation` | a tab where the indent goes | A tab is not a column, and the writer indents with spaces: a line it could not place is a line it would have to move. |
| `trailing whitespace` | a line ending in a space | The writer does not print it, so the reader refuses rather than trims. |
| `document markers` | `---`, `...` | One document per file, so a marker says nothing the file does not already say. |
| `flow collections` | `{}`, `[]` | A block that also fits on one line is a second way to write the same thing, and two ways to write one thing are two ways to diff it. |
| `block scalars` | `\|`, `>` | A value that spans lines has no line of its own in these files. |
| `anchors, aliases and tags` | `&`, `*`, `!` | Every value is written where it is read, so an alias would be a reference a person has to follow. |
| `reserved indicators` | `%`, `@`, `?`, and a backtick | Outside the subset: the refusal names the one it met rather than taking it as text. |
| `duplicate keys` | one key twice in a block | The second would have to win, and the first is what the author wrote. |
| `a key with no value` | a bare `key:` with no indented block under it | Absent is absent: a field with nothing to say takes no line, so a line with nothing after the colon is a value nobody stated. |
| `null` | `null`, `~` | Nothing in these files is written as a null; a value that is not there is a key that is not there. |
| `a comment after a value` | `key: value # note` | The value and the note would have to be told apart on the way out, and only the author knows where the value ended. |
| `two spaces after a colon` | `key:  value` | The one space is the shape the writer prints, so a second would be a difference it had to erase. |
| `an unterminated or unknown-escaped quote` | `"text`, `"a\q"` | The reader will not guess where a string ends, or what an escape was meant to be. |
| `a scalar the writer would print differently` | `"b\/c"`, and anything else the writer would not repeat exactly | Refusing is what keeps the round trip honest: better to name the line than to hand back a file that changed. |

The two lists above are the reader's own, in its order, and the refusal a person meets names a
construct the way this page names it. That is what the lists are for - the reader's error is the
sentence the table promised, so a construct can only be added by adding the row that explains it.
