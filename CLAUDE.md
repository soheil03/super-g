# Super G (formerly Ubuntu Plus, GNOME Plus) — working notes for edits

Read this first; it replaces re-exploring the code. Deeper detail: docs/ARCHITECTURE.md.

## Layout
- `tokens/palette.json` — single source of colours, radii, motion, fonts, panel/drawer choices. Copied to the extension as `tokens.json` at install.
- `extension/super-g@soheil/`
  - `extension.js` — module registry (`MODULES`, start order matters: dock before dockmotion/windows/blur), sequential async start/stop, kill switch (`reportError` → `broken-modules`), lock-screen rule, `notePendingLogout`.
  - `lib/module.js` (base: tracked signals, `later()` debounce, `guard()`), `lib/engine.js` (runs vendored upstream extensions, lookup stand-ins, handover, first-run dconf migration), `lib/themeGen.js` (pure CSS generators, also used by tools), `lib/softShadow.js` (GPU drop shadows), `lib/color.js`, `lib/files.js` (managed blocks), `lib/stylesheet.js` (`LiveStylesheet`, `engineSettings`).
  - `lib/glass.js` + `modules/glass.js` — Super G glass, truly live: each frame copy the pixels behind from the stage view (plus a margin, so edges don't smear), blur with Blur my Shell's dual Kawase passes imported from `vendor/blur/effects/blur/`, one GLSL pass (edge lens, (squircle AA outline, vibrancy, palette tint, rim, fine dark outline, grain) plus a hollow analytic drop shadow. On the top bar (tracked layer under panelBox), dock (child of dash._background), every PopupMenu (bin wrapped on first open) and the drawer. Overview backdrop uses the older static wallpaper blur (`live: false`).
  - `modules/control.js` + `lib/controlStyle.js` — quick settings as floating glass (after macOS 27's Control Center), in GNOME's own layout. Pieces share the blur of one veil (`GlassLayer({host})`).
  - `lib/clockGlass.js` — the lock screen's digits as glass, on WACK's clock (the label is the mask). WACK's GNOME 51 fixes are in `tools/vendor-fixups.sh`.
  - `lib/sceneLight.js` (where the light on each monitor comes from, for crystal's edge and the lock clock), `lib/glassTouch.js` (crystal's glow under the pointer and its give when pressed; used by the dock and `modules/control.js`).
  - `modules/drawer.js` — app drawer (dock popup / fullscreen / GNOME's overview).
  - `modules/filedrag.js` (files dragged onto the dock: hold over an app, drop on the Trash), `modules/desktop.js` (click the empty desktop to show it).
  - `lib/dockStyle.js` (dock CSS, apps-button icon, one-time engine defaults), `lib/dockMagnify.js` (per-frame magnification on transforms only, after Dhruva: cosine bell, items translate, inner widget scales, the glass stretches inside its effect), `lib/appGrid.js` (app grid icon size, folder plates and the open folder's page), `lib/cursorBlink.js` (blinking cursor in shell text fields), `lib/wallpaper.js` (wallpaper strip luminance → automatic top bar text colour), `lib/blurSetup.js` (legacy blur engine pipelines).
  - `modules/appearance.js` (GTK4 CSS inline in `~/.config/gtk-4.0/gtk.css`, GTK3 themes `Super-G[-dark]` over adw-gtk3, shell CSS, fonts, `slow_down_factor`, system accent), `modules/panel.js` (top bar).
  - `vendor/<name>/` — upstream code (blur, corners, dock, dockmotion, windows, hotcorners, gestures, launcher, lockscreen). `UPSTREAM` records version and schema/dconf renames.
  - `schemas/` — ours + one renamed schema per engine (`org.gnome.shell.extensions.super-g.<name>`, dconf `/org/gnome/shell/extensions/super-g/<name>/`).
  - `prefs.js` — Adw prefs. `enumRow` builds choices from a key's own schema, for engine settings that are safe to expose. Never expose keys our modules force (Kiwi's panel and button styling, the dock's theme keys).
- `tools/` — `install.sh`, `takeover.sh`, `vendor.sh` + `vendor-fixups.sh`, `gen.js`, `render.sh`/`render-gtk.py`, `shell-test.sh`.
- `tests/shot@super-g-test/` — camera extension used by shell-test.sh. `tests/integration.js` — all modules together, see its header.

## Verify every visual change (don't guess)
- GTK: `gjs -m tools/gen.js <out> '{"palette":"stone"}' && tools/render.sh <out> <png-dir>` (broadway, offscreen).
- Shell: `tools/shell-test.sh <sandbox> light|dark [key=value | engine:key=value ...]`. Headless gnome-shell, own dconf, screenshots in `<sandbox>/shots`.
  - `CLONE=1` copies the real dconf and extensions (minus GSConnect), `TAKEOVER=1` runs takeover first, `EXCLUDE="uuid-prefix ..."` bisects clashes.
  - `SHOTS="desktop quick-settings calendar overview app-grid apps drawer drawer-search notification menu-over-window lock-cycle files settings text-editor disks-gtk3 dock-hover prefs eval"`.
  - `EVAL='return …'` with `SHOTS=eval` runs async JS inside the shell, output goes to `shots/eval.txt`. `Main.extensionManager.lookup('super-g@soheil').stateObj._active` holds the modules.
- Real input works headless: EVAL scripts get `pointer` (`move`, `glide`, `click`), `shot(name)` and `wait(ms)`. Pointer events reach the stage only on a frame and an idle stage draws none, so `makePointer` keeps frames coming; buttons use Clutter numbering (`BUTTON_PRIMARY`), not evdev. Always test dock and drawer behaviour this way.
- Wayland blocks screenshots of the real session.

## Before you change code
- Gotchas (100+ hard-won lessons, by module): `docs/GOTCHAS.md`. Grep it for the module or API you're touching before editing, and add new ones there.
- Every job ends with a version bump (`metadata.json`), a `CHANGELOG.md` entry and a commit, without asking. Full checklist: `docs/RELEASE.md`.

## Conventions
- Comments explain why, not what. Match the existing terse style. GPL-3.0 headers on our files.
- Every user-facing choice becomes a setting (user's rule). Show options before building visual pieces.
- Commit messages end with the Co-Authored-By line the session provides.
