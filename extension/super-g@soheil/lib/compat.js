// SPDX-License-Identifier: GPL-3.0-or-later
// GNOME 51 removed St.BoxLayout's `vertical` for `orientation`. Vendored
// engines still pass and set it; a missing construct property throws, a set
// one silently does nothing (a vertical dock laid out sideways). This maps
// it back while Super G runs, and only where the property is gone.

import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import {PopupMenu} from 'resource:///org/gnome/shell/ui/popupMenu.js';

// GNOME 51's PopupMenu.open() and close() take {animate}; 50's take a
// PopupAnimation. A number given to 51 reads as "animate".
const MENU_PARAMS = !!PopupMenu.prototype._getPopupAnimationFromParams;
export const menuAnimation = animate => (MENU_PARAMS
    ? {animate} : animate ? PopupAnimation.FULL : PopupAnimation.NONE);

const NEEDED = !St.BoxLayout.find_property('vertical');
const {VERTICAL, HORIZONTAL} = Clutter.Orientation;
const NAMES = ['_init', 'vertical', 'get_vertical', 'set_vertical'];
let saved = null;

export function installCompat() {
    if (!NEEDED || saved)
        return;
    const proto = St.BoxLayout.prototype;
    saved = NAMES.map(name => [name, Object.getOwnPropertyDescriptor(proto, name)]);
    const init = proto._init;
    proto._init = function (params, ...rest) {
        if (params && typeof params === 'object' && 'vertical' in params) {
            const {vertical, ...others} = params;
            params = {orientation: vertical ? VERTICAL : HORIZONTAL, ...others};
        }
        return init.call(this, params, ...rest);
    };
    Object.defineProperty(proto, 'vertical', {
        configurable: true,
        get() {
            return this.orientation === VERTICAL;
        },
        set(v) {
            this.orientation = v ? VERTICAL : HORIZONTAL;
        },
    });
    proto.get_vertical = function () {
        return this.vertical;
    };
    proto.set_vertical = function (v) {
        this.vertical = v;
    };
}

export function removeCompat() {
    if (!saved)
        return;
    const proto = St.BoxLayout.prototype;
    for (const [name, descriptor] of saved) {
        if (descriptor)
            Object.defineProperty(proto, name, descriptor);
        else
            delete proto[name];
    }
    saved = null;
}
