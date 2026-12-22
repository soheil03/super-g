// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import Pango from 'gi://Pango';

import {gtk4Css} from './lib/themeGen.js';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const SUPER_ACTIONS = [['none', 'Nothing'], ['overview', 'Activities overview'], ['apps', "GNOME's app grid"],
    ['dock', 'Dock, then app drawer'], ['drawer', 'App drawer'], ['launcher', 'Launcher']];
const GLASS_MATERIALS = [['ultra-thin', 'Ultra thin'], ['thin', 'Thin'], ['regular', 'Regular'],
    ['thick', 'Thick'], ['ultra-thick', 'Ultra thick'], ['custom', 'Custom']];
const ICON_SHAPES = [['off', 'As the icon pack draws them'], ['squircle', 'Squircle'], ['circle', 'Circle'], ['rounded', 'Rounded square']];
const ICON_PLATES = [['auto', 'Tiles keep their colour'], ['neutral', 'One neutral tile for all']];
const LOCK_STYLES = [['cupertino', 'Sonoma'], ['wack', 'WACK classic']];
const GLASS_STYLES = [['frosted', 'Frosted'], ['liquid', 'Liquid'], ['crystal', 'Crystal']];
const PALETTES = [['graphite', 'Graphite neutral'], ['catppuccin', 'Catppuccin-tuned'],
    ['stone', 'Warm stone'], ['slate', 'Cool slate']];
const ACCENTS = [['auto', 'Palette default'], ['blue', 'Blue'], ['lavender', 'Lavender'],
    ['slate', 'Slate'], ['teal', 'Teal'], ['sage', 'Sage'], ['peach', 'Peach'], ['rose', 'Rose']];
const BUTTONS = [['capsule', 'Capsule group'], ['mini-dots', 'Mini dots'], ['close-emphasized', 'Close emphasized'], ['adwaita', 'Adwaita (normal size)']];
const SHADOWS = [['none', 'None'], ['subtle', 'Subtle'], ['standard', 'Standard'], ['deep', 'Deep']];
const SIDEBARS = [['floating-card', 'Floating card'], ['stock', 'Stock GNOME']];
const WEIGHTS = [[500, 'Medium'], [600, 'Semibold'], [700, 'Bold']];
const CURVES = [['snappy', 'Snappy spring'], ['soft', 'Soft spring']];
const PANEL_STYLES = [['floating', 'Floating bar'], ['islands', 'Islands'], ['adaptive', 'Adaptive']];
const PANEL_HEIGHTS = [[24, 'Compact (24 px)'], [28, 'Default (28 px)'], [32, 'Comfortable (32 px)'],
    [36, 'Large (36 px)'], [40, 'Extra large (40 px)']];
const STATUS_STYLES = [['grouped', 'Grouped pill'], ['bare', 'Bare icons']];
const GLASS_TONES = [['adaptive', 'Adaptive'], ['wallpaper', 'Always dark'], ['theme', 'Follow light and dark']];
const DRAWER_STYLES = [['dock-popup', 'Popup from the dock'], ['fullscreen', 'Full screen'], ['overview', 'GNOME app grid']];
const DOCK_POSITIONS = [['BOTTOM', 'Bottom'], ['LEFT', 'Left'], ['RIGHT', 'Right']];
const INDICATORS = [['DOT', 'Small dot'], ['DOTS', 'Dots per window'], ['DASHES', 'Dashes'], ['DEFAULT', 'GNOME default']];

// Settings of a vendored engine; they live in our own compiled schemas.
function engineSettings(path, name) {
    const source = Gio.SettingsSchemaSource.new_from_directory(`${path}/schemas`,
        Gio.SettingsSchemaSource.get_default(), false);
    const schema = source.lookup(`org.gnome.shell.extensions.super-g.${name}`, true);
    return schema ? new Gio.Settings({settings_schema: schema}) : null;
}

// Every row made by the helpers below registers its setting; page() takes what
// was made since the last page and offers to put all of it back to default.
let pageKeys = [];
const track = (settings, key, row) => {
    pageKeys.push([settings, key]);
    return row;
};

function invertedSwitch(settings, key, title, subtitle = '') {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.INVERT_BOOLEAN);
    return track(settings, key, row);
}

const MODULES = [
    ['appearance', 'Appearance', 'Palette, GTK and shell theming, fonts and motion'],
    ['panel', 'Top bar', 'Floating, islands or adaptive bar, clock, status pill'],
    ['corners', 'Window corners', 'Rounded corners, borders and shadows'],
    ['drawer', 'App drawer', 'Glass popup from the dock: search, categories, most-used apps'],
    ['glass', 'Glass', 'Super G glass for the top bar, dock, menus, popups and overview'],
    ['control', 'Control Center', 'Quick settings as floating glass controls, in GNOME\'s own layout'],
    ['filedrag', 'File drags on the dock', 'Hold files over an app to switch to it, drop them on the Trash'],
    ['desktop', 'Click desktop to show it', 'A click on the empty desktop moves windows aside'],
    ['blur', 'Classic blur', 'Blur my Shell engine (legacy; off by default)'],
    ['dock', 'Dock', 'Autohide, intellihide, previews, trash and mounts'],
    ['dockmotion', 'Dock motion', 'Hover, press, launch and attention motion'],
    ['windows', 'Window extras', 'App title in the top bar, minimize to dock and more'],
    ['hotcorners', 'Hot corners', 'Actions for corners and edges'],
    ['gestures', 'Touchpad gestures', 'Custom touchpad gestures'],
    ['launcher', 'Launcher', 'Keyboard command bar'],
    ['lockscreen', 'Lock screen', 'WACK clock and unlock prompt'],
];

function comboRow(settings, key, title, items, {subtitle = '', int = false} = {}) {
    const row = new Adw.ComboRow({title, subtitle, model: Gtk.StringList.new(items.map(i => i[1]))});
    const get = () => (int ? settings.get_int(key) : settings.get_string(key));
    const sync = () => {
        const i = items.findIndex(([id]) => id === get());
        row.selected = Math.max(0, i);
    };
    sync();
    row.connect('notify::selected', () => {
        const id = items[row.selected][0];
        if (id !== get())
            int ? settings.set_int(key, id) : settings.set_string(key, id);
    });
    settings.connect(`changed::${key}`, sync);
    return track(settings, key, row);
}

// A choice row whose options come from the key's own schema, so nothing here
// goes stale when an engine updates.
function enumRow(settings, key, title, {subtitle = '', labels = {}} = {}) {
    const range = settings.settings_schema.get_key(key).get_range().deepUnpack()[1].deepUnpack();
    const pretty = nick => labels[nick] ?? nick.toLowerCase().replace(/[-_]/g, ' ').replace(/^./, c => c.toUpperCase());
    return comboRow(settings, key, title, range.map(nick => [nick, pretty(nick)]), {subtitle});
}

// Two named choices over a boolean key: [label when false, label when true].
function choiceRow(settings, key, title, [off, on], subtitle = '') {
    const row = new Adw.ComboRow({title, subtitle, model: Gtk.StringList.new([off, on])});
    const sync = () => { row.selected = settings.get_boolean(key) ? 1 : 0; };
    sync();
    row.connect('notify::selected', () => {
        if ((row.selected === 1) !== settings.get_boolean(key))
            settings.set_boolean(key, row.selected === 1);
    });
    settings.connect(`changed::${key}`, sync);
    return track(settings, key, row);
}

function switchRow(settings, key, title, subtitle = '') {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return track(settings, key, row);
}

function spinRow(settings, key, title, {lower, upper, step, digits = 0, subtitle = ''}) {
    const row = Adw.SpinRow.new_with_range(lower, upper, step);
    row.set({title, subtitle, digits});
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return track(settings, key, row);
}

// A slider between two named ends, as Apple's own Clear / Tinted.
function sliderRow(settings, key, title, [low, high]) {
    const scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 1, 0.05);
    scale.set({hexpand: true, draw_value: false, valign: Gtk.Align.CENTER, width_request: 220});
    scale.add_mark(0, Gtk.PositionType.BOTTOM, low);
    scale.add_mark(1, Gtk.PositionType.BOTTOM, high);
    settings.bind(key, scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
    const row = new Adw.ActionRow({title});
    row.add_suffix(scale);
    return track(settings, key, row);
}

// Rows that belong to some glass styles only.
function forStyle(settings, styles, rows) {
    const sync = () => rows.forEach(r => (r.visible = styles.includes(settings.get_string('glass-style'))));
    settings.connect('changed::glass-style', sync);
    sync();
    return rows;
}

// Rows that belong to one lock screen style only.
function forLockStyle(settings, style, rows) {
    const sync = () => rows.forEach(r => (r.visible = settings.get_string('lockscreen-mode') === style));
    settings.connect('changed::lockscreen-mode', sync);
    sync();
    return rows;
}

function entryRow(settings, key, title) {
    const row = new Adw.EntryRow({title});
    settings.bind(key, row, 'text', Gio.SettingsBindFlags.DEFAULT);
    return track(settings, key, row);
}

// A picture from disk; the key holds its path.
function imageRow(settings, key, title, window) {
    const row = new Adw.ActionRow({title, subtitle_lines: 1});
    const sync = () => (row.subtitle = GLib.markup_escape_text(settings.get_string(key) || 'None chosen', -1));
    settings.connect(`changed::${key}`, sync);
    sync();
    const button = new Gtk.Button({label: 'Choose…', valign: Gtk.Align.CENTER});
    button.connect('clicked', () => {
        const filter = new Gtk.FileFilter({name: 'Pictures'});
        filter.add_pixbuf_formats();
        new Gtk.FileDialog({title, default_filter: filter}).open(window, null, (dialog, result) => {
            try {
                const path = dialog.open_finish(result)?.get_path();
                if (path)
                    settings.set_string(key, path);
            } catch (e) {
                if (!e.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED) && !e.matches(Gtk.DialogError, Gtk.DialogError.CANCELLED))
                    throw e;
            }
        });
    });
    row.add_suffix(button);
    row.activatable_widget = button;
    return track(settings, key, row);
}

function fontRow(settings, key, title) {
    const button = new Gtk.FontDialogButton({
        dialog: new Gtk.FontDialog(),
        valign: Gtk.Align.CENTER,
        use_font: true,
        font_desc: Pango.FontDescription.from_string(settings.get_string(key)),
    });
    button.connect('notify::font-desc', () => {
        const value = button.font_desc.to_string();
        if (value !== settings.get_string(key))
            settings.set_string(key, value);
    });
    const row = new Adw.ActionRow({title});
    row.add_suffix(button);
    row.activatable_widget = button;
    return track(settings, key, row);
}

function installedThemes() {
    const names = new Set();
    for (const dir of [`${GLib.get_user_data_dir()}/themes`, `${GLib.get_home_dir()}/.themes`,
        ...GLib.get_system_data_dirs().map(d => `${d}/themes`)]) {
        const file = Gio.File.new_for_path(dir);
        if (!file.query_exists(null))
            continue;
        const it = file.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        for (let info = it.next_file(null); info; info = it.next_file(null)) {
            const name = info.get_name();
            if (!name.startsWith('Super-G') && GLib.file_test(`${dir}/${name}/gtk-3.0`, GLib.FileTest.IS_DIR))
                names.add(name);
        }
    }
    return [['super-g', 'Super G'], ...[...names].sort().map(n => [n, n])];
}

// Tint, vibrancy and blur apply to the Custom thickness only.
function customGlass(settings, rows) {
    const sync = () => rows.forEach(r => (r.sensitive = settings.get_string('glass-material') === 'custom'));
    settings.connect('changed::glass-material', sync);
    sync();
    return rows;
}

function group(title, rows, description = '') {
    const g = new Adw.PreferencesGroup({title, description});
    rows.forEach(r => g.add(r));
    return g;
}

function page(title, icon, groups) {
    const p = new Adw.PreferencesPage({title, icon_name: icon, name: title.toLowerCase().replace(/ /g, '-')});
    groups.forEach(g => p.add(g));
    const keys = pageKeys;
    pageKeys = [];
    if (keys.length) {
        const button = new Gtk.Button({label: 'Reset this page to defaults', halign: Gtk.Align.CENTER,
            css_classes: ['destructive-action', 'pill']});
        button.connect('clicked', () => {
            const dialog = new Adw.AlertDialog({heading: `Reset ${title}?`,
                body: 'Every setting on this page goes back to its default.'});
            dialog.add_response('cancel', 'Cancel');
            dialog.add_response('reset', 'Reset');
            dialog.set_response_appearance('reset', Adw.ResponseAppearance.DESTRUCTIVE);
            dialog.connect('response', (_d, id) => {
                if (id === 'reset')
                    keys.forEach(([settings, key]) => settings.reset(key));
            });
            dialog.present(button.get_root());
        });
        const g = new Adw.PreferencesGroup();
        g.add(button);
        p.add(g);
    }
    return p;
}

export default class SuperGPrefs extends ExtensionPreferences {
    // This window shows the palette as soon as it's picked, like the shell;
    // other open GTK4 apps read their colours when they start.
    _liveColors(window, s) {
        const tokens = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${this.path}/tokens.json`)[1]));
        const provider = new Gtk.CssProvider();
        const display = Gdk.Display.get_default();
        Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_USER + 1);
        const apply = () => provider.load_from_string(gtk4Css(tokens, {
            palette: s.get_string('palette'), accent: s.get_string('accent'),
            windowButtons: s.get_string('window-buttons'), windowRadius: s.get_int('window-radius'),
            sidebarStyle: s.get_string('sidebar-style'), sidebarRadius: s.get_int('sidebar-radius'),
            sidebarAccentIcons: s.get_boolean('sidebar-accent-icons'), titleWeight: s.get_int('title-weight'),
        }));
        // A provider of our own doesn't follow the session's light or dark on
        // its own, unlike the user's gtk.css.
        const style = Adw.StyleManager.get_default();
        const scheme = () => {
            if ('prefers_color_scheme' in provider) {
                provider.prefers_color_scheme = style.dark
                    ? Gtk.InterfaceColorScheme.DARK : Gtk.InterfaceColorScheme.LIGHT;
            }
        };
        const styleId = style.connect('notify::dark', scheme);
        scheme();
        const id = s.connect('changed', apply);
        apply();
        window.connect('close-request', () => {
            s.disconnect(id);
            style.disconnect(styleId);
            Gtk.StyleContext.remove_provider_for_display(display, provider);
            return false;
        });
    }

    fillPreferencesWindow(window) {
        const s = this.getSettings();
        this._liveColors(window, s);
        window.set_default_size(720, 760);
        window.search_enabled = true;

        window.add(page('Appearance', 'preferences-desktop-appearance-symbolic', [
            group('Colors', [
                comboRow(s, 'palette', 'Palette', PALETTES),
                comboRow(s, 'accent', 'Accent color', ACCENTS),
            ]),
            group('Apps', [
                comboRow(s, 'gtk-theme-choice', 'GTK theme', installedThemes(),
                    {subtitle: 'Super G follows the palette. Any other installed theme replaces its colors and window buttons'}),
            ]),
            group('Windows', [
                comboRow(s, 'window-buttons', 'Window buttons', BUTTONS),
                spinRow(s, 'window-radius', 'Corner radius', {lower: 0, upper: 28, step: 1}),
                comboRow(s, 'shadow-style', 'Shadows', SHADOWS),
                comboRow(s, 'sidebar-style', 'Sidebar', SIDEBARS),
                spinRow(s, 'sidebar-radius', 'Sidebar corner radius', {lower: 6, upper: 24, step: 1}),
                switchRow(s, 'sidebar-accent-icons', 'Accent sidebar icons'),
                comboRow(s, 'title-weight', 'Title weight', WEIGHTS, {int: true}),
            ], 'Open apps pick up window changes after a restart.'),
            group('Glass', [
                comboRow(s, 'glass-style', 'Style', GLASS_STYLES, {subtitle: 'Liquid bends what is behind through a curved edge. Crystal adds a bright edge, reflections and calmer panels'}),
                comboRow(s, 'glass-tone', 'Tone', GLASS_TONES, {subtitle: 'Adaptive: dark glass, and menus, quick settings and banners over something bright turn light'}),
                ...forStyle(s, ['liquid', 'crystal'], [sliderRow(s, 'glass-clarity', 'Look', ['Clear', 'Tinted'])]),
                ...forStyle(s, ['crystal'], [
                    sliderRow(s, 'glass-reflection', 'Reflections', ['None', 'Strong']),
                    sliderRow(s, 'glass-depth', 'Depth', ['Flat', 'Thick']),
                    sliderRow(s, 'glass-light', 'Scene light', ['Off', 'Strong']),
                    switchRow(s, 'glass-glow', 'Glow under the pointer', 'On the dock and the quick settings controls'),
                    switchRow(s, 'glass-press', 'Give when pressed', 'Quick settings controls shrink a little under a click'),
                ]),
                switchRow(s, 'module-control', 'Floating quick settings', 'Each control its own piece of glass, after the macOS Control Center'),
                comboRow(s, 'control-center-width', 'Quick settings width', [['compact', 'Compact'], ['standard', 'Standard']]),
                comboRow(s, 'control-center-accent', 'Switched-on icons', [['blue', 'Blue'], ['accent', 'Accent color']]),
                ...forStyle(s, ['frosted'], [
                comboRow(s, 'glass-material', 'Thickness', GLASS_MATERIALS, {subtitle: 'How much the glass hides what is behind it'}),
                spinRow(s, 'glass-refraction', 'Edge refraction', {lower: 0, upper: 1, step: 0.05, digits: 2,
                    subtitle: 'How much the rim bends what is behind it'}),
                ...customGlass(s, [
                spinRow(s, 'glass-tint', 'Tint', {lower: 0, upper: 0.95, step: 0.05, digits: 2,
                    subtitle: 'How much palette colour the glass carries'}),
                spinRow(s, 'glass-saturation', 'Vibrancy', {lower: 0.5, upper: 2.5, step: 0.05, digits: 2}),
                spinRow(s, 'glass-blur', 'Blur', {lower: 8, upper: 120, step: 2}),
                ]),
                ]),
                switchRow(s, 'glass-overview', 'Blurred overview background'),
                switchRow(s, 'glass-folder-backdrop', 'Blur the grid behind folders', 'An open folder sits on a calm, blurred backdrop, as on Apple\'s'),
            ]),
            group('App icons', [
                comboRow(s, 'icon-shape', 'Shape', ICON_SHAPES, {subtitle: 'Every app icon takes one shape: squircle as Apple, circle as Google'}),
                comboRow(s, 'icon-plate', 'Plate colour', ICON_PLATES),
                spinRow(s, 'icon-scale', 'Icon size on the plate', {lower: 0.5, upper: 1, step: 0.02, digits: 2}),
                spinRow(s, 'app-grid-icon-size', 'App grid icon size', {lower: 0, upper: 128, step: 8,
                    subtitle: 'In the overview\'s app grid and folders; 0 keeps GNOME\'s'}),
                comboRow(s, 'folder-columns', 'Folder columns', [['auto', 'Automatic'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6'], ['7', '7']],
                    {subtitle: 'Automatic grows an open folder with the number of apps in it'}),
            ]),
            group('Apply to', [
                switchRow(s, 'theme-gtk', 'GTK apps', 'GTK4, libadwaita and GTK3 apps, including Flatpaks'),
                switchRow(s, 'theme-shell', 'Shell menus and popups', 'Quick settings, calendar, menus, dialogs, switchers'),
                switchRow(s, 'sync-system-accent', 'Match GNOME accent', 'For apps outside the theme, such as Chrome and Electron apps'),
            ]),
        ]));

        window.add(page('Top bar', 'view-continuous-symbolic', [
            group('Bar', [
                comboRow(s, 'panel-style', 'Style', PANEL_STYLES),
                comboRow(s, 'panel-height', 'Height', PANEL_HEIGHTS, {int: true}),
                switchRow(s, 'panel-glass', 'Glass', 'Live blur behind the bar'),
                switchRow(s, 'panel-menu-hover', 'Switch menus by hovering', 'While a menu is open, pointing at another item opens it; off, only a click does'),
                switchRow(s, 'panel-adaptive-solid', 'Color over windows', 'Adaptive style: take the window color while a window touches the bar. Off stays see-through'),
                comboRow(s, 'panel-status-style', 'Status icons', STATUS_STYLES),
                switchRow(s, 'hide-accessibility', 'Hide accessibility icon'),
            ]),
            group('Clock', [
                switchRow(s, 'clock-weekday', 'Weekday'),
                switchRow(s, 'clock-date', 'Date'),
                switchRow(s, 'clock-24h', '24-hour'),
            ]),
            group('Start-up', [
                switchRow(s, 'startup-desktop', 'Start on the desktop', 'Instead of the overview'),
            ]),
        ]));

        const lock = engineSettings(this.path, 'lockscreen');
        const dock = engineSettings(this.path, 'dock');
        const motion = engineSettings(this.path, 'dockmotion');
        if (dock && motion) {
            window.add(page('Dock', 'user-desktop-symbolic', [
                group('Icons', [
                    spinRow(dock, 'dash-max-icon-size', 'Icon size', {lower: 24, upper: 96, step: 1}),
                    switchRow(s, 'dock-magnify', 'Magnification', 'Icons grow under the pointer'),
                    switchRow(s, 'dock-launch-bounce', 'Bounce on launch', 'The icon hops while its app starts'),
                    switchRow(s, 'dock-new-apps', 'New apps in the dock', 'Newly installed apps also lead the dock while they\'re new'),
                    spinRow(s, 'dock-magnify-scale', 'Magnification size', {lower: 1.1, upper: 2.5, step: 0.05, digits: 2}),
                    spinRow(s, 'dock-magnify-reach', 'Magnification reach', {lower: 1, upper: 5, step: 0.1, digits: 1,
                        subtitle: 'Icons to each side that grow with the pointer'}),
                    invertedSwitch(dock, 'hide-tooltip', 'Labels', 'App name above the icon on hover'),
                    comboRow(dock, 'running-indicator-style', 'Running apps', INDICATORS),
                ]),
                group('App drawer', [
                    comboRow(s, 'app-drawer-style', 'Apps button opens', DRAWER_STYLES),
                    spinRow(s, 'app-drawer-columns', 'Columns', {lower: 4, upper: 10, step: 1}),
                    switchRow(s, 'drawer-new-apps', 'New apps section', 'Newly installed apps, first in the drawer'),
                    spinRow(s, 'new-apps-days', 'Days an app counts as new', {lower: 1, upper: 30, step: 1}),
                    switchRow(s, 'app-drawer-suggestions', 'Most-used apps first'),
                ]),
                group('Super key', [
                    comboRow(s, 'super-key-action', 'Press', SUPER_ACTIONS,
                        {subtitle: 'With "Dock, then app drawer", a dock already showing opens the drawer. Pressing again closes it'}),
                    comboRow(s, 'super-double-action', 'Double press', SUPER_ACTIONS,
                        {subtitle: 'Anything but Nothing makes a single press wait a moment, to tell them apart'}),
                    comboRow(s, 'super-hold-action', 'Hold', SUPER_ACTIONS,
                        {subtitle: 'Acts when you let go, so shortcuts like Super+A never trigger it'}),
                ]),
                group('Behaviour', [
                    comboRow(dock, 'dock-position', 'Position', DOCK_POSITIONS),
                    invertedSwitch(dock, 'dock-fixed', 'Auto-hide'),
                    switchRow(dock, 'intellihide', 'Hide only when a window overlaps'),
                    switchRow(dock, 'autohide-in-fullscreen', 'Show over full-screen windows', 'Push the pointer against the screen edge to bring it up'),
                    enumRow(dock, 'intellihide-mode', 'Windows that make it hide'),
                    enumRow(dock, 'click-action', 'Click on a running app'),
                    enumRow(dock, 'scroll-action', 'Scroll on an app'),
                    switchRow(dock, 'show-show-apps-button', 'Apps button'),
                    switchRow(dock, 'show-favorites', 'Pinned apps'),
                    switchRow(dock, 'show-running', 'Running apps'),
                    switchRow(dock, 'show-trash', 'Trash'),
                    switchRow(dock, 'show-mounts', 'Drives'),
                    switchRow(dock, 'show-windows-preview', 'Window previews'),
                    switchRow(dock, 'show-icons-notifications-counter', 'Notification badges'),
                    switchRow(dock, 'isolate-workspaces', 'Only apps on this workspace'),
                    switchRow(dock, 'isolate-monitors', 'Only apps on this monitor'),
                    switchRow(dock, 'multi-monitor', 'On every monitor'),
                    switchRow(dock, 'show-trash', 'Trash'),
                    switchRow(dock, 'show-mounts', 'Drives and mounts'),
                ]),
                group('Dragging files', [
                    switchRow(s, 'dock-drag-switch', 'Hold over an app to switch to it', 'Brings its window forward, so you can drop the files there'),
                    spinRow(s, 'dock-drag-delay', 'Hold time', {lower: 150, upper: 2000, step: 50, subtitle: 'Milliseconds'}),
                    switchRow(s, 'dock-drag-trash', 'Drop on the Trash', 'Moves the files to the Trash, where they can be restored'),
                ]),
                group('Motion', [
                    switchRow(motion, 'custom-launch-enabled', 'Launch animation'),
                    switchRow(motion, 'custom-press-enabled', 'Press animation'),
                    switchRow(motion, 'custom-attention-enabled', 'Attention animation', 'When an app needs you'),
                    spinRow(motion, 'custom-attention-cycles', 'Attention jumps', {lower: 1, upper: 10, step: 1,
                        subtitle: 'Jumps each time an app asks for you'}),
                    spinRow(motion, 'custom-attention-reminders', 'Attention reminders', {lower: 1, upper: 30, step: 1,
                        subtitle: 'Times the jumps repeat before the icon rests'}),
                ]),
            ]));
        }

        window.add(page('Fonts', 'font-x-generic-symbolic', [
            group('Fonts', [
                switchRow(s, 'manage-fonts', 'Manage system fonts'),
                fontRow(s, 'font-interface', 'Interface'),
                fontRow(s, 'font-document', 'Documents'),
                fontRow(s, 'font-monospace', 'Monospace'),
                spinRow(s, 'text-scaling', 'Text scaling', {lower: 0.5, upper: 3, step: 0.01, digits: 2}),
            ]),
        ]));

        window.add(page('Motion', 'media-playlist-repeat-symbolic', [
            group('Animations', [
                comboRow(s, 'motion-curve', 'Feel', CURVES),
                spinRow(s, 'animation-speed', 'Duration', {
                    lower: 0.5, upper: 2, step: 0.05, digits: 2,
                    subtitle: '1.00 is GNOME’s normal speed; higher is slower',
                }),
                switchRow(s, 'reduce-motion', 'Reduce motion', 'Shorter animations, fades instead of movement'),
            ]),
        ]));

        const windows = engineSettings(this.path, 'windows');
        const corners = engineSettings(this.path, 'corners');
        const gestures = engineSettings(this.path, 'gestures');
        const launcher = engineSettings(this.path, 'launcher');
        window.add(page('Windows', 'preferences-system-windows-symbolic', [
            group('Corners', [
                spinRow(corners, 'border-width', 'Border width', {lower: 0, upper: 4, step: 1}),
                switchRow(corners, 'keep-shadow-for-maximized-fullscreen', 'Shadow when maximized'),
            ]),
            group('Desktop', [
                switchRow(s, 'module-desktop', 'Click the desktop to show it', 'Windows slide aside; another click brings them back'),
            ]),
            group('Top bar title', [
                switchRow(windows, 'show-window-title', 'Focused window in the top bar'),
                switchRow(windows, 'show-window-title-icon', 'With its app icon'),
                switchRow(windows, 'show-window-subtitle', 'With the window name', 'Next to the app name'),
                switchRow(windows, 'show-tiling-title-menu', 'Tiling in its menu'),
            ]),
            group('Behaviour', [
                choiceRow(windows, 'minimize-to-dock', 'Minimize windows into',
                    ["The app's icon", 'Their own spot in the dock']),
                switchRow(windows, 'downloads-in-dock', 'Downloads stack in the dock'),
                switchRow(windows, 'move-window-to-new-workspace', 'Fullscreen windows get their own workspace'),
                switchRow(windows, 'focus-new-windows', 'Focus new windows'),
                switchRow(windows, 'hide-minimized-windows', 'Hide minimized windows in the overview'),
                switchRow(windows, 'reduce-window-animations', 'Shorter open and close animations'),
                switchRow(windows, 'transparent-move', 'See-through while moving'),
                switchRow(windows, 'overview-seamless-zoom', 'Seamless overview zoom'),
                switchRow(windows, 'battery-percentage', 'Battery percentage'),
                switchRow(windows, 'hide-keyboard-indicator', 'Hide the keyboard layout chip'),
            ]),
        ]));
        window.add(page('Touchpad', 'input-touchpad-symbolic', [
            group('Three fingers', [
                enumRow(gestures, 'horizontal-swipe-3-fingers-gesture', 'Swipe sideways'),
                enumRow(gestures, 'vertical-swipe-3-fingers-gesture', 'Swipe up and down'),
                enumRow(gestures, 'pinch-3-finger-gesture', 'Pinch'),
                enumRow(gestures, 'tap-3-finger-gesture', 'Tap'),
            ]),
            group('Four fingers', [
                enumRow(gestures, 'horizontal-swipe-4-fingers-gesture', 'Swipe sideways'),
                enumRow(gestures, 'vertical-swipe-4-fingers-gesture', 'Swipe up and down'),
                enumRow(gestures, 'pinch-4-finger-gesture', 'Pinch'),
                enumRow(gestures, 'tap-4-finger-gesture', 'Tap'),
            ]),
            group('Speed', [
                spinRow(gestures, 'touchpad-speed-scale', 'Swipe speed', {lower: 0.5, upper: 3, step: 0.1, digits: 1}),
                spinRow(gestures, 'touchpad-pinch-speed', 'Pinch speed', {lower: 0.5, upper: 3, step: 0.1, digits: 1}),
            ]),
        ]));
        window.add(page('Launcher', 'system-search-symbolic', [
            group('Search in', [
                switchRow(launcher, 'applications-search-enabled', 'Apps'),
                switchRow(launcher, 'windows-search-enabled', 'Open windows'),
                switchRow(launcher, 'files-search-enabled', 'Files and folders'),
                switchRow(launcher, 'clipboard-search-enabled', 'Clipboard history'),
                switchRow(launcher, 'calculator-search-enabled', 'Calculator'),
                switchRow(launcher, 'currency-search-enabled', 'Currency'),
                switchRow(launcher, 'weather-search-enabled', 'Weather'),
                switchRow(launcher, 'dictionary-search-enabled', 'Dictionary'),
                switchRow(launcher, 'web-search-enabled', 'The web'),
                switchRow(launcher, 'system-actions-search-enabled', 'System actions'),
            ]),
            group('Results', [
                spinRow(launcher, 'max-results', 'Results shown', {lower: 3, upper: 20, step: 1}),
                spinRow(launcher, 'bar-width', 'Width', {lower: 400, upper: 1200, step: 20}),
                switchRow(launcher, 'clipboard-monitor-enabled', 'Remember what I copy'),
            ]),
        ]));
        window.add(page('Lock screen', 'system-lock-screen-symbolic', [
            group('Style', [
                comboRow(lock, 'lockscreen-mode', 'Style', LOCK_STYLES,
                    {subtitle: 'Sonoma: a small password field at the bottom. Classic: in the middle, over a blurred wallpaper'}),
                ...forLockStyle(lock, 'wack', [
                    enumRow(lock, 'clock-animation', 'Clock animation'),
                    enumRow(lock, 'prompt-animation', 'Password field animation'),
                ]),
            ], 'Changes show the next time the screen locks.'),
            group('Clock', [
                comboRow(s, 'lock-clock-style', 'Digits', [['glass', 'Glass'], ['solid', 'Solid']],
                    {subtitle: 'Glass bends the wallpaper behind it, with the finish of the style under Appearance'}),
                spinRow(s, 'lock-clock-size', 'Size', {lower: 80, upper: 240, step: 4}),
                enumRow(lock, 'date-style', 'Date'),
            ]),
            group('Sign-in', [
                ...forLockStyle(lock, 'cupertino', [
                    switchRow(lock, 'cupertino-always-show-user', 'Always show the user',
                        'Notifications stay hidden until Shift+N'),
                    comboRow(lock, 'prompt-vibrancy', 'Password field', [['tonal', 'Tonal'], ['acrylic', 'Acrylic']],
                        {subtitle: 'Tonal takes a colour from the wallpaper, Acrylic a blurred piece of it'}),
                ]),
                switchRow(lock, 'cursor-blink', 'Blinking cursor in the password field'),
            ]),
            group('Message', [
                switchRow(lock, 'cupertino-lockscreen-message-enable', 'Show a message', 'For example, whom to call if the laptop is found'),
                entryRow(lock, 'cupertino-lockscreen-message-text', 'Message'),
            ]),
            group('Wallpaper', [
                switchRow(lock, 'lockscreen-wallpaper-enable', 'Its own wallpaper', 'Off: the desktop\'s'),
                imageRow(lock, 'lockscreen-wallpaper-path', 'Picture', window),
            ]),
            group('Screen and power', [
                switchRow(lock, 'enable-unblank', 'Keep the screen on', 'It stays on after locking, until the usual timeout'),
                switchRow(lock, 'unblank-on-ac-only', 'Only when plugged in'),
                switchRow(lock, 'esc-to-sleep', 'Escape suspends'),
            ]),
        ]));
        window.add(this._modulesPage(s));
        // Asked for by name, e.g. from the dock's menu.
        const opening = s.get_string('prefs-open-page');
        if (opening) {
            window.set_visible_page_name(opening);
            s.reset('prefs-open-page');
        }
    }

    _modulesPage(s) {
        const modules = new Adw.PreferencesGroup({title: 'Modules',
            description: 'Each module runs on its own. One that fails after a GNOME update is switched off without affecting the others.'});
        for (const [id, title, subtitle] of MODULES)
            modules.add(switchRow(s, `module-${id}`, title, subtitle));

        const broken = new Adw.PreferencesGroup({title: 'Switched off after an error'});
        const rows = [];
        const refresh = () => {
            rows.splice(0).forEach(r => broken.remove(r));
            const list = s.get_strv('broken-modules');
            broken.visible = list.length > 0;
            for (const id of list) {
                const row = new Adw.ActionRow({title: MODULES.find(m => m[0] === id)?.[1] ?? id,
                    subtitle: 'Check the system log for details'});
                const retry = new Gtk.Button({label: 'Turn back on', valign: Gtk.Align.CENTER});
                retry.connect('clicked', () => s.set_strv('broken-modules', s.get_strv('broken-modules').filter(m => m !== id)));
                row.add_suffix(retry);
                broken.add(row);
                rows.push(row);
            }
        };
        s.connect('changed::broken-modules', refresh);
        refresh();
        return page('Modules', 'application-x-addon-symbolic', [modules, broken]);
    }
}
