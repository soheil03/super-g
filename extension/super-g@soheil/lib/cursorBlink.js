// SPDX-License-Identifier: GPL-3.0-or-later
// A blinking text cursor in the shell's own text fields (the drawer's search,
// the overview's, the launcher, dialogs). St draws a solid one, whatever
// GNOME's cursor-blink setting says; this follows it, as GTK apps do.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const IFACE = 'org.gnome.desktop.interface';
// GTK's split of one blink: shown for two thirds of it.
const SHOWN = 2 / 3;

let settings = null;
let field = null;
let timer = 0;

function stopTimer() {
    if (timer)
        GLib.source_remove(timer);
    timer = 0;
}

// Solid while typing, then blinking: each change starts over from shown.
function restart() {
    stopTimer();
    if (!field)
        return;
    field.cursor_visible = true;
    if (settings.get_boolean('cursor-blink'))
        schedule(true);
}

function schedule(shown) {
    const period = settings.get_int('cursor-blink-time');
    timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.round(period * (shown ? SHOWN : 1 - SHOWN)), () => {
        timer = 0;
        // Hiding the cursor hides the selection too.
        const next = !shown || field.get_cursor_position() !== field.get_selection_bound();
        field.cursor_visible = next;
        schedule(next);
        return GLib.SOURCE_REMOVE;
    });
}

// St hides the cursor itself when a field loses the keyboard.
function release() {
    stopTimer();
    field?.disconnectObject(settings);
    field = null;
}

function follow() {
    const focus = global.stage.key_focus;
    if (focus === field)
        return;
    release();
    if (!(focus instanceof Clutter.Text) || !focus.editable)
        return;
    field = focus;
    field.connectObject('cursor-changed', restart, 'text-changed', restart, 'destroy', release, settings);
    restart();
}

export function enable() {
    settings = new Gio.Settings({schema_id: IFACE});
    settings.connectObject('changed::cursor-blink', restart, 'changed::cursor-blink-time', restart, settings);
    global.stage.connectObject('notify::key-focus', follow, settings);
    follow();
}

export function disable() {
    if (!settings)
        return;
    if (field)
        field.cursor_visible = true;
    release();
    global.stage.disconnectObject(settings);
    settings.disconnectObject(settings);
    settings = null;
}
