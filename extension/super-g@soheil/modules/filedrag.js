// SPDX-License-Identifier: GPL-3.0-or-later
// Files dragged from an app onto the dock. Held over a running app, they bring
// its window forward to be dropped in; let go on the Trash, they are trashed.
//
// Mutter tells the shell where such a drag is, never that it was dropped, and
// the drag's data is gone once it ends. So the file list is read as soon as the
// drag reaches the dock, and a drop is a drag that ended with the button up.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Module} from '../lib/module.js';

const URI_LIST = 'text/uri-list';
// How close to the screen's edge a drag brings a hidden dock up.
const EDGE = 2;
// Off the dock this long before it may hide, so a wobble doesn't lose it.
const LEAVE_MS = 250;
// The icon a drop would go to dims. Opacity, not an effect: those draw at the
// resting size and blur a magnified icon.
const TARGET_OPACITY = 150;

// Files on this computer (or mounted on it) in a text/uri-list. Links and
// pictures dragged from a web page aren't files to trash, and neither is the
// home folder or anything it sits in.
export function localFiles(list) {
    const home = GLib.get_home_dir();
    return list.split(/\r?\n/)
        .filter(line => line && !line.startsWith('#'))
        .map(uri => Gio.File.new_for_uri(uri))
        .filter(file => {
            const path = file.get_path();
            return path && path !== home && !home.startsWith(path === '/' ? path : `${path}/`);
        });
}

const trash = file => new Promise((resolve, reject) => {
    file.trash_async(GLib.PRIORITY_DEFAULT, null, (_f, result) => {
        try {
            resolve(file.trash_finish(result));
        } catch (e) {
            reject(e);
        }
    });
});

export default class FileDragModule extends Module {
    static needsDock = true;

    async enable() {
        const path = this.dock?.instance?.path;
        if (!path)
            return;
        this._dockExt = await import(`file://${path}/extension.js`);
        if (this.stopped)
            return;
        this._monitor = {
            dragMotion: event => {
                this.guard(() => this._motion(event));
                return DND.DragMotionResult.CONTINUE;
            },
        };
        this.connect(Main.xdndHandler, 'drag-begin', () => this._begin());
        this.connect(Main.xdndHandler, 'drag-end', () => this._end());
    }

    disable() {
        this._finish();
        this.cleanup();
    }

    _begin() {
        this._finish();
        this._dragging = true;
        DND.addDragMonitor(this._monitor);
    }

    _end() {
        const {_target: icon, _files: files, _held: held} = this;
        // Escape ends a drag with the button still down. A touch drag never has
        // one, so it can't be told from a cancelled one and trashes nothing.
        const dropped = held && !this._buttonDown();
        this._finish();
        if (dropped && icon?.app.isTrash && files)
            files.then(list => this._trash(list)).catch(e => console.error('super-g: trashing failed', e));
    }

    _finish() {
        if (!this._dragging)
            return;
        this._dragging = false;
        DND.removeDragMonitor(this._monitor);
        this._aim(null);
        this._leave();
        this._files = null;
        this._held = false;
    }

    _buttonDown() {
        return !!(global.get_pointer()[2] & Clutter.ModifierType.BUTTON1_MASK);
    }

    _motion({x, y, targetActor}) {
        this._held ||= this._buttonDown();
        const dock = this._dockAt(targetActor, x, y);
        if (dock)
            this._enter(dock);
        else if (this._over)
            this.later('leave', LEAVE_MS, () => this._leave());
        this._aim(dock ? this._iconAt(dock, targetActor) : null);
    }

    /* ------------------------------------------------------ the dock -- */

    _dockAt(actor, x, y) {
        return (this._dockExt.dockManager?._allDocks ?? []).find(dock =>
            (actor && dock.contains(actor)) || this._atEdge(dock, x, y)) ?? null;
    }

    // Past the dock on its side of the screen; for a hidden one, right at the edge.
    _atEdge(dock, x, y) {
        const monitor = Main.layoutManager.monitors[dock.monitorIndex];
        const bg = dock.dash?._background;
        if (!monitor || !bg?.mapped)
            return false;
        if (monitor.inFullscreen && !this._dockExt.dockManager.settings.autohideInFullscreen)
            return false;
        const [bx, by] = bg.get_transformed_position();
        const [bw, bh] = bg.get_transformed_size();
        const shown = this._over === dock;
        const beside = y >= by && y <= by + bh, along = x >= bx && x <= bx + bw;
        const [right, bottom] = [monitor.x + monitor.width, monitor.y + monitor.height];
        const onMonitor = x >= monitor.x && x < right && y >= monitor.y && y < bottom;
        switch (dock._position) {
        case St.Side.LEFT: return onMonitor && beside && x <= (shown ? bx : monitor.x + EDGE);
        case St.Side.RIGHT: return onMonitor && beside && x >= (shown ? bx + bw : right - 1 - EDGE);
        case St.Side.TOP: return onMonitor && along && y <= (shown ? by : monitor.y + EDGE);
        default: return onMonitor && along && y >= (shown ? by + bh : bottom - 1 - EDGE);
        }
    }

    _enter(dock) {
        if (this._timers.has('leave'))
            this._cancel('leave');
        if (this._over === dock)
            return;
        this._leave();
        this._over = dock;
        // What the dock does for a drag of its own: up, and up it stays. The
        // windows we raise would otherwise push it away from under the pointer.
        dock.dash.requiresVisibility = true;
        dock._onDragStart();
        this.dock.magnifier?.start(dock);
        this._files ??= this._read();
    }

    _leave() {
        this._cancel('leave');
        const dock = this._over;
        this._over = null;
        // Docks are rebuilt when monitors change, also in the middle of a drag.
        if (!dock || !this._dockExt.dockManager?._allDocks?.includes(dock))
            return;
        dock.dash.requiresVisibility = false;
        dock._onDragEnd();
    }

    _cancel(key) {
        if (this._timers.has(key))
            GLib.source_remove(this._timers.get(key));
        this._timers.delete(key);
    }

    /* ----------------------------------------------------- the icons -- */

    _iconAt(dock, actor) {
        for (; actor && actor !== dock; actor = actor.get_parent()) {
            if (actor.app && actor.getInterestingWindows)
                return actor;
        }
        return null;
    }

    _aim(icon) {
        if (icon === this._target)
            return;
        this._cancel('switch');
        if (this._target) {
            this._target.disconnect(this._targetGone);
            this._mark(this._target, false);
        }
        this._target = icon;
        if (!icon)
            return;
        this._targetGone = icon.connect('destroy', () => {
            this._cancel('switch');
            this._target = null;
        });
        if (icon.app.isTrash)
            this._aimAtTrash(icon);
        else if (this.settings.get_boolean('dock-drag-switch') && icon.getInterestingWindows().length)
            this._aimAtApp(icon);
    }

    _aimAtTrash(icon) {
        if (!this.settings.get_boolean('dock-drag-trash')) {
            this._files = null;
            return;
        }
        this._files ??= this._read();
        this._files.then(files => {
            if (files.length && this._target === icon)
                this._mark(icon, true);
        });
    }

    _aimAtApp(icon) {
        this._mark(icon, true);
        this.later('switch', this.settings.get_int('dock-drag-delay'), () => {
            const here = global.workspace_manager.get_active_workspace();
            const [win] = icon.getInterestingWindows().sort((a, b) =>
                b.located_on_workspace(here) - a.located_on_workspace(here) || b.get_user_time() - a.get_user_time());
            if (win)
                Main.activateWindow(win);
        });
    }

    _mark(icon, on) {
        const item = icon.get_parent();
        const art = icon.icon;
        if (art)
            art.opacity = on ? TARGET_OPACITY : 255;
        if (on)
            item?.showLabel?.();
        else
            item?.hideLabel?.();
    }

    /* ----------------------------------------------------- the files -- */

    _read() {
        const selection = global.display.get_selection();
        const type = Meta.SelectionType.SELECTION_DND;
        if (!selection.get_mimetypes(type).includes(URI_LIST))
            return Promise.resolve([]);
        return new Promise(resolve => {
            const stream = Gio.MemoryOutputStream.new_resizable();
            selection.transfer_async(type, URI_LIST, -1, stream, null, (_s, result) => {
                try {
                    selection.transfer_finish(result);
                    stream.close(null);
                    resolve(localFiles(new TextDecoder().decode(stream.steal_as_bytes().toArray())));
                } catch {
                    // The drag ended first, or its app didn't answer.
                    resolve([]);
                }
            });
        });
    }

    async _trash(files) {
        const failed = [];
        for (const file of files) {
            try {
                await trash(file);
            } catch (e) {
                failed.push([file.get_basename(), e.message]);
            }
        }
        if (!failed.length)
            return;
        const [[name, reason]] = failed;
        Main.notify(failed.length === 1 ? `“${name}” wasn't moved to the Trash` : `${failed.length} files weren't moved to the Trash`, reason);
    }
}
