# Crystal glass, the last five steps

Status, 2026-12-22: steps 0 to 2 shipped together in 1.24.0 (no glow on the
top bar islands). Step 3 is dropped, as Apple's glass has no colour fringe.
Steps 4 (lock screen surfaces) and 5 (merging pieces) are open.

Goal: crystal glass that behaves like one material in one lit scene. It catches
the scene's light, answers the pointer, and covers the lock screen, with no
surface slower than today.

Read first: `docs/LIQUID_GLASS.md` (Apple's model), the glass entries in
`docs/GOTCHAS.md`, then `lib/glass.js` in full. Names below were checked
against 1.23.0.

## Rules for every step

- **Crystal only.** Liquid and frosted must look the same as in 1.23.0. New
  uniforms are 0 for them, as `crystalEdge()` already does.
- **One release per step**: version bump, changelog, gotchas, commit, install.
  Any step can then be reverted alone.
- **Every effect has a setting**, and 0 or off brings back 1.23.0's look.
- **No idle frames.** At rest nothing redraws. Count `before-update` over 2 s
  with the pointer pump stopped: it must match 1.23.0.
- **No GPU readback** (`read_pixels`, `get_data` on live textures).
- **Text wins.** White text stays at 4.5:1 or better on crystal panels
  (`tests/crystal.js` checks it). Effects live in the edge, outside the text.
- With GNOME's animations off, state changes are instant and nothing flexes.

### Frame budget

The screen is 2400x1600 at 133% and 120 Hz: 8.3 ms a frame. Fully redrawn, the
Control Center was last measured at 8.4 ms (GOTCHAS, "The pieces share one
blur"), so there is **no headroom**. Each step must come out level, or save
elsewhere what it spends. Measure with `tools/probe-glass.js` at
`VIRTUAL_MONITOR=2400x1600`, three runs each, medians, before and after on the
same machine. Record which renderer the sandbox used: llvmpipe numbers say
little about the real GPU.

## Step 0: baseline (no release)

1. Run `crystal`, `control`, `integration` and `lockscreen` tests. Fix or note
   anything failing before changing code.
2. Save reference shots for each style, dark and light, over four backdrops:
   dark wallpaper, bright photo, white window, text window. Surfaces: dock,
   calendar, Control Center, notification, drawer, lock screen. At 100% and 133%.
3. Record probe timings and the idle frame count.
4. Look for savings in the crystal branch to pay for later steps. Candidates:
   the mirror loop's 9 taps per pixel, and the normal worked out from 4
   `roundedBox` calls (8 near the edge) for pixels deeper than any edge effect.
   Output must not change visibly.

## Step 1: one light for the whole scene

**Now:** the crystal edge is lit by `abs(n.y)`, always top and bottom. Inner
shading uses the fixed `LIQ_KEY`, and the lock clock the fixed `G_KEY`.

**Build**
- `lib/sceneLight.js`: the light's position, colour and strength for a monitor,
  from the 96 px wallpaper thumbnail and window rectangles `lib/backdrop.js`
  already has (move the shared parts, don't copy them). Position is the centre
  of the brightest area, weighted by luminance. Strength is how far it stands
  out from the average. Pure maths in its own function, testable without a shell.
- Each surface gets a direction from its centre to the light. New uniforms:
  `light_x`, `light_y`, `light_r/g/b`, `light_amount`.
- In the shader, the edge's axis turns from vertical towards the light by at most
  35 degrees, so it stays the edge measured on macOS 27. Up to 35% of its colour
  comes from the light. `shade` and the contour's walls follow the same axis.
- `lib/clockGlass.js` takes the same direction in place of `G_KEY`.
- Recompute on wallpaper change, window move end, workspace switch, and when a
  surface opens. Never per frame. Ease changes over about 400 ms.
- Setting: `glass-light` 0 to 1 ("Scene light"), default 0.6.

**Known limit:** an app counts as one flat colour, so a video in a window does
not move the light. The alternative, sampling the deep blur level in the shader,
does see it but flickers and sees only 64 pt around each surface.

**Done when:** with the sun on the left of a wallpaper, dock, calendar and clock
are all brighter on their left; an even wallpaper gives 1.23.0's edge exactly.

## Step 2: response to the pointer

**Build**
- A soft glow under the pointer on glass that can be clicked: dock, Control
  Center pieces, top bar islands. Menus and the drawer are for reading: none there.
  About 60 pt wide, at most +0.08 of brightness, strongest in the edge nearest
  the pointer. Uniforms `glow_x`, `glow_y`, `glow`. Fades in over 120 ms, out over 250.
- Press: the control and its glass scale together to 0.97 and spring back with no
  more than 2% overshoot. The lens deepens by about 15% (`rim_throw`). Press state
  comes from the control's own `pressed`/`active` state or button events, without
  consuming them.
- The dock's icons belong to `lib/dockMagnify.js`: the dock gets glow, no flex.
- Settings: `glass-glow` (on), `glass-press` (on).

**Main risk:** any redraw of a `GlassLayer` copies and blurs again, the dearest
thing glass does. A glow-only redraw must reuse the last copy, refreshed at most
every `PARTIAL_COPY_MS` as partial redraws are. Hosted pieces share the veil's
copy, so redrawing one must not redraw the veil. `_snap` must be off while a
piece is scaled.

**Done when:** the pointer gliding over the Control Center for 2 s is no slower
than hovering in 1.23.0; a resting pointer causes no frames; a fast double click,
a press released outside and a touch all end at scale 1; keyboard focus is
unchanged.

## Step 3: colour fringe at the rim

**Know first:** Apple's glass has none (`docs/LIQUID_GLASS.md`, "No colour
split"), and Super G had it at 0.06 before 1.14.1's rework dropped it. This step
may well end at "off by default".

**Build**
- Only where the lens bends (`off > 0`): red samples a little further along the
  normal, blue a little less, scaled by the bend. At most 0.75 of a screen pixel
  either way, 0 at the bevel's inner end. At most 2 extra taps, in the bevel only.
- The same in `lib/clockGlass.js`, whose bevel is far from any small text.
- Setting: `glass-fringe` 0 to 1, default as the user picks below.

**Done when:** a grey backdrop stays exactly grey; text behind the rim shows no
doubled strokes at 100% and 133%, magnified with nearest neighbour.

## Step 4: the rest of the lock screen

**Now:** password field, notification cards, message and the login options button
are flat or plainly blurred beside the glass clock.

**Build**
- `lib/lockGlass.js`, owned by the `lockscreen` engine's `configure` and
  `cleanupExtra`, next to `ClockGlass`. The glass module is no help: it needs the
  dock and is stopped while locked. Use `GlassLayer` directly and hold
  `trackPaintingView()` for as long as the layers live.
- Password field, login options button, notification cards: crystal glass, in the
  reading bands, light or dark from WACK's own `clock.luminance`. The avatar
  and the message text stay as they are.
- WACK paints backgrounds inline (`applyPromptEntryBackground`,
  `applySessionButtonBackground`, the notification manager's vibrancy). Give those
  a hook as `timeStyle` did, through `tools/vendor-fixups.sh`, idempotent.
- Setting: `lock-surface-style`, glass (default) or WACK's own. Show "Password
  field: Tonal / Acrylic" only for the second.

**Safety:** this is the unlock path. Any failure must fall back to WACK's look
with the field usable: build inside `guard`, remove everything on a throw. Never
read, log or copy the entry's text. Destroy layers before the dialog goes
(`_dialogGone`).

**Done when:** `tests/lockscreen.js` passes in both styles, extended with: the glass
follows the field when the prompt appears, the wrong-password shake and the caps
lock warning stay readable, notifications expand and collapse, a forced throw in
`lockGlass` leaves a working password field, two lock cycles leave no layer behind.
The sandbox's lock prompt runs the real PAM stack and may use the camera. Never
submit a password, not even a wrong one: failures can count towards an account
lockout. Show the shake and the warning by calling their UI methods instead.

## Step 5: pieces that merge

The dearest and least certain. Build it as a spike first and judge it.

**Scope:** one case, a Control Center submenu growing out of its control. At
rest the two stay separate, with GNOME's gap, as now.

**Build**
- A second pipeline template, so other surfaces pay nothing. Its distance is a
  smooth minimum of two `roundedBox`es. Edge, lens, contour and shadow follow the
  joined shape, so they need that field's normal, not one box's.
- While opening or closing, one layer covering both boxes draws them, and the two
  ordinary pieces are hidden. The blend radius goes from about 24 pt to 0 as the
  gap opens. At the end the ordinary pieces return with no visible change.
- It reads the veil's copy (`host`), so there is no second blur.
- Setting: `glass-merge`, on only if it meets the budget.

**Stop if:** the open animation is slower than 1.23.0's by more than 0.5 ms a
frame after one round of optimising, or the hand-over at either end shows. Then
drop the code, write down why in GOTCHAS, and say so. That is a fine outcome.

## The one question for the user

After step 0, prototype steps 1 to 3 without committing. Show before and after
crops side by side, real backdrops, 133%: scene light at 0.3 / 0.6 / 1, glow weak and
strong, fringe off / subtle / full. Ask once which defaults to use, with a
recommendation. Then go on to the end without further questions.

## Finished when

- Steps 1 to 4 are released; step 5 is released or dropped with its reason.
- All tests pass, with new checks in `tests/crystal.js`, `control.js`,
  `lockscreen.js`. Liquid and frosted match the step 0 shots.
- Probe medians are no higher than step 0's, and the idle frame count is equal.
- 100%, 133% and 167% shots have been looked at magnified, not just produced.
- `docs/LIQUID_GLASS.md` says where crystal leaves Apple's model, and why.
- Not verifiable in a sandbox, for the user to check: how the motion feels at
  120 Hz on the real GPU, touch, and face sign-in on the lock screen.
