// SPDX-License-Identifier: GPL-3.0-or-later
// How crystal glass answers the pointer: light gathers under it, and a control
// gives a little when pressed, glass and content together. It only watches:
// no event is consumed.

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {PRESS_SHRINK} from './glass.js';

const GLOW_IN_MS = 120;
const GLOW_OUT_MS = 250;
const PRESS_MS = 90;
const RELEASE_MS = 260;

export class GlassTouch {
    constructor(settings) {
        this._settings = settings;
        this._watched = new Map();
    }

    get _moves() {
        return St.Settings.get().enable_animations && !this._settings.get_boolean('reduce-motion');
    }

    // hover: actors that track it, any of which lights the layer. button: the one
    // whose press `flex` (the control, and its glass) answers.
    watch(layer, {hover, button = null, flex = []}) {
        const entry = {layer, hover, button, flex, over: false, timeline: null};
        this._watched.set(layer, entry);
        // On the actors, not the stage: an open menu's grab keeps motion from it.
        for (const actor of hover) {
            actor.connectObject('notify::hover', () => this._hovered(entry),
                'motion-event', (_a, event) => {
                    if (entry.over)
                        this._glowAt(entry, ...event.get_coords());
                    return Clutter.EVENT_PROPAGATE;
                }, layer);
        }
        if (button) {
            layer.pressable = true;
            for (const actor of flex)
                actor.set_pivot_point(0.5, 0.5);
            button.connectObject('notify::pressed', () => this._pressed(entry), layer);
        }
        // Closed under the pointer, it must not come back lit or shrunk.
        layer.connectObject('notify::mapped', () => layer.mapped || this._rest(entry),
            'destroy', () => this._forget(entry), this);
    }

    unwatch(layer) {
        const entry = this._watched.get(layer);
        if (!entry)
            return;
        this._rest(entry);
        this._forget(entry);
        layer.disconnectObject(this);
        for (const actor of new Set([...entry.hover, entry.button]))
            actor?.disconnectObject(layer);
    }

    destroy() {
        for (const layer of [...this._watched.keys()])
            this.unwatch(layer);
    }

    _forget(entry) {
        entry.timeline?.stop();
        entry.timeline = null;
        this._watched.delete(entry.layer);
    }

    _hovered(entry) {
        const over = entry.hover.some(actor => actor.hover) && entry.layer.mapped &&
            entry.layer._style.crystal && this._settings.get_boolean('glass-glow');
        if (over === entry.over)
            return;
        entry.over = over;
        if (over) {
            const [x, y] = global.get_pointer();
            this._glowAt(entry, x, y);
        }
        this._fade(entry, over ? 1 : 0);
    }

    _glowAt({layer}, x, y) {
        const [ok, lx, ly] = layer.transform_stage_point(x, y);
        if (ok)
            layer.setGlow(lx, ly, layer.glow.amount);
    }

    _fade(entry, to) {
        const {layer} = entry;
        entry.timeline?.stop();
        entry.timeline = null;
        const from = layer.glow.amount;
        const show = amount => layer.setGlow(layer.glow.x, layer.glow.y, amount);
        if (!this._moves || !layer.mapped) {
            show(to);
            return;
        }
        const timeline = entry.timeline = new Clutter.Timeline({actor: global.stage, duration: to ? GLOW_IN_MS : GLOW_OUT_MS});
        timeline.set_progress_mode(Clutter.AnimationMode.EASE_OUT_QUAD);
        timeline.connect('new-frame', () => show(from + (to - from) * timeline.get_progress()));
        timeline.connect('completed', () => {
            entry.timeline = null;
            show(to);
        });
        timeline.start();
    }

    _pressed({layer, button, flex}) {
        const down = button.pressed && this._moves && layer._style.crystal && this._settings.get_boolean('glass-press');
        const scale = down ? 1 - PRESS_SHRINK : 1;
        for (const actor of flex) {
            if (actor.scale_x === scale && !actor.get_transition('scale-x'))
                continue;
            // Back's overshoot is a tenth of the way: 0.3% of the control.
            actor.ease({
                scale_x: scale, scale_y: scale, duration: down ? PRESS_MS : RELEASE_MS,
                mode: down ? Clutter.AnimationMode.EASE_OUT_QUAD : Clutter.AnimationMode.EASE_OUT_BACK,
            });
        }
    }

    _rest(entry) {
        entry.over = false;
        entry.timeline?.stop();
        entry.timeline = null;
        entry.layer.setGlow(0, 0, 0);
        if (!entry.button)
            return;
        for (const actor of entry.flex) {
            actor.remove_transition('scale-x');
            actor.remove_transition('scale-y');
            actor.set_scale(1, 1);
        }
    }
}
