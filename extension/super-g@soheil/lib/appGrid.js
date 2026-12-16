// SPDX-License-Identifier: GPL-3.0-or-later
// The app grid as Apple's: larger icons, folders drawn as one icon-sized plate
// holding a 3x3 preview (not a card the size of the whole tile), and folder
// dialogs sized to the grid they hold rather than GNOME's fixed 550 px.

import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// The plate's share of the icon box: the same as an app icon's plate.
export const PLATE_SHARE = 0.82;
// Corner radius as a part of the plate, per icon shape. CSS corners are
// circular, so the squircle gets the radius that matches its look.
const PLATE_RADIUS = {squircle: 0.27, circle: 0.5, rounded: 0.22, off: 0.24};
// Inside the plate: its padding and the gap between previews, as parts of it.
const PLATE_PAD = 0.1;
const PLATE_GAP = 0.04;
const PREVIEWS = 3;
// The folder dialog's grid: gaps between columns, and between one row's
// longest name and the next row's icons.
const FOLDER_GAP = 16;
const FOLDER_ROW_GAP = 10;
// GNOME's own folder page.
const FOLDER_SIDE = 3;
// Automatic columns: as many as keep the apps in GNOME's three rows on one
// page. A wider page, as macOS's, stays clear of the workspaces above.
const FOLDER_MOST_COLUMNS = 7;
// Each side's strip for the page arrow; GNOME takes a tenth of the page.
const ARROW_STRIP = 48;
// The least room round the dialog, for the top bar and the dock.
const FOLDER_MARGIN = 72;
const GNOME_DIALOG_SIZE = 550;
const PLATED = 'super-g-plated';

const appDisplay = () => Main.overview?._overview?.controls?._appDisplay ?? null;

// A folder plate at an app icon's size, and its previews' size.
export function folderGeometry(size, shape) {
    // Unshaped app icons fill their box; so does the folder then.
    const plate = Math.round(size * (shape === 'off' ? 1 : PLATE_SHARE));
    const pad = Math.round(plate * PLATE_PAD);
    const gap = Math.max(1, Math.round(plate * PLATE_GAP));
    const sub = Math.floor((plate - 2 * pad - (PREVIEWS - 1) * gap) / PREVIEWS);
    return {plate, pad, gap, sub};
}

export class AppGridLook {
    constructor(settings) {
        this._settings = settings;
        this._restore = [];
    }

    get iconSize() {
        const size = this._settings.get_int('app-grid-icon-size');
        if (size <= 0)
            return -1;
        // Unshaped icons fill their whole box, where plated ones fill
        // PLATE_SHARE of it: the same setting then drew them a fifth larger.
        return this._settings.get_string('icon-shape') === 'off' ? Math.round(size * PLATE_SHARE) : size;
    }

    enable() {
        const self = this;
        const viewProto = AppDisplay.FolderView.prototype;
        const origCreate = viewProto.createFolderIcon;
        viewProto.createFolderIcon = function (size, folderIcon) {
            try {
                return self._folderIcon(this, size, folderIcon);
            } catch (e) {
                console.error('super-g: folder icon failed', e);
                return origCreate.call(this, size, folderIcon);
            }
        };
        const origGrid = viewProto._createGrid;
        viewProto._createGrid = function () {
            const grid = origGrid.call(this);
            self._sizeFolderGrid(grid);
            return grid;
        };
        // The page's columns and rows follow the number of apps, and have to
        // be right before the apps are dealt out to pages.
        const origLoad = viewProto._loadApps;
        viewProto._loadApps = function () {
            const apps = origLoad.call(this);
            self._arrange(this, apps.length);
            return apps;
        };
        const dialogProto = AppDisplay.AppFolderDialog.prototype;
        const origPopup = dialogProto.popup;
        // Sized before the zoom reads the dialog's box, and again once shown:
        // a dialog opened for the first time has unstyled tiles until then.
        const size = dialog => {
            try {
                self._sizeDialog(dialog);
            } catch (e) {
                console.error('super-g: folder dialog size failed', e);
            }
        };
        dialogProto.popup = function (...args) {
            size(this);
            const result = origPopup.apply(this, args);
            size(this);
            // GNOME puts the keyboard on the pencil, which then looks pressed
            // in every folder. From the dialog, Tab still reaches it first.
            if (global.stage.key_focus === this._editButton)
                global.stage.set_key_focus(this);
            return result;
        };
        this._restore.push(() => {
            viewProto.createFolderIcon = origCreate;
            viewProto._createGrid = origGrid;
            viewProto._loadApps = origLoad;
            dialogProto.popup = origPopup;
        });
        this.apply();
    }

    disable() {
        this._restore.forEach(fn => fn());
        this._restore = [];
        this.apply(false);
    }

    // Grids built already take the size now; their folder icons are rebuilt.
    apply(on = true) {
        const display = appDisplay();
        if (!display)
            return;
        const size = on ? this.iconSize : -1;
        this._setGridSize(display._grid, size);
        for (const item of display._orderedItems ?? []) {
            if (!(item instanceof AppDisplay.FolderIcon))
                continue;
            this._setGridSize(item.view._grid, size);
            if (on) {
                this._tighten(item.view._grid);
            } else {
                item.remove_style_class_name(PLATED);
                this._loosen(item.view);
            }
            item.view._redisplay();
            item.icon?._createIconTexture?.(item.icon.iconSize);
            if (!on && item._dialog)
                item._dialog._viewBox.width = item._dialog._viewBox.height = GNOME_DIALOG_SIZE;
        }
    }

    _setGridSize(grid, size) {
        const layout = grid?.layoutManager;
        if (!layout || layout.fixedIconSize === size)
            return;
        layout.fixedIconSize = size;
        // adaptToSize returns early for a page size it has seen.
        layout._pageWidth = layout._pageHeight = -1;
        grid.queue_relayout();
    }

    _sizeFolderGrid(grid) {
        this._tighten(grid);
        this._setGridSize(grid, this.iconSize);
    }

    // IconGrid sets both gaps to half the icon size on every style change,
    // whatever the theme says: Apple's folders sit much closer. Off, GNOME's
    // own gap comes back with the next style change.
    _tighten(grid) {
        const layout = grid?.layoutManager;
        if (!layout)
            return;
        const set = () => {
            if (!this._restore.length)
                return;
            layout.column_spacing = FOLDER_GAP;
            layout.row_spacing = grid._superGRowSpacing ?? FOLDER_GAP;
        };
        if (!grid._superGTight) {
            grid._superGTight = true;
            grid.connect_after('style-changed', set);
        }
        set();
    }

    _columns(apps) {
        const chosen = Number(this._settings.get_string('folder-columns'));
        return chosen || Math.max(FOLDER_SIDE, Math.min(FOLDER_MOST_COLUMNS, Math.ceil(apps / FOLDER_SIDE)));
    }

    _arrange(view, apps) {
        const most = view._superGMost ?? {columns: Infinity, rows: Infinity};
        const columns = Math.min(this._columns(apps), most.columns);
        const rows = Math.min(FOLDER_SIDE, most.rows, Math.ceil(apps / columns));
        this._setPage(view._grid, columns, Math.max(1, rows));
        // Centred, the last row's second line of text would count for nothing.
        view._grid.layoutManager.page_valign = Clutter.ActorAlign.START;
        if (view._appGridLayout)
            view._appGridLayout._getIndicatorsWidth = () => ARROW_STRIP;
    }

    _setPage(grid, columns, rows) {
        const layout = grid.layoutManager;
        if (layout._fixedCols === columns && layout._fixedRows === rows)
            return;
        layout._fixedCols = layout.columns_per_page = columns;
        layout._fixedRows = layout.rows_per_page = rows;
        layout._pageWidth = layout._pageHeight = -1;
        grid.queue_relayout();
    }

    // Back to GNOME's own page.
    _loosen(view) {
        const layout = view._grid.layoutManager;
        this._setPage(view._grid, FOLDER_SIDE, FOLDER_SIDE);
        layout.page_valign = Clutter.ActorAlign.CENTER;
        layout.column_spacing = layout.row_spacing = Math.round(layout._iconSize * 0.5);
        delete view._grid._superGRowSpacing;
        delete view._superGMost;
        if (view._appGridLayout)
            delete view._appGridLayout._getIndicatorsWidth;
    }

    // GNOME fixes the dialog at 550 px whatever the icons. It now fits its
    // page: the tiles as the theme makes them, the arrows' strips, the title
    // and the dots.
    _sizeDialog(dialog) {
        const view = dialog._view;
        const grid = view?._grid;
        const tiles = grid?.get_children().filter(c => c.visible) ?? [];
        if (!tiles.length)
            return;
        const size = this.iconSize;
        for (const tile of tiles) {
            if (size > 0)
                tile.icon?.setIconSize?.(size);
            tile.ensure_style();
        }
        const layout = grid.layoutManager;
        layout._childrenMaxSize = -1;
        const cell = layout._getChildrenMaxSize();
        if (cell < Math.max(size, 0))
            return;
        // The grid's square cells leave room for one line of text; a name on
        // two ran into the icon below it.
        const tall = Math.max(cell, ...tiles.map(tile => tile.get_preferred_height(cell)[1]));
        grid._superGRowSpacing = tall - cell + FOLDER_ROW_GAP;
        this._tighten(grid);

        const gridNode = grid.get_theme_node();
        const pagePad = side => gridNode.get_length(`page-padding-${side}`);
        const [, header] = dialog._entryBox.get_preferred_height(-1);
        const [, dots] = view._pageIndicators?.get_preferred_height(-1) ?? [0, 0];
        const node = dialog._viewBox.get_theme_node();
        const around = pagePad('top') + pagePad('bottom') + header + dots + node.get_vertical_padding();
        const beside = 2 * ARROW_STRIP + pagePad('left') + pagePad('right') + node.get_horizontal_padding();
        const [stepX, stepY] = [cell + FOLDER_GAP, tall + FOLDER_ROW_GAP];

        // Fewer columns or rows, and more pages, on a screen too small for them.
        const monitor = Main.layoutManager.primaryMonitor;
        const fit = (length, rest, step, gap) => Math.max(1, Math.floor((length - 2 * FOLDER_MARGIN - rest + gap) / step));
        view._superGMost = {
            columns: fit(monitor.width, beside, stepX, FOLDER_GAP),
            rows: fit(monitor.height, around, stepY, FOLDER_ROW_GAP),
        };
        const page = () => `${layout._fixedCols}x${layout._fixedRows}`;
        const before = page();
        this._arrange(view, tiles.length);
        if (page() !== before)
            view._redisplay();
        dialog._viewBox.width = Math.ceil(layout._fixedCols * stepX - FOLDER_GAP + beside);
        dialog._viewBox.height = Math.ceil(layout._fixedRows * stepY - FOLDER_ROW_GAP + around);
    }

    // One plate the size of an app icon's, with up to nine previews in it.
    _folderIcon(view, size, folderIcon) {
        folderIcon?.add_style_class_name(PLATED);
        const shape = this._settings.get_string('icon-shape');
        const {plate, pad, gap, sub} = folderGeometry(size, shape);
        const layout = new Clutter.GridLayout({row_spacing: gap, column_spacing: gap});
        const inner = new St.Widget({
            style_class: 'super-g-folder-plate',
            layout_manager: layout,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            // St's width excludes the padding.
            style: `width: ${plate - 2 * pad}px; height: ${plate - 2 * pad}px; padding: ${pad}px; ` +
                `border-radius: ${Math.round(plate * (PLATE_RADIUS[shape] ?? PLATE_RADIUS.off))}px;`,
        });
        const rtl = inner.get_text_direction() === Clutter.TextDirection.RTL;
        const items = view._orderedItems ?? [];
        for (let i = 0; i < PREVIEWS * PREVIEWS && i < items.length; i++) {
            const bin = new St.Bin({style: `width: ${sub}px; height: ${sub}px;`});
            bin.child = items[i].app.create_icon_texture(sub);
            const column = i % PREVIEWS;
            layout.attach(bin, rtl ? PREVIEWS - 1 - column : column, Math.floor(i / PREVIEWS), 1, 1);
        }
        // App icons lay out at their plate's size too, so labels line up.
        return inner;
    }
}
