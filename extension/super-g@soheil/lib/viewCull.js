// SPDX-License-Identifier: GPL-3.0-or-later
// Paints only the rows a scroll view shows. Offscreen passes (St's vfade, an
// opacity fade) aren't culled by Clutter, so every row of a long list was
// painted each frame: in the drawer, 690 actors for about 6 rows on screen.
// Rows outside the view get opacity 0, which Clutter skips at paint, while
// layout and keyboard focus see them as before.

// Past the view's edges: the fade and a focus ring reach a little outside.
const MARGIN = 48;

export class ViewCull {
    // rows(): the scroll child's rows, as [actor, y in the scroll child]. Read
    // their `allocation` property: get_allocation_box() on an actor waiting
    // for layout runs the whole stage's layout there and then (it made
    // clearing a search block for up to 34 ms).
    constructor(scroll, rows) {
        this._rows = rows;
        this._adjustment = scroll.vadjustment;
        this._ids = [
            this._adjustment.connect('notify::value', () => this.update()),
            this._adjustment.connect('changed', () => this.update()),
        ];
        this._paintId = 0;
    }

    // After a re-render the rows have no allocation yet: cull once layout ran,
    // before that frame paints.
    soon() {
        if (this._paintId)
            return;
        this._paintId = global.stage.connect('before-paint', () => {
            global.stage.disconnect(this._paintId);
            this._paintId = 0;
            this.update();
        });
    }

    update() {
        const {value, page_size: page} = this._adjustment;
        const top = value - MARGIN, bottom = value + page + MARGIN;
        for (const [actor, y] of this._rows()) {
            // Not laid out yet (no page): leave it painted.
            const opacity = !page || (y + actor.height >= top && y <= bottom) ? 255 : 0;
            if (actor.opacity !== opacity)
                actor.opacity = opacity;
        }
    }

    destroy() {
        this._ids.forEach(id => this._adjustment.disconnect(id));
        this._ids = [];
        if (this._paintId)
            global.stage.disconnect(this._paintId);
        this._paintId = 0;
    }
}
