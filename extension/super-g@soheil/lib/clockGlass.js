// SPDX-License-Identifier: GPL-3.0-or-later
// The lock screen's digits as glass: the label is drawn offscreen as a mask,
// and one pass fills it with what lies behind, bent along a bevel found from
// the mask itself (a glyph has no distance field to ask). The finish follows
// the crystal and liquid glass of lib/glass.js.

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Mtk from 'gi://Mtk';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {createRenderTarget} from '../vendor/blur/effects/blur/kawase_passes.js';
import {GLSLEffect} from './glslEffect.js';
import {wallpaperLight} from './sceneLight.js';
import {blit, paintSource, trackPaintingView, untrackPaintingView} from './glass.js';

const DECLARATIONS = `
uniform float texel_u;
uniform float texel_v;
uniform float back_u;
uniform float back_v;
uniform float back_ku;
uniform float back_kv;
uniform float bevel;
uniform float throw_pt;
uniform float frost;
uniform float band_lo;
uniform float band_hi;
uniform float glint;
uniform float shadow;
uniform float key_x;
uniform float key_y;

const vec3 G_LUMA = vec3(0.2126, 0.7152, 0.0722);
const float G_CHROMA = 1.1;
const float G_STEP = 0.39269908;
const int G_TAPS = 64;
const float G_GOLDEN = 2.39996323;
`;

// texel_*: one point in the mask. back_u/v + uv * back_k*: the mask's
// coordinates in the copy of what's behind.
const CODE = `
vec2 uv = cogl_tex_coord_in[0].st;
vec2 pt = vec2(texel_u, texel_v);
float a = texture2D(cogl_sampler0, uv).a;
vec2 slope = vec2(0.0);
float near = 0.0;
// A sunflower of taps: rings showed as steps down the bevel.
for (int i = 0; i < G_TAPS; i++) {
    float turn = float(i) * G_GOLDEN;
    vec2 dir = vec2(cos(turn), sin(turn));
    float m = texture2D(cogl_sampler0, uv + dir * pt * bevel * sqrt((float(i) + 0.5) / float(G_TAPS))).a;
    slope += dir * m;
    near += m;
}
near /= float(G_TAPS);
// A straight edge's half disc of taps averages 1 / pi.
float steep = clamp(length(slope) / float(G_TAPS) * 3.14159265, 0.0, 1.0);
vec2 n = steep > 0.001 ? -normalize(slope) : vec2(0.0);

// The bevel shows what lies further in, as the panels' does.
vec2 to_back = vec2(back_ku, back_kv);
vec2 at = vec2(back_u, back_v) + (uv - n * pt * throw_pt * steep * steep) * to_back;
vec3 b = texture2D(cogl_sampler1, at).rgb;
for (int i = 0; i < 16; i++) {
    vec2 dir = vec2(cos(float(i) * G_STEP), sin(float(i) * G_STEP));
    float reach = mod(float(i), 2.0) < 0.5 ? 1.0 : 0.5;
    b += texture2D(cogl_sampler1, at + dir * reach * pt * frost * to_back).rgb;
}
b /= 17.0;
float y = dot(b, G_LUMA);
vec3 face = vec3(band_lo + (band_hi - band_lo) * y) + G_CHROMA * (b - y);

// Light from above: the far wall gathers it, the near one turns away.
float toward = dot(n, vec2(key_x, key_y));
face *= 1.0 - 0.34 * steep * max(toward, 0.0);
face += (1.0 - face) * 0.3 * steep * max(-toward, 0.0);

// The edge: a point wide, bright where it faces the light or turns from it.
float edge = clamp(a - texture2D(cogl_sampler0, uv + n * pt * 1.2).a, 0.0, 1.0);
face += (1.0 - face) * glint * edge * (0.25 + 0.75 * abs(toward));

float dark = shadow * near * (1.0 - a);
cogl_color_out = vec4(clamp(face, 0.0, 1.0) * a, a + dark) * cogl_color_in.a;
`;

const UNIFORMS = ['texel_u', 'texel_v', 'back_u', 'back_v', 'back_ku', 'back_kv',
    'bevel', 'throw_pt', 'frost', 'band_lo', 'band_hi', 'glint', 'shadow', 'key_x', 'key_y'];

const ClockGlassEffect = GObject.registerClass({
    GTypeName: 'SuperGClockGlassEffect',
}, class ClockGlassEffect extends GLSLEffect {
    _init() {
        super._init();
        this._loc = Object.fromEntries(UNIFORMS.map(u => [u, this.get_uniform_location(u)]));
        this._copy = null;
    }

    buildPipeline() {
        this.add_glsl_snippet(Cogl.SnippetHook.FRAGMENT, DECLARATIONS, CODE, false);
    }

    setUniforms(values) {
        for (const [name, v] of Object.entries(values))
            this.set_uniform_float(this._loc[name], 1, [v]);
    }

    vfunc_paint_target(node, paintContext) {
        this._capture(paintContext);
        // Nothing to show yet: the digits would be solid for a frame.
        if (!this._copy)
            return;
        const pipeline = this.get_pipeline();
        if (pipeline !== this._bound || this._copy.texture !== this._boundTexture) {
            pipeline.set_layer_texture(1, this._copy.texture);
            pipeline.set_layer_filters(1, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
            pipeline.set_layer_wrap_mode(1, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
            pipeline.set_layer_combine(1, 'RGBA = REPLACE(PREVIOUS)');
            [this._bound, this._boundTexture] = [pipeline, this._copy.texture];
        }
        super.vfunc_paint_target(node, paintContext);
    }

    // Copy the pixels behind the digits. They only change with the wallpaper,
    // so a frame that can't be copied clean keeps the copy there is.
    _capture(paintContext) {
        const actor = this.get_actor();
        const source = paintSource(paintContext);
        const mask = this.get_texture();
        if (source.borrowed || !mask || !actor.width || !actor.height)
            return;
        const {fb, scale} = source;
        const rect = actor.get_transformed_extents();
        const x1 = Math.max(0, Math.floor((rect.get_x() - source.x) * scale));
        const y1 = Math.max(0, Math.floor((rect.get_y() - source.y) * scale));
        const x2 = Math.min(fb.get_width(), Math.ceil((rect.get_x() + rect.get_width() - source.x) * scale));
        const y2 = Math.min(fb.get_height(), Math.ceil((rect.get_y() + rect.get_height() - source.y) * scale));
        const width = x2 - x1, height = y2 - y1;
        if (width < 1 || height < 1)
            return;

        // Outside a partial redraw the buffer still holds our own last frame.
        const clip = paintContext.get_redraw_clip?.();
        const box = new Mtk.Rectangle({x: Math.floor(source.x + x1 / scale), y: Math.floor(source.y + y1 / scale),
            width: Math.ceil(width / scale), height: Math.ceil(height / scale)});
        if (clip && clip.contains_rectangle(box) !== Mtk.RegionOverlap.IN) {
            if (!this._copy)
                actor.queue_redraw();
            return;
        }
        if (this._copy?.width !== width || this._copy?.height !== height)
            this._copy = createRenderTarget(fb.get_context(), width, height);
        blit(fb, this._copy.framebuffer, x1, y1, 0, 0, width, height);

        // The mask is the actor plus a pixel or two of padding, at a whole
        // scale: centres line up, and a point is the same share of both.
        const perPoint = Math.ceil(actor.get_resource_scale());
        const maskW = mask.get_width() / perPoint, maskH = mask.get_height() / perPoint;
        const shownW = rect.get_width() * scale, shownH = rect.get_height() * scale;
        const ku = maskW / actor.width * shownW / width, kv = maskH / actor.height * shownH / height;
        const cu = ((rect.get_x() + rect.get_width() / 2 - source.x) * scale - x1) / width;
        const cv = ((rect.get_y() + rect.get_height() / 2 - source.y) * scale - y1) / height;
        this.setUniforms({texel_u: 1 / maskW, texel_v: 1 / maskH,
            back_u: cu - ku / 2, back_v: cv - kv / 2, back_ku: ku, back_kv: kv});
    }
});

// Over a wallpaper past this linear luminance the glass darkens instead of
// lightening; the same point where WACK's solid digits go dark.
const DARK_AT = 0.4;
const BANDS = {light: {band_lo: 0.42, band_hi: 1.0, shadow: 0.34}, dark: {band_lo: 0.04, band_hi: 0.5, shadow: 0.14}};
const FINISH = {crystal: {frost: 2, glint: 0.95}, liquid: {frost: 3, glint: 0.6}, frosted: {frost: 9, glint: 0.4}};
// Light from the upper left, turned towards the wallpaper's own for crystal.
const KEY = [-0.5, -0.8660254];
const CLOCK_AT = 0.25;

function clockKey(settings) {
    const amount = settings.get_string('glass-style') === 'crystal' ? settings.get_double('glass-light') : 0;
    const monitor = Main.layoutManager.primaryMonitor;
    if (!amount || !monitor)
        return KEY;
    const dark = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).get_string('color-scheme') === 'prefer-dark';
    const fall = wallpaperLight(monitor, dark, monitor.x + monitor.width / 2, monitor.y + monitor.height * CLOCK_AT);
    if (!fall)
        return KEY;
    const t = fall.sun * amount;
    const x = KEY[0] + (fall.x - KEY[0]) * t, y = KEY[1] + (fall.y - KEY[1]) * t;
    const length = Math.hypot(x, y);
    return length > 0.001 ? [x / length, y / length] : KEY;
}
// Shares of the font size: the bevel, and how far it throws.
const BEVEL = 0.055;
const THROW = 0.2;
// Room in the mask for the edge and the shadow.
const SIDE_PAD = 16;

// Dresses WACK's clock: the size of its digits, and glass if asked for.
export class ClockGlass {
    constructor(clock, settings) {
        this._time = clock._time;
        this._clock = clock;
        const size = settings.get_int('lock-clock-size');
        const glass = settings.get_string('lock-clock-style') === 'glass';
        if (glass) {
            trackPaintingView();
            this._effect = new ClockGlassEffect();
            const [key_x, key_y] = clockKey(settings);
            this._effect.setUniforms({key_x, key_y, bevel: size * BEVEL, throw_pt: size * THROW,
                ...FINISH[settings.get_string('glass-style')] ?? FINISH.liquid});
            this._time.add_effect_with_name('super-g-clock-glass', this._effect);
        }
        clock.timeStyle = (y, tone) => {
            if (!glass)
                return `${tone} font-size: ${size}px;`;
            this._effect.setUniforms(BANDS[y !== null && y >= DARK_AT ? 'dark' : 'light']);
            this._effect.queue_repaint();
            return `color: #ffffff; text-shadow: none; font-weight: 700; font-size: ${size}px; padding: 0 ${SIDE_PAD}px;`;
        };
        this._time.set_style(clock.timeStyle(clock.luminance ?? null, ''));
    }

    destroy() {
        this._clock.timeStyle = null;
        if (this._effect) {
            this._time.remove_effect(this._effect);
            this._effect = null;
            untrackPaintingView();
        }
    }
}
