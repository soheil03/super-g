// Crystal's light and its answer to the pointer. Run with:
//   CLONE=1 VIRTUAL_MONITOR=1800x1200 WALLPAPER=<bright on the left, dark on the right> SHOTS=eval EVAL="$(cat tests/light.js)" tools/shell-test.sh <sandbox> dark
// Then read <sandbox>/shots/eval.txt: 'failed' must be empty.
const GLib = imports.gi.GLib;
const ext = Main.extensionManager.lookup('super-g@soheil').stateObj;
const s = ext._settings;
const {lightIn, fallOn, edgeAxis} = await import('file://' + ext.path + '/lib/sceneLight.js');
const failed = [];
const check = (name, ok, got = null) => ok || failed.push([name, got]);
const near = (a, b, by = 0.001) => Math.abs(a - b) <= by;

// The maths, on made-up screens.
const COLS = 24, ROWS = 16;
const cells = at => Array.from({length: COLS * ROWS}, (_, i) => at((i % COLS + 0.5) / COLS, (Math.floor(i / COLS) + 0.5) / ROWS));
const even = lightIn(cells(() => [0.4, 0.4, 0.4]), COLS, ROWS);
check('an even screen has no light', even[5] === 0, even);
const black = lightIn(cells(() => [0, 0, 0]), COLS, ROWS);
check('nor has a black one', black[5] === 0 && black.every(Number.isFinite), black);
const left = lightIn(cells(x => (x < 0.2 ? [1, 0.6, 0.2] : [0.05, 0.05, 0.05])), COLS, ROWS);
check('a bright left side is the light', left[0] < 0.2 && near(left[1], 0.5, 0.01) && left[5] > 0.9 && left[2] === 1 && left[4] < 0.3, left);
const screen = {x: 100, y: 0, width: 1800, height: 1200};
const fall = fallOn(left, screen, 1500, 600);
check('it falls from there', fall.x < -0.99 && near(Math.hypot(fall.x, fall.y), 1), fall);
check('no direction right under it', fallOn(left, screen, 100 + left[0] * 1800, left[1] * 1200) === null);
const [ax, ay] = edgeAxis(-1, 1);
check('the axis turns 35 degrees at most', near(Math.atan2(-ax, -ay) * 180 / Math.PI, 35, 0.01), [ax, ay]);
check('and none with the setting at 0', edgeAxis(-1, 0).every((v, i) => near(v, [0, -1][i])));

await wait(6500);
s.set_string('glass-style', 'crystal');
s.set_double('glass-light', 0.6); s.set_boolean('glass-glow', true); s.set_boolean('glass-press', true);
await wait(1200);
const glass = ext._active.get('glass');
const dock = [...glass._docks.values()][0], dash = [...glass._docks.keys()][0].dash;
const sun = () => dock.uniforms.sun;
check('the dock is lit from the left', sun().sun > 0.3 && sun().sun_x < 0 && sun().axis_x < 0, sun());
s.set_double('glass-light', 0); await wait(600);
check('off: the edge as measured on macOS', sun().sun === 0 && sun().axis_x === 0 && sun().axis_y === -1, sun());
s.set_double('glass-light', 0.6); await wait(600);
s.set_string('glass-style', 'liquid');
// Restyling waits for settings to settle, longer on a busy machine.
let waited = 0;
for (; sun() && waited < 4000; waited += 100)
    await wait(100);
check('liquid has none of it', !sun(), sun());
s.set_string('glass-style', 'crystal'); await wait(900);
check('the icons keep their shadows', dash._boxContainer.clip_to_view === false);

// Every panel turns light where the Control Center does, not only the latter.
const date = Main.panel.statusArea.dateMenu.menu;
glass._ensureMenu(date);
const {glass: panel} = glass._menus.get(date._boxPointer);
s.set_string('glass-tone', 'adaptive'); await wait(400);
const turns = x => {
    glass._tone(panel, date.actor, {x, y: 550, width: 200, height: 200});
    return glass._light.has(panel);
};
check('a panel over the light turns light', turns(120));
check('and dark away from it', !turns(1500));

const centre = a => {
    const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
    return [x + w / 2, y + h / 2];
};
const [dx, dy] = dock.get_transformed_position();
await pointer.glide(dx + 40, dy - 200, dx + 40, dy + dock.height / 2); await wait(400);
check('the dock glows under the pointer', dock.glow.amount === 1 && near(dock.glow.x, 40, 60), dock.glow);
await shot('dock-glow');
// A resting pointer: once the wave settles nothing may redraw. The magnifier's own.
await pointer.move(500, 500); await wait(900);
check('and stops when it leaves', dock.glow.amount === 0, dock.glow);

const menu = Main.panel.statusArea.quickSettings.menu;
menu.open(); await wait(1200);
const control = ext._active.get('control');
// Only ever this one: its setting is the sandbox's. Wi-Fi, Bluetooth and power
// reach the machine's own services over the system bus.
const [item, {glass: piece}] = [...control._pieces].find(([i]) => i.title === 'Dark Style');
const toggle = item;
const [cx, cy] = centre(item);
await pointer.glide(cx - 300, cy, cx - 50, cy); await wait(300);
check('a control glows where the pointer is', piece.glow.amount === 1 && near(piece.glow.x, piece.width / 2 - 50, 2), piece.glow);
await shot('control-glow');
await pointer.press(); await wait(200);
check('pressed, it gives', toggle.pressed && near(item.scale_x, 0.97) && near(piece.scale_x, 0.97), [toggle.pressed, item.scale_x, piece.scale_x]);
const press = piece._liveEffect._uv.at(-6);
check('and its lens deepens', near(press, 1, 0.02), press);
await shot('control-press');
await pointer.move(300, 700); await wait(100);
await pointer.release(); await wait(600);
check('let go outside, it springs back', item.scale_x === 1 && piece.scale_x === 1 && !item.get_transition('scale-x'), item.scale_x);
if (!menu.isOpen) {
    menu.open(); await wait(1200);
}
s.set_boolean('glass-press', false);
await pointer.move(cx - 50, cy); await pointer.press(); await wait(200);
check('off: it stays put', item.scale_x === 1, item.scale_x);
await pointer.move(300, 700); await pointer.release(); await wait(400);
s.set_boolean('glass-press', true);
if (!menu.isOpen) {
    menu.open(); await wait(1200);
}

// Resting on a control: no frames at all.
await pointer.move(cx - 50, cy); await wait(900);
pointer.stop(); await wait(600);
let frames = 0;
const id = global.stage.connect('before-update', () => frames++);
await wait(2000);
global.stage.disconnect(id);
check('a resting pointer draws nothing', frames <= 4, frames);
menu.close(); await wait(500);
check('closed, it is dark and whole', piece.glow.amount === 0 && item.scale_x === 1, piece.glow);
return {failed, frames, waited, sun: sun(), light: glass._sceneLight._lights};
