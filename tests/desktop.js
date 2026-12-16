// File drags on the dock (modules/filedrag.js) and clicks on the desktop
// (modules/desktop.js), with a real pointer and a real Wayland drag. Run with:
//   CLONE=1 SHOTS=eval EVAL="$(cat tests/desktop.js)" tools/shell-test.sh <sandbox> dark
// The sandbox must sit on the home folder's disk (e.g. ~/.cache/super-g-test):
// files elsewhere can't be trashed. <sandbox>/shots/eval.txt: `failed` must be empty.
const {Clutter, Gio, GLib, Meta, Shell} = imports.gi;
const ext = Main.extensionManager.lookup('super-g@soheil').stateObj;
const s = ext._settings, failed = [], notes = {};
const check = (what, ok, detail = null) => ok || failed.push({what, detail});
const until = async (ok, ms = 8000) => {
    for (let t = 0; t < ms && !ok(); t += 100)
        await wait(100);
    return ok();
};
const centre = a => {
    const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
    return [x + w / 2, y + h / 2];
};
const windows = () => global.get_window_actors().map(a => a.meta_window);
const titled = title => windows().find(w => w.title === title);
await wait(4000);
for (const key of ['module-filedrag', 'module-desktop', 'dock-drag-switch', 'dock-drag-trash'])
    s.reset(key);
s.reset('dock-drag-delay');

/* ------------------------------------------------------------- drags -- */
const {dockManager} = await import(`file://${ext._active.get('dock').instance.path}/extension.js`);
const dock = dockManager._allDocks[0];
const icons = () => {
    const found = [];
    const walk = a => (a.app && a.getInterestingWindows ? found.push(a) : a.get_children().forEach(walk));
    walk(dock);
    return found;
};
const trashIcon = () => icons().find(i => i.app.isTrash);
const dir = GLib.getenv('SANDBOX');
const files = ['plain.txt', 'two words ü.txt'].map(name => Gio.File.new_for_path(`${dir}/${name}`));
const create = () => files.forEach(f => f.replace_contents('x', null, false, 0, null));
create();
GLib.spawn_async(null, ['python3', `${GLib.getenv('ROOT')}/tests/dragsource.py`, ...files.map(f => f.get_path())], null, GLib.SpawnFlags.SEARCH_PATH, null);
check('drag source opens', await until(() => titled('drag source')));
const source = titled('drag source');
source.move_frame(false, 300, 200);
// Another app, behind it, to switch to.
const other = Shell.AppSystem.get_default().lookup_app('org.gnome.Nautilus.desktop');
other.activate();
await until(() => other.get_windows().length);
await wait(1500);
const otherWin = other.get_windows()[0];
source.activate(global.get_current_time());
await wait(700);

const keys = global.stage.context.get_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
const key = async k => {
    for (const state of [Clutter.KeyState.PRESSED, Clutter.KeyState.RELEASED]) {
        keys.notify_keyval(GLib.get_monotonic_time(), k, state);
        await wait(60);
    }
};
// From the source window to the screen's edge by the dock, then onto the icon.
const dragTo = async icon => {
    const r = source.get_frame_rect(), [x0, y0] = [r.x + r.width / 2, r.y + r.height / 2];
    const monitor = Main.layoutManager.monitors[dock.monitorIndex];
    await pointer.move(x0, y0);
    await pointer.press();
    const [ix, iy] = centre(icon());
    const side = dock._position; // St.Side: top, right, bottom, left
    const edge = [[ix, monitor.y], [monitor.x + monitor.width - 1, iy], [ix, monitor.y + monitor.height - 1], [monitor.x, iy]][side];
    await pointer.glide(x0, y0, ...edge, 500);
    await wait(700);
    await pointer.glide(...edge, ...centre(icon()), 200);
    await wait(150);
};
const drag = ext._active.get('filedrag');
check('running', drag && ext._active.get('desktop'), s.get_strv('broken-modules'));

await dragTo(trashIcon);
await wait(300);
check('the dock is up for the drag', dock.dockState === 2 || dock._slider.slideX === 1, [dock.dockState, dock._slider.slideX]);
check('the Trash is the target', drag._target?.app.isTrash);
check('and is marked', drag._target?.icon.opacity < 255);
await shot('drag-trash');
await key(Clutter.KEY_Escape);
await wait(500);
await pointer.release();
await wait(800);
check('Escape trashes nothing', files.every(f => f.query_exists(null)));

await dragTo(trashIcon);
await pointer.release();
await until(() => !files.some(f => f.query_exists(null)), 3000);
check('a drop trashes the files', !files.some(f => f.query_exists(null)));
const bin = Gio.File.new_for_path(`${GLib.get_user_data_dir()}/Trash/files`);
check('into the Trash, not gone', files.every(f => bin.get_child(f.get_basename()).query_exists(null)));
check('nothing left marked', !drag._target && !drag._over && trashIcon().icon.opacity === 255);

create();
s.set_boolean('dock-drag-trash', false);
await dragTo(trashIcon);
await pointer.release();
await wait(800);
check('switched off, it trashes nothing', files.every(f => f.query_exists(null)));
s.reset('dock-drag-trash');

const otherIcon = () => icons().find(i => i.app === other);
source.activate(global.get_current_time());
await wait(500);
await dragTo(otherIcon);
check('not at once', global.display.focus_window !== otherWin);
await wait(900);
await shot('drag-switch');
check('holding over an app brings its window forward', global.display.focus_window === otherWin, global.display.focus_window?.title);
check('the dock stays', !!drag._over && dock._slider.slideX === 1);
await pointer.glide(...centre(otherIcon()), 800, 450, 300);
await key(Clutter.KEY_Escape);
await pointer.release();
otherWin.minimize();
await wait(800);
source.activate(global.get_current_time());
await wait(300);
await dragTo(otherIcon);
await wait(900);
check('a minimized one too', !otherWin.minimized && global.display.focus_window === otherWin);
await key(Clutter.KEY_Escape);
await pointer.release();
await wait(500);

const {localFiles} = await import(`file://${ext.path}/modules/filedrag.js`);
const home = GLib.get_home_dir();
check('only local files, never home', JSON.stringify(localFiles(['# c', 'https://example.org/a.png', `file://${home}`, 'file:///', 'file:///home', 'trash:///x', `file://${home}/a%20b`, ''].join('\r\n')).map(f => f.get_path())) === JSON.stringify([`${home}/a b`]));

/* ----------------------------------------------------------- desktop -- */
const isDesktop = w => w?.get_window_type() === Meta.WindowType.DESKTOP;
const hidden = () => source.minimized && otherWin.minimized;
const shown = () => !source.minimized && !otherWin.minimized;
otherWin.unmaximize?.();
otherWin.move_resize_frame(false, 500, 150, 600, 450);
source.activate(global.get_current_time());
await wait(800);
const spot = [1250, 800];
const run = async label => {
    source.activate(global.get_current_time());
    await wait(500);
    await pointer.click(...spot);
    await wait(120);
    await shot(`desktop-${label}-moving`);
    await wait(900);
    check(`${label}: a click moves the windows aside`, hidden(), [source.minimized, otherWin.minimized]);
    notes[`${label} focus while away`] = global.display.focus_window?.title ?? null;
    await shot(`desktop-${label}`);
    await pointer.click(...spot);
    await wait(1200);
    check(`${label}: another brings them back`, shown(), [source.minimized, otherWin.minimized]);
    check(`${label}: with the same one focused`, global.display.focus_window === source, global.display.focus_window?.title);
    await shot(`desktop-${label}-back`);
    // A double click is one click.
    await pointer.move(...spot);
    for (let i = 0; i < 2; i++) {
        await pointer.press();
        await pointer.release();
    }
    await wait(1000);
    check(`${label}: a double click doesn't undo itself`, hidden());
    await pointer.click(...spot);
    await wait(1200);
    check(`${label}: back again`, shown());
    // A drag over the desktop selects icons.
    await pointer.move(...spot);
    await pointer.press();
    await pointer.glide(...spot, spot[0] - 60, spot[1] + 60, 200);
    await pointer.release();
    await wait(900);
    check(`${label}: a drag doesn't count`, shown());
    await pointer.click(...spot, Clutter.BUTTON_SECONDARY);
    await wait(700);
    await pointer.click(spot[0] - 180, spot[1]);
    await wait(900);
    check(`${label}: a click that closes a menu doesn't count`, shown());
    const r = source.get_frame_rect();
    await pointer.click(r.x + 30, r.y + r.height - 30);
    await wait(600);
    check(`${label}: a click on a window doesn't count`, shown());
};
const DING = 'ding@rastersoft.com';
if (Main.extensionManager.lookup(DING)) {
    const desk = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
    check('the sandbox has its own Desktop', desk.startsWith(dir), desk);
    Gio.File.new_for_path(`${desk}/icon.txt`).replace_contents('x', null, false, 0, null);
    Main.extensionManager.enableExtension(DING);
    check('desktop icons run', await until(() => windows().some(isDesktop), 10000));
    await wait(3000);
    await run('icons');
    // Icons fill up from a corner, the top right one in the copied settings.
    const win = windows().find(isDesktop).get_frame_rect();
    await pointer.click(win.x + win.width - 70, win.y + 60);
    await wait(900);
    await shot('desktop-icon-click');
    check('a click on an icon only selects it', shown());
    await pointer.click(...spot);
    await wait(1000);
    check('then the empty desktop still works', hidden());
    await pointer.click(...spot);
    await wait(1200);
    check('and back', shown());
    Main.extensionManager.disableExtension(DING);
    await until(() => !windows().some(isDesktop));
    await wait(500);
}
await run('wallpaper');
s.set_boolean('module-desktop', false);
await wait(500);
await pointer.click(...spot);
await wait(800);
check('switched off, a click does nothing', shown());
s.set_boolean('module-desktop', true);
await wait(500);
await pointer.click(...spot);
await wait(900);
check('on again', hidden());
s.set_boolean('module-desktop', false);
await wait(800);
check('switching it off brings the windows back', shown());
s.reset('module-desktop');
check('no module broke', !s.get_strv('broken-modules').length, s.get_strv('broken-modules'));
return {failed, notes};
