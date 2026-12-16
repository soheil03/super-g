# Crystal Glass Implementation Plan (Release 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A `crystal` glass style: bright edge, mirrored surroundings, inner depth, readable panels.
**Architecture:** Extends the liquid path in `lib/glass.js` (same copy and blur levels) with uniforms that are 0 for
`liquid`. Tone and frost stay pure functions with a `crystal` argument.
**Tech Stack:** GJS, Cogl GLSL snippets, GSettings, libadwaita.
**Spec:** docs/superpowers/specs/2026-12-16-crystal-glass-design.md. Release 2 gets its own plan after Release 1 is approved.

## Global Constraints
- `frosted` and `liquid` render as before. No new Cogl layers. 8.3 ms a frame.
- Nothing is installed in the real session before the user has seen before/after screenshots.

## Review Focus
- Glass at a screen edge: the mirror has no pixels outside, samples clamp to the copy (dock and menu shots).
- A white window behind a dark panel: text stays at 4.5:1 (tests/crystal.js).
- The flush top bar: no edge, mirror or shading box round the screen (rim 0 turns all three off).
- Reflection and depth at 0: a clean plain crystal (screenshot).
- Switching style live: surfaces restyle without reopening (tests/crystal.js).

### Task 1: Tone and frost
**Files:** `lib/glass.js`, `tests/crystal.js`
**Produces:** `liquidTone(dark, clarity, small, thicken, chrome, crystal)`, `liquidFrost(clarity, small, thicken, chrome, crystal)` (exported)
- [ ] Test: dark panel white text >= 4.5:1 at clarity 0, 0.3, 1; panel frost >= 10 pt; chrome equals liquid's
- [ ] Implement, run `SHOTS=eval EVAL="$(cat tests/crystal.js)" tools/shell-test.sh <sandbox> dark`

### Task 2: Shader
**Files:** `lib/glass.js`
**Produces:** uniforms `crystal`, `mirror`, `mirror_band`, `mirror_reach`, `shade`
- [ ] Edge, mirror, shading; the copy's pad covers `mirror_reach`

### Task 3: Style and settings
**Files:** schema, `prefs.js`
- [ ] `glass-style` choice `crystal`; `glass-reflection`, `glass-depth` (default 0.6); clarity row for liquid and crystal

### Task 4: Verify, show, release
- [ ] Before/after shots light and dark; frame timings liquid against crystal; integration test
- [ ] After approval: version, changelog, README, gotchas, commit, install
