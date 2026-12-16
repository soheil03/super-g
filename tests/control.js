// Quick settings as floating glass (modules/control.js). Run with:
//   CLONE=1 SHOTS=eval EVAL="$(cat tests/control.js)" tools/shell-test.sh <sandbox> dark
// Then read <sandbox>/shots/eval.txt: `failed` must be empty.
const ext = Main.extensionManager.lookup('super-g@soheil').stateObj;
const s = ext._settings;
const menu = Main.panel.statusArea.quickSettings.menu, grid = menu._grid;
const failed = [];
const check = (what, ok, detail = null) => ok || failed.push({what, detail});
const isGlass = a => a.constructor.name === 'SuperGGlassLayer';
const centre = a => {
    const [x, y] = a.get_transformed_position(), [w, h] = a.get_transformed_size();
    return [x + w / 2, y + h / 2];
};
const items = () => grid.get_children().filter(c => !isGlass(c) && c.visible && c.constructor.name !== 'Clutter_Actor');
const order = () => items().map(i => `${i.title ?? i.constructor.name}@${grid.layout_manager.get_child_meta(grid, i).columnSpan}`);

await wait(5000);
s.set_boolean('module-control', false); await wait(1500);
const given = grid.layout_manager, before = order();
check('off: no glass in the grid', !grid.get_children().some(isGlass));

s.set_boolean('module-control', true); await wait(3500);
menu.open(); await wait(1200);
const control = ext._active.get('control');
check('running', control?._built, s.get_strv('broken-modules'));
check('the same controls in the same order and width', JSON.stringify(order()) === JSON.stringify(before), [before, order()]);
check('no panel behind', !ext._active.get('glass')._menus.get(menu._boxPointer).glass.visible);

// Every piece exactly under its control, and one blur for all.
for (const [item, {glass}] of control._pieces) {
    check(`${item.title ?? item.accessible_name}: glass shown with it`, glass.visible === item.visible);
    if (!item.mapped)
        continue;
    const [a, b] = [[...centre(item), item.width], [...centre(glass), glass.width]];
    check(`${item.title ?? item.accessible_name}: glass under it`, a.every((v, i) => Math.abs(v - b[i]) < 0.6), [a, b]);
    check(`${item.title ?? item.accessible_name}: shares the blur`, glass._liveEffect._hosted && !glass._liveEffect._up?.length);
}

// The controls still work, with a real pointer.
const caffeine = items().find(i => i.menu && i.menuEnabled !== false && i._menuButton?.visible && i.title);
await pointer.click(...centre(caffeine._menuButton)); await wait(700);
check('an arrow opens its submenu', caffeine.menu.isOpen, caffeine.title);
const sheet = control._pieces.get(caffeine).sheet;
check('the submenu is glass, as wide as its card', Math.abs(sheet.height - caffeine.menu.box.height) < 0.6 && sheet.width === caffeine.menu.box.width,
    [sheet.width, sheet.height, caffeine.menu.box.width, caffeine.menu.box.height]);
const under = items().filter(i => centre(i)[1] > centre(caffeine)[1] + caffeine.height);
check('rows below make room', under.every(i => i.get_transformed_position()[1] >= sheet.get_transformed_position()[1] + sheet.height), caffeine.title);
caffeine.menu.close(); await wait(500);
const dark = items().find(i => i.title === 'Dark Style');
const was = dark?.checked;
if (dark) {
    await pointer.click(...centre(dark)); await wait(900);
    check('a click switches a control', dark.checked !== was);
    await pointer.click(...centre(dark)); await wait(900);
}

// A control added later gets glass; one removed takes its glass along.
const count = () => grid.get_children().filter(isGlass).length;
const n = count();
const extra = new (Object.getPrototypeOf(dark.constructor))({title: 'Later'});
menu.addItem(extra); await wait(400);
check('a later control gets glass', count() === n + 1, [n, count()]);
extra.destroy(); await wait(200);
check('and takes it along', count() === n, [n, count()]);

menu.close(); await wait(500);
s.set_boolean('module-control', false); await wait(1500);
check('off again: GNOME\'s layout back', grid.layout_manager.constructor === given.constructor && JSON.stringify(order()) === JSON.stringify(before), order());
check('off again: no glass left', !grid.get_children().some(isGlass) && !menu._overlay.get_children().some(m => m.get_children().some(isGlass)));
check('off again: no class left', !menu.actor.has_style_class_name('super-g-cc'));
s.set_boolean('module-control', true); await wait(3500);
check('nothing broke', !s.get_strv('broken-modules').length, s.get_strv('broken-modules'));
return {failed, controls: before};
