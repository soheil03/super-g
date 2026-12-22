# Super G

**Live glass, an Apple-style dock and one consistent look for your Ubuntu desktop, from a single GNOME Shell extension.**

<p align="center"><img src="docs/screenshots/hero-light.webp" alt="Super G, light" width="49%"> <img src="docs/screenshots/hero-dark.webp" alt="Super G, dark" width="49%"></p>

Instead of nine separate extensions that each patch the shell their own way,
Super G runs everything as modules of a single extension, driven by a
single colour and shape palette, with one settings window.

Built for **Ubuntu 26.04 LTS / GNOME 50** and **Ubuntu 26.10 / GNOME 51**. An independent project, not affiliated with GNOME or Canonical. Dock magnification follows [Dhruva](https://github.com/narkagni/dhruva) by NarkAgni (GPL-3.0).

## Highlights

- **Liquid glass that is really live.** Menus, the dock, the top bar, the app drawer and notifications blur what is actually behind them, frame by frame, with a refracting rim, a lit edge and a soft shadow. Two styles (frosted, or Liquid after Apple's model) and one Clear-to-Tinted slider.
- **A dock that moves like macOS.** Cosine-bell magnification, bounce on launch, running dots, minimize into the icon, previews, trash and mounts. Drop files on the Trash, or hold them over an app to switch to it. Icons become squircle tiles.
- **An app drawer you will actually use.** Popup from the dock, fullscreen, or GNOME's overview: search, category pills, most used, pinned apps, right-click menus, drag to the dock.
- **One theme for everything.** GTK4/libadwaita, GTK3, Flatpak, shell menus, quick settings, calendar and dialogs share four palettes and seven accents, in light and dark.
- **Top bar your way.** Floating, islands or adaptive; text colour follows the wallpaper; rounded window corners with shadows.
- **Sonoma-style lock screen, a command bar, hot corners and touchpad gestures**, all behind the same settings window.
- **Safe by design.** A failing module switches itself off and nothing else breaks. Upstream engines are vendored and updated with one script, and switching over from the originals keeps your settings.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/dock-dark.webp" alt="Dock magnification"><br><sub><b>Dock</b> with magnification and squircle icons</sub></td>
<td width="50%"><img src="docs/screenshots/drawer-dark.webp" alt="App drawer"><br><sub><b>App drawer</b> with live glass over open windows</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/quick-dark.webp" alt="Quick settings"><br><sub><b>Quick settings</b> in dark</sub></td>
<td><img src="docs/screenshots/calendar-light.webp" alt="Calendar"><br><sub><b>Calendar</b> in light, glass over a window</sub></td>
</tr>
</table>

## Tested on

| Super G | Ubuntu | GNOME Shell | GTK 4 | libadwaita | Session |
|---|---|---|---|---|---|
| 1.24.0 | 26.10 | 51.0 | 4.24.1 | 1.10.0 | Wayland |
| 1.21.0 | 26.10 | 51.0 | 4.24.1 | 1.10.0 | Wayland |
| 1.20.0 | 26.10 | 51.0 | 4.24.1 | 1.10.0 | Wayland |
| 1.19.1 | 26.10 | 51.0 | 4.24.1 | 1.10.0 | Wayland |
| 1.19.0 | 26.10 | 51.0 | 4.24.1 | 1.10.0 | Wayland |
| 1.18.2 | 26.10 | 51.0 | 4.24.1 | 1.10.0 | Wayland |
| 1.18.1 | 26.10 | 51.0 | 4.24.1 | 1.10.0 | Wayland |
| 1.18.0 | 26.10 | 51.0 | 4.24.1 | 1.10.0 | Wayland |
| 1.3.1 | 26.04.1 LTS | 50.1 | 4.22.4 | 1.9.1 | Wayland, with Xwayland for X11 apps |

See the [changelog](CHANGELOG.md), and [docs/UPGRADING.md](docs/UPGRADING.md) for how we port to new releases.

## What it does

| Module | What you get | Built on |
|---|---|---|
| Appearance | Palette-driven theme for GTK4/libadwaita, GTK3 and Flatpak apps, plus shell menus, quick settings, calendar, dialogs and switchers. Window button styles, floating sidebar card, corner radius, fonts, animation speed. | Super G |
| Top bar | Floating, islands or adaptive bar, height, glass, clock format, grouped status pill, hidden accessibility icon, start on the desktop | Super G |
| Corners | Rounded window corners with smoothing, borders and shadows | [Rounded Window Corners Reborn](https://github.com/flexagoon/rounded-window-corners) |
| Glass | Live dual Kawase blur (Blur my Shell's passes) of what is really behind menus, dock, top bar, drawer and launcher, with edge refraction after [Liquid Glass](https://github.com/ryohsuke1231/liquid-glass), in five thicknesses or custom; or Liquid, a refracting bevel and lit rim after [liquid-dom](https://github.com/AndrewPrifer/liquid-dom), with one Clear-to-Tinted slider; or Crystal, Liquid with a bright edge, mirrored surroundings and calmer panels after [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) | Super G |
| Lock screen | Sonoma-style clock and unlock, glass digits, message, own wallpaper | [WACK](https://github.com/rinzler69-wastaken/wack-sonoma-lockscreen) |
| App drawer | Popup from the dock, fullscreen or GNOME's overview; search, category pills, most used, pinned apps on top, new apps, right-click app menu | Super G |
| Dock | Dock with autohide, intellihide, previews, trash and mounts | [Dash to Dock](https://micheleg.github.io/dash-to-dock/) |
| Dock motion | Hover, press, launch and attention motion for dock icons | [Flourish](https://github.com/Orsso/flourish) |
| Windows | App title in the top bar, minimize to dock, keyboard indicator, calendar layout and more | [Kiwi](https://github.com/kem-a/kiwi-kemma) |
| Hot corners | Actions for corners and edges | [Custom Hot Corners - Extended](https://github.com/G-dH/custom-hot-corners) |
| Gestures | Touchpad gesture customisation | [Touchpad Gesture Customization](https://github.com/HieuTNg/touchpad-gesture-customization) |
| Launcher | Keyboard-driven command bar | [Superbar](https://github.com/Furkan-rgb/superbar) |

Four palettes (Graphite, Catppuccin, Warm stone, Cool slate) and seven accents
(blue, lavender, slate, teal, sage, peach, rose) work in light and dark mode.

### How it stays robust

- **Isolated modules.** If a module fails, for example after a GNOME update
  changes something it relies on, only that module switches off and you get a
  notification. Everything else keeps working. Turn it back on from Settings → Modules.
- **Upstream code, kept up to date.** Modules marked *Built on* run the original
  project's code, with its settings moved under Super G. When an upstream
  project ships a fix for a new GNOME release, `tools/vendor.sh` pulls it in.
- **Takes over cleanly.** If you already use any of those extensions,
  Super G copies their settings and switches them off. Turning a module
  off switches the original back on.
- **Theme, not a re-skin.** Colours, radii and fonts are applied on top of
  GNOME's own styles (libadwaita, adw-gtk3, the shell theme). Nothing is
  rewritten, so GNOME updates don't break the look.

## Install

See [INSTALL.md](INSTALL.md). Short version:

```bash
git clone https://github.com/soheil03/super-g.git && cd super-g
tools/install.sh && tools/takeover.sh
```

Then log out and back in.

## Settings

Open **Extensions → Super G → Settings**. Pages: Appearance, Fonts, Motion,
Modules. Each module's full upstream settings are kept too.

## Limitations

- Apps that draw their own interface (Electron apps such as VS Code, Discord
  or Slack, and Chrome's web UI) only follow the GNOME accent colour.
- Snap apps follow the GTK4 part of the theme. GTK3 snaps may not.
- New or renamed extensions only load after a logout on Wayland.

## Credits and license

Super G is licensed under **GPL-3.0-or-later** (see [LICENSE](LICENSE)).
It includes code from the projects listed above, all GPL licensed, and each
keeps its original license file and copyright in `extension/super-g@soheil/vendor/<module>/`.
Thanks to their authors. Super G only adds the glue, the theme and the
settings around their work.
