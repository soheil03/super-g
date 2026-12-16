// SPDX-License-Identifier: GPL-3.0-or-later
// Appearance: palette → GTK4/libadwaita CSS, a GTK3 theme on top of adw-gtk3,
// shell menu/popup CSS, fonts and animation speed. Replaces the old
// theme-sync script and Kiwi's GTK CSS.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {Module, moduleOn} from '../lib/module.js';
import * as Files from '../lib/files.js';
import * as Gen from '../lib/themeGen.js';
import * as NotificationStack from '../lib/notificationStack.js';
import * as CursorBlink from '../lib/cursorBlink.js';
import {shellDark, adaptiveTone} from '../lib/glass.js';

const UBUNTU_SHELL = 'org.gnome.shell.ubuntu';
const IFACE = 'org.gnome.desktop.interface';
// Settings that end up in gtk.css as colours and shapes.
const RESTART_KEYS = ['palette', 'accent', 'window-buttons', 'window-radius', 'sidebar-style', 'sidebar-radius', 'sidebar-accent-icons', 'title-weight'];
// How long a restarting app has to quit before we stop waiting for it.
const RESTART_WAIT_MS = 30000;
const THEME = 'Super-G';
const THEME_DARK = 'Super-G-dark';
// Earlier versions wrote a separate file and @imported it; snaps copy only
// gtk.css, so the CSS now lives inline in gtk.css.
const GTK4_FILE = `${Files.CONFIG}/gtk-4.0/super-g.css`;
const GTK4_MAIN = `${Files.CONFIG}/gtk-4.0/gtk.css`;
const ORIGINAL = `${Files.STATE}/original-settings.json`;
const SAVED_KEYS = [
    ['gtk-theme', 's'], ['accent-color', 's'], ['font-name', 's'],
    ['document-font-name', 's'], ['monospace-font-name', 's'], ['text-scaling-factor', 'd'],
];
// Closest GNOME accent for apps that only know the system accent enum.
const SYSTEM_ACCENT = {
    blue: 'blue', lavender: 'blue', slate: 'slate', teal: 'teal',
    sage: 'green', peach: 'orange', rose: 'pink',
};

export default class AppearanceModule extends Module {
    enable() {
        this._iface = new Gio.Settings({schema_id: IFACE});
        this._tokens = JSON.parse(Files.readText(`${this.ext.path}/tokens.json`));
        this._adwGtk3 = this._findAdwGtk3();
        this._shellSheet = null;
        this._shellSource = null;
        this._serial = 0;
        this._saveOriginal();

        this.connect(this.settings, 'changed', (_s, key) => {
            this.later('apply', 150, () => this._applyAll());
            if (RESTART_KEYS.includes(key))
                this.later('restart-note', 1800, () => {
                    // A nicety: failing here must never cost the user the theme.
                    try {
                        this._offerRestart();
                    } catch (e) {
                        console.error('super-g: restart offer failed', e);
                    }
                });
        });
        this.connect(this._iface, 'changed::color-scheme', () => this._applyAll());
        // Ubuntu's Appearance panel writes Yaru-* here; keep ours while active.
        this.connect(this._iface, 'changed::gtk-theme', () => {
            this.later('theme', 300, () => this._applyGtkTheme());
            // Other tools (Kiwi) rewrite gtk.css on theme changes too; if one
            // raced us and dropped our block, put it back.
            this.later('gtk-verify', 2000, () => this._applyGtk());
        });
        this.connect(St.ThemeContext.get_for_stage(global.stage), 'changed', () => {
            if (this._currentShellSource() !== this._shellSource)
                this.later('shell', 100, () => this._applyShell());
        });
        NotificationStack.enable();
        CursorBlink.enable();
        this._applyAll();
    }

    disable() {
        NotificationStack.disable();
        CursorBlink.disable();
        this.cleanup();
        this._syncShellScheme(false);
        this._unloadShell();
        if (!this.crashed) {
            Files.setManagedBlock(GTK4_MAIN, null);
            Files.remove(GTK4_FILE);
        }
        St.Settings.get().slow_down_factor = 1.0;
        // After a crash the theme stays until the next login retries the module.
        if (!this.crashed)
            this._restoreOriginal();
        this._iface = null;
    }

    // GTK4 reads gtk.css once, at start-up: its open windows keep the old
    // colours, whatever we write. Say so, and offer to restart just those
    // (they get a normal quit, so they can ask about unsaved work).
    _gtk4Apps() {
        const uses = pid => {
            try {
                return new TextDecoder().decode(GLib.file_get_contents(`/proc/${pid}/maps`)[1]).includes('libgtk-4');
            } catch {
                return false;
            }
        };
        return Shell.AppSystem.get_default().get_running().filter(app => {
            const win = app.get_windows()[0];
            return win && app.get_id() !== 'org.gnome.Shell.Extensions.desktop' && uses(win.get_pid());
        });
    }

    _offerRestart() {
        const apps = this._gtk4Apps();
        if (!apps.length)
            return;
        const source = MessageTray.getSystemSource();
        const notification = new MessageTray.Notification({source, title: 'New colors are ready',
            body: `${apps.map(a => a.get_name()).join(', ')} will show them after a restart.`});
        notification.addAction('Restart them', () => {
            for (const app of this._gtk4Apps()) {
                const pids = [...new Set(app.get_windows().map(w => w.get_pid()))];
                // A quit the user cancels (unsaved work) must not leave the app to
                // be killed and reopened whenever it's closed later on.
                const forget = () => {
                    if (id)
                        app.disconnect(id);
                    id = 0;
                };
                let id = app.connect('notify::state', () => {
                    if (app.state !== Shell.AppState.STOPPED)
                        return;
                    forget();
                    // Apps like Files live on as a service with no windows left,
                    // and a new window would come from the same old process.
                    pids.forEach(pid => GLib.spawn_command_line_async(`kill ${pid}`));
                    this.later(`restart-${app.get_id()}`, 400, () => app.activate());
                });
                this.later(`restart-wait-${app.get_id()}`, RESTART_WAIT_MS, forget);
                app.request_quit();
            }
        });
        source.addNotification(notification);
    }

    get _dark() {
        return this._iface.get_string('color-scheme') === 'prefer-dark';
    }

    _opts() {
        const s = this.settings;
        return {
            palette: s.get_string('palette'),
            accent: s.get_string('accent'),
            windowButtons: s.get_string('window-buttons'),
            windowRadius: s.get_int('window-radius'),
            sidebarStyle: s.get_string('sidebar-style'),
            sidebarRadius: s.get_int('sidebar-radius'),
            sidebarAccentIcons: s.get_boolean('sidebar-accent-icons'),
            titleWeight: s.get_int('title-weight'),
            glass: moduleOn(s, 'glass'),
            overviewGlass: moduleOn(s, 'glass') && s.get_boolean('glass-overview'),
            adaptive: adaptiveTone(s),
        };
    }

    _applyAll() {
        this._applyGtk();
        this._applyShell();
        this._applyFonts();
        this._applyMotion();
        this._applySystemAccent();
    }

    /* ---------------------------------------------------------- GTK -- */

    _applyGtk() {
        if (!this.settings.get_boolean('theme-gtk')) {
            Files.setManagedBlock(GTK4_MAIN, null);
            Files.remove(GTK4_FILE);
            this._setIface('gtk-theme', this._original()['gtk-theme'] ?? 'Adwaita');
            return;
        }
        const chosen = this._chosenTheme();
        if (chosen) {
            // Someone else's theme: GTK4 imports its stylesheet, if it ships one.
            const css = this._themeFile(chosen, 'gtk-4.0/gtk.css');
            Files.remove(GTK4_FILE);
            Files.setManagedBlock(GTK4_MAIN, css ? `@import url("file://${css}");` : null, {atEnd: true});
            this._setIface('gtk-theme', chosen);
            return;
        }
        const opts = this._opts();
        Files.remove(GTK4_FILE);
        Files.setManagedBlock(GTK4_MAIN, Gen.gtk4Css(this._tokens, opts, this._appFixes(4)).trim(), {atEnd: true});

        let gtk3Changed = false;
        if (this._adwGtk3) {
            for (const [name, dark] of [[THEME, false], [THEME_DARK, true]]) {
                const dir = `${Files.DATA}/themes/${name}`;
                const base = `${this._adwGtk3}${dark ? '-dark' : ''}/gtk-3.0/gtk.css`;
                const changed = Files.writeText(`${dir}/gtk-3.0/gtk.css`, Gen.gtk3Css(this._tokens, opts, dark, base, this._appFixes(3)));
                Files.writeText(`${dir}/index.theme`, Gen.gtkThemeIndex(name));
                gtk3Changed ||= changed && dark === this._dark;
            }
        }
        this._applyGtkTheme(gtk3Changed);
    }

    // An installed theme the user picked over the generated one, if any.
    _chosenTheme() {
        const choice = this.settings.get_string('gtk-theme-choice');
        return choice && choice !== 'super-g' ? choice : null;
    }

    _themeFile(name, file) {
        const dirs = [`${Files.DATA}/themes`, `${GLib.get_home_dir()}/.themes`,
            ...GLib.get_system_data_dirs().map(d => `${d}/themes`)];
        for (const dir of dirs) {
            const path = `${dir}/${name}/${file}`;
            if (GLib.file_test(path, GLib.FileTest.EXISTS))
                return path;
        }
        return null;
    }

    _applyGtkTheme(forceReload = false) {
        if (!this.settings.get_boolean('theme-gtk') || !this._adwGtk3)
            return;
        const chosen = this._chosenTheme();
        if (chosen) {
            this._setIface('gtk-theme', chosen);
            return;
        }
        const wanted = this._dark ? THEME_DARK : THEME;
        if (forceReload && this._iface.get_string('gtk-theme') === wanted) {
            // GTK3 only re-reads a theme when its name changes.
            this._setIface('gtk-theme', this._dark ? THEME : THEME_DARK);
            this.later('theme-reload', 50, () => this._setIface('gtk-theme', wanted));
            return;
        }
        this._setIface('gtk-theme', wanted);
    }

    // Kiwi's per-app fix-ups (Nautilus, Geary, menus...), inlined so snaps
    // and Flatpaks see them; its window-button rules are ours to decide.
    _appFixes(version) {
        const css = Files.readText(`${this.ext.path}/vendor/windows/css/fixes${version}.css`);
        return css ? Gen.withoutRules(css, ['windowcontrols', 'titlebutton']) : '';
    }

    _findAdwGtk3() {
        for (const dir of [`${Files.DATA}/themes`, `${Files.HOME}/.themes`, '/usr/share/themes']) {
            if (GLib.file_test(`${dir}/adw-gtk3/gtk-3.0/gtk.css`, GLib.FileTest.EXISTS))
                return `${dir}/adw-gtk3`;
        }
        console.warn('super-g: adw-gtk3 not found, GTK3 apps keep their theme');
        return null;
    }

    /* -------------------------------------------------------- Shell -- */

    // The session's theme (Yaru, Adwaita) is the default stylesheet; a
    // user-theme extension adds an application stylesheet on top; other
    // extensions add custom stylesheets. All of them may use the accent.
    _themeSheets() {
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        if (!theme)
            return [];
        // Not the ones our modules generate: they use no accent to mirror, and each
        // swap of one (the top bar, the dock) would rebuild this sheet for nothing.
        const custom = (theme.get_custom_stylesheets() ?? []).filter(f => !f.get_path()?.startsWith(`${Files.CACHE}/`) &&
            !f.equal(this._darkSheet ?? Gio.File.new_for_path('/')));
        return [theme.default_stylesheet, theme.application_stylesheet, ...custom].filter(Boolean);
    }

    // The shell theme's own dark variant (Yaru-dark, gnome-shell-dark.css), for
    // glass in 'wallpaper' tone while the system is light: our sheet styles the
    // surfaces, but dozens of details inside them (message headers, buttons,
    // switches) come from the theme and would stay grey on the dark glass.
    _darkVariant(sheets) {
        for (const f of sheets) {
            const uri = f.get_uri();
            const candidates = [];
            if (uri.includes('gnome-shell-light.css'))
                candidates.push(uri.replace('gnome-shell-light.css', 'gnome-shell-dark.css'));
            const named = uri.match(/^(.*\/theme\/)([^/]+)\/gnome-shell\.css$/);
            if (named && !named[2].endsWith('-dark'))
                candidates.push(`${named[1]}${named[2]}-dark/gnome-shell.css`);
            const found = candidates.map(u => Gio.File.new_for_uri(u)).find(c => c.query_exists(null));
            if (found)
                return found;
        }
        return null;
    }

    _currentShellSource() {
        return this._themeSheets().map(f => f.get_uri()).join(' ');
    }

    // True when the shell's own scheme does it (Ubuntu's org.gnome.shell.ubuntu
    // color-scheme). We only ever move it from 'default' to 'prefer-dark' and
    // back, remembering that we did, so a choice the user made stays theirs.
    _syncShellScheme(dark) {
        const source = Gio.SettingsSchemaSource.get_default();
        if (!source?.lookup(UBUNTU_SHELL, true)?.has_key('color-scheme'))
            return false;
        this._ubuntuShell ??= new Gio.Settings({schema_id: UBUNTU_SHELL});
        const current = this._ubuntuShell.get_string('color-scheme');
        const ours = this.settings.get_boolean('shell-scheme-set');
        if (dark && current === 'default') {
            this.settings.set_boolean('shell-scheme-set', true);
            this._ubuntuShell.set_string('color-scheme', 'prefer-dark');
        } else if (!dark && ours) {
            this.settings.set_boolean('shell-scheme-set', false);
            if (current === 'prefer-dark')
                this._ubuntuShell.set_string('color-scheme', 'default');
        }
        return dark && this._ubuntuShell.get_string('color-scheme') === 'prefer-dark';
    }

    _applyShell() {
        if (!this.settings.get_boolean('theme-shell')) {
            this._syncShellScheme(false);
            this._unloadShell();
            return;
        }
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        const sheets = this._themeSheets();
        this._shellSource = this._currentShellSource();
        const dark = shellDark(this.settings, this._iface);
        // Ubuntu can switch the shell alone to its dark theme; stacking the
        // dark variant over the light one doubled style matching for every
        // widget (a calendar open took 123 ms instead of 48: the jump).
        const wantDark = dark && !this._dark;
        const byScheme = this._syncShellScheme(wantDark);
        const variant = wantDark && !byScheme ? this._darkVariant(sheets) : null;
        const css = Gen.shellCss(this._tokens, this._opts(), dark, [...sheets, variant].filter(Boolean).map(f => Files.readFile(f)).join('\n'));
        // Every setting comes through here; reloading restyles the whole shell.
        if (this._shellSheet && css === this._shellCss && variant?.get_uri() === this._darkSheet?.get_uri())
            return;
        this._unloadShell();
        if (variant) {
            this._darkSheet = variant;
            theme.load_stylesheet(variant);
        }
        this._shellCss = css;
        // A fresh file name each time, so St never serves a cached sheet.
        const path = `${Files.CACHE}/shell-${GLib.get_monotonic_time()}-${this._serial++}.css`;
        Files.writeText(path, css);
        this._shellSheet = Gio.File.new_for_path(path);
        theme.load_stylesheet(this._shellSheet);
    }

    _unloadShell() {
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        if (this._darkSheet) {
            theme?.unload_stylesheet(this._darkSheet);
            this._darkSheet = null;
        }
        if (!this._shellSheet)
            return;
        theme?.unload_stylesheet(this._shellSheet);
        Files.remove(this._shellSheet.get_path());
        this._shellSheet = null;
    }

    /* ------------------------------------------------ Fonts, motion -- */

    _applyFonts() {
        if (!this.settings.get_boolean('manage-fonts'))
            return;
        this._setIface('font-name', this.settings.get_string('font-interface'));
        this._setIface('document-font-name', this.settings.get_string('font-document'));
        this._setIface('monospace-font-name', this.settings.get_string('font-monospace'));
        const scale = this.settings.get_double('text-scaling');
        if (Math.abs(this._iface.get_double('text-scaling-factor') - scale) > 0.001)
            this._iface.set_double('text-scaling-factor', scale);
    }

    _applyMotion() {
        const speed = this.settings.get_double('animation-speed');
        // Reduced motion keeps animations short; modules swap movement for fades.
        St.Settings.get().slow_down_factor = this.settings.get_boolean('reduce-motion') ? Math.min(speed, 0.7) : speed;
    }

    _applySystemAccent() {
        if (!this.settings.get_boolean('sync-system-accent'))
            return;
        const pal = this._tokens.palettes[this.settings.get_string('palette')];
        let key = this.settings.get_string('accent');
        if (key === 'auto' || !this._tokens.accents[key])
            key = pal?.defaultAccent ?? 'blue';
        this._setIface('accent-color', SYSTEM_ACCENT[key] ?? 'blue');
    }

    /* ------------------------------------------------ Saved settings -- */

    _setIface(key, value) {
        if (this._iface.get_string(key) !== value)
            this._iface.set_string(key, value);
    }

    _original() {
        const text = Files.readText(ORIGINAL);
        return text ? JSON.parse(text) : {};
    }

    _saveOriginal() {
        if (Files.readText(ORIGINAL))
            return;
        const saved = {};
        for (const [key, type] of SAVED_KEYS)
            saved[key] = type === 'd' ? this._iface.get_double(key) : this._iface.get_string(key);
        Files.writeText(ORIGINAL, JSON.stringify(saved, null, 2));
    }

    _restoreOriginal() {
        const saved = this._original();
        for (const [key, type] of SAVED_KEYS) {
            if (!(key in saved))
                continue;
            if (type === 'd')
                this._iface.set_double(key, saved[key]);
            else
                this._iface.set_string(key, saved[key]);
        }
        Files.remove(ORIGINAL);
    }
}
