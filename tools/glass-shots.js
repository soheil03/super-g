// Reference shots of the glass at the real screen's scale (133%) over a wallpaper,
// a page of text and a white window. Body for EVAL, as tools/probe-glass.js:
//   CLONE=1 VIRTUAL_MONITOR=2400x1600 WALLPAPER=<image> SHOTS=eval EVAL="$(cat tools/glass-shots.js)" tools/shell-test.sh <sandbox> dark
const {GLib, Gio, St} = imports.gi;
const call = (method, args) => new Promise((resolve, reject) => Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig',
    '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', method, args, null, 0, -1, null, (bus, res) => {
        try {
            resolve(bus.call_finish(res));
        } catch (e) {
            reject(e);
        }
    }));
const [serial, [[[connector], [mode]]]] = (await call('GetCurrentState', null)).deepUnpack();
const scale = mode[5].find(v => Math.abs(v - 4 / 3) < 0.02) ?? 1;
await call('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',
    [serial, 1, [[0, 0, scale, 0, true, [[connector, mode[0], {}]]]], {}]));
await wait(5000);
const {width, height} = global.stage;
const lines = Array.from({length: 60}, (_, i) => 'Line ' + i + ' of a page someone is reading, long enough to pass under every surface on the screen. '.repeat(3)).join('\n');
const page = new St.Label({text: lines, style: 'background-color: #ffffff; color: #1a1a1a; font-size: 15px; padding: 24px;',
    x: 0, y: 0, width, height, clip_to_allocation: true, visible: false});
const white = new St.Widget({style: 'background-color: #ffffff;', x: width * 0.5, y: 0, width: width * 0.5, height, visible: false});
global.window_group.add_child(white);
global.window_group.add_child(page);
const quick = Main.panel.statusArea.quickSettings.menu, date = Main.panel.statusArea.dateMenu.menu;
for (const [name, actor] of [['wall', null], ['page', page], ['white', white]]) {
    actor?.show();
    await wait(400);
    for (const [what, menu] of [['quick', quick], ['calendar', date]]) {
        menu.open(); await wait(1500);
        await shot(name + '-' + what);
        menu.close(); await wait(600);
    }
    actor?.hide();
}
page.destroy();
white.destroy();
return {scale, size: [width, height]};
