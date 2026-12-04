# ClipSpindle

ClipSpindle is a local-first tool for turning a brief and a collection of assets into a reviewable, editable video project. It coordinates planning, media generation, assembly, and export through a CLI first, and a local page over the same engine for the storyboard, the job and the cut - so a script can drive a whole project and a person can watch one.

It should support different kinds of videos—ads, product guides, tutorials, and social clips—without requiring every visual to come from an AI model. A scene might use generated video, an image, a screen recording, existing footage, or a simple title card.

**Core idea:** ClipSpindle manages the production workflow; generation models are replaceable components within that workflow.

## Status

Early. Every action the page offers has a command: `clipspindle init`, `plan`, `validate`, `status`, `generate`, `job`, `cancel`, `assemble`, `timeline`, `preview`, and `export`, each a thin verb over the engine in `src/`. `node gui/server.js <project-dir>` serves the page on the loopback over the same functions. Node 22 or newer, no runtime dependencies.

## Test

```powershell
npm test
```
