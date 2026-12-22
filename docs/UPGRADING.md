# Porting Super G to a new GNOME or Ubuntu

For us, not for users. Follow it top to bottom when a new release arrives.

## Tested versions

Add a row each time, and copy the newest one into the README.

| Super G | Ubuntu | GNOME Shell | Mutter | GTK 4 | libadwaita | Session | How it was tested |
|---|---|---|---|---|---|---|---|
| 1.24.0 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland, 100%, 125% and 133% scale | Headless shell on the real GPU with a copy of the real settings: `tests/light.js` (real pointer), `tests/crystal.js`, `tests/control.js`, `tests/lockscreen.js`, `tests/integration.js`, Liquid and Frosted compared with 1.23.0 pixel by pixel, `tools/probe-touch.js`. Not on GNOME 50. Real-desktop check still to do |
| 1.23.0 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland, 100% and 125% scale | Headless shell with a copy of the real settings: `tests/lockscreen.js` (both styles, glass and solid digits, bright and dark wallpapers), `tests/control.js`, `tests/crystal.js`, `tests/integration.js`, the settings page. Not on GNOME 50. Real-desktop check still to do |
| 1.22.0 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland, 100% scale | Headless shell with a copy of the real settings: `tests/desktop.js` (real pointer, real Wayland drags, with and without desktop icons), `tests/control.js`, `tests/integration.js`, a lock cycle, notification screenshots. Real-desktop check still to do |
| 1.21.0 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland, 100%, 133% and 167% scale, two stacked monitors | Headless shell with a copy of the real settings: `tests/folders.js` (real pointer and keyboard), `tests/control.js`, `tests/crystal.js`, `tests/integration.js`, dark and light screenshots. Real-desktop check still to do |
| 1.20.0 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland, 100%, 125%, 133%, 167% and 200% scale | Headless shell with a copy of the real settings: `tests/control.js` (real pointer), `tests/crystal.js`, `tests/integration.js`, dark and light screenshots, `tools/probe-glass.js`. Real-desktop check still to do |
| 1.19.1 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland, 100%, 125% and 167% scale | Headless shell with a copy of the real settings: `tests/crystal.js` (edge on whole screen pixels at 125%), `tests/integration.js`, edges compared pixel by pixel at 100% and 167%, `tools/probe-glass.js`. Real-desktop check still to do |
| 1.19.0 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland | Headless shell with a copy of the real settings: `tests/crystal.js`, `tests/integration.js` with the crystal style, dark and light screenshots against Liquid, `tools/probe-glass.js` at 2400x1600. Real-desktop check still to do |
| 1.18.2 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland, 100% scale | Headless shell with a copy of the real settings: a quick settings submenu opened with a real click (135 ms open, 150 ms times the slow-down factor), and `open`/`close` called with `{animate:false}`, booleans, GNOME 50's numbers and nothing, checked for instant or quick easing |
| 1.18.1 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland, 133% scale (2400x1600) | Headless shell with a copy of the real settings: drawer frame timings against the overview (`tools/probe-drawer.js`), keyboard, category, pin, menu and reinstall paths with real key events, screenshots compared with 1.18.0, `tests/integration.js` |
| 1.18.0 | 26.10 | 51.0 | 51.0 | 4.24.1 | 1.10.0 | Wayland, 100% scale | Headless shell with a copy of the real settings, light and dark: `tests/integration.js` (every module off and on, lock cycle), standalone `lock-cycle`, hot corner colour effects rendered. Real-desktop check still to do |
| 1.3.1 | 26.04.1 LTS | 50.1 | 50.1 | 4.22.4 | 1.9.1 | Wayland, 100% scale | Headless shell with a copy of the real settings: `tests/integration.js`, plus checks for each fix (magnification settings, a dock rebuilt mid-wave, adaptive bar toggles, Enter in an empty drawer search, an engine failing to stop). Real-desktop check still to do |
| 1.3.0 | 26.04.1 LTS | 50.1 | 50.1 | 4.22.4 | 1.9.1 | Wayland, 100% scale | Headless shell with a copy of the real settings: `tests/integration.js`, both minimize modes from login and switched live, minimize targets read against the icons. Real-desktop check still to do |
| 1.2.9 | 26.04.1 LTS | 50.1 | 50.1 | 4.22.4 | 1.9.1 | Wayland, 100% scale | Headless shell with a copy of the real settings: `tests/integration.js`, real pointer, keyboard and touch input for dock and drawer drags, search keys, and a real full-screen window. Real-desktop check still to do |
| 1.2.8 | 26.04.1 LTS | 50.1 | 50.1 | 4.22.4 | 1.9.1 | Wayland, 133% scale, Xwayland on | Headless shell with a copy of the real settings: `tests/integration.js`, simulated module crashes. Real-desktop check still to do |
| 1.1.0 | 26.04.1 LTS | 50.1 | 50.1 | 4.22.4 | 1.9.1 | Wayland, 133% scale, Xwayland on | Headless shell at 100% scale, real keyboard and pointer input. Real-desktop check still to do |

GNOME 51 removed `Shell.GLSLEffect` (now `Clutter.ShaderEffect` with `vfunc_get_static_snippet`, uniforms by name), `St.BoxLayout.vertical` (now `orientation`), `Clutter.get_default_backend()` (now `global.stage.context.get_backend()`) and whole-program `get_static_shader_source`. `lib/glslEffect.js` and `lib/compat.js` bridge the first two; the vendored engines are patched in `vendor-fixups.sh`.

## Why it breaks

GTK theming only sets CSS, so it rarely breaks. The shell side patches GNOME's private code, which changes without notice, so the risk sits there. A module that throws turns itself off through the kill switch (`reportError`, `broken-modules`), and the others keep running. So the usual symptom is one feature falling back to stock, not a dead desktop. Before debugging, check:

```bash
dconf read /org/gnome/shell/extensions/super-g/broken-modules
```

```bash
journalctl --user -b | grep -i super-g
```

One false alarm to rule out first: `disable-user-extensions` set to `true` turns off everything, Super G included. `org.gnome.Shell@ubuntu.service` has `TimeoutStopSec=5` and `OnFailure=org.gnome.Shell-disable-extensions.service`, and the shell keeps a guard file for its first 60 s. A slow exit during that window, such as a restart right after login, sets the flag with no crash at all. It happened on 2026-10-21 and 10-28, and again on 11-03. To tell it apart from a real crash, look for `State 'stop-sigterm' timed out` and check `coredumpctl`.

## Steps

1. **Don't upgrade the real machine first.** Run the tests below on the new release in a VM or a spare install.
2. **Declare the version.** Add it to `shell-version` in `metadata.json`.
3. **Check the private names.** Use the table below. The library name carries a version (`libshell-18.so` on GNOME 50), so find it first:
   ```bash
   ls /usr/lib/gnome-shell/
   ```
   ```bash
   gresource list /usr/lib/gnome-shell/libshell-51.so | grep '\.js$'
   ```
   ```bash
   gresource extract /usr/lib/gnome-shell/libshell-51.so /org/gnome/shell/ui/dialog.js | grep -n '_dialog ='
   ```
4. **Update the engines.** Install each upstream's release for the new GNOME, then run the line below for each one. `vendor.sh` replaces the folder, and `vendor-fixups.sh` reapplies our patches. A fixup that no longer matches means upstream changed that code: read it, don't force it.
   ```bash
   tools/vendor.sh blur ~/.local/share/gnome-shell/extensions/blur-my-shell@aunetx
   ```
   Then check that the pass exports `lib/glass.js` imports from `vendor/blur/effects/blur/` still exist.
5. **Run every test below**, in light and dark.
6. **Check the stock stylesheet.** Selectors and pseudo-classes move. Extract it and compare states against `shellCss` in `lib/themeGen.js`:
   ```bash
   gresource extract /usr/share/gnome-shell/gnome-shell-theme.gresource /org/gnome/shell/theme/gnome-shell-light.css > /tmp/shell-light.css
   ```
   Check the libadwaita variables in `gtk4Vars` the same way, against a rendered Files and Settings.
7. **Install on the real machine and log out.** A running shell never reloads extension code. Check `broken-modules`, then go through the real-desktop list.
8. **Release.** See the checklist at the end.

## Private names we depend on

| Name | Used in | If it changes |
|---|---|---|
| `PopupMenu.prototype.open`, `BoxPointer.prototype.open`, `BoxPointer.prototype.close`, `bin` | `modules/glass.js` | Menus are solid, no glass |
| `quickSettings._system._systemItem.menu` and its `open`, `close`, `actor`, `box`, `isOpen`, `_maybeStartKeynav` (51) | `modules/panel.js` | Quick settings submenus open at GNOME's slower speed, or the module needs its copies of `open` and `close` updated |
| `quickSettings.menu._setDimmed`, `_dimEffect` | `modules/glass.js` | The panel dims behind a submenu again, through an offscreen pass |
| `ModalDialog.prototype.open`, `dialogLayout._dialog` | `modules/glass.js` | Dialogs are solid, no glass |
| `SwitcherPopup.prototype.show`, `_switcherList` | `modules/glass.js` | Alt-Tab is solid |
| `OsdWindow.prototype.show`, `_hbox` | `modules/glass.js` | Volume and brightness popups are solid |
| `WorkspaceSwitcherPopup.prototype.display`, `_list` on its children | `modules/glass.js` | Workspace popup is solid |
| `Main.messageTray._bannerBin` | `modules/glass.js` | Module crash at start: check first |
| `AppFolderDialog.prototype.popup`, `_viewBox`, `background_color` eased in `_zoomAndFadeIn` | `modules/glass.js` | Folder has no glass, or a dark dim over it |
| `Main.panel.statusArea.a11y.container`, `Main.sessionMode.panel` | `modules/panel.js` | The accessibility icon setting stops working |
| `Main.panel._leftBox`, `_centerBox`, `_rightBox` | `modules/panel.js`, `modules/glass.js` | Top bar layout and islands |
| `dock.dash._background`, `_box`, `_items` (Dash to Dock) | `modules/glass.js`, `modules/drawer.js`, `lib/dockMagnify.js` | Dock has no glass or no magnification |
| `AppIcon.animateLaunch`, `createIcon` on `BaseIcon` | `lib/dockMagnify.js`, `lib/dockStyle.js` | Launch bounce, Show Apps icon |
| `Dash.getAppFromSource`, `Main.overview.beginItemDrag`, `endItemDrag`, `cancelledItemDrag`, `DND.makeDraggable` delegate (`getDragActor`, `getDragActorSource`) | `modules/drawer.js` | Dragging from the drawer to the dock stops working |
| `Main.overview` `item-drag-begin`, `item-drag-end`, `item-drag-cancelled` | `lib/dockMagnify.js`, `modules/drawer.js` | Magnification runs during drags |
| `Main.layoutManager._trackedActors` (`trackFullscreen`), `_updateVisibility`, `primaryMonitor.inFullscreen`, `global.compositor.disable_unredirect` | `vendor/windows/apps/panelHover.js`, `lib/glass.js` | Top bar over full-screen windows |
| `Main.shellDBusService._extensionsService.GetExtensionInfo` | `lib/engine.js` | Extensions window shows the originals as on |
| GNOME's `overlay-key` handler, found with `GObject.signal_handler_find` | `modules/drawer.js` | Super key setting does nothing |
| `PopupMenu.prototype._getPopupAnimationFromParams` (tells GNOME 51's `open({animate})` from 50's `open(PopupAnimation)`) | `lib/compat.js`, `modules/drawer.js`, `modules/panel.js` | Drawer app menus and quick settings submenus animate when they should close at once, or the reverse |
| `Clutter.Effect.vfunc_paint_node`, `Cogl.Framebuffer.blit`, stage `before-paint`/`after-paint` | `lib/glass.js` | Glass is blank or frozen: the hardest one |
| Corners engine's shadow actor: `createShadow`, `updateShadowActorStyle` | `tools/vendor-fixups.sh`, `lib/softShadow.js` | Windows have no shadow |
| `MonitorWorkspaceSwitcherPopup._list` as children of the popup | `modules/glass.js` | Workspace popup is solid |
| `UnlockDialog._bottomButtonGroup`, `_authIndicatorButton`, `_clock.selectAuthHint` (51) | `tools/vendor-fixups.sh` (lock screen) | Login options or sign-in hints missing on the lock screen |
| `OffscreenRedirect.ALWAYS` on BoxPointer | `lib/glass.js` | Menu glass freezes |
| `window.csd > .titlebar > headerbar` in `mutter-x11-frames` | `lib/themeGen.js` | X11 title bars lose palette and padding |
| Yaru name check in libadwaita | theme names | Ubuntu's Yaru styles return if a name starts with `Yaru` |

The rest is `CLAUDE.md`, "Gotchas learned": read it before changing anything here.

## Engines

Each folder's `vendor/<name>/UPSTREAM` holds the imported version and schema renames.

| Engine | Upstream | Version in 1.1.0 |
|---|---|---|
| `blur` | [Blur my Shell](https://github.com/aunetx/blur-my-shell) | 76 |
| `corners` | [Rounded Window Corners Reborn](https://github.com/flexagoon/rounded-window-corners) | 25 |
| `dock` | [Dash to Dock](https://micheleg.github.io/dash-to-dock/) | 110 |
| `dockmotion` | [Flourish](https://github.com/Orsso/flourish) | 1.2.1 |
| `gestures` | [Touchpad Gesture Customization](https://github.com/HieuTNg/touchpad-gesture-customization) | 28 |
| `hotcorners` | [Custom Hot Corners Extended](https://github.com/G-dH/custom-hot-corners) | 50.0 |
| `launcher` | [Superbar](https://github.com/Furkan-rgb/superbar) | none recorded |
| `lockscreen` | [WACK](https://github.com/rinzler69-wastaken/wack-sonoma-lockscreen) | 2.1.0 |
| `windows` | [Kiwi](https://github.com/kem-a/kiwi-kemma) | 2.3.1 |

## Tests

`tools/shell-test.sh <sandbox> light|dark` runs a headless shell with its own dconf, so it can't touch your settings. Use `CLONE=1 TAKEOVER=1` to test with your real setup.

```bash
CLONE=1 TAKEOVER=1 SHOTS="desktop quick-settings calendar overview app-grid apps drawer drawer-search notification menu-over-window files settings text-editor disks-gtk3 dock-hover prefs" tools/shell-test.sh /tmp/sg light
```

```bash
CLONE=1 TAKEOVER=1 SHOTS="lock-cycle" tools/shell-test.sh /tmp/sg-lock light
```

Then read the shots and look for `JS ERROR` and `super-g: module` in `shell.log`.

Rules that cost us time:

- Run `lock-cycle` alone. The headless shell re-locks afterwards, and later scenes come out black or mid-fade.
- `frame(name)` in an `EVAL` script shows what the stage really drew. `shot` repaints everything and hides culling and staleness bugs.
- To test liveness, put a coloured actor behind a surface, change its colour, and capture again.
- Set `X11_OFF=" "` to test X11 apps. The X11 frame reads gtk.css once at start, before the extension writes it, so seed it with `GTK4_CSS='...'`.
- To profile: `SHELL_WRAP="perf record -q -e cpu-clock:u -F 800 -o /tmp/p.data -- /lib64/ld-linux-x86-64.so.2"`. The loader line drops gnome-shell's file capability, which otherwise blocks perf. Call graphs (`-g`) don't work under `perf_event_paranoid=2`.
- `VIRTUAL_MONITOR=1600x1000@120` tests a high refresh rate. CPU numbers come from `/proc/self/stat`; the sandbox can't see GPU load.
- Never `pkill` by name inside a test. It reaches the real session too, and Mutter does not restart `mutter-x11-frames` after SIGTERM.

## Real-desktop list

Wayland blocks screenshots of the real session, so this part is by eye.

- [ ] Top bar in each style, on a light and a dark wallpaper, with a maximized window
- [ ] Dock hover, launch bounce, autohide reveal from the screen edge, right-click menu
- [ ] Drawer: open, search, scroll with touchpad and wheel, close by Super and by clicking outside
- [ ] Super: press, double press, hold
- [ ] Quick settings, calendar and app menus, with a moving window behind
- [ ] Restart, shut down and log out dialogs, Run dialog (Alt+F2)
- [ ] Alt-Tab, volume popup, workspace popup, notification popup
- [ ] Lock, unlock, then check that the dock is still ours
- [ ] Files, Settings, a GTK3 app and an Electron app, in light and dark; corners on all
- [ ] An X11 app such as Teams with `--ozone-platform=x11`: title bar, corners
- [ ] Extensions window: the originals show as off
- [ ] Touchpad gestures and hot corners
- [ ] Multiple monitors, if available

## Release checklist

Every change ends with these:

1. Bump `version` and `version-name` in `metadata.json`.
2. Add it to `CHANGELOG.md`.
3. Update the tested versions here and in the README if anything was retested.
4. Commit, with the Co-Authored-By line.

Patch for fixes, minor for features, major when a GNOME port drops an older release.
