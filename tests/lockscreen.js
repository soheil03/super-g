// The lock screen (WACK on GNOME 51, lib/clockGlass.js). Run with:
//   CLONE=1 SHOTS=eval EVAL="$(cat tests/lockscreen.js)" tools/shell-test.sh <sandbox> dark
// Then read <sandbox>/shots/eval.txt: `failed` must be empty, and look at lock-*.png.
const ext = Main.extensionManager.lookup('super-g@soheil').stateObj;
const s = ext._settings;
const failed = [];
const check = (what, ok, detail = null) => ok || failed.push({what, detail});
const rect = a => {
    const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
    return {x, y, w, h, right: x + w, bottom: y + h};
};
const FIELD_MIN_HEIGHT = 30;

for (const round of [1, 2]) {
    // Modules still starting from the last unlock go first.
    await ext._queue;
    Main.screenShield.lock(false);
    await wait(2500);
    await ext._queue;
    // The sandbox counts as idle, and the shield fades an idle screen to black.
    for (const box of [Main.screenShield._shortLightbox, Main.screenShield._longLightbox])
        box.lightOff();
    await wait(300);
    const dialog = Main.screenShield._dialog;
    const engine = ext._active.get('lockscreen')?.instance;
    check(`${round}: the engine runs`, engine?._clock, s.get_strv('broken-modules'));
    const time = engine._clock._time;
    check(`${round}: one clock only`, !Main.panel.statusArea.dateMenu.container.visible);
    const glass = s.get_string('lock-clock-style') === 'glass';
    check(`${round}: digits as asked`, !!time.get_effect('super-g-clock-glass') === glass);
    check(`${round}: digits as large as asked`, Math.round(time.get_theme_node().get_length('font-size')) === s.get_int('lock-clock-size'),
        time.get_theme_node().get_length('font-size'));
    check(`${round}: digits centred`, Math.abs(rect(time).x + rect(time).w / 2 - Main.layoutManager.primaryMonitor.width / 2) < 1.5, rect(time));
    const pill = rect(Main.panel.statusArea.quickSettings);
    check(`${round}: the status pill is off the edge`, pill.right <= Main.panel.width - 4, pill);
    await shot(`lock-rest-${round}`);

    dialog._showPrompt();
    await wait(1500);
    const prompt = dialog._authPrompt;
    const field = rect(prompt._entry);
    check(`${round}: the password field has its height`, field.h >= FIELD_MIN_HEIGHT, field);
    const message = rect(prompt._message);
    check(`${round}: the message is on screen`, message.bottom <= global.stage.height, message);
    dialog._clock.selectAuthHint('Touch the sensor');
    check(`${round}: takes GNOME 51's sign-in hint`, dialog._clock._hint.text === 'Touch the sensor');
    dialog._clock.selectAuthHint(null);
    if (dialog._bottomButtonGroup.visible) {
        const buttons = rect(dialog._bottomButtonGroup);
        check(`${round}: the login options have a place`, buttons.w > 0 && buttons.x > global.stage.width / 2 && buttons.bottom <= global.stage.height, buttons);
    }
    await shot(`lock-prompt-${round}`);

    Main.screenShield.deactivate(false);
    for (let i = 0; i < 100 && (Main.sessionMode.isLocked || ext._active.has('lockscreen')); i++)
        await wait(100);
    check(`${round}: unlocked, the engine stopped`, !ext._active.has('lockscreen'));
    check(`${round}: the top bar's clock is back`, Main.panel.statusArea.dateMenu.container.visible);
    await wait(500);
}
check('nothing crashed', !s.get_strv('broken-modules').length, s.get_strv('broken-modules'));
return {failed};
