#!/usr/bin/env bash
# Cross-engine fixes re-applied after every tools/vendor.sh run. Engines that
# talk to Dash to Dock by schema id must use the vendored dock's schema.
set -euo pipefail
v="$(cd "$(dirname "$0")/.." && pwd)/extension/super-g@soheil/vendor"
sed -i "s#const D2D_SCHEMA = 'org.gnome.shell.extensions.dash-to-dock';#const D2D_SCHEMA = 'org.gnome.shell.extensions.super-g.dock';#" \
    "$v/windows/apps/dockUtils.js"
grep -q "super-g.dock'" "$v/windows/apps/dockUtils.js" && echo "fixups applied"
# Hot corners builds per-corner settings paths from a base without a slash.
sed -i "s#export const _path = '/org/gnome/shell/extensions/custom-hot-corners-extended';#export const _path = '/org/gnome/shell/extensions/super-g/hotcorners';#" \
    "$v/hotcorners/src/common/settings.js"
grep -q "super-g/hotcorners'" "$v/hotcorners/src/common/settings.js" && echo "hotcorners path fixed"
# Dock: the slide container clips its child to the dock area; magnified icons
# grow past it towards the screen centre. Give the clip headroom on that side
# only (the slid-out side stays clipped).
python3 -I - "$v/dock/docking.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """        this.child.set_clip(-childBox.x1, -childBox.y1,
            -childBox.x1 + availWidth, -childBox.y1 + availHeight);"""
new = """        // Super G: headroom for magnified icons on the inner side, and
        // along it for the row stretching and the dock's shadow.
        const headroom = 160;
        const shadow = 360;
        // Same (x, y, width, height) as upstream, grown on the inner side.
        const [x, y, w, h] = [-childBox.x1, -childBox.y1,
            -childBox.x1 + availWidth, -childBox.y1 + availHeight];
        if (this.side === St.Side.BOTTOM)
            this.child.set_clip(x - shadow, y - headroom, w + 2 * shadow, h + headroom);
        else if (this.side === St.Side.TOP)
            this.child.set_clip(x - shadow, y, w + 2 * shadow, h + headroom);
        else if (this.side === St.Side.LEFT)
            this.child.set_clip(x, y - shadow, w + headroom, h + 2 * shadow);
        else
            this.child.set_clip(x - headroom, y - shadow, w + headroom, h + 2 * shadow);"""
if 'Super G: headroom' not in s:
    assert old in s, 'dock clip code changed upstream'
    s = s.replace(old, new)
    open(p, 'w').write(s)
print('dock clip headroom patched')
PY
# Dock: badges read 99+ past two digits, as on a Mac.
python3 -I - "$v/dock/appIconIndicators.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """    _notificationBadgeCountToText(count) {
"""
new = """    _notificationBadgeCountToText(count) {
        // Super G: 99+ past two digits.
        if (count > 99)
            return '99+';
"""
if 'Super G: 99+' not in s:
    assert old in s, 'dock badge code changed upstream'
    s = s.replace(old, new)
    open(p, 'w').write(s)
print('dock badge cap patched')
PY
# Dock: late signals after the manager went away (a lock) must not throw.
python3 -I - "$v/dock/locations.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """    const locationApps = [];

    if (dockManager.removables)"""
new = """    const locationApps = [];

    // Super G: late signals after the manager went away (a lock) must not throw.
    if (!dockManager)
        return locationApps;

    if (dockManager.removables)"""
if 'Super G: late signals' not in s:
    assert old in s, 'dock locations code changed upstream'
    s = s.replace(old, new)
    open(p, 'w').write(s)
print('dock locations guard patched')
PY

python3 -I "$(dirname "$0")/engine-defaults.py" "$v/../schemas"

# Corners: map the shader's coordinates onto the effect's real, padded texture.
python3 -I - "$v/corners" <<'PY'
import sys
root = sys.argv[1]
p = root + '/manager/utils.js'
s = open(p).read()
old = """    const bounds = {
        x1: x + 1,
        y1: y + 1,
        x2: x + actor.width + width,
        y2: y + actor.height + height,
"""
new = """    // Super G: the effect's texture starts 2 px before the actor (see
    // rounded_corners_effect.js), which moves all four sides.
    const bounds = {
        x1: x + 2,
        y1: y + 2,
        x2: x + 2 + actor.width + width,
        y2: y + 2 + actor.height + height,
"""
if 'Super G: the effect' not in s:
    assert old in s, 'corners computeBounds changed upstream'
    s = s.replace(old, new)
    open(p, 'w').write(s)
p = root + '/effect/rounded_corners_effect.js'
s = open(p).read()
old = """        const pixelStep = [
            1 / this.actor.get_width(),
            1 / this.actor.get_height(),
        ];
"""
new = """        // Super G: Clutter pads an offscreen effect's texture by 2 px before the
        // actor and 1 after it, at every scale. Mapping it onto the actor's own
        // size left the clip about 1 px past the window on every side.
        const pixelStep = [
            1 / (Math.round(this.actor.get_width()) + 3),
            1 / (Math.round(this.actor.get_height()) + 3),
        ];
"""
if 'Super G: Clutter pads' not in s:
    assert old in s, 'corners pixelStep changed upstream'
    s = s.replace(old, new)
    open(p, 'w').write(s)
print('corners clip mapping patched')
PY

# Corners: no per-app inset on maximized windows.
python3 -I - "$v/corners/manager/event_handlers.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """    const cfg = getRoundedCornersCfg(win);
"""
new = """    let cfg = getRoundedCornersCfg(win);
    // Super G: a per-app inset hugs what a floating window draws. Against the
    // screen's edges it would pull the rim on screen on some sides only.
    if (win.maximizedHorizontally || win.maximizedVertically) {
        const { left, right, top, bottom } = cfg.padding;
        // Past the edge by the rim's width, which would otherwise line the screen.
        cfg = { ...cfg, padding: {
            left: win.maximizedHorizontally ? -1 : left,
            right: win.maximizedHorizontally ? -1 : right,
            top: win.maximizedVertically ? -1 : top,
            bottom: win.maximizedVertically ? -1 : bottom,
        } };
    }
"""
if 'Super G: a per-app inset' not in s:
    i = s.index('function updateEffect') if 'function updateEffect' in s else s.rindex(old)
    j = s.index(old, i)
    assert 'updateUniforms' in s[j:j+300], 'corners updateEffect changed upstream'
    s = s[:j] + new + s[j+len(old):]
    open(p, 'w').write(s)
print('corners maximized inset patched')
PY

# Corners: skip-taskbar normal windows are helpers (Teams keeps an invisible call
# toast open); a shadow and border around one floats on screen around nothing.
python3 -I - "$v/corners/manager/utils.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """    // Skip libhandy/libadwaita applications according to settings.
"""
new = """    // Super G: helper windows, not the app's real ones.
    if (win.windowType === Meta.WindowType.NORMAL && win.is_skip_taskbar() &&
        !win.get_transient_for()) {
        return false;
    }
    // Skip libhandy/libadwaita applications according to settings.
"""
if 'Super G: helper windows' not in s:
    assert old in s, 'corners enable check changed upstream'
    s = s.replace(old, new)
    open(p, 'w').write(s)
print('corners helper windows patched')
PY

# Corners: window shadows are ours (lib/softShadow.js). Layered, squircle, dithered,
# drawn on the GPU with no offscreen buffer and nothing to redo on resize or focus.
python3 -I - "$v/corners" <<'PY'
import sys
root = sys.argv[1]
p = root + '/utils/constants.js'
s = open(p).read()
s = s.replace('export const SHADOW_PADDING = 80;', 'export const SHADOW_PADDING = 120;')
open(p, 'w').write(s)

p = root + '/manager/event_handlers.js'
s = open(p).read()
if 'WindowShadow' not in s:
    a = s.index('    const shadow = new St.Bin({\n        name: \'Shadow Actor\',')
    b = s.index('    // Draw the shadow actor below the window actor.')
    s = s[:a] + "    const shadow = new WindowShadow({ name: 'Shadow Actor' });\n    refreshShadow(actor);\n" + s[b:]
    s = s.replace("import { ClipShadowEffect } from '../effect/clip_shadow_effect.js';\n",
                  "import { WindowShadow } from '../../../lib/softShadow.js';\n")
    s = s.replace('import { CLIP_SHADOW_EFFECT, ', 'import { ')
    open(p, 'w').write(s)

p = root + '/manager/utils.js'
s = open(p).read()
if 'actor.setWindow' not in s:
    a = s.index('export function updateShadowActorStyle(')
    b = s.index('\n}\n', a) + 3
    s = s[:a] + """export function updateShadowActorStyle(win, actor, borderRadius, _shadow, padding) {
    const { left, right, top, bottom } = padding;
    actor.setWindow({
        hidden: !getPref('keep-shadow-for-maximized-fullscreen') &&
            (win.maximizedHorizontally || win.maximizedVertically || win.fullscreen),
        focused: win.appears_focused,
        radius: borderRadius,
        smoothing: getPref('global-rounded-corner-settings')?.smoothing ?? 0,
        inset: {
            left: SHADOW_PADDING + left,
            right: SHADOW_PADDING + right,
            top: SHADOW_PADDING + top,
            bottom: SHADOW_PADDING + bottom,
        },
    });
}
""" + s[b:]
    s = s.replace("import { boxShadowCss } from '../utils/box_shadow.js';\n", '')
    open(p, 'w').write(s)
print('corners shadows patched')
PY

# Corners: the shadow follows the window through a minimize. Its opacity wasn't
# bound, and the window's pivot, copied as is, scaled the shadow around its own
# corner, leaving it its full padding away from a shrunken window.
python3 -I - "$v/corners/manager/event_handlers.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """        'pivot-point',
        'translation-x',
"""
new = """        'opacity',
        'translation-x',
"""
if "'opacity'," not in s:
    assert old in s, 'corners shadow bindings changed upstream'
    s = s.replace(old, new)
old = """    // Store shadow, app type, visible binding, so that we can access them later
    actor.rwcCustomData = {
        shadow,
"""
new = """    // Super G: the same point of the window, in the shadow's own coordinates.
    const syncPivot = () => {
        const [offsetX, offsetY] = shadow.get_constraints().map(constraint => constraint.offset);
        if (shadow.width && shadow.height) {
            shadow.set_pivot_point(
                (actor.pivot_point.x * actor.width - offsetX) / shadow.width,
                (actor.pivot_point.y * actor.height - offsetY) / shadow.height);
        }
    };
    actor.connectObject('notify::pivot-point', syncPivot, shadow);
    shadow.connect('notify::allocation', syncPivot);
    // Store shadow, app type, visible binding, so that we can access them later
    actor.rwcCustomData = {
        shadow,
        syncPivot,
"""
if 'syncPivot' not in s:
    assert old in s, 'corners shadow data changed upstream'
    s = s.replace(old, new)
    old = """            constraint.offset = offsets[i];
        }
    });
"""
    new = old + """    windowInfo.syncPivot();
"""
    assert old in s, 'corners shadow offsets changed upstream'
    s = s.replace(old, new)
open(p, 'w').write(s)
print('corners shadow follows the window')
PY

# Corners: windows can vanish at any time while the engine waits or keeps signals
# on them. Popups get no wm "destroy" at all (mutter just kills them), a surface
# can swap its texture, and adding the effect awaits a check. Without this the
# engine touches dead actors, logs a burst at every lock and leaks connections.
python3 -I - "$v/corners/manager" <<'PY'
import sys
root = sys.argv[1]
p = root + '/event_manager.js'
s = open(p).read()
if 'rwcRemoved' not in s:
    for old, new in [
        ("""            const notifyId = win.connect('notify::wm-class', () => {
                applyEffectTo(actor);
                win.disconnect(notifyId);
            });
""", """            // Super G: tracked, or it fires after the engine stopped; the actor
            // is looked up then, since the window may be gone.
            connect(win, 'notify::wm-class', () => {
                disconnectAll(win);
                const current = win.get_compositor_private();
                if (current)
                    applyEffectTo(current);
            });
"""),
        ("""    connections.push({
        object,
        id: object.connect(signal, callback),
    });
}
""", """    connections.push({
        object,
        id: object.connect(signal, callback),
    });
    // Super G: an actor dies with its signals; never disconnect those later.
    if (object instanceof Clutter.Actor && !watched.has(object)) {
        watched.add(object);
        object.connect('destroy', () => {
            for (let i = connections.length - 1; i >= 0; i--) {
                if (connections[i].object === object)
                    connections.splice(i, 1);
            }
        });
    }
}
const watched = new WeakSet();
"""),
        ("""    const texture = actor.get_texture();
    if (!texture) {
        return;
    }
    // Window resized.
""", """    const texture = actor.get_texture();
    if (!texture) {
        return;
    }
    // Super G: see tools/vendor-fixups.sh.
    actor.rwcRemoved = false;
    const metaWindow = actor.metaWindow;
    connect(actor, 'destroy', () => {
        actor.rwcRemoved = true;
        disconnectAll(metaWindow);
    });
    // Window resized.
"""),
        ("""function removeEffectFrom(actor) {
    disconnectAll(actor);
""", """function removeEffectFrom(actor) {
    actor.rwcRemoved = true;
    disconnectAll(actor);
"""),
    ]:
        assert old in s, 'corners event manager changed upstream: ' + old[:40]
        s = s.replace(old, new)
    if "gi://Clutter" not in s:
        s = "import Clutter from 'gi://Clutter';\n" + s
    open(p, 'w').write(s)

p = root + '/event_handlers.js'
s = open(p).read()
if 'rwcRemoved' not in s:
    for old, new in [
        ("""    const prev = actor.rwcLock;
    const next = prev ? prev.then(fn, fn) : fn();
""", """    const prev = actor.rwcLock;
    // Super G: the actor may be gone by the time this one's turn comes.
    const run = () => (actor.rwcRemoved ? undefined : fn());
    const next = prev ? prev.then(run, run) : run();
"""),
        ("""        const shouldHaveEffect = await shouldEnableEffect(win);
        const effect = getRoundedCornersEffect(actor);
""", """        const shouldHaveEffect = await shouldEnableEffect(win);
        if (actor.rwcRemoved)
            return;
        const effect = getRoundedCornersEffect(actor);
"""),
    ]:
        assert old in s, 'corners event handlers changed upstream: ' + old[:40]
        s = s.replace(old, new)
    open(p, 'w').write(s)
print('corners follows dead windows')
PY

# Corners: a preview's window can report no size yet, and a closed one no actor.
python3 -I - "$v/corners/patch/add_shadow_in_overview.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
if 'frameWidth' not in s:
    for old, new in [
        ("""        const containerScaleFactor = windowContainerBox.get_width() /
            metaWindow.get_frame_rect().width;
""", """        const frameWidth = metaWindow.get_frame_rect().width;
        const containerScaleFactor = frameWidth ? windowContainerBox.get_width() / frameWidth : 1;
"""),
        ("""    const shadow = windowActor.rwcCustomData?.shadow;
""", """    const shadow = windowActor?.rwcCustomData?.shadow;
"""),
    ]:
        assert old in s, 'corners overview shadow changed upstream: ' + old[:40]
        s = s.replace(old, new)
    open(p, 'w').write(s)
print('corners overview shadow guarded')
PY

# Corners: no mipmapped filter on overview previews. It is an offscreen
# effect, so every open allocated a window-sized texture per preview and
# rebuilt its mipmaps each frame: about twice the frame time, and memory
# jumps with many large windows.
python3 -I - "$v/corners/patch/add_shadow_in_overview.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """    // Apply linear interpolation to the window preview to make it look
    // better (there's an upstream GNOME bug causing windows to be blurry,
    // this makes the effect less noticeable)
    windowContainer.firstChild?.add_effect(new LinearFilterEffect());
"""
if old in s:
    s = s.replace(old, "").replace(
        "import { LinearFilterEffect } from '../effect/linear_filter_effect.js';\n", "")
    open(p, 'w').write(s)
assert 'LinearFilterEffect' not in s, 'corners overview filter changed upstream'
print('corners overview filter dropped')
PY

# Lock screen: idle callbacks that outlive what they style.
python3 -I - "$v/lockscreen/src/main" <<'PY'
import sys
root = sys.argv[1]
p = root + '/promptStyling.js'
s = open(p).read()
if '_wackGone' not in s:
    old = "if (entry && entry.get_stage && entry.get_stage())"
    assert s.count(old) == 2, 'lock prompt idle changed upstream'
    s = s.replace(old, "if (entry && !entry._wackGone && entry.get_stage && entry.get_stage())")
    old = """                'destroy', () => {
                    if (global.stage)
                        global.stage.disconnectObject(entry);"""
    assert old in s, 'lock prompt destroy changed upstream'
    s = s.replace(old, """                'destroy', () => {
                    entry._wackGone = true;
                    if (global.stage)
                        global.stage.disconnectObject(entry);""")
    open(p, 'w').write(s)
# connectObject's own destroy handler disconnects the one above before it runs,
# so the flag never got set: a plain handler does.
s = open(p).read()
if '_wackWatched' not in s:
    old = """            entry._wackOriginalStyle = entry.get_style() ?? '';
"""
    assert s.count(old) == 1, 'lock prompt style hook changed upstream'
    s = s.replace(old, old + """            if (!entry._wackWatched) {
                entry._wackWatched = true;
                entry.connect('destroy', () => (entry._wackGone = true));
            }
""")
    open(p, 'w').write(s)
p = root + '/notificationManager.js'
s = open(p).read()
if 'cardGone' not in s:
    old = """                if (!this._extension) return;
                this._extension._idleAdd(GLib.PRIORITY_DEFAULT_IDLE, () => {
                    if (!this._extension) return GLib.SOURCE_REMOVE;
                    if (!actor.get_parent()) return GLib.SOURCE_REMOVE;
"""
    assert old in s, 'lock notifications idle changed upstream'
    s = s.replace(old, """                if (!this._extension) return;
                let cardGone = false;
                actor.connect('destroy', () => (cardGone = true));
                this._extension._idleAdd(GLib.PRIORITY_DEFAULT_IDLE, () => {
                    if (!this._extension || cardGone) return GLib.SOURCE_REMOVE;
                    if (!actor.get_parent()) return GLib.SOURCE_REMOVE;
""")
    open(p, 'w').write(s)
print('lock screen idles guarded')
PY
# Windows: the top bar over a full-screen window. Everything here keeps it from
# jumping: it follows what the compositor calls full-screen rather than any such
# window on the workspace (one on another monitor, minimized or covered would
# slide and hide a bar that's simply there), it slides inside its box (the layout
# reads struts from the box's position, so sliding the box changed the work area
# on every reveal), by the box's height (margins too), a window scanned out
# directly would show none of it, and a reveal is taken back cleanly if the window
# leaves.
python3 -I - "$v/windows/apps/panelHover.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
if '_holdUnredirect' not in s:
    def sub(old, new):
        global s
        assert old in s, 'panelHover changed upstream: ' + old
        s = s.replace(old, new, 1)
    sub("""function _getPanelHeight() {
    return Main.panel.height || 40;
}
""", """function _getPanelHeight() {
    return _getPanelBox().height || Main.panel.height || 40;
}

let _unredirectHeld = false;

function _holdUnredirect(hold) {
    if (hold === _unredirectHeld)
        return;
    _unredirectHeld = hold;
    if (hold)
        global.compositor.disable_unredirect();
    else
        global.compositor.enable_unredirect();
}

// Whatever a reveal left behind, for when it's cut short.
function _resetReveal() {
    _cancelHideTimeout();
    _cancelPeriodicCheck();
    _closeGhostMenu();
    _cancelPanelTransitions();
    Main.panel.translation_y = 0;
    _panelRevealed = false;
    _animating = false;
    _holdUnredirect(false);
}
""")
    sub("""function _cancelPanelTransitions() {
    _getPanelBox().remove_all_transitions();
}""", """function _cancelPanelTransitions() {
    Main.panel.remove_all_transitions();
}""")
    sub("""    const panelBox = _getPanelBox();
    _cancelPanelTransitions();
    const h = _getPanelHeight();
    panelBox.translation_y = -h;
""", """    const panelBox = Main.panel;
    _cancelPanelTransitions();
    const h = _getPanelHeight();
    _holdUnredirect(true);
    panelBox.translation_y = -h;
""")
    sub("""    const panelBox = _getPanelBox();
    _cancelPanelTransitions();
    _cancelPeriodicCheck(); // Stop periodic checking""", """    const panelBox = Main.panel;
    _cancelPanelTransitions();
    _cancelPeriodicCheck(); // Stop periodic checking""")
    sub("""            _setPanelAutoHide(true);
            panelBox.translation_y = 0;
        },""", """            _setPanelAutoHide(true);
            panelBox.translation_y = 0;
            _holdUnredirect(false);
        },""")
    sub("""        if (_ghostMenu._ghostAnchor && _ghostMenu._ghostAnchor.get_parent())
            _ghostMenu._ghostAnchor.get_parent().remove_child(_ghostMenu._ghostAnchor);
        _ghostMenu = null;""", """        _ghostMenu._ghostAnchor?.destroy();
        _ghostMenu.destroy();
        _ghostMenu = null;""")
    sub("""let _originalTrackFullscreen = null;
""", """let _originalTrackFullscreen = null;
let _inFullscreenHandler = null;
""")
    sub("""    fullscreenWindows.clear();
    for (const w of global.workspace_manager.get_active_workspace().list_windows()) {
        if (w.is_fullscreen())
            fullscreenWindows.add(w);
    }

    wsHasFullscreen = fullscreenWindows.size > 0;
""", """    const wasFullscreen = wsHasFullscreen;
    wsHasFullscreen = global.display.get_monitor_in_fullscreen(Main.layoutManager.primaryIndex);
    if (wasFullscreen === wsHasFullscreen && (_panelRevealed || _animating))
        return;
""")
    sub("""        _panelRevealed = false;
        _animating = false;
        // Auto-hide behind the hover area only in fullscreen outside the overview
        if (!Main.overview.visible && wsHasFullscreen) {
            _setPanelAutoHide(true);
            hotCorner.show();
        } else {
            _setPanelAutoHide(false);
            hotCorner.hide();
        }""", """        _resetReveal();
        // The layout hides a tracked bar only over a full-screen window, so this
        // stays set: a gap until this idle ran showed the bar on every entry.
        _setPanelAutoHide(true);
        // Auto-hide behind the hover area only in fullscreen outside the overview
        if (!Main.overview.visible && wsHasFullscreen)
            hotCorner.show();
        else
            hotCorner.hide();""")
    sub("""    // In overview, always show panel
    _setPanelAutoHide(false);
    hotCorner.hide();""", """    // In overview, always show panel
    _resetReveal();
    _setPanelAutoHide(true);
    hotCorner.hide();""")
    sub("""    overviewHiddenHandler = Main.overview.connect('hidden', _onOverviewHidden);
""", """    overviewHiddenHandler = Main.overview.connect('hidden', _onOverviewHidden);
    _inFullscreenHandler = global.display.connect('in-fullscreen-changed', _recomputeFullscreenState);
""")
    sub("""    // Disconnect panel box signals
""", """    if (_inFullscreenHandler) {
        global.display.disconnect(_inFullscreenHandler);
        _inFullscreenHandler = null;
    }
    // Disconnect panel box signals
""")
    sub("""    _cancelPanelTransitions();
    panelBox.translation_y = 0;
    panelBox.visible = true;
""", """    _cancelPanelTransitions();
    Main.panel.translation_y = 0;
    panelBox.visible = true;
    _holdUnredirect(false);
""")
    open(p, 'w').write(s)
print('top bar over full screen fixed')
PY
# Windows: minimized windows go into their own dock tiles or into their app's
# icon (minimize-to-dock off). Upstream turned the whole strip off for the icon
# mode, which left two bugs: every window kept a null minimize target until Dash
# to Dock next touched its app (windows shrank to nowhere), and the Trash went
# back inside Dash to Dock's box, before the Downloads stack. The icon mode now
# keeps the strip for the Trash alone and hands the targets back to the icons.
python3 -I - "$v/windows/apps/minimizedToDock.js" "$v/windows/extension.js" <<'PY'
import sys
p, e = sys.argv[1], sys.argv[2]
s = open(p).read()
if '_handBackGeometry' not in s:
    def sub(old, new):
        global s
        assert old in s, 'minimizedToDock changed upstream: ' + old
        s = s.replace(old, new, 1)
    sub("""    applyIconOffset, beforeRedraw, cancelBeforeRedraw, dashEndsWithSeparator, dashOf,
""", """    applyIconOffset, beforeRedraw, cancelBeforeRedraw, dashEndsWithSeparator, dashOf, dockContainers,
""")
    sub("""let enabled = false;
""", """let enabled = false;
let parkWindows = true;         // false: windows go into their app icon, the strip keeps the trash
""")
    sub("""    if (!_isEligible(win) || windowSignals.has(win))
        return;
""", """    if (!parkWindows || !_isEligible(win) || windowSignals.has(win))
        return;
""")
    sub("""function _queueIconGeometry() {
    if (!enabled)
        return;
""", """function _queueIconGeometry() {
    if (!enabled || !parkWindows)
        return;
""")
    sub("""    const strip = makeStrip(dash, 'kiwi-minimized-strip');
""", """    const strip = makeStrip(dash, 'kiwi-minimized-strip');
    // Dash to Dock leaves the minimize targets to a strip that parks windows
    strip._parksWindows = parkWindows;
""")
    sub("""/* ----------------------------------------------------------- entry points */
""", """let handBackSource = 0;

function _handBackGeometry() {
    if (handBackSource)
        GLib.Source.remove(handBackSource);
    // Low priority: after the dash has laid out without the tiles
    handBackSource = GLib.idle_add(GLib.PRIORITY_LOW, () => {
        handBackSource = 0;
        if (enabled && parkWindows)
            return GLib.SOURCE_REMOVE;
        for (const dash of dockContainers().map(dashOf)) {
            for (const item of dash?._box?.get_children() ?? [])
                item.child?.updateIconGeometry?.();
        }
        return GLib.SOURCE_REMOVE;
    });
}

/* ----------------------------------------------------------- entry points */
""")
    sub("""export function enable() {
    if (enabled)
        return;
    enabled = true;
""", """export function enable(park = true) {
    if (enabled && park === parkWindows)
        return;
    if (enabled)
        disable();
    enabled = true;
    parkWindows = park;
    if (handBackSource) {
        GLib.Source.remove(handBackSource);
        handBackSource = 0;
    }
    if (!park)
        _handBackGeometry();
""")
    sub("""    windowSignals.clear();
    restoring.clear();
    order = [];
""", """    windowSignals.clear();
    restoring.clear();
    order = [];
    _handBackGeometry();
""")
    open(p, 'w').write(s)
s = open(e).read()
old = """        if (minimizeToDock) {
            minimizedToDockEnable();
        } else {
            minimizedToDockDisable();
        }
"""
if old in s:
    s = s.replace(old, """        if (hasDock) {
            minimizedToDockEnable(minimizeToDock);
        } else {
            minimizedToDockDisable();
        }
""", 1)
    open(e, 'w').write(s)
else:
    assert 'minimizedToDockEnable(minimizeToDock)' in s, 'kiwi extension.js changed upstream'
print('minimize into tiles or app icons')
PY
# Dock: a window minimizes into its app icon at the icon geometry the dock last
# set, which only followed an icon moving inside the dash. The dash recentres as
# icons come and go, leaving every target behind by up to half an icon; refresh
# them all when the centred slider moves. Not while Kiwi parks minimized windows
# in their own tiles: it owns the targets then.
python3 -I - "$v/dock/docking.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """        this._slider.connect('notify::allocation', () => this._updateStaticBox());
"""
new = """        this._slider.connect('notify::allocation', () => {
            this._updateStaticBox();
            const tiles = a => a._parksWindows || a.get_children().some(tiles);
            if (!tiles(this.dash))
                this.dash.getAppIcons().forEach(icon => icon.updateIconGeometry());
        });
"""
if 'icon.updateIconGeometry()' not in s:
    assert old in s, 'docking.js changed upstream: slider allocation'
    s = s.replace(old, new, 1)
    open(p, 'w').write(s)
print('minimize targets follow the dock')
PY
# Dock: icons and the drag placeholder open and close on a softer curve, a
# little quicker, so a dragged app slides the row instead of snapping it.
python3 -I - "$v/dock/dash.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """            duration: animate ? DASH_ANIMATION_TIME : 0,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,"""
new = """            duration: animate ? DASH_ANIMATION_TIME * 0.8 : 0,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,"""
if new not in s:
    assert old in s, 'dash.js changed upstream: show()'
    s = s.replace(old, new, 1)
    open(p, 'w').write(s)
print('softer dash item easing')
PY

# Dock: newly installed apps lead the list for a few days (lib/newApps.js
# publishes them; the dock itself knows nothing about the tracker).
python3 -I - "$v/dock/dash.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """        this._signalsHandler.removeWithLabel(Labels.SHOW_MOUNTS);
        if (dockManager.removables) {"""
new = """        // Super G: new apps first.
        const fresh = globalThis.superGNewApps?.() ?? [];
        if (fresh.length)
            newApps.splice(0, newApps.length, ...fresh, ...newApps.filter(a => !fresh.includes(a)));

        this._signalsHandler.removeWithLabel(Labels.SHOW_MOUNTS);
        if (dockManager.removables) {"""
if 'Super G: new apps first' not in s:
    assert old in s, 'dash.js changed upstream: redisplay'
    s = s.replace(old, new, 1)
    open(p, 'w').write(s)
print('new apps first patched')
PY
# Dock: previews are a fixed fraction of the window, so a big window made a
# preview taller than the screen (menu off screen). Cap the box like the
# automatic mode does, whatever the scale setting says.
python3 -I - "$v/dock/windowPreview.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """        scale *= St.ThemeContext.get_for_stage(global.stage).scaleFactor;

        // width and height"""
new = """        // Super G: never bigger than the box, whatever the setting.
        scale = Math.min(scale, PREVIEW_CAP_WIDTH / width, PREVIEW_CAP_HEIGHT / height);
        scale *= St.ThemeContext.get_for_stage(global.stage).scaleFactor;

        // width and height"""
if 'Super G: never bigger' not in s:
    assert old in s, 'windowPreview scale code changed upstream'
    s = s.replace(old, new, 1)
    s = s.replace("const PREVIEW_MAX_HEIGHT = 150;\n", "const PREVIEW_MAX_HEIGHT = 150;\nconst PREVIEW_CAP_WIDTH = 300;\nconst PREVIEW_CAP_HEIGHT = 190;\n", 1)
    open(p, 'w').write(s)
print('preview cap patched')
PY

# Lock clock: upstream's is always white (60-85% opacity, a near-invisible
# shadow), which washes out over a light wallpaper. Over a light clock region
# it goes dark and translucent, so the wallpaper's colour shows through, as
# iOS does; over mid tones the white gets a shadow strong enough to hold it.
python3 -I - "$v/lockscreen" <<'PY'
import sys
root = sys.argv[1]
p = root + '/extension.js'
s = open(p).read()
if 'setWallpaperAlpha(alpha, promptColor, uri)' not in s:
    old = "dialog._clock.setWallpaperAlpha(alpha, promptColor);"
    assert old in s, 'lock clock alpha call changed upstream'
    s = s.replace(old, "dialog._clock.setWallpaperAlpha(alpha, promptColor, uri);")
    open(p, 'w').write(s)
p = root + '/src/main/wackClock.js'
s = open(p).read()
if 'clockTone' not in s:
    old = "import { getHintTextStyle } from './colorUtils.js';\n"
    assert old in s, 'lock clock imports changed upstream'
    s = s.replace(old, old + """import { stripLuminance } from '../../../../lib/wallpaper.js';

// Linear luminance of the clock's region (top third, middle half) past which
// white text loses to the wallpaper, and where its shadow starts to grow.
const CLOCK_DARK_AT = 0.4;
const CLOCK_SHADOW_FROM = 0.12;

// The clock's colour and shadow over a region of luminance y (null: unknown).
function clockTone(y, alpha) {
    if (y !== null && y >= CLOCK_DARK_AT)
        return 'color: rgba(0, 0, 0, 0.6); text-shadow: 0 1px 14px rgba(255, 255, 255, 0.18);';
    const t = y === null ? 0.5 : Math.min(Math.max((y - CLOCK_SHADOW_FROM) / (CLOCK_DARK_AT - CLOCK_SHADOW_FROM), 0), 1);
    return `color: rgba(255, 255, 255, ${Math.max(alpha, 0.6 + 0.3 * t).toFixed(3)}); ` +
        `text-shadow: 0 2px 18px rgba(0, 0, 0, ${(0.05 + 0.3 * t).toFixed(3)});`;
}
""")
    old = """        setWallpaperAlpha(alpha, promptColor = null) {
            this._time.set_style(`color: rgba(255, 255, 255, ${alpha});`);
            this._dateOutput.set_style(`color: rgba(255, 255, 255, ${alpha});`);"""
    assert old in s, 'lock clock style changed upstream'
    s = s.replace(old, """        setWallpaperAlpha(alpha, promptColor = null, uri = null) {
            const y = uri ? stripLuminance(uri, 'top', 0.35, 0.25, 0.75) : null;
            const tone = clockTone(y, alpha);
            this._time.set_style(tone);
            this._dateOutput.set_style(tone);""")
    open(p, 'w').write(s)
print('lock clock tone patched')
PY

# The name and hint under the prompt: same rule, judged from the prompt
# region's own sample (perceptual lightness, so 0.7 matches the clock's 0.4).
python3 -I - "$v/lockscreen/src/main" <<'PY'
import sys
p = sys.argv[1] + '/colorUtils.js'
s = open(p).read()
if 'brightBackdrop' not in s:
    old = "export function getUserLabelStyle(visualStateOrLightness) {\n"
    assert old in s, 'lock user label style changed upstream'
    s = s.replace(old, """// Label text goes dark over a light sample; a bare number is only an alpha.
const LABEL_DARK_AT = 0.7;
const DARK_LABEL = 'color: rgba(0, 0, 0, 0.62) !important; text-shadow: 0 1px 8px rgba(255, 255, 255, 0.2) !important;';
export function brightBackdrop(v) {
    if (!v || typeof v !== 'object')
        return false;
    const pL = v.visualState?.perceptualL ?? v.perceptualL ??
        (v.luminance != null ? getPerceptualLightness(v.luminance) : null);
    return pL !== null && pL >= LABEL_DARK_AT;
}

""" + old + """    if (brightBackdrop(visualStateOrLightness))
        return DARK_LABEL;
""")
    old = "export function getHintTextStyle(visualStateOrLightness, wallpaperAlpha = null) {\n"
    assert old in s, 'lock hint style changed upstream'
    s = s.replace(old, old + """    if (brightBackdrop(visualStateOrLightness))
        return DARK_LABEL;
""")
    open(p, 'w').write(s)
p = sys.argv[1] + '/cupertinoPrompt.js'
s = open(p).read()
if 'wack-dark-label' not in s:
    old = "import { getPromptBlendOverlay, getUserLabelStyle, getHintTextStyle } from './colorUtils.js';"
    assert old in s, 'lock prompt imports changed upstream'
    s = s.replace(old, "import { getPromptBlendOverlay, getUserLabelStyle, getHintTextStyle, brightBackdrop } from './colorUtils.js';")
    # The stylesheet's white for the name is !important, which beats an inline
    # style; `_label` is a box around the St.Label, so the class goes on it.
    old = "                label.set_style(getUserLabelStyle(this._lastVisualState ?? this._lastClockAlpha));\n"
    assert old in s, 'lock user label changed upstream'
    s = s.replace(old, old + "                label[brightBackdrop(this._lastVisualState) ? 'add_style_class_name' : 'remove_style_class_name']('wack-dark-label');\n")
    open(p, 'w').write(s)
p = sys.argv[1] + '/../../stylesheet.css'
s = open(p).read()
if 'wack-dark-label' not in s:
    s += '''
/* Super G: the name over a light wallpaper. */
.unlock-dialog .wack-cupertino-rest .wack-dark-label .user-widget-label,
.unlock-dialog .wack-cupertino-rest .user-widget-label.wack-dark-label {
    color: rgba(0, 0, 0, 0.62) !important;
    text-shadow: 0 1px 8px rgba(255, 255, 255, 0.2) !important;
}
'''
    open(p, 'w').write(s)
print('lock labels tone patched')
PY

# The tiling grid's section labels: dimmed by actor opacity on top of the
# theme's insensitive grey, they vanished on light glass. Our shell sheet
# colours them (themeGen popupRules), so they stay fully opaque.
python3 -I - "$v/windows/apps/windowTiling.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = 'const SECTION_LABEL_OPACITY = 150;'
if old in s:
    s = s.replace(old, 'const SECTION_LABEL_OPACITY = 255;', 1)
    open(p, 'w').write(s)
else:
    assert 'const SECTION_LABEL_OPACITY = 255;' in s, 'windowTiling changed upstream'
print('tiling labels patched')
PY

# Window title: cleanup lived in a destroy() override, which a destroy from C
# (the panel taking its children down) skips, leaving the focus handler
# writing to disposed labels. The destroy signal always runs.
python3 -I - "$v/windows/apps/windowTitle.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
if '_onTitleDestroy' not in s:
    anchor = """        this._overviewHidingId = Main.overview.connect('hiding', () => {
            this._stopHoverTracking();
            this._setHoverWindow(null);
        });
"""
    assert s.count(anchor) == 1, 'window title constructor changed upstream'
    s = s.replace(anchor, anchor + """        this.connect('destroy', () => this._onTitleDestroy());
""")
    old = """    destroy() {
        this._stopHoverTracking();
"""
    assert s.count(old) == 1, 'window title destroy changed upstream'
    s = s.replace(old, """    _onTitleDestroy() {
        this._stopHoverTracking();
""")
    old = """            this._focusWindow.disconnect(this._titleSignal);
        super.destroy();
    }"""
    assert s.count(old) == 1, 'window title destroy end changed upstream'
    s = s.replace(old, """            this._focusWindow.disconnect(this._titleSignal);
        this._focusWindow = null;
    }""")
    open(p, 'w').write(s)
    print('window title destroy patched')
PY
# GNOME 51 removed Shell.GLSLEffect: the corners effects build on our bridge
# (lib/glslEffect.js), which keeps its API on 50 and 51.
python3 -I - "$v/corners/effect" <<'PY'
import sys, os
root = sys.argv[1]
for name in ['linear_filter_effect.js', 'clip_shadow_effect.js', 'rounded_corners_effect.js']:
    p = os.path.join(root, name)
    s = open(p).read()
    if 'GLSLEffect }' in s or "glslEffect.js'" in s:
        continue
    assert 'extends Shell.GLSLEffect' in s and 'vfunc_build_pipeline()' in s, 'corners effect changed upstream: ' + name
    s = s.replace("import Shell from 'gi://Shell';", "import { GLSLEffect } from '../../../lib/glslEffect.js';")
    s = s.replace('extends Shell.GLSLEffect', 'extends GLSLEffect')
    s = s.replace('vfunc_build_pipeline()', 'buildPipeline()')
    assert 'Shell.' not in s, 'corners effect uses Shell elsewhere: ' + name
    open(p, 'w').write(s)
print('corners effects on the GLSL bridge')
PY
# Hot corners' colour effects are whole GLSL programs for
# get_static_shader_source, which GNOME 51 dropped for Cogl snippets. There
# each program runs as a replacing snippet, its main() renamed.
python3 -I - "$v/hotcorners/src/extension/shaders.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
if 'Super G: snippet' not in s:
    assert s.count('vfunc_get_static_shader_source() {') == 6, 'hot corners shaders changed upstream'
    s = s.replace("import Clutter from 'gi://Clutter';", """import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';

// Super G: snippet form of a whole fragment program, for GNOME 51. Only one
// of the two vfuncs exists on a given GNOME.
const SNIPPETS = !Clutter.ShaderEffect.prototype.set_shader_source;
const STATIC_SOURCE = SNIPPETS ? 'vfunc_get_static_snippet' : 'vfunc_get_static_shader_source';
function program(source) {
    if (!SNIPPETS)
        return source;
    const declarations = source
        .replace(/uniform\\s+sampler2D\\s+tex\\s*;/, '#define tex cogl_sampler0')
        .replace(/void\\s+main\\s*\\(\\s*\\)/, 'void super_g_main()');
    const snippet = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, declarations, null);
    snippet.set_replace('super_g_main();');
    return snippet;
}""")
    s = s.replace('vfunc_get_static_shader_source() {\n        return ', '[STATIC_SOURCE]() {\n        return program(')
    import re
    s = re.sub(r'(return program\(ShaderLib\.[^;]*\));', r'\1);', s)
    s = s.replace('this.set_shader_source(ShaderLib', 'this.set_shader_source?.(ShaderLib')
    assert s.count('[STATIC_SOURCE]()') == 6 and s.count('return program(') == 6
    open(p, 'w').write(s)
print('hot corners shaders on snippets')
PY
# Lock screen: GNOME 51 dropped Clutter.get_default_backend(), and the prompt's
# fallback asked the extension object (no get_context) for one. The stage's
# context has it on every GNOME we support.
python3 -I - "$v/lockscreen/src/main" <<'PY'
import sys, os, re
root = sys.argv[1]
pat = re.compile(r'this(\._extension)?\.get_context \? this(\._extension)?\.get_context\(\)\.get_backend\(\) : Clutter\.get_default_backend\(\)')
for name in ['cupertinoPromptManager.js', 'wackClock.js']:
    p = os.path.join(root, name)
    s = open(p).read()
    s2 = pat.sub('global.stage.context.get_backend()', s)
    assert 'get_default_backend()' not in s2.replace('Clutter.get_default_backend() on 47', ''), 'lock screen backend lookup changed upstream: ' + name
    if s2 != s:
        open(p, 'w').write(s2)
print('lock screen backend patched')
PY
# Lock screen: a gi://Blur typelib can outlive the Clutter it was built for
# (one left from GNOME 50 throws on GNOME 51); fall back to the shell's blur.
python3 -I - "$v/lockscreen/src/main/notificationManager.js" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = """        if (Blur) {
            return new Blur.BlurEffect({
                name: NOTIF_BLUR_NAME,
                mode: Blur.BlurMode.BACKGROUND,
                radius: NOTIF_BLUR_RADIUS,
                brightness: NOTIF_BLUR_BRIGHTNESS,
                corner_radius: NOTIF_CARD_RADIUS,
            });
        } else {"""
new = """        if (Blur) {
            try {
                return new Blur.BlurEffect({
                    name: NOTIF_BLUR_NAME,
                    mode: Blur.BlurMode.BACKGROUND,
                    radius: NOTIF_BLUR_RADIUS,
                    brightness: NOTIF_BLUR_BRIGHTNESS,
                    corner_radius: NOTIF_CARD_RADIUS,
                });
            } catch (e) {
                console.warn('super-g: gi://Blur unusable here, using Shell.BlurEffect', e.message);
                Blur = null;
            }
        }
        {"""
if 'gi://Blur unusable' not in s:
    assert old in s, 'lock screen card blur changed upstream'
    s = s.replace(old, new)
    open(p, 'w').write(s)
print('lock screen blur fallback patched')
PY
# Lock screen on GNOME 51: its dialog keeps the switch-user and login-options
# buttons in a group of their own, tells the clock how to sign in, and lays the
# password row out round a centred field. Plus what we add to WACK's clock.
python3 -I - "$v/lockscreen" "$v/windows/apps/calendar.js" <<'PY'
import sys
root, calendar = sys.argv[1:]
def patch(path, done, pairs, what):
    s = open(path).read()
    if done in s:
        return
    for old, new in pairs:
        assert s.count(old) == 1, what + ' changed upstream'
        s = s.replace(old, new)
    open(path, 'w').write(s)

patch(root + '/extension.js', '_dialogGone', [
    ("""        this._dialog = dialog;
        this._originalClock""", """        this._dialog = dialog;
        // GNOME destroys the dialog at unlock, before this engine stops.
        this._dialogGone = false;
        dialog.connect('destroy', () => (this._dialogGone = true));
        this._originalClock"""),
    ("""                dialog._otherUserButton,
                this._messageManager.scrollView
""", """                dialog._bottomButtonGroup ?? dialog._otherUserButton,
                this._messageManager.scrollView,
                dialog._authIndicatorButton ?? null
"""),
    ("""        const wrapped = () => {
            const result =""", """        const wrapped = () => {
            if (this._dialogGone) {
                this._idleSources?.delete(id);
                return GLib.SOURCE_REMOVE;
            }
            const result ="""),
], 'lock screen extension')

patch(root + '/src/main/layoutManager.js', '_authIndicator', [
    ("messageContainer = null) {", "messageContainer = null, authIndicator = null) {"),
    ("""        this._messageContainer = messageContainer;
    }""", """        this._messageContainer = messageContainer;
        this._authIndicator = authIndicator;
    }"""),
    ("const SWITCH_USER_MARGIN = 24;", """const SWITCH_USER_MARGIN = 24;
// Under the avatar's top: the password row and a message of two lines, clear of
// the screen's edge. Fixed, so nothing jumps when a message comes.
const PROMPT_ROOM = 184;"""),
    ("stackY = Math.floor(height * CUPERTINO_PROMPT_VERTICAL_FRACTION) - anchorH;",
     """const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
            stackY = Math.min(Math.floor(height * CUPERTINO_PROMPT_VERTICAL_FRACTION) - anchorH,
                height - PROMPT_ROOM * scale);"""),
    ("import GObject from 'gi://GObject';\n", "import GObject from 'gi://GObject';\nimport St from 'gi://St';\n"),
    ("        // Allocate switch user button if present", """        if (this._authIndicator?.visible) {
            const [, , natWidth, natHeight] = this._authIndicator.get_preferred_size();
            const isRTL = this._authIndicator.get_text_direction() === Clutter.TextDirection.RTL;
            const x1 = isRTL ? box.x2 - natWidth - SWITCH_USER_MARGIN : box.x1 + SWITCH_USER_MARGIN;
            const y1 = box.y2 - natHeight - SWITCH_USER_MARGIN;
            this._authIndicator.allocate(new Clutter.ActorBox({x1, y1, x2: x1 + natWidth, y2: y1 + natHeight}));
        }

        // Allocate switch user button if present"""),
], 'lock screen layout')

patch(root + '/src/main/wackClock.js', 'selectAuthHint', [
    ("""        _updateHint() {
            this._hint.text = this._seat""", """        _updateHint() {
            this._hint.text = this._authHint || (this._seat"""),
    ("""                : shellGettext('Click or press a key to unlock');
        }
""", """                : shellGettext('Click or press a key to unlock'));
        }

        // GNOME 51's dialog calls this when the way to sign in changes.
        selectAuthHint(hint) {
            this._authHint = hint;
            this._updateHint();
        }
"""),
    ("            this._time.set_style(tone);", """            this.luminance = y;
            // lib/clockGlass.js draws the digits its own way.
            this._time.set_style(this.timeStyle?.(y, tone) ?? tone);"""),
], 'lock screen clock')

patch(root + '/stylesheet.css', 'Super G: GNOME 51', [
    (""".wack-cupertino-prompt .login-dialog-button-box {
""", """/* Super G: GNOME 51 centres the field between two equal slots, so the row is
   wider, and its margins ate the row's height (the field was 18 px tall).
   Its gap above the avatar is not ours either. */
.wack-cupertino-prompt .login-dialog-prompt-layout,
.wack-cupertino-prompt.login-dialog-prompt-layout {
    width: 340px !important;
}

.wack-cupertino-rest .login-dialog-prompt-layout,
.wack-cupertino-prompt .login-dialog-prompt-layout {
    margin-top: 0 !important;
}

.wack-cupertino-prompt .login-dialog-prompt-entry-area {
    margin: 0 8px !important;
}

.wack-cupertino-prompt .login-dialog-button-box .login-dialog-button {
    margin-top: 0 !important;
    margin-bottom: 0 !important;
}

.wack-cupertino-prompt .login-dialog-button-box {
"""),
], 'lock screen styles')

# Moving the clock back to the middle showed it again, on the lock screen too.
patch(calendar, 'wasVisible', [
    ("""        const currentParent = dateMenu.container.get_parent();
""", """        const currentParent = dateMenu.container.get_parent();
        const wasVisible = dateMenu.container.visible;
"""),
    ("""        originalParent.insert_child_at_index(dateMenu.container, insertIndex);
""", """        originalParent.insert_child_at_index(dateMenu.container, insertIndex);
        dateMenu.container.visible = wasVisible;
"""),
], 'calendar move')
print('lock screen fitted to GNOME 51')
PY
