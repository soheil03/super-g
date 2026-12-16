// App folders (lib/appGrid.js) and the blinking text cursor (lib/cursorBlink.js). Run with:
//   CLONE=1 SHOTS=eval EVAL="$(cat tests/folders.js)" tools/shell-test.sh <sandbox> dark
// Then read <sandbox>/shots/eval.txt: `failed` must be empty.
const {Gio, GLib, Clutter} = imports.gi;
const ext = Main.extensionManager.lookup('super-g@soheil').stateObj;
const s = ext._settings;
const failed = [];
const check = (what, ok, detail = null) => ok || failed.push({what, detail});
const box = a => [...a.get_transformed_position(), ...a.get_transformed_size()];
const centre = a => { const [x, y, w, h] = box(a); return [x + w / 2, y + h / 2]; };
const keyboard = global.stage.context.get_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
const key = async k => { for (const state of [1, 0]) { keyboard.notify_keyval(GLib.get_monotonic_time(), k, state); await wait(30); } await wait(250); };
await wait(5000);

// Folders of every size the page has to follow.
const installed = Gio.AppInfo.get_all().filter(a => a.should_show()).map(a => a.get_id());
const favourites = global.settings.get_strv('favorite-apps');
const ids = installed.filter(id => !favourites.includes(id) && imports.gi.Shell.AppSystem.get_default().lookup_app(id));
const list = new Gio.Settings({schema_id: 'org.gnome.desktop.app-folders'});
const sizes = [1, 5, 9, 12, 20, 30].filter(n => n <= ids.length);
for (const n of sizes) {
    const folder = new Gio.Settings({schema_id: 'org.gnome.desktop.app-folders.folder',
        path: `/org/gnome/desktop/app-folders/folders/T${n}/`});
    folder.set_string('name', `T${n}`);
    folder.set_strv('apps', ids.slice(0, n));
}
list.set_strv('folder-children', sizes.map(n => `T${n}`)); await wait(1500);
Main.overview.showApps(); await wait(2000);
const display = Main.overview._overview.controls._appDisplay;
const find = n => display._folderIcons.find(f => f.name === `T${n}`);
const open = async n => {
    const icon = find(n);
    display.goToPage(display._grid.getItemPosition(icon)[0], false); await wait(300);
    icon.open(); await wait(1100);
    return icon._dialog;
};
const shut = async dialog => { dialog.popdown(); await wait(600); };

const verify = (name, dialog, n) => {
    const grid = dialog._view._grid, layout = grid.layoutManager;
    const [columns, rows] = [layout.columnsPerPage, layout.rowsPerPage];
    check(`${name}: pages`, grid.nPages === Math.ceil(n / (columns * rows)), [grid.nPages, columns, rows]);
    const order = Array.from({length: grid.nPages}, (_, p) => grid.getItemsAtPage(p)).flat();
    check(`${name}: all apps, in order`, order.length === n &&
        order.every((item, i) => item === dialog._view._orderedItems[i]), order.length);
    const first = grid.getItemsAtPage(0).map(tile => ({tile: box(tile), icon: box(tile.icon), label: box(tile.icon.label)}));
    const [bx, by, bw, bh] = box(dialog._viewBox);
    first.forEach((t, i) => {
        const [x, y, w, h] = t.tile;
        check(`${name}: tile ${i} inside the panel`, x >= bx && y >= by && x + w <= bx + bw + 1 && y + h <= by + bh + 1, [t.tile, [bx, by, bw, bh]]);
        check(`${name}: tile ${i} level with its row`, Math.abs(t.icon[1] - first[i - i % columns].icon[1]) < 1);
        const below = first[i + columns];
        check(`${name}: name ${i} clear of the row below`, !below || t.label[1] + t.label[3] <= below.icon[1], [t.label, below?.icon]);
    });
    const centreX = first.length >= columns ? (first[0].tile[0] + first[columns - 1].tile[0] + first[0].tile[2]) / 2 : null;
    check(`${name}: centred`, centreX === null || Math.abs(centreX - (bx + bw / 2)) < 1.5, [centreX, bx + bw / 2]);
    const {primaryMonitor: m} = Main.layoutManager;
    check(`${name}: on the screen`, bx >= m.x && by >= m.y && bx + bw <= m.x + m.width && by + bh <= m.y + m.height, [bx, by, bw, bh]);
    return `${columns}x${rows}`;
};
const pages = {};
for (const n of sizes) {
    const dialog = await open(n);
    pages[n] = verify(`${n} apps`, dialog, n);
    await shot(`folder-${n}`);
    await shut(dialog);
}

// Chosen columns, live, and the page arrow with a real pointer.
const many = sizes.at(-1);
for (const columns of ['3', '7', '4']) {
    s.set_string('folder-columns', columns); await wait(700);
    const dialog = await open(many);
    check(`${columns} columns chosen`, dialog._view._grid.layoutManager.columnsPerPage === Number(columns));
    verify(`${columns} columns`, dialog, many);
    if (dialog._view._grid.nPages > 1) {
        await pointer.click(...centre(dialog._view._nextPageArrow)); await wait(900);
        check(`${columns} columns: the arrow turns the page`, dialog._view._grid.currentPage === 1, dialog._view._grid.currentPage);
        await shot(`page-2-of-${columns}`);
        dialog._view.goToPage(0, false);
    }
    await shut(dialog);
}
s.reset('folder-columns'); await wait(700);

// The keyboard: nothing looks pressed, Tab reaches the pencil, Escape closes.
let dialog = await open(5);
check('no focus on the pencil', global.stage.key_focus === dialog, String(global.stage.key_focus));
await key(Clutter.KEY_Tab);
check('Tab goes into the folder', dialog.contains(global.stage.key_focus) && global.stage.key_focus !== dialog, String(global.stage.key_focus));
dialog._editButton.checked = true; await wait(500);
check('renaming takes the keyboard', global.stage.key_focus === dialog._entry.clutter_text);
dialog._editButton.checked = false; await wait(500);
await key(Clutter.KEY_Escape); await wait(700);
check('Escape closes the folder', !dialog.visible);

// The shade behind a folder stays on the primary monitor when it moves.
const shade = ext._active.get('glass')._folders.get(dialog)?.wash;
const {primaryMonitor: m} = Main.layoutManager;
check('the shade covers the monitor', shade && shade.x === m.x && shade.y === m.y && shade.width === m.width && shade.height === m.height,
    [shade?.x, shade?.y, shade?.width, shade?.height]);

// Off: GNOME's 3x3 page; on again: ours.
s.set_boolean('module-icons', false); await wait(1200);
const theirs = find(many).view;
check('off: GNOME\'s page', theirs._grid.layoutManager.columnsPerPage === 3 && theirs._grid.layoutManager.rowsPerPage === 3 &&
    theirs._grid.nPages === Math.ceil(many / 9) && !Object.hasOwn(theirs._appGridLayout, '_getIndicatorsWidth'), theirs._grid.nPages);
dialog = await open(many); await shot('off'); await shut(dialog);
s.set_boolean('module-icons', true); await wait(1500);
dialog = await open(many); verify('on again', dialog, many); await shut(dialog);
Main.overview.hide(); await wait(1000);

// The cursor: blinks while idle, solid while typing or with a selection.
const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
iface.set_boolean('cursor-blink', true); iface.set_int('cursor-blink-time', 600);
const watch = async (text, ms) => { let n = 0; const id = text.connect('notify::cursor-visible', () => n++); await wait(ms); text.disconnect(id); return n; };
s.set_string('app-drawer-style', 'dock-popup'); await wait(500);
const drawer = ext._active.get('drawer');
const dock = drawer._dockExt.dockManager.mainDock;
drawer.open(dock, dock.dash._showAppsIcon.toggleButton); await wait(700);
const text = drawer._entry.clutter_text;
check('drawer search has the keyboard', global.stage.key_focus === text);
let n = await watch(text, 1900);
check('blinks', n >= 4 && n <= 8, n);
text.set_text('abc'); text.set_selection(0, 3); await wait(700);
check('a selection stays', await watch(text, 900) === 0 && text.cursor_visible);
text.set_text('');
iface.set_boolean('cursor-blink', false); await wait(100);
check('GNOME\'s switch stops it', await watch(text, 900) === 0 && text.cursor_visible);
iface.set_boolean('cursor-blink', true);
drawer.close(); await wait(700);
check('no blinking once closed', await watch(text, 900) === 0 && !text.cursor_visible);
iface.reset('cursor-blink-time');
check('nothing broke', !s.get_strv('broken-modules').length, s.get_strv('broken-modules'));
return {failed, pages};
