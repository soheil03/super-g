// SPDX-License-Identifier: GPL-3.0-or-later
// Quick settings as floating glass, after macOS 27's Control Center: no panel,
// each control its own piece. GNOME's layout, controls and behaviour stay; its
// grid only gets a sheet of glass under each of them.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {QuickMenuToggle, QuickSlider, QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {Module} from '../lib/module.js';
import {GlassLayer, VEIL_FEATHER} from '../lib/glass.js';
import {GlassTouch} from '../lib/glassTouch.js';
import {GAP, LIGHT_ROOT, ROOT, controlCss} from '../lib/controlStyle.js';
import {LiveStylesheet} from '../lib/stylesheet.js';

// Corner radii before the squircle fit, which adds about a third and stops at
// half the height.
const PILL = 999;
const CARD = 20;
const BUILD_MS = 2500;
const RETRY_MS = 1000;
const READING_CLARITY = 0.3;

// GNOME's layout isn't exported, so this is made from the grid's own. It lays
// the controls out as ever, then puts each piece under its control: placed in
// the same pass, glass never trails what it carries.
let Layout = null;

function layoutFrom(grid) {
    const given = grid.layout_manager;
    Layout ??= GObject.registerClass({GTypeName: 'SuperGControlLayout'}, class SuperGControlLayout extends given.constructor {
        _controls() {
            return this._container.get_children().filter(c => !(c instanceof GlassLayer));
        }

        _getColSpan(_container, child) {
            return super._getColSpan(this._container, child);
        }

        _getMaxChildWidth(_container) {
            return super._getMaxChildWidth(this._controls());
        }

        _getRows(_container) {
            return super._getRows(this._controls());
        }

        vfunc_allocate(container, box) {
            super.vfunc_allocate(container, box);
            for (const child of container.get_children()) {
                if (child instanceof GlassLayer)
                    child.allocate(child.placeIn(container, box));
            }
        }
    });
    const layout = new Layout(given._overlay, {nColumns: given.nColumns});
    layout.set({rowSpacing: given.rowSpacing, columnSpacing: given.columnSpacing});
    return layout;
}

// Where a control lies in the grid (the system row's buttons sit two levels down),
// or on the stage, grid null.
function boxIn(grid, actor) {
    let [x, y] = [0, 0];
    for (let a = actor; a && a !== grid; a = a.get_parent()) {
        const {x1, y1} = a.get_allocation_box();
        x += x1;
        y += y1;
    }
    const {x1, y1, x2, y2} = actor.get_allocation_box();
    return new Clutter.ActorBox({x1: x, y1: y, x2: x + x2 - x1, y2: y + y2 - y1});
}

// The veil fades out round the controls, and wholly on screen: past its edge
// there are no pixels, and the blur drew a dark band there.
function veilBox(grid, box) {
    const at = boxIn(null, grid);
    const {x, width} = Main.layoutManager.primaryMonitor;
    return new Clutter.ActorBox({
        x1: Math.max(box.x1 - VEIL_FEATHER, x - at.x1), y1: box.y1 - VEIL_FEATHER / 4,
        x2: Math.min(box.x2 + VEIL_FEATHER, x + width - at.x1), y2: box.y2 + VEIL_FEATHER,
    });
}

export default class ControlModule extends Module {
    // Glass stops and starts with the dock, and this hangs off the glass.
    static needsDock = true;

    enable() {
        this._sheet = new LiveStylesheet('control');
        this._menu = Main.panel.statusArea.quickSettings.menu;
        const self = this;
        this._menu.open = function (...args) {
            self.guard(() => self._prepare());
            return Object.getPrototypeOf(this).open.call(this, ...args);
        };
        for (const key of ['control-center-accent', 'control-center-width', 'accent', 'palette', 'glass-style', 'glass-glow'])
            this.connect(this.settings, `changed::${key}`, () => this.later('sheet', 100, () => this._built && this._styleSheet()));
        // Ahead of the first click: dressing every control takes a while.
        this.later('build', BUILD_MS, () => this._prepare());
    }

    disable() {
        this.cleanup();
        delete this._menu.open;
        this._unbuild();
        this._sheet.clear();
    }

    get _glass() {
        return this.ext._active?.get('glass') ?? null;
    }

    // Before each opening: the glass module may have come, gone or restarted.
    _prepare() {
        if (!this._glass || !this._ready()) {
            this._unbuild();
            return;
        }
        if (!this._built)
            this._build();
        this._glass._ensureMenu(this._menu);
        this._glass.setPieces(this._menu._boxPointer, this._handle);
    }

    // GNOME adds its indicators asynchronously; background apps come last.
    _ready() {
        const quickSettings = Main.panel.statusArea.quickSettings;
        // Gone when the shell shuts down, which is before this module stops.
        if (!quickSettings)
            return false;
        if (quickSettings._system && quickSettings._backgroundApps)
            return true;
        this.later('build', RETRY_MS, () => this._prepare());
        return false;
    }

    _styleSheet() {
        const accent = this.settings.get_string('control-center-accent') === 'accent';
        // The light palette's accent: made to be read on white.
        this._sheet.set(controlCss({width: this.settings.get_string('control-center-width'),
            glow: this.settings.get_boolean('glass-glow') && this.settings.get_string('glass-style') === 'crystal',
            ...accent ? {glyph: this._glass._palette(false).accent} : {}}));
    }

    /* ---------------------------------------------------------- build -- */

    _build() {
        const grid = this._grid = this._menu._grid;
        this._built = true;
        // control → {glass, undo}
        this._pieces = new Map();
        this._touch = new GlassTouch(this.settings);
        this._style = this._glass._style;
        this._handle = {layers: () => this._layers(), setStyle: style => this._setStyle(style)};

        this._swapLayout(layoutFrom(grid));
        this._menu.actor.add_style_class_name(ROOT);
        this._styleSheet();

        this._veil = new GlassLayer({style: this._style, radius: PILL, shadow: false});
        this._veil.placeIn = veilBox;
        this._veil._fixedRadius = CARD * 2;
        grid.insert_child_at_index(this._veil, 0);

        this._row = Main.panel.statusArea.quickSettings._system._systemItem;
        const watch = [(_g, c) => c instanceof GlassLayer || this.later('sync', 0, () => this._built && this._sync()),
            (_g, c) => this.guard(() => this._drop(c, false))];
        for (const holder of [grid, this._row.child])
            holder.connectObject('child-added', watch[0], 'child-removed', watch[1], this);
        this._sync();
    }

    _unbuild() {
        if (!this._built)
            return;
        this._built = false;
        for (const holder of [this._grid, this._row.child])
            holder.disconnectObject(this);
        this._glass?.setPieces(this._menu._boxPointer, null);
        for (const control of [...this._pieces.keys()])
            this._drop(control, true);
        this._touch.destroy();
        this._veil.destroy();
        this._veil = null;
        this._menu.actor.remove_style_class_name(ROOT);
        this._menu.actor.remove_style_class_name(LIGHT_ROOT);
        this._sheet.clear();
        this._swapLayout(this._givenLayout);
        this._givenLayout = null;
    }

    // How many columns a control takes is kept by the layout, not the control.
    _swapLayout(next) {
        const grid = this._grid;
        const given = grid.layout_manager;
        const spans = grid.get_children().filter(c => !(c instanceof GlassLayer))
            .map(c => [c, given.get_child_meta(grid, c)?.columnSpan ?? 1]);
        this._givenLayout ??= given;
        grid.layout_manager = next;
        for (const [child, span] of spans)
            next.child_set_property(grid, child, 'column-span', span);
    }

    /* --------------------------------------------------------- pieces -- */

    _controls() {
        const buttons = this._row.child.get_children().filter(c => c instanceof St.Button);
        // GNOME's placeholder for submenus is a bare actor with no content.
        const items = this._grid.get_children().filter(c => c instanceof St.Widget && c !== this._row && !(c instanceof GlassLayer));
        return [...buttons, ...items];
    }

    _sync() {
        for (const control of this._controls().filter(c => !this._pieces.has(c)))
            this._pieces.set(control, this._dress(control));
        this._grid.layout_manager.layout_changed();
    }

    _dress(control) {
        const undo = [];
        const pill = control instanceof QuickToggle || control instanceof QuickMenuToggle || control instanceof QuickSlider || control instanceof St.Button;
        const glass = new GlassLayer({style: this._style, radius: pill ? PILL : CARD, smoothing: pill ? 0 : 0.5, host: this._veil});
        glass.placeIn = grid => boxIn(grid, control);
        // Over the veil, under every control.
        this._grid.insert_child_above(glass, this._veil);
        const shown = control.bind_property('visible', glass, 'visible', GObject.BindingFlags.SYNC_CREATE);
        undo.push(() => shown.unbind());

        // A badge is round only if it isn't stretched to the row's height.
        const toggle = control instanceof QuickMenuToggle ? control._box.get_first_child() : control;
        const icon = toggle instanceof QuickToggle ? toggle._icon : null;
        if (icon) {
            const {y_align: was} = icon;
            icon.y_align = Clutter.ActorAlign.CENTER;
            undo.push(() => (icon.y_align = was));
        }
        this._answer(control, toggle, glass, undo);
        const sheet = control.menu ? this._dressMenu(control.menu, undo) : null;
        return {glass, sheet, undo};
    }

    // What can be clicked glows under the pointer and gives when pressed.
    _answer(control, toggle, glass, undo) {
        if (control instanceof QuickSlider) {
            const {track_hover: was} = control;
            control.track_hover = true;
            undo.push(() => (control.track_hover = was));
            this._touch.watch(glass, {hover: [control]});
        } else if (toggle instanceof St.Button) {
            const hover = [toggle, control._menuButton].filter(Boolean);
            this._touch.watch(glass, {hover, button: toggle, flex: [control, glass]});
        } else {
            return;
        }
        undo.push(() => this._touch.unwatch(glass));
    }

    // A control's submenu is a piece too, GNOME's gap below the control.
    _dressMenu({actor, box}, undo) {
        const glass = new GlassLayer({style: this._readingStyle(), radius: CARD, host: this._veil});
        // St sets an actor's margins from its style.
        glass.style = `margin-top: ${GAP}px;`;
        actor.insert_child_at_index(glass, 0);
        const faded = box.bind_property('opacity', glass, 'opacity', GObject.BindingFlags.SYNC_CREATE);
        undo.push(() => {
            faded.unbind();
            glass.destroy();
        });
        return glass;
    }

    // alive: the control stays, and gets its own look back.
    _drop(control, alive) {
        const piece = this._pieces.get(control);
        if (!piece)
            return;
        this._pieces.delete(control);
        if (alive)
            piece.undo.forEach(fn => fn());
        piece.glass.destroy();
    }

    _layers() {
        return [this._veil, ...[...this._pieces.values()].flatMap(p => [p.glass, p.sheet])].filter(Boolean);
    }

    _setStyle(style) {
        // Pieces this small cast next to nothing on a Mac.
        this._style = {...style, shadowStyle: style.shadowStyle === 'none' ? 'none' : 'subtle'};
        if (style.lightText > 0.5)
            this._menu.actor.remove_style_class_name(LIGHT_ROOT);
        else
            this._menu.actor.add_style_class_name(LIGHT_ROOT);
        // The same veil under every style: the pieces show its one blurred copy.
        this._veil.setStyle({...this._style, liquid: true, veil: true});
        for (const {glass, sheet} of this._pieces.values()) {
            glass.setStyle(this._style);
            sheet?.setStyle(this._readingStyle());
        }
    }

    // Lists to read through: never at the clear end.
    _readingStyle() {
        return {...this._style, clarity: Math.max(this._style.clarity ?? 0, READING_CLARITY)};
    }
}
