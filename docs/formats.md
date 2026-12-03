# Project formats

A ClipSpindle project is a directory: three text files, and the media they name. The text is the
project - it is what gets edited, diffed, reviewed and resumed from - and a rendered video is one
output of it.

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

Schema version: `1`

## project.yaml

Project-wide settings: what the project is, how it should look, and what a job may spend. Every
scene and every command inherits these; a command-line flag wins for the one run, and the value that
won is printed rather than assumed.

```yaml
schema_version: 1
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
  max_parallel_jobs: 1
  unload_model_after_job: true

review:
  require_approval_before_final_export: true
```

## storyboard.yaml

The scenes, in the order they should play. Each scene carries a stable `id` - numbers move when a
scene is reordered, ids do not - the words that are said and shown, how long it lasts, and exactly
one `visual`.

A scene is a unit of work on its own: regenerating one does not touch its neighbours, and a scene
can be replaced without rebuilding the project.

```yaml
schema_version: 1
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

## edit/rough-cut.yaml

The edit decisions, kept apart from the storyboard so that revising one does not mean revising the
other: order and start times, transitions, where audio goes, and whether captions are burned in. A
rough cut refers to scenes by id and never restates their content.

```yaml
schema_version: 1
storyboard: "storyboard.yaml"
scenes:
  - id: scene-01
    start_seconds: 0
    transition_in: "fade"
  - id: scene-02
    start_seconds: 5
    transition_in: "cut"
  - id: scene-03
    start_seconds: 12
    transition_in: "cut"
audio:
  narration: "assets/audio/narration.wav"
  music: "assets/audio/bed-music.wav"
  music_gain_db: -18
captions:
  enabled: true
  language: "en"
```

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
| `ready` | The asset exists and is the one the scene asked for. |
| `stale` | The asset exists but the scene has moved since - new prompt, new duration, new source - so it is usable and out of date. |
| `failed` | The job stopped with an error; the reason is in its log, and the scene can be retried on its own. |
| `needs_review` | The asset exists and a person has not approved it; export may wait on it. |

`stale` is not the same as having no asset: a file is there, and comparing the new work against it
is the point of regenerating rather than discarding. `planned` and `stale` are the two states a
`generate` run treats as work to do.
