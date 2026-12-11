// Frame timings for the app drawer against GNOME's overview. Body for EVAL:
//   CLONE=1 SHOTS=eval EVAL="$(cat tools/probe-drawer.js)" tools/shell-test.sh <sandbox> dark
// Per frame: CPU from before-update to after-paint, then the same plus a
// framebuffer finish, which waits for the GPU (total). Milliseconds.
const GLib = imports.gi.GLib;
const ext = Main.extensionManager.lookup('super-g@soheil').stateObj;
const drawer = ext._active.get('drawer');
const now = () => GLib.get_monotonic_time() / 1000;
const ROUNDS = Number(GLib.getenv('PROBE_ROUNDS') ?? 3);
await wait(6000);
pointer.stop();

function record() {
    const frames = [];
    let start = 0, paint = 0;
    const ids = [
        global.stage.connect('before-update', () => (start = now())),
        global.stage.connect('before-paint', () => (paint = now())),
        global.stage.connect('after-paint', (_s, view) => {
            const cpu = now() - start;
            view.get_framebuffer().finish();
            frames.push({at: start, cpu, paint: now() - paint, total: now() - start});
        }),
    ];
    return () => {
        ids.forEach(id => global.stage.disconnect(id));
        return frames;
    };
}

function summary(frames) {
    if (!frames.length)
        return {n: 0};
    const r = x => +x.toFixed(2);
    const sorted = k => frames.map(f => f[k]).sort((a, b) => a - b);
    const pct = (a, p) => r(a[Math.min(a.length - 1, Math.floor(a.length * p))]);
    const t = sorted('total'), c = sorted('cpu');
    const gaps = frames.slice(1).map((f, i) => f.at - frames[i].at);
    return {n: frames.length, cpuMed: pct(c, 0.5), cpuMax: r(c.at(-1)), totalMed: pct(t, 0.5),
        totalP90: pct(t, 0.9), totalMax: r(t.at(-1)), over8: t.filter(x => x > 8.3).length,
        maxGap: r(Math.max(0, ...gaps)), first3: frames.slice(0, 3).map(f => r(f.total))};
}

async function run(label, act, ms) {
    const stop = record();
    const t0 = now();
    act();
    const call = +(now() - t0).toFixed(2);
    await wait(ms);
    return {label, call, ...summary(stop())};
}

const out = [];
for (let round = 0; round < ROUNDS; round++) {
    out.push(await run('overview-show', () => Main.overview.show(), 900));
    out.push(await run('overview-hide', () => Main.overview.hide(), 900));
    out.push(await run('drawer-open', () => global.display.emit('overlay-key'), 700));
    await wait(300);
    out.push(await run('drawer-scroll', () => drawer._scrollBy(900, 0.17), 700));
    out.push(await run('drawer-type', () => drawer._entry.set_text('te'), 400));
    out.push(await run('drawer-clear', () => drawer._entry.set_text(''), 400));
    out.push(await run('drawer-close', () => drawer.close(), 500));
    await wait(500);
}
return out;
