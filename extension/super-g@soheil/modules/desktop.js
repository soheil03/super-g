// SPDX-License-Identifier: GPL-3.0-or-later
// A click on the empty desktop slides every window aside, another one brings
// them back, as on macOS. The motion and its bookkeeping (a new window or a
// workspace switch ends it) are the touchpad engine's Show Desktop pinch; with
// that pinch in use, both share one state.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {adjustAnimationTime} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import {Module} from '../lib/module.js';
import {ShowDesktopExtension} from '../vendor/gestures/src/pinchGestures/showDesktop.js';

const SLIDE_MS = 320;
// Longer is GNOME's press and hold, which opens the desktop's menu.
const CLICK_MS = 450;
const CLICK_SLOP = 8;
// The second click of a double click doesn't undo the first.
const AGAIN_MS = 400;
// A desktop icon under a tap gets its highlight first.
const SETTLE_MS = 60;
// Let a press reach the pointer's state before reading it.
const LOOK_MS = 12;
// Desktop Icons NG keeps its empty window at alpha 1 of 255; a hovered or
// selected icon's box is far above.
const EMPTY_ALPHA = 8;
const HELD_KEYS = Clutter.ModifierType.SHIFT_MASK | Clutter.ModifierType.CONTROL_MASK |
    Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.MOD4_MASK;
const POPUPS = [Meta.WindowType.MENU, Meta.WindowType.DROPDOWN_MENU, Meta.WindowType.POPUP_MENU, Meta.WindowType.COMBO];

const isDesktop = win => win?.get_window_type() === Meta.WindowType.DESKTOP;

export default class DesktopModule extends Module {
    enable() {
        this._quietUntil = 0;
        this._down = false;
        this.connect(global.stage, 'captured-event', (_stage, event) => {
            const type = event.type();
            if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.BUTTON_RELEASE)
                return Clutter.EVENT_PROPAGATE;
            if (event.get_button() === Clutter.BUTTON_PRIMARY) {
                const [x, y] = event.get_coords();
                this._down = type === Clutter.EventType.BUTTON_PRESS;
                if (type === Clutter.EventType.BUTTON_PRESS)
                    this._press(x, y, event.get_state());
                else
                    this._release(x, y);
            }
            return Clutter.EVENT_PROPAGATE;
        });
        // Clicks on a window go straight to its app, unseen by the stage. One on
        // the desktop icons' window gives it the focus, so that's when to look at
        // the pointer, and from then on at each input while it keeps it.
        this._idle = global.backend.get_core_idle_monitor();
        this.connect(global.display, 'notify::focus-window', () => {
            const focus = global.display.focus_window;
            if (!isDesktop(focus)) {
                this._focus = focus ?? this._focus;
                return;
            }
            this._look();
            this._watch();
        });
        this._focus = global.display.focus_window;
        this._watch();
    }

    disable() {
        this.cleanup();
        if (this._watchId)
            this._idle.remove_watch(this._watchId);
        this._watchId = 0;
        // Nothing left hidden with no click to bring it back.
        if (this._used?._workspaceManagerState === 1)
            this._used._resetState();
        this._used = this._focus = this._back = null;
        this._own?.destroy();
        this._own = null;
    }

    /* ---------------------------------------------------- the click -- */

    _watch() {
        if (this._watchId || this.stopped || !isDesktop(global.display.focus_window))
            return;
        // Fires once, on the next input.
        this._watchId = this._idle.add_user_active_watch(() => this.guard(() => {
            this._watchId = 0;
            this._look();
            // Not restarted by each event, or a moving pointer would put it off.
            if (!this._timers.has('look'))
                this.later('look', LOOK_MS, () => this._look());
            this._watch();
        }));
    }

    _look() {
        const [x, y, state] = global.get_pointer();
        const down = !!(state & Clutter.ModifierType.BUTTON1_MASK);
        if (down === this._down)
            return;
        this._down = down;
        if (down)
            this._press(x, y, state);
        else
            this._release(x, y);
    }

    _press(x, y, state) {
        // Both ways of seeing a click can report the same one.
        if (this._pressed)
            return;
        const target = state & HELD_KEYS ? null : this._desktopAt(x, y);
        // A click that closes a menu does only that.
        const busy = Main.modalCount > 0 || Main.overview.visible || Main.sessionMode.isLocked ||
            global.get_window_actors().some(a => POPUPS.includes(a.meta_window?.get_window_type()));
        this._pressed = {x, y, time: Date.now(), target: busy ? null : target};
    }

    _release(x, y) {
        const press = this._pressed;
        this._pressed = null;
        const now = Date.now();
        if (!press?.target || now < this._quietUntil || now - press.time > CLICK_MS ||
            Math.hypot(x - press.x, y - press.y) > CLICK_SLOP || this._desktopAt(x, y) !== press.target)
            return;
        if (!(press.target instanceof Meta.WindowActor)) {
            this._toggle();
            return;
        }
        this.later('click', SETTLE_MS, () => {
            this._isEmpty(press.target, x, y)
                .then(empty => empty && !this.stopped && this.guard(() => this._toggle()))
                .catch(e => console.error('super-g: desktop click not read', e));
        });
    }

    // The wallpaper, or the window of the desktop icons over it.
    _desktopAt(x, y) {
        const walls = Main.layoutManager._bgManagers.map(manager => manager.backgroundActor);
        let actor = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        for (; actor; actor = actor.get_parent()) {
            if (walls.includes(actor) || (actor instanceof Meta.WindowActor && isDesktop(actor.meta_window)))
                return actor;
        }
        return null;
    }

    // Icons belong to another process; what it painted under the pointer tells.
    async _isEmpty(actor, x, y) {
        if (!actor.meta_window)
            return false;
        const content = actor.paint_to_content(new Mtk.Rectangle({x: Math.floor(x), y: Math.floor(y), width: 1, height: 1}));
        if (!content)
            return false;
        const stream = Gio.MemoryOutputStream.new_resizable();
        const pixbuf = await new Promise((resolve, reject) => {
            Shell.Screenshot.composite_to_stream(content.get_texture(), 0, 0, -1, -1, 1, null, 0, 0, 1, stream, (_o, result) => {
                try {
                    resolve(Shell.Screenshot.composite_to_stream_finish(result));
                } catch (e) {
                    reject(e);
                }
            });
        });
        return pixbuf.get_has_alpha() && pixbuf.get_pixels()[3] <= EMPTY_ALPHA;
    }

    /* -------------------------------------------------- the windows -- */

    get _motion() {
        const pinch = this.ext._active?.get('gestures')?.instance?._extensions?.find(e => e instanceof ShowDesktopExtension);
        if (pinch && !this._own?._minimizingWindows.length)
            return pinch;
        if (!this._own) {
            this._own = new ShowDesktopExtension([]);
            this._own.apply();
        }
        return this._own;
    }

    _toggle() {
        const motion = this._motion;
        const away = motion._workspaceManagerState === 1;
        // The click itself has already moved the focus to the desktop.
        const focus = this._focus;
        if (!away && !motion._getMinimizableWindows().length)
            return;
        this._used = motion;
        this._quietUntil = Date.now() + AGAIN_MS;
        motion.gestureBegin({confirmPinch() {}});
        motion.gestureUpdate(null, away ? 1 : 0);
        motion.gestureEnd(null, SLIDE_MS, away ? 0 : 1);
        if (!away) {
            this._back = focus;
            return;
        }
        const back = this._back;
        this._back = null;
        this.later('focus', adjustAnimationTime(SLIDE_MS) + SETTLE_MS, () => {
            if (back?.get_compositor_private() && !back.minimized && back.located_on_workspace(global.workspace_manager.get_active_workspace()))
                back.activate(global.get_current_time());
        });
    }
}
