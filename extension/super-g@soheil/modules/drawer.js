// SPDX-License-Identifier: GPL-3.0-or-later
// App drawer: a glass popup that grows out of the dock's apps button.
// Search is the title (type to filter, Enter launches the first hit, Esc
// closes), category pills filter, "All" shows a row of most-used apps and
// then one section per category; newly installed apps lead in a section of
// their own. A right click (or the Menu key) opens the app's own menu.
// Styles: dock-popup (default), fullscreen, or overview (GNOME's own app
// grid, untouched). A tile dragged to the dock pins its app; the drawer steps
// aside for that.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Dash from 'resource:///org/gnome/shell/ui/dash.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {AppMenu} from 'resource:///org/gnome/shell/ui/appMenu.js';

import {Module} from '../lib/module.js';
import * as Files from '../lib/files.js';
import {LiveStylesheet} from '../lib/stylesheet.js';
import {resolve} from '../lib/themeGen.js';
import {withAlpha} from '../lib/color.js';
import {GlassLayer, glassStyle, shellDark, trackPaintingView, untrackPaintingView} from '../lib/glass.js';
import {holdNewApps, releaseNewApps} from '../lib/newApps.js';
import {ViewCull} from '../lib/viewCull.js';
import {menuAnimation} from '../lib/compat.js';

// Desktop-entry categories → drawer sections, first match wins.
const SECTIONS = [
    ['Internet', ['WebBrowser', 'Email', 'Chat', 'InstantMessaging', 'Network', 'P2P']],
    ['Productivity', ['Office', 'TextEditor', 'Calendar', 'ContactManagement', 'Finance', 'WordProcessor', 'Spreadsheet']],
    ['Creativity', ['Graphics', 'Photography', '2DGraphics', '3DGraphics', 'VectorGraphics', 'RasterGraphics']],
    ['Media', ['AudioVideo', 'Audio', 'Video', 'Player', 'Music', 'TV']],
    ['Development', ['Development', 'IDE', 'Debugger', 'RevisionControl']],
    ['Games', ['Game']],
    ['System', ['Settings', 'System', 'Monitor', 'PackageManager', 'HardwareSettings']],
    ['Utilities', ['Utility', 'Accessories', 'Archiving', 'FileManager', 'Calculator']],
];
const OTHER = 'Other';
// Tiles of the search and category view, apart from those of "All".
const ALT = 'alt';
// One tile's width, and the room between the drawer and the dock.
const SLOT = 108;
// Icon box; its tile is 82% of it (TILE_SHARE in icons.js), about 62 px as
// in Apple's apps panel.
const ICON = 76;
const GAP = 14;
// A grid's padding and the room between its rows.
const GRID_PAD_X = 22;
const GRID_PAD_Y = 4;
const GRID_SPACING = 4;
// Share of the way to the scroll target covered per 60 Hz frame: a wheel glides,
// fingers on a touchpad stay close to their hand, a flick coasts out.
const SCROLL_WHEEL = 0.17;
const SCROLL_FINGER = 0.5;
const SCROLL_COAST = 0.075;
const WHEEL_STEP = 130;
const COAST_MS = 320;
const TOUCH_SLOP = 10;
// How long the Super key keeps a hidden dock out.
const SUPER_DOCK_MS = 2500;
// Tiles built per idle callback, and how long after start-up the first one runs.
const WARM_BATCH = 6;
const WARM_DELAY_MS = 3000;
const WARM_SETTLE_MS = 1000;
const WARM_OFFSCREEN = 20000;
// As GNOME's app icons, so a quick touch swipe still scrolls.
const DRAG_HOLD_MS = 200;
const SUPER_POLL_MS = 80;
const SUPER_IDLE_MS = 3000;
const SUPER_HOLD_MS = 450;
const SUPER_DOUBLE_MS = 280;
const SUPER_SWALLOW_MS = 700;
const SUPER_HELD_CLEAR_MS = 150;
const SUPER_OTHERS = Clutter.ModifierType.SHIFT_MASK | Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.MOD1_MASK |
    Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON2_MASK | Clutter.ModifierType.BUTTON3_MASK;

function sectionOf(app) {
    const cats = (app.get_app_info()?.get_categories() ?? '').split(';');
    return SECTIONS.find(([, keys]) => keys.some(k => cats.includes(k)))?.[0] ?? OTHER;
}

export default class DrawerModule extends Module {
    static needsDock = true;

    enable() {
        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._tokens = JSON.parse(Files.readText(`${this.ext.path}/tokens.json`));
        this._sheet = new LiveStylesheet('drawer');
        this._buttons = new Map();
        this._tiles = new Map();
        this._appsVersion = 0;
        // Its glass must stay live with the glass module switched off.
        trackPaintingView();
        this._applyStyle();
        this.connect(this._iface, 'changed::color-scheme', () => this._applyStyle());
        this.connect(this.settings, 'changed', () => this.later('drawer-style', 120, () => this._applyStyle()));
        this.connect(Shell.AppSystem.get_default(), 'installed-changed', () => {
            this._apps = null;
            this._appsVersion++;
            this._dropTiles();
            if (this._shell)
                this._renderChips();
            // Open, it would be left showing section titles with nothing under them.
            if (this._open)
                this._render();
            this.later('warm-tiles', WARM_DELAY_MS, () => this._warmTiles());
        });
        this._newApps = holdNewApps(this.settings);
        this._unsubscribeNew = this._newApps.subscribe(() => this._rerenderOpen());
        this.connect(this.settings, 'changed::drawer-new-apps', () => this._rerenderOpen());
        this.connect(this.settings, 'changed::drawer-pinned', () => this._rerenderOpen());
        this._acceptTilesOnDocks();
        this._hookDocks();
        this.later('warm-tiles', WARM_DELAY_MS, () => this._warmTiles());
        for (const key of ['app-drawer-columns', 'app-drawer-style'])
            this.connect(this.settings, `changed::${key}`, () => this.later('warm-tiles', WARM_DELAY_MS, () => this._warmTiles()));
        this._superId = global.display.connect('overlay-key', () => this.guard(() => this._onSuper()));
        for (const key of ['super-key-action', 'super-double-action', 'super-hold-action'])
            this.connect(this.settings, `changed::${key}`, () => this._syncSuper());
        this._syncSuper();
    }

    /* ----------------------------------------------------- Super key -- */

    // GNOME's own handler toggles the overview on release. It only keeps the
    // key when nothing else is asked of it, a hold included.
    _syncSuper() {
        const s = this.settings;
        const hold = s.get_string('super-hold-action');
        const stock = s.get_string('super-key-action') === 'overview' && s.get_string('super-double-action') === 'none' &&
            hold === 'none';
        if (!stock && !this._overviewHandler) {
            const id = GObject.signal_handler_find(global.display, {signalId: 'overlay-key'});
            if (id && id !== this._superId) {
                GObject.signal_handler_block(global.display, id);
                this._overviewHandler = id;
            }
        } else if (stock && this._overviewHandler) {
            GObject.signal_handler_unblock(global.display, this._overviewHandler);
            this._overviewHandler = 0;
        }
        // The key's press isn't reported, only its release alone, so a hold is
        // read from the modifier state. Only while the user is active: an idle
        // desktop gets no timer.
        const watch = hold !== 'none';
        if (watch && !this._idleMonitor) {
            this._idleMonitor = global.backend.get_core_idle_monitor();
            this._idleWatch = this._idleMonitor.add_idle_watch(SUPER_IDLE_MS, () => this._stopSuperPoll());
            this._armActiveWatch();
            this._startSuperPoll();
        } else if (!watch && this._idleMonitor) {
            this._dropSuperWatch();
        }
    }

    _armActiveWatch() {
        this._activeWatch = this._idleMonitor.add_user_active_watch(() => {
            this._activeWatch = 0;
            this._startSuperPoll();
            this._armActiveWatch();
        });
    }

    _startSuperPoll() {
        if (this._superPoll)
            return;
        this._superPoll = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SUPER_POLL_MS, () => {
            this.guard(() => this._checkHold());
            return GLib.SOURCE_CONTINUE;
        });
    }

    _checkHold() {
        const mods = global.get_pointer()[2];
        if (!(mods & Clutter.ModifierType.MOD4_MASK)) {
            this._superDownAt = 0;
            // The state can change just before the release itself arrives.
            if (this._superHeld)
                this.later('super-held', SUPER_HELD_CLEAR_MS, () => (this._superHeld = false));
            return;
        }
        if (!this._superDownAt) {
            this._superDownAt = Date.now();
            return;
        }
        // Another modifier or a button means Super is part of something else.
        if (this._superHeld || this._superSwallow || (mods & SUPER_OTHERS) || Date.now() - this._superDownAt < SUPER_HOLD_MS)
            return;
        this._superHeld = true;
        this._superFirst = false;
        this._superAction(this.settings.get_string('super-hold-action'));
    }

    _stopSuperPoll() {
        if (this._superPoll)
            GLib.source_remove(this._superPoll);
        this._superPoll = 0;
    }

    _dropSuperWatch() {
        this._stopSuperPoll();
        if (this._idleWatch)
            this._idleMonitor.remove_watch(this._idleWatch);
        if (this._activeWatch)
            this._idleMonitor.remove_watch(this._activeWatch);
        this._idleWatch = this._activeWatch = 0;
        this._idleMonitor = null;
    }

    _onSuper() {
        // The press that closed the drawer; this is its release.
        if (this._superSwallow) {
            this._superSwallow = false;
            return;
        }
        // The hold has already acted; this is its release.
        if (this._superHeld) {
            this._superHeld = false;
            return;
        }
        if (!this._overviewHandler)
            return;
        const s = this.settings;
        this._superDownAt = 0;
        const single = s.get_string('super-key-action');
        const double = s.get_string('super-double-action');
        if (double === 'none') {
            this._superAction(single);
        } else if (this._superFirst) {
            this._superFirst = false;
            this._superAction(double);
        } else {
            this._superFirst = true;
            this.later('super-double', SUPER_DOUBLE_MS, () => {
                if (!this._superFirst)
                    return;
                this._superFirst = false;
                this._superAction(single);
            });
        }
    }

    _superAction(action) {
        if (action === 'none')
            return;
        if (action === 'overview') {
            Main.overview.toggle();
            return;
        }
        if (Main.overview.visible) {
            Main.overview.hide();
            return;
        }
        if (action === 'apps') {
            Main.overview.showApps();
            return;
        }
        if (action === 'launcher') {
            this._launcher()?._toggleSearch();
            return;
        }
        const dock = this._dockExt?.dockManager?._allDocks?.[0];
        const button = dock?.dash?._showAppsIcon?.toggleButton;
        if (action === 'dock' && dock && !this._dockOnScreen(dock)) {
            for (const each of this._dockExt.dockManager._allDocks)
                each.showDock();
            this.later('super-dock', SUPER_DOCK_MS, () => {
                for (const each of this._dockExt.dockManager?._allDocks ?? [])
                    each.updateDashVisibility();
            });
            return;
        }
        // The dock is already there (or the drawer was asked for): one step on.
        if (this._style() === 'overview')
            Main.overview.showApps();
        else if (this._open)
            this.close();
        else
            this.open(dock, button);
    }

    _dockOnScreen(dock) {
        const bg = dock.dash?._background;
        if (!bg?.mapped)
            return false;
        const [x, y] = bg.get_transformed_position();
        const [w, h] = bg.get_transformed_size();
        const m = Main.layoutManager.monitors[dock._monitorIndex] ?? Main.layoutManager.primaryMonitor;
        return x >= m.x && y >= m.y && x + w <= m.x + m.width && y + h <= m.y + m.height;
    }

    disable() {
        this.cleanup();
        this._stopWarming();
        this.close(true);
        this._afterDrag?.();
        this._dropShell();
        Dash.Dash.getAppFromSource = this._appFromSource;
        global.display.disconnect(this._superId);
        if (this._idleMonitor)
            this._dropSuperWatch();
        if (this._overviewHandler)
            GObject.signal_handler_unblock(global.display, this._overviewHandler);
        this._overviewHandler = 0;
        this._dropTiles();
        this._unsubscribeNew?.();
        releaseNewApps();
        this._newApps = null;
        for (const [button, state] of this._buttons)
            this._unhookButton(button, state);
        this._buttons.clear();
        if (this._readyId)
            this._dockExt?.dockManager?.disconnect(this._readyId);
        this._sheet.clear();
        untrackPaintingView();
    }

    // A dash takes only GNOME's own app icons, which a tile isn't.
    _acceptTilesOnDocks() {
        const original = this._appFromSource = Dash.Dash.getAppFromSource;
        Dash.Dash.getAppFromSource = source => (source?.isDrawerTile ? source.app : original(source));
    }

    _dropTiles() {
        for (const {button} of [...this._tiles.values()])
            button.destroy();
        this._tiles.clear();
    }

    /* --------------------------------------------- dock apps button -- */

    async _hookDocks() {
        const path = this.ext._active?.get('dock')?.instance?.path;
        if (!path)
            return;
        this._dockExt = await import(`file://${path}/extension.js`);
        if (this.stopped)
            return;
        const hook = () => {
            for (const dock of this._dockExt.dockManager?._allDocks ?? []) {
                const button = dock.dash?._showAppsIcon?.toggleButton;
                if (button && !this._buttons.has(button))
                    this._hookButton(button, dock);
            }
        };
        this._readyId = this._dockExt.dockManager?.connect('docks-ready', () => this.guard(hook));
        hook();
    }

    // The apps button normally toggles GNOME's app grid through its checked
    // state; in popup and fullscreen styles it opens the drawer instead.
    _hookButton(button, dock) {
        const state = {toggle: button.toggle_mode, id: 0};
        state.id = button.connect('clicked', () => {
            if (this._style() === 'overview')
                return;
            this.guard(() => (this._open ? this.close() : this.open(dock, button)));
        });
        const sync = () => {
            button.toggle_mode = this._style() === 'overview' ? state.toggle : false;
        };
        state.syncId = this.settings.connect('changed::app-drawer-style', sync);
        // The dock rebuilds its buttons whenever a monitor or its layout changes.
        state.destroyId = button.connect('destroy', () => {
            this.settings.disconnect(state.syncId);
            this._buttons.delete(button);
        });
        sync();
        this._buttons.set(button, state);
    }

    _unhookButton(button, state) {
        button.disconnect(state.id);
        button.disconnect(state.destroyId);
        this.settings.disconnect(state.syncId);
        button.toggle_mode = state.toggle;
    }

    _style() {
        return this.settings.get_string('app-drawer-style');
    }

    /* ------------------------------------------------------- styling -- */

    _colors() {
        const dark = shellDark(this.settings, this._iface);
        return resolve(this._tokens, {
            palette: this.settings.get_string('palette'), accent: this.settings.get_string('accent'),
        }, dark);
    }

    _applyStyle() {
        const c = this._colors();
        const tile = withAlpha(c.fg, c.dark ? 0.1 : 0.07);
        // On dark glass, as Apple's apps panel: controls are darker pills
        // than the glass, labels pure white and a touch heavier, no accent
        // ring around the search field.
        const well = c.dark ? 'rgba(0, 0, 0, 0.16)' : tile;
        const label = c.dark ? '#ffffff' : c.fg;
        const D = '#uiGroup .super-g-drawer';
        this._sheet.set(`/* Generated by super-g: app drawer. */
${D} { border-radius: 34px; color: ${label}; }
${D} .drawer-search { background-color: ${well}; border: none; box-shadow: none; color: ${label};
  border-radius: 999px; padding: 8px 16px; font-size: 12pt; caret-color: ${label};
  selection-background-color: ${withAlpha(c.accent, 0.45)}; }
${D} .drawer-search:focus { box-shadow: none !important; background-color: ${well}; }
${D} .drawer-search StLabel.hint-text { color: ${withAlpha(label, 0.6)}; }
${D} .drawer-search StIcon { color: ${withAlpha(label, 0.75)}; icon-size: 16px; padding-right: 8px; }
${D} .drawer-chip { border-radius: 999px; padding: 5px 12px; background-color: ${well}; color: ${withAlpha(label, 0.88)}; font-size: 10pt; font-weight: 500; }
${D} .drawer-chip:hover { background-color: ${c.dark ? 'rgba(0, 0, 0, 0.24)' : withAlpha(c.fg, 0.12)}; }
${D} .drawer-chip:checked { background-color: ${c.dark ? 'rgba(255, 255, 255, 0.24)' : c.accent}; color: ${c.dark ? '#ffffff' : c.accentFg}; font-weight: 600; }
${D} .drawer-section { color: ${withAlpha(label, 0.72)}; font-size: 10.5pt; font-weight: 600; padding: 14px 26px 4px; }
${D} .drawer-rule { background-color: ${withAlpha(c.fg, 0.12)}; height: 1px; margin: 8px 22px 2px; }
${D} .drawer-scroll { -st-vfade-offset: 28px; }
${D} .drawer-app { border-radius: 18px; padding: 10px 2px 8px; color: ${label}; font-size: 10pt; font-weight: 500; transition-duration: 120ms; }
${D} .drawer-app:hover { background-color: ${tile}; }
${D} .drawer-app:focus, ${D} .drawer-app.first-hit { background-color: ${withAlpha(c.accent, 0.22)}; }
${D} .drawer-app:active { background-color: ${withAlpha(c.fg, c.dark ? 0.18 : 0.14)}; }
${D} .drawer-everywhere { margin: 10px 22px 14px; padding: 10px 14px; border-radius: 14px; background-color: ${tile}; color: ${c.fg}; font-size: 10.5pt; transition-duration: 120ms; }
${D} .drawer-everywhere:hover { background-color: ${withAlpha(c.fg, c.dark ? 0.16 : 0.12)}; }
${D} .drawer-everywhere:focus, ${D} .drawer-everywhere.first-hit { background-color: ${withAlpha(c.accent, 0.22)}; }
${D} .drawer-key { border-radius: 6px; padding: 1px 7px; font-size: 9pt; color: ${withAlpha(c.fg, 0.72)}; background-color: ${tile}; }
${D} .drawer-empty { color: ${withAlpha(c.fg, 0.72)}; font-size: 11pt; padding: 48px; }
`);
    }

    /* ---------------------------------------------------------- apps -- */

    _allApps() {
        if (!this._apps) {
            const system = Shell.AppSystem.get_default();
            this._apps = system.get_installed()
                .filter(info => info.should_show())
                .map(info => system.lookup_app(info.get_id()))
                .filter(Boolean)
                .sort((a, b) => a.get_name().localeCompare(b.get_name()));
            // Sections and membership are asked for on every render.
            this._bySection = new Map();
            for (const app of this._apps) {
                const name = sectionOf(app);
                this._bySection.set(name, [...this._bySection.get(name) ?? [], app]);
            }
            this._appSet = new Set(this._apps);
        }
        return this._apps;
    }

    _inSection(name) {
        this._allApps();
        return this._bySection.get(name) ?? [];
    }

    _search(query) {
        const system = Shell.AppSystem.get_default();
        const ids = Shell.AppSystem.search(query).flat();
        const found = ids.map(id => system.lookup_app(id)).filter(Boolean);
        return found.filter(app => app.get_app_info()?.should_show?.() ?? true);
    }

    /* ---------------------------------------------------------- open -- */

    _geometry(monitor) {
        const fullscreen = this._style() === 'fullscreen';
        const columns = fullscreen ? 9 : this.settings.get_int('app-drawer-columns');
        const width = fullscreen ? Math.min(monitor.width - 160, 1280) : Math.min(columns * SLOT + 44, monitor.width - 48);
        const height = fullscreen ? monitor.height - 160 : Math.min(Math.round(monitor.height * 0.62), 620);
        return {columns, width, height, slot: Math.floor((width - 44) / columns)};
    }

    // Building every tile on the first open was most of its lag, and the
    // module restarts with each unlock: build them while the shell idles.
    _warmTiles() {
        this._stopWarming();
        if (this._open)
            return;
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        this._slot = this._geometry(monitor).slot;
        const queue = this._allApps().flatMap(app => [[app, ''], [app, ALT]]);
        // Icons load when a tile first maps: map them once, unseen, so the
        // texture cache has them before the drawer does.
        this._warmBin = new St.Widget({opacity: 0, x: -WARM_OFFSCREEN, y: -WARM_OFFSCREEN});
        Main.layoutManager.uiGroup.add_child(this._warmBin);
        this._warmId = GLib.idle_add(GLib.PRIORITY_LOW, () => this.guard(() => {
            // An open drawer builds what it shows, at its own monitor's size.
            if (this._open) {
                this._stopWarming();
                return GLib.SOURCE_REMOVE;
            }
            for (const [app, place] of queue.splice(0, WARM_BATCH)) {
                const tile = this._tile(app, place);
                if (!tile.get_parent())
                    this._warmBin.add_child(tile);
            }
            if (queue.length)
                return GLib.SOURCE_CONTINUE;
            this._warmId = 0;
            this.later('warm-done', WARM_SETTLE_MS, () => {
                this._stopWarming();
                this._prebuild();
            });
            return GLib.SOURCE_REMOVE;
        }) ?? GLib.SOURCE_REMOVE);
    }

    // The drawer itself, laid out once unseen, so the first open only shows it.
    _prebuild() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (this._open || !monitor)
            return;
        const geometry = this._geometry(monitor);
        const key = JSON.stringify([monitor.width, monitor.height, this._style(), geometry]);
        if (this._shell?.key === key)
            return;
        this._dropShell();
        this._buildShell(geometry, key);
        // GNOME builds its app search index on the first query: 14 ms on the
        // first key typed.
        Shell.AppSystem.search('a');
        const {root} = this._shell;
        // Every result tile, shown once in its grid, so the first search
        // only shows what it finds.
        this._placeAlt(this._allApps().map(app => this._tile(app, ALT)));
        root.set({x: -WARM_OFFSCREEN, y: -WARM_OFFSCREEN, width: monitor.width, height: monitor.height, opacity: 0});
        root.show();
        this.later('prebuild', WARM_SETTLE_MS, () => {
            if (this._open || this._shell?.root !== root)
                return;
            this._placeAlt([]);
            root.hide();
            root.opacity = 255;
        });
    }

    _stopWarming() {
        if (this._warmId)
            GLib.source_remove(this._warmId);
        this._warmId = 0;
        // The tiles stay cached; only the holder goes.
        for (const tile of this._warmBin?.get_children() ?? [])
            this._warmBin.remove_child(tile);
        this._warmBin?.destroy();
        this._warmBin = null;
    }

    // The drawer is built once per size and kept, hidden, between opens:
    // building it (rows, labels, glass targets) blocked the main thread for
    // 16-28 ms before its first frame, and that frame took another 13-24.
    _buildShell(geometry, key) {
        const {columns, width, height, slot} = geometry;
        // Full-monitor catcher: a press outside closes, like any popup. It runs
        // ahead of the buttons inside, whose gestures need their events intact.
        const root = new St.Widget({reactive: true, visible: false});
        root.connect('captured-event', (_a, event) => this._onCaptured(event));
        Main.layoutManager.uiGroup.add_child(root);

        const drawer = new St.Widget({style_class: 'super-g-drawer', layout_manager: new Clutter.BinLayout(),
            width, height, reactive: true});
        const glassLook = glassStyle(this._colors(), this.settings);
        const glass = new GlassLayer({style: glassLook, shapeSource: drawer, smoothing: 0.5, keep: true});
        drawer.add_child(glass);
        const content = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true});
        drawer.add_child(content);
        root.add_child(drawer);

        const header = new St.BoxLayout({style: 'padding: 16px 22px 10px;'});
        this._entry = new St.Entry({style_class: 'drawer-search', hint_text: 'Search',
            x_expand: true, can_focus: true, y_align: Clutter.ActorAlign.CENTER,
            primary_icon: new St.Icon({icon_name: 'edit-find-symbolic'})});
        this._entry.clutter_text.connect('text-changed', () => this.guard(() => this._render()));
        this._entry.clutter_text.connect('activate', () => this.guard(() => this._launchFirst()));
        header.add_child(this._entry);
        content.add_child(header);

        // One row; it scrolls when the pills outgrow a narrow drawer.
        this._chips = new St.BoxLayout({style: 'spacing: 5px;'});
        const chipRow = new St.ScrollView({style: 'padding: 0 20px 10px;', overlay_scrollbars: true,
            hscrollbar_policy: St.PolicyType.EXTERNAL, vscrollbar_policy: St.PolicyType.NEVER});
        chipRow.set_child(this._chips);
        content.add_child(chipRow);

        this._scroll = new St.ScrollView({style_class: 'drawer-scroll', x_expand: true, y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true});
        this._body = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        // The view not shown is put away without unmapping: unmapping and
        // mapping "All"'s 690 actors cost up to 16 ms a switch. Its holder
        // collapses to nothing and lays it out at its own size, so its rows
        // never move.
        const holder = view => {
            const bin = new St.Widget({layout_manager: new Clutter.FixedLayout(), clip_to_allocation: true});
            bin.add_child(view);
            this._body.add_child(bin);
            return bin;
        };
        this._home = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, width});
        this._alt = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, width});
        this._homeHolder = holder(this._home);
        this._altHolder = holder(this._alt);
        this._buildAlt(slot);
        this._showingHome = false;
        this._showView(true);
        this._scroll.set_child(this._body);
        content.add_child(this._scroll);
        this._cull = new ViewCull(this._scroll, () => this._cullRows());

        this._shell = {root, drawer, content, glass, glassLook: JSON.stringify(glassLook), key};
        this._columns = columns;
        this._slot = slot;
        this._section = 'All';
        this._renderChips();
        this._render();
    }

    _dropShell() {
        if (!this._shell)
            return;
        this._cull?.destroy();
        this._cull = null;
        // The tiles outlive the drawer they were shown in.
        for (const {button} of this._tiles.values())
            button.get_parent()?.remove_child(button);
        this._shell.root.destroy();
        this._shell = null;
        this._homeShown = null;
        this._firstHit = this._everywhere = null;
    }

    // What the "All" view shows; it's rebuilt only when this changes.
    _homeKey() {
        const s = this.settings;
        const used = s.get_boolean('app-drawer-suggestions')
            ? Shell.AppUsage.get_default().get_most_used().slice(0, this._columns * 2).map(app => app.get_id()) : [];
        const fresh = s.get_boolean('drawer-new-apps') ? this._newApps.apps().map(app => app.get_id()) : [];
        return JSON.stringify([this._appsVersion, this._pinned(), fresh, used]);
    }

    open(dock, button) {
        if (this._open)
            return;
        // A tile dragged out of the drawer last time is still being dropped.
        this._afterDrag?.();
        const fullscreen = this._style() === 'fullscreen';
        const monitor = Main.layoutManager.monitors[dock?._monitorIndex ?? Main.layoutManager.primaryIndex] ??
            Main.layoutManager.primaryMonitor;
        const geometry = this._geometry(monitor);
        const key = JSON.stringify([monitor.width, monitor.height, this._style(), geometry]);
        if (this._shell?.key !== key) {
            this._dropShell();
            this._buildShell(geometry, key);
        }
        const {root, drawer, content, glass} = this._shell;
        const {width, height} = geometry;
        const look = glassStyle(this._colors(), this.settings);
        if (JSON.stringify(look) !== this._shell.glassLook) {
            this._shell.glassLook = JSON.stringify(look);
            glass.setStyle(look);
        }
        if (this._homeShown !== this._homeKey())
            this._render();
        root.set({x: monitor.x, y: monitor.y, width: monitor.width, height: monitor.height, reactive: true, opacity: 255});
        Shell.util_set_hidden_from_pick(root, false);
        Main.layoutManager.uiGroup.set_child_above_sibling(root, null);

        // Place it: beside the dock, centred on it, growing out of the apps
        // button; fullscreen: centred on the monitor.
        let x = Math.round((monitor.width - width) / 2);
        let y = Math.round((monitor.height - height) / 2);
        let pivot = [0.5, 0.5];
        const bg = dock?.dash?._background;
        if (!fullscreen && button && bg) {
            const [bx, by] = button.get_transformed_position();
            const [bw, bh] = button.get_transformed_size();
            const [dx, dy] = bg.get_transformed_position();
            const [dw, dh] = bg.get_transformed_size();
            const within = (v, size, room) => Math.round(Math.min(Math.max(v, 24), room - size - 24));
            x = within(dx + dw / 2 - monitor.x - width / 2, width, monitor.width);
            y = within(dy + dh / 2 - monitor.y - height / 2, height, monitor.height);
            switch (dock._position) {
            case St.Side.LEFT:
                x = dx + dw - monitor.x + GAP;
                break;
            case St.Side.RIGHT:
                x = dx - monitor.x - width - GAP;
                break;
            case St.Side.TOP:
                y = dy + dh - monitor.y + GAP;
                break;
            default:
                y = dy - monitor.y - height - GAP;
            }
            pivot = [(bx + bw / 2 - monitor.x - x) / width, (by + bh / 2 - monitor.y - y) / height];
        }
        drawer.set_position(x, y);
        drawer.set_pivot_point(...pivot);

        drawer.remove_all_transitions();
        content.remove_all_transitions();
        const speed = this.settings.get_double('animation-speed');
        drawer.set({opacity: 0, scale_x: 0.92, scale_y: 0.92});
        content.set({opacity: 0, translation_y: 10});
        root.show();
        this._grab = Main.pushModal(root, {actionMode: Shell.ActionMode.POPUP});
        this._open = {root, drawer};
        global.stage.set_key_focus(this._entry.clutter_text);

        // One fresh blur of what's behind, kept while the drawer grows: blurring
        // the whole drawer again every frame of it was the open's GPU cost.
        glass.holdFor(Math.round(260 * speed) + 20, {});
        content.ease({opacity: 255, translation_y: 0, duration: Math.round(260 * speed), delay: 20,
            mode: Clutter.AnimationMode.EASE_OUT_QUINT});
        drawer.ease({opacity: 255, scale_x: 1, scale_y: 1, duration: Math.round(230 * speed),
            mode: Clutter.AnimationMode.EASE_OUT_QUINT});
    }

    // untilDropped: a tile in the drawer is being dragged, so it stays on stage,
    // hidden and out of the way, until the drag is over.
    close(now = false, {untilDropped = false} = {}) {
        const open = this._open;
        if (!open)
            return;
        this._open = null;
        this._stopScrolling();
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        for (const {button} of this._tiles.values())
            button._superGMenu?.menu.close(menuAnimation(false));
        const finish = () => {
            // Opened again while it was closing.
            if (this._open || !this._shell)
                return;
            open.root.hide();
            this._resetView();
        };
        if (now) {
            finish();
            return;
        }
        if (untilDropped) {
            this._afterDrag = () => {
                this._afterDrag = null;
                finish();
            };
            Shell.util_set_hidden_from_pick(open.root, true);
            open.root.reactive = false;
            open.drawer.ease({opacity: 0, duration: 130, mode: Clutter.AnimationMode.EASE_IN_QUAD});
            return;
        }
        // Shrinking and fading: the last blur serves.
        this._shell.glass.holdFor(130);
        open.drawer.ease({opacity: 0, scale_x: 0.94, scale_y: 0.94, duration: 130,
            mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: finish});
    }

    // Each open starts on "All" with an empty search, as a fresh drawer did.
    // Done once hidden, so none of it lands on the next open.
    _resetView() {
        const filtered = this._section !== 'All';
        this._section = 'All';
        if (filtered)
            this._renderChips();
        if (this._entry.get_text())
            this._entry.set_text('');
        else if (filtered)
            this._render();
        this._scroll.vadjustment.value = 0;
        // Whatever took the keyboard while it was closing keeps it.
        const focused = global.stage.key_focus;
        if (focused && this._shell.root.contains(focused))
            global.stage.set_key_focus(null);
    }

    _onCaptured(event) {
        if (!this._open)
            return Clutter.EVENT_PROPAGATE;
        const type = event.type();
        if (type === Clutter.EventType.KEY_PRESS)
            return this._onKey(event);
        if (type === Clutter.EventType.SCROLL)
            return this._onScroll(event);
        if (type === Clutter.EventType.TOUCH_UPDATE || type === Clutter.EventType.TOUCH_END)
            return this._onTouch(event, type);
        if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.TOUCH_BEGIN)
            return Clutter.EVENT_PROPAGATE;
        const drawer = this._open?.drawer;
        if (!drawer)
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = event.get_coords();
        const [dx, dy] = drawer.get_transformed_position();
        const [dw, dh] = drawer.get_transformed_size();
        if (x >= dx && x <= dx + dw && y >= dy && y <= dy + dh) {
            if (type === Clutter.EventType.TOUCH_BEGIN)
                this._touch = {startY: y, startValue: this._scroll.vadjustment.value, lastY: y, lastTime: Date.now(), speed: 0, dragging: false};
            return Clutter.EVENT_PROPAGATE;
        }
        this.close();
        return Clutter.EVENT_STOP;
    }

    /* ------------------------------------------------------ scrolling -- */

    // St's own scrolling jumps by whole steps. Here every input only moves a
    // target, and each frame the view eases towards it.
    _onScroll(event) {
        const [x, y] = event.get_coords();
        const [sx, sy] = this._scroll.get_transformed_position();
        const [sw, sh] = this._scroll.get_transformed_size();
        if (x < sx || x > sx + sw || y < sy || y > sy + sh)
            return Clutter.EVENT_PROPAGATE;
        const adjustment = this._scroll.vadjustment;
        const now = Date.now();
        const direction = event.get_scroll_direction();
        if (direction === Clutter.ScrollDirection.UP || direction === Clutter.ScrollDirection.DOWN) {
            this._scrollBy(direction === Clutter.ScrollDirection.UP ? -WHEEL_STEP : WHEEL_STEP, SCROLL_WHEEL);
            return Clutter.EVENT_STOP;
        }
        if (direction !== Clutter.ScrollDirection.SMOOTH)
            return Clutter.EVENT_PROPAGATE;
        const [, dy] = event.get_scroll_delta();
        const fingers = event.get_scroll_source() === Clutter.ScrollSource.FINGER;
        // The same unit St scrolls by, so the speed is what the system's is.
        const moved = dy * adjustment.page_size ** (2 / 3);
        if (moved)
            this._scrollBy(moved, fingers ? SCROLL_FINGER : SCROLL_WHEEL);
        const elapsed = Math.max(1, now - (this._scrollTime ?? now - 16));
        this._scrollTime = now;
        this._scrollSpeed = 0.7 * (this._scrollSpeed ?? 0) + 0.3 * moved / elapsed;
        // Lifting the fingers carries on with the speed they had.
        if (event.get_scroll_finish_flags() !== Clutter.ScrollFinishFlags.NONE && fingers) {
            this._scrollBy(this._scrollSpeed * COAST_MS, SCROLL_COAST);
            this._scrollSpeed = 0;
        }
        return Clutter.EVENT_STOP;
    }

    _onTouch(event, type) {
        const touch = this._touch;
        if (!touch)
            return Clutter.EVENT_PROPAGATE;
        const [, y] = event.get_coords();
        if (type === Clutter.EventType.TOUCH_END) {
            this._touch = null;
            if (!touch.dragging)
                return Clutter.EVENT_PROPAGATE;
            this._dragged = true;
            this._scrollBy(touch.speed * COAST_MS, SCROLL_COAST);
            return Clutter.EVENT_STOP;
        }
        if (!touch.dragging && Math.abs(y - touch.startY) < TOUCH_SLOP)
            return Clutter.EVENT_PROPAGATE;
        touch.dragging = true;
        const now = Date.now();
        touch.speed = 0.7 * touch.speed + 0.3 * (touch.lastY - y) / Math.max(1, now - touch.lastTime);
        touch.lastY = y;
        touch.lastTime = now;
        this._scrollTo(touch.startValue + touch.startY - y, 1);
        return Clutter.EVENT_STOP;
    }

    _scrollBy(amount, follow) {
        const base = this._scrollTarget ?? this._scroll.vadjustment.value;
        this._scrollTo(base + amount, follow);
    }

    _scrollTo(value, follow) {
        const adjustment = this._scroll.vadjustment;
        const most = Math.max(0, adjustment.upper - adjustment.page_size);
        this._scrollTarget = Math.max(0, Math.min(most, value));
        this._scrollFollow = follow;
        this._scrollLast = Date.now();
        if (!this._scrollTimeline) {
            this._scrollTimeline = new Clutter.Timeline({actor: this._scroll, duration: 1000, repeat_count: -1});
            this._scrollTimeline.connect('new-frame', () => this._scrollFrame());
        }
        this._scrollTimeline.start();
    }

    _scrollFrame() {
        const adjustment = this._scroll.vadjustment;
        const now = Date.now();
        const dt = Math.max(1, Math.min(64, now - this._scrollLast));
        this._scrollLast = now;
        const left = this._scrollTarget - adjustment.value;
        if (Math.abs(left) < 0.5) {
            adjustment.value = this._scrollTarget;
            this._scrollTarget = null;
            this._scrollTimeline.stop();
            return;
        }
        adjustment.value += left * (1 - (1 - this._scrollFollow) ** (dt * 60 / 1000));
    }

    _stopScrolling() {
        this._scrollTimeline?.stop();
        this._scrollTimeline = null;
        this._scrollTarget = null;
        this._touch = null;
    }

    // Search keeps the keyboard until an arrow moves into the grid; typing
    // anywhere goes back to search.
    _onKey(event) {
        const key = event.get_key_symbol();
        // The drawer has the keyboard, so Super reaches it here. Closing on the
        // press leaves the release to arrive as a fresh press of the key, which
        // would open it right back up.
        if (key === Clutter.KEY_Super_L || key === Clutter.KEY_Super_R) {
            this._superSwallow = true;
            this.later('super-swallow', SUPER_SWALLOW_MS, () => (this._superSwallow = false));
            this.close();
            return Clutter.EVENT_STOP;
        }
        const text = this._entry.clutter_text;
        const inSearch = global.stage.key_focus === text;
        if (key === Clutter.KEY_Escape) {
            if (this._entry.get_text())
                this._entry.set_text('');
            else
                this.close();
            return Clutter.EVENT_STOP;
        }
        if (key === Clutter.KEY_Tab && this._entry.get_text().trim() && this._launcher()) {
            this._searchEverywhere();
            return Clutter.EVENT_STOP;
        }
        const dir = {
            [Clutter.KEY_Up]: St.DirectionType.UP,
            [Clutter.KEY_Down]: St.DirectionType.DOWN,
            [Clutter.KEY_Left]: St.DirectionType.LEFT,
            [Clutter.KEY_Right]: St.DirectionType.RIGHT,
        }[key];
        if (dir !== undefined) {
            if (inSearch && this._entry.get_text().trim())
                return this._leaveSearch(dir);
            if (inSearch && dir !== St.DirectionType.DOWN)
                return Clutter.EVENT_PROPAGATE;
            this._move(inSearch ? null : global.stage.key_focus, dir);
            return Clutter.EVENT_STOP;
        }
        if (!inSearch && key === Clutter.KEY_BackSpace) {
            global.stage.set_key_focus(text);
            this._entry.set_text(this._entry.get_text().slice(0, -1));
            return Clutter.EVENT_STOP;
        }
        const unicode = event.get_key_unicode();
        if (!inSearch && unicode && unicode.charCodeAt(0) > 32 && unicode.charCodeAt(0) !== 127) {
            global.stage.set_key_focus(text);
            text.insert_text(unicode, text.get_cursor_position());
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    // With results showing, the first one is already selected, so an arrow goes
    // on to the next rather than onto it. Left and Up stay with the text, as does
    // Right while the caret has text to cross.
    _leaveSearch(dir) {
        const text = this._entry.clutter_text;
        const caret = text.get_cursor_position();
        const atEnd = caret < 0 || caret >= text.text.length;
        if (dir !== St.DirectionType.DOWN && !(dir === St.DirectionType.RIGHT && atEnd))
            return Clutter.EVENT_PROPAGATE;
        const tiles = this._visible.map(app => this._tile(app, ALT));
        const next = dir === St.DirectionType.DOWN ? tiles[this._columns] ?? tiles[1] : tiles[1];
        this._select(next ?? (dir === St.DirectionType.DOWN ? this._everywhere : null));
        return Clutter.EVENT_STOP;
    }

    _select(actor) {
        if (!actor)
            return;
        this._firstHit?.remove_style_class_name('first-hit');
        actor.grab_key_focus();
        this._reveal(actor);
    }

    _move(from, dir) {
        if ((this._showingHome ? this._home : this._alt).navigate_focus(from, dir, false)) {
            const focused = global.stage.key_focus;
            this._firstHit?.remove_style_class_name('first-hit');
            if (focused && this._body.contains(focused))
                this._reveal(focused);
            return;
        }
        // Past the end of a row of results, on to the next row.
        const results = this._entry.get_text().trim() ? this._visible.map(app => this._tile(app, ALT)) : [];
        const at = results.indexOf(from);
        const across = dir === St.DirectionType.RIGHT ? 1 : dir === St.DirectionType.LEFT ? -1 : 0;
        if (at >= 0 && across && results[at + across]) {
            this._select(results[at + across]);
        } else if (dir === St.DirectionType.UP || (at === 0 && dir === St.DirectionType.LEFT)) {
            global.stage.set_key_focus(this._entry.clutter_text);
            this._firstHit?.add_style_class_name('first-hit');
        }
    }

    _reveal(actor) {
        const [, y] = actor.get_transformed_position();
        const [, top] = this._scroll.get_transformed_position();
        const below = y + actor.height - (top + this._scroll.height);
        if (y < top)
            this._scrollBy(y - top - 16, SCROLL_WHEEL);
        else if (below > 0)
            this._scrollBy(below + 16, SCROLL_WHEEL);
    }

    _launch(app) {
        this.close();
        app.activate();
    }

    // Only a search has a first hit: with none, Enter would open whatever app
    // happens to lead the list, with nothing marked.
    _launchFirst() {
        if (!this._entry.get_text().trim())
            return;
        const first = this._visible?.[0];
        if (first)
            this._launch(first);
        else
            this._searchEverywhere();
    }

    /* -------------------------------------------------------- render -- */

    _rerenderOpen() {
        if (this._open && !this._entry.get_text().trim())
            this._render();
    }

    // GNOME's own app menu (windows, actions, pin, details), as in its grid.
    // It hangs off the tile, outside the drawer, so the drawer's outside-press
    // catcher never sees its clicks; the menu's grab sits over the drawer's.
    _popupMenu(button, app) {
        if (!button._superGMenu) {
            const menu = new AppMenu(button, St.Side.LEFT, {favoritesSection: true, showSingleWindows: true});
            menu.setApp(app);
            // Pinned apps lead the drawer, beside GNOME's own Pin to Dash.
            const pinItem = new PopupMenu.PopupMenuItem('');
            pinItem._superGPin = true;
            pinItem.connect('activate', () => this.guard(() => this._togglePinned(app)));
            const items = menu._getMenuItems();
            const at = items.indexOf(menu._toggleFavoriteItem);
            menu.addMenuItem(pinItem, at >= 0 ? at + 1 : items.length);
            const manager = new PopupMenu.PopupMenuManager(button);
            manager.addMenu(menu);
            Main.uiGroup.add_child(menu.actor);
            menu.actor.hide();
            // Anything chosen leaves the drawer behind.
            menu.connect('activate', () => this.guard(() => this.close()));
            menu.connect('open-state-changed', (_m, open) => this.guard(() => {
                button.set_hover?.(false);
                if (!open && this._open)
                    global.stage.set_key_focus(button.mapped ? button : this._entry.clutter_text);
            }));
            button._superGMenu = {menu, manager};
        }
        const {menu} = button._superGMenu;
        const pinItem = menu._getMenuItems().find(i => i instanceof PopupMenu.PopupMenuItem && i._superGPin);
        if (pinItem)
            pinItem.label.text = this._pinned().includes(app.get_id()) ? 'Unpin from Top' : 'Pin to Top';
        menu.isOpen ? menu.close() : menu.open(menuAnimation(true));
    }

    _pinned() {
        return this.settings.get_strv('drawer-pinned');
    }

    _togglePinned(app) {
        const id = app.get_id();
        const pinned = this._pinned();
        this.settings.set_strv('drawer-pinned', pinned.includes(id) ? pinned.filter(p => p !== id) : [...pinned, id]);
    }

    _renderChips() {
        this._chips.destroy_all_children();
        this._allApps();
        const present = new Set(this._bySection.keys());
        const names = ['All', ...SECTIONS.map(s => s[0]).filter(n => present.has(n)), ...(present.has(OTHER) ? [OTHER] : [])];
        for (const name of names) {
            const chip = new St.Button({label: name, style_class: 'drawer-chip', toggle_mode: true,
                checked: name === this._section, can_focus: true});
            chip.connect('clicked', () => {
                this._section = name;
                this._entry.set_text('');
                this._renderChips();
                this._render({animate: true});
            });
            this._chips.add_child(chip);
        }
    }

    // Tiles live as long as the module, so opening and filtering only move
    // them around; building them on the fly is what made typing stutter.
    // An actor has one parent, so the row of most-used apps has tiles of its own:
    // sharing them left those apps missing from their sections, with holes.
    _tile(app, place = '') {
        const key = `${place}/${app.get_id()}`;
        const cached = this._tiles.get(key);
        if (cached?.slot === this._slot)
            return cached.button;
        cached?.button.destroy();
        const button = new St.Button({style_class: 'drawer-app', can_focus: true, width: this._slot,
            reactive: true, track_hover: true});
        // Drawn once into a texture of its own and reused, until its hover or
        // press changes it: a tile is a plate, its shadow, a rim and a label,
        // and painting each one every frame cost 0.15 ms a tile while
        // scrolling. Same pixels at 133% (within 3/255).
        button.set_offscreen_redirect(Clutter.OffscreenRedirect.ALWAYS);
        const box = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style: 'spacing: 6px;',
            x_align: Clutter.ActorAlign.CENTER});
        const icon = app.create_icon_texture(ICON);
        icon.x_align = Clutter.ActorAlign.CENTER;
        icon.set_pivot_point(0.5, 0.5);
        box.add_child(icon);
        const label = new St.Label({text: app.get_name(), x_align: Clutter.ActorAlign.CENTER});
        label.clutter_text.set({ellipsize: Pango.EllipsizeMode.END, line_wrap: false});
        label.style = `max-width: ${this._slot - 12}px;`;
        box.add_child(label);
        button.set_child(box);
        const react = () => {
            const scale = button.pressed ? 0.94 : button.hover ? 1.07 : 1;
            icon.ease({scale_x: scale, scale_y: scale, duration: button.pressed ? 70 : 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        };
        button.connect('notify::hover', react);
        button.connect('notify::pressed', react);
        button.connect('clicked', () => {
            // The end of a touch drag isn't a tap.
            if (this._dragged)
                this._dragged = false;
            else
                this._launch(app);
        });
        // St.Button only clicks with the first button.
        button.connect('button-press-event', (_b, event) => {
            if (event.get_button() !== Clutter.BUTTON_SECONDARY)
                return Clutter.EVENT_PROPAGATE;
            this.guard(() => this._popupMenu(button, app));
            return Clutter.EVENT_STOP;
        });
        button.connect('popup-menu', () => this.guard(() => this._popupMenu(button, app)));
        button.connect('destroy', () => {
            button._superGMenu?.menu.destroy();
            button._superGMenu = null;
            if (this._tiles.get(key)?.button === button)
                this._tiles.delete(key);
        });
        this._makeDraggable(button, app, icon);
        this._tiles.set(key, {button, slot: this._slot});
        return button;
    }

    _makeDraggable(button, app, icon) {
        const source = {
            app, isDrawerTile: true,
            getDragActor: () => app.create_icon_texture(ICON),
            getDragActorSource: () => icon,
        };
        button._delegate = source;
        const dragging = DND.makeDraggable(button, {timeoutThreshold: DRAG_HOLD_MS});
        dragging.connect('drag-begin', () => this.guard(() => {
            button.fake_release();
            Main.overview.beginItemDrag(source);
            this.close(false, {untilDropped: true});
        }));
        dragging.connect('drag-cancelled', () => this.guard(() => Main.overview.cancelledItemDrag(source)));
        // Comes after the icon has flown back, too.
        dragging.connect('drag-end', () => this.guard(() => {
            Main.overview.endItemDrag(source);
            this._afterDrag?.();
        }));
    }

    // Rows for ViewCull: each grid's rows, and every other child of the view shown.
    *_cullRows() {
        const view = this._showingHome ? this._home : this._alt;
        const top = (this._showingHome ? this._homeHolder : this._altHolder).allocation.y1;
        for (const child of view.get_children()) {
            const y = top + child.allocation.y1;
            if (!child._superGGrid) {
                yield [child, y];
                continue;
            }
            for (const row of child.get_children())
                yield [row, y + row.allocation.y1];
        }
    }

    _grid(apps, place) {
        const grid = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style: `padding: ${GRID_PAD_Y}px ${GRID_PAD_X}px; spacing: ${GRID_SPACING}px;`});
        grid._superGGrid = true;
        for (let i = 0; i < apps.length; i += this._columns) {
            const row = new St.BoxLayout();
            for (const app of apps.slice(i, i + this._columns)) {
                // Idle warming may still hold it offscreen.
                const tile = this._tile(app, place);
                tile.get_parent()?.remove_child(tile);
                row.add_child(tile);
            }
            grid.add_child(row);
        }
        return grid;
    }

    // Empties a view; its cached tiles only leave their rows.
    _clearView(view) {
        for (const grid of view.get_children()) {
            if (!grid._superGGrid)
                continue;
            for (const row of grid.get_children())
                row.remove_all_children();
        }
        view.destroy_all_children();
    }

    // Two views: "All" (home), kept until what it shows changes, and the one a
    // search or a category shows (alt), with tiles of its own. Typing and
    // clearing a search rebuilt every row of "All", 8-32 ms a key.
    _render({animate = false} = {}) {
        // The tile with the keyboard may be about to leave its row.
        const focused = global.stage.key_focus;
        if (focused && this._body.contains(focused))
            global.stage.set_key_focus(this._entry.clutter_text);
        this._firstHit?.remove_style_class_name('first-hit');
        this._firstHit = this._everywhere = null;
        const query = this._entry.get_text().trim();
        const home = !query && this._section === 'All';
        if (home) {
            if (this._homeShown !== this._homeKey())
                this._renderHome();
            this._visible = this._homeVisible;
        } else {
            this._renderAlt(query);
        }
        this._showView(home);
        this._scrollTimeline?.stop();
        this._scrollTarget = null;
        this._scroll.vadjustment.value = 0;
        this._cull?.soon();
        if (animate) {
            this._body.remove_all_transitions();
            this._body.set({opacity: 0, translation_y: 8});
            this._body.ease({opacity: 255, translation_y: 0, duration: 180,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        }
    }

    _showView(home) {
        if (this._showingHome === home)
            return;
        this._showingHome = home;
        for (const [holder, on] of [[this._homeHolder, home], [this._altHolder, !home]]) {
            holder.height = on ? -1 : 0;
            holder.opacity = on ? 255 : 0;
            Shell.util_set_hidden_from_pick(holder, !on);
        }
    }

    // The grid's padding and spacing, as _grid's St style gives "All".
    _placeAlt(tiles) {
        const grid = this._altGrid;
        const shown = new Set(tiles);
        for (const tile of grid.get_children()) {
            if (!shown.has(tile))
                tile.hide();
        }
        for (const tile of tiles) {
            if (tile.get_parent() !== grid) {
                tile.get_parent()?.remove_child(tile);
                grid.add_child(tile);
            }
        }
        // Every tile has the height of the first: an icon and one line.
        const [, height] = tiles[0]?.get_preferred_height(this._slot) ?? [0, 0];
        tiles.forEach((tile, i) => {
            const column = i % this._columns, row = Math.floor(i / this._columns);
            tile.set_position(GRID_PAD_X + column * this._slot, GRID_PAD_Y + row * (height + GRID_SPACING));
            tile.show();
        });
        const rows = Math.ceil(tiles.length / this._columns);
        grid.height = rows ? 2 * GRID_PAD_Y + rows * height + (rows - 1) * GRID_SPACING : 0;
    }

    // Adds a titled grid to a view; returns the apps it shows.
    _addSection(view, title, apps, place) {
        if (!apps.length)
            return [];
        if (title)
            view.add_child(new St.Label({text: title, style_class: 'drawer-section'}));
        view.add_child(this._grid(apps, place));
        return apps;
    }

    _renderHome() {
        const view = this._home;
        this._clearView(view);
        this._homeShown = this._homeKey();
        const all = this._allApps();
        const byId = new Map(all.map(app => [app.get_id(), app]));
        const visible = [];
        const add = (title, apps, place) => visible.push(...this._addSection(view, title, apps, place));
        add('Pinned', this._pinned().map(id => byId.get(id)).filter(Boolean), 'pinned');
        if (this.settings.get_boolean('drawer-new-apps'))
            add('New', this._newApps.apps().filter(app => this._appSet.has(app)), 'new');
        if (this.settings.get_boolean('app-drawer-suggestions')) {
            const used = Shell.AppUsage.get_default().get_most_used()
                .filter(app => this._appSet.has(app)).slice(0, this._columns);
            if (used.length) {
                add('', used, 'used');
                view.add_child(new St.Widget({style_class: 'drawer-rule'}));
            }
        }
        for (const name of [...SECTIONS.map(s => s[0]), OTHER])
            add(name, this._inSection(name), '');
        this._homeVisible = visible;
    }

    // The search and category view is built once. Its tiles stay in one grid
    // and are only reordered, shown and hidden: moving a tile to a new parent
    // restyles all of it on map (St themes by ancestry), up to 25 ms a key.
    _buildAlt(slot) {
        this._altTitle = new St.Label({style_class: 'drawer-section', visible: false});
        // Placed by hand (_placeAlt), as "All"'s rows place theirs.
        this._altGrid = new St.Widget({layout_manager: new Clutter.FixedLayout(), x_expand: true});
        this._altGrid._superGGrid = true;
        this._altEmpty = new St.Label({style_class: 'drawer-empty', x_align: Clutter.ActorAlign.CENTER, visible: false});
        const row = new St.Button({style_class: 'drawer-everywhere', can_focus: true, x_expand: true, visible: false});
        const box = new St.BoxLayout({style: 'spacing: 10px;', x_expand: true, x_align: Clutter.ActorAlign.FILL});
        box.add_child(new St.Icon({icon_name: 'system-search-symbolic', icon_size: 16, y_align: Clutter.ActorAlign.CENTER}));
        this._everywhereLabel = new St.Label({y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        box.add_child(this._everywhereLabel);
        box.add_child(new St.Label({text: 'Tab', style_class: 'drawer-key', y_align: Clutter.ActorAlign.CENTER}));
        row.set_child(box);
        row.connect('clicked', () => this.guard(() => this._searchEverywhere()));
        this._everywhereRow = row;
        for (const actor of [this._altTitle, this._altGrid, this._altEmpty, row])
            this._alt.add_child(actor);
    }

    _renderAlt(query) {
        const apps = query ? this._search(query) : this._inSection(this._section);
        this._placeAlt(apps.map(app => this._tile(app, ALT)));
        this._visible = apps;
        this._altTitle.text = query ? '' : this._section;
        this._altTitle.visible = !query;
        const launcher = !!this._launcher();
        this._altEmpty.visible = !!query && !apps.length && !launcher;
        if (this._altEmpty.visible)
            this._altEmpty.text = `No apps match "${query}"`;
        this._everywhereRow.visible = !!query && launcher;
        this._everywhere = this._everywhereRow.visible ? this._everywhereRow : null;
        if (this._everywhere)
            this._everywhereLabel.text = `Search everything for \u201c${query}\u201d`;
        // Enter launches this one.
        this._firstHit = query ? (apps.length ? this._tile(apps[0], ALT) : this._everywhere) : null;
        this._firstHit?.add_style_class_name('first-hit');
    }

    /* ------------------------------------------------------ Superbar -- */

    // The launcher engine searches what the drawer doesn't: files, windows,
    // calculations, the web, system actions.
    _launcher() {
        const instance = this.ext._active?.get('launcher')?.instance;
        return instance?._openSearch ? instance : null;
    }

    _searchEverywhere() {
        const launcher = this._launcher();
        if (!launcher)
            return;
        const query = this._entry.get_text();
        this.close(true);
        launcher._openSearch();
        launcher._entry.set_text(query);
        launcher._entry.clutter_text.set_cursor_position(-1);
    }
}
