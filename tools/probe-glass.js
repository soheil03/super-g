// Frame cost of the glass styles, every frame fully redrawn with quick settings
// open over the dock. Body for EVAL, as tools/probe-drawer.js:
//   CLONE=1 SHOTS=eval EVAL="$(cat tools/probe-glass.js)" tools/shell-test.sh <sandbox> dark
// Milliseconds from before-update to after-paint with the GPU finished.
const GLib = imports.gi.GLib;
const s = Main.extensionManager.lookup('super-g@soheil').stateObj._settings;
const now = () => GLib.get_monotonic_time() / 1000;
const FRAMES_MS = 2500;
await wait(6000);
Main.panel.statusArea.quickSettings.menu.open(); await wait(1200);
pointer.stop();

async function probe(style) {
    s.set_string('glass-style', style); await wait(900);
    const times = [];
    let start = 0;
    const ids = [
        global.stage.connect('before-update', () => (start = now())),
        global.stage.connect('after-paint', (_s, view) => {
            view.get_framebuffer().finish();
            times.push(now() - start);
            GLib.idle_add(GLib.PRIORITY_HIGH, () => {
                global.stage.queue_redraw();
                return GLib.SOURCE_REMOVE;
            });
        }),
    ];
    global.stage.queue_redraw();
    await wait(FRAMES_MS);
    ids.forEach(id => global.stage.disconnect(id));
    times.sort((a, b) => a - b);
    const pct = p => +times[Math.min(times.length - 1, Math.floor(times.length * p))]?.toFixed(2);
    return {style, n: times.length, med: pct(0.5), p90: pct(0.9), max: pct(1)};
}

const out = [];
for (const style of ['liquid', 'crystal', 'liquid', 'crystal', 'frosted'])
    out.push(await probe(style));
return {size: [global.stage.width, global.stage.height], out};
