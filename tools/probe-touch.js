// Frame cost of crystal while the pointer glides over the dock and quick
// settings, frames drawn at rest, and every frame fully redrawn. Body for EVAL:
//   CLONE=1 VIRTUAL_MONITOR=2400x1600 SHOTS=eval EVAL="$(cat tools/probe-touch.js)" tools/shell-test.sh <sandbox> dark
// Milliseconds from before-update to after-paint with the GPU finished.
const GLib = imports.gi.GLib;
const ext = Main.extensionManager.lookup('super-g@soheil').stateObj, s = ext._settings;
const now = () => GLib.get_monotonic_time() / 1000;
await wait(6000); s.set_string('glass-style', 'crystal'); await wait(900);
const quick = Main.panel.statusArea.quickSettings.menu;
async function probe(name, during) {
    const times = []; let start = 0;
    const ids = [global.stage.connect('before-update', () => (start = now())),
        global.stage.connect('after-paint', (_s, view) => { view.get_framebuffer().finish(); times.push(now() - start); })];
    await during();
    ids.forEach(id => global.stage.disconnect(id)); times.sort((a, b) => a - b);
    return {name, n: times.length, med: +times[times.length>>1]?.toFixed(2), p90: +times[Math.floor(times.length*.9)]?.toFixed(2), sum: Math.round(times.reduce((a,b)=>a+b,0))};
}
const full = async () => { const id = global.stage.connect('after-paint', () => { GLib.idle_add(GLib.PRIORITY_HIGH, () => { global.stage.queue_redraw(); return false; }); }); global.stage.queue_redraw(); await wait(2500); global.stage.disconnect(id); };
const out = [];
const dock = [...ext._active.get('glass')._docks.values()][0];
const [dx, dy] = dock.get_transformed_position();
await pointer.glide(600, 500, dx + 60, dy + 40, 300);
out.push(await probe('dock glide', () => pointer.glide(dx + 60, dy + 40, dx + dock.width - 60, dy + 40, 2000)));
await pointer.move(400, 400); await wait(900);
quick.open(); await wait(1200);
const c = ext._active.get('control');
const [x, y] = c._veil.get_transformed_position(), [w, h] = c._veil.get_transformed_size();
out.push(await probe('quick glide', async () => { await pointer.glide(x + 50, y + 130, x + w - 60, y + 130, 1000); await pointer.glide(x + w - 60, y + 200, x + 50, y + 200, 1000); }));
await pointer.move(400, 700); await wait(500); pointer.stop(); await wait(500);
out.push(await probe('idle', () => wait(2000)));
out.push(await probe('full', full));
return out;
