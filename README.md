# ClipSpindle

ClipSpindle is a local-first tool for turning a brief and a collection of assets into a reviewable, editable video project. It coordinates planning, media generation, assembly, and export through a CLI first, with a GUI planned for a later phase.

It should support different kinds of videos—ads, product guides, tutorials, and social clips—without requiring every visual to come from an AI model. A scene might use generated video, an image, a screen recording, existing footage, or a simple title card.

**Core idea:** ClipSpindle manages the production workflow; generation models are replaceable components within that workflow.

## Status

Early. The command surface is being built; `clipspindle init`, `plan`, `validate`, `generate`, `assemble`, `preview`, and `export` are the first target. Node 22 or newer, no runtime dependencies.

## Test

```powershell
npm test
```
