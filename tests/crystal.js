// The crystal glass style. Run with:
//   VIRTUAL_MONITOR=2400x1600 SHOTS=eval EVAL="$(cat tests/crystal.js)" tools/shell-test.sh <sandbox> dark
// Then read <sandbox>/shots/eval.txt: `failed` must be empty.
const ext = Main.extensionManager.lookup('super-g@soheil').stateObj;
const s = ext._settings;
const {liquidTone, liquidFrost} = await import(`file://${ext.path}/lib/glass.js`);
const failed = [];
const check = (name, ok, got) => ok || failed.push(`${name}: ${JSON.stringify(got)}`);
const CHROME = 80, SIZES = [120, 200, 400];

for (const clarity of [0, 0.3, 1]) {
    for (const small of SIZES) {
        // Dark glass over white is the worst case for white text. The bleed is
        // solved for, so the total over white is the band's own white.
        const dark = liquidTone(true, clarity, small, 0, false, true);
        const contrast = 1.05 / (Math.max(dark.white, 0) ** 2.2 + 0.05);
        check(`white text at ${clarity}/${small}`, contrast >= 4.5, contrast);
        const light = liquidTone(false, clarity, small, 0, false, true);
        const onBlack = (light.black ** 2.2 + 0.05) / 0.05;
        check(`black text at ${clarity}/${small}`, onBlack >= 4.5, onBlack);
        const frost = liquidFrost(clarity, small, 0, false, true);
        check(`frost hides text at ${clarity}/${small}`, frost >= 10, frost);
    }
    check(`chrome tone as liquid at ${clarity}`, JSON.stringify(liquidTone(true, clarity, CHROME, 0, true, true)) ===
        JSON.stringify(liquidTone(true, clarity, CHROME, 0, true, false)), clarity);
    check(`chrome frost as liquid at ${clarity}`, liquidFrost(clarity, CHROME, 0, true, true) ===
        liquidFrost(clarity, CHROME, 0, true, false), clarity);
}

// Styles switch live, and only crystal turns its uniforms on.
// The calendar: quick settings has a piece for each control instead.
const menu = Main.panel.statusArea.dateMenu.menu;
menu.open(); await wait(600);
const glass = () => ext._active.get('glass')._menus.get(menu._boxPointer).glass.uniforms;
const seen = {};
for (const style of ['liquid', 'crystal', 'frosted', 'crystal']) {
    s.set_string('glass-style', style); await wait(500);
    const t = glass().tone;
    seen[style] = {crystal: t?.crystal ?? null, mirror: t?.mirror ?? null, shade: t?.shade ?? null};
}
check('crystal on', seen.crystal.crystal === 1 && seen.crystal.mirror > 0 && seen.crystal.shade > 0, seen);
check('liquid untouched', seen.liquid.crystal === 0 && seen.liquid.mirror === 0 && seen.liquid.shade === 0, seen);
check('frosted has no tone', seen.frosted.crystal === null, seen);
s.set_double('glass-reflection', 0); s.set_double('glass-depth', 0); await wait(400);
check('both off at 0', glass().tone.mirror === 0 && glass().tone.shade === 0, glass().tone);
menu.close(); await wait(400);

// At a fractional scale the edge is smoothed over one of the screen's pixels,
// not a logical one, and the box lands on whole ones.
const {GLib, Gio} = imports.gi;
const call = (method, args) => new Promise((resolve, reject) => Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig',
    '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', method, args, null, 0, -1, null, (bus, res) => {
        try {
            resolve(bus.call_finish(res));
        } catch (e) {
            reject(e);
        }
    }));
const [serial, [[[connector], [mode]]]] = (await call('GetCurrentState', null)).deepUnpack();
const fractional = mode[5].find(v => v % 1 > 0.01);
check('a fractional scale to test', fractional, mode[5]);
await call('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',
    [serial, 1, [[0, 0, fractional, 0, true, [[connector, mode[0], {}]]]], {}]));
await wait(2500);
menu.open(); await wait(1200);
const near = (a, b) => Math.abs(a - b) < 0.001;
const sharp = (name, layer) => {
    const uv = layer._liveEffect._uv;
    check(`${name}: edge smoothed over a screen pixel`, near(uv.at(-5), 1 / fractional), {uv, fractional});
    const [x] = layer.get_transformed_position();
    const left = (x + uv.at(-4) - uv.at(-2)) * fractional;
    check(`${name}: left edge on a whole pixel`, Math.abs(left - Math.round(left)) < 0.02, left);
};
sharp('calendar', ext._active.get('glass')._menus.get(menu._boxPointer).glass);
menu.close(); await wait(500);
const quick = Main.panel.statusArea.quickSettings.menu;
quick.open(); await wait(1200);
for (const [item, {glass: piece}] of ext._active.get('control')._pieces) {
    if (item.mapped)
        sharp(item.title ?? item.accessible_name ?? item.constructor.name, piece);
}
quick.close();
return {failed, seen, fractional};
