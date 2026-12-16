# Crystal glass: design

Approved 2026-12-16 ("go with C").

**Why:** Super G's liquid glass is liked but can look much better. The reference is
[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) (MIT): a bright edge, a rim that mirrors its
surroundings, visible thickness, menus that grow like droplets. It is React and WebGL, so ideas are ported, not code run.

## Approaches
- A, material only: low risk, improves every surface, nothing new in motion.
- B, motion only: striking in use, invisible in screenshots, touches how GNOME opens menus.
- **C, A then B as two releases (picked):** the look is judged before the motion.

## Release 1: material
- A third glass style, `crystal`, beside `frosted` and `liquid`. The other two do not change.
- A thin bright line round the whole shape, brightest facing the light; the dark contour steps back.
- The rim picks up the colours of what lies next to the glass (`glass-reflection`, 0-1).
- Soft inner shading gives the face thickness (`glass-depth`, 0-1).
- The dock and top bar stay very clear. Menus, calendar, quick settings, banners and dialogs blur enough that text
  behind them can't be read, at any clarity, and white text on dark panels keeps 4.5:1 over any backdrop.
- Before/after screenshots are shown before it is installed.

## Release 2: motion
- Top bar menus grow out of their button with a small bounce; a press lights the glass around it.
- A setting turns the motion off; reduced motion turns it off too.

## Constraints and non-goals
- Within the 120 Hz budget (8.3 ms a frame). No colour split, no melting buttons.
- Every choice is a setting. MIT notice for adapted maths.
