// SPDX-License-Identifier: GPL-3.0-or-later
// Where the light on each monitor comes from: the brightest area of what the
// screen shows, the wallpaper and the windows over it. Crystal glass turns its
// edge towards it. Known limit: a window counts as one flat colour, so a video
// doesn't move the light.

import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {sceneCells} from './backdrop.js';

const COLS = 24, ROWS = 16;
// Only what is brighter than this far between the average and the brightest
// cell counts as the light.
const LIGHT_FROM = 0.5;
// The light's lead over the average, in luma, where it starts to count and
// where it counts in full. An even wallpaper has none.
const LEAD_FROM = 0.12;
const LEAD_FULL = 0.4;
// Nearer than this share of the monitor's height, light has no direction.
const NEAR = 0.25;
// The edge stays nearly the one measured on macOS: its axis turns this far.
const MAX_TURN = 35 * Math.PI / 180;
const EASE_MS = 400;
const SAME = 0.004;

const LUMA = [0.2126, 0.7152, 0.0722];
const luma = c => c.reduce((sum, v, i) => sum + v * LUMA[i], 0);
const smooth = (a, b, x) => {
    const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// The light in a grid of [r, g, b] cells, as [x, y, r, g, b, strength]: its
// place as shares of the grid, its colour at full brightness.
export function lightIn(cells, cols, rows) {
    const lumas = cells.map(luma);
    const mean = lumas.reduce((a, b) => a + b, 0) / lumas.length;
    const from = mean + (Math.max(...lumas) - mean) * LIGHT_FROM;
    const sum = [0, 0, 0, 0, 0, 0];
    let total = 0;
    lumas.forEach((l, i) => {
        const weight = Math.max(l - from, 0);
        if (!weight)
            return;
        total += weight;
        [(i % cols + 0.5) / cols, (Math.floor(i / cols) + 0.5) / rows, ...cells[i], l]
            .forEach((v, j) => (sum[j] += v * weight));
    });
    if (!total)
        return [0.5, 0, 1, 1, 1, 0];
    const [x, y, r, g, b, lit] = sum.map(v => v / total);
    const top = Math.max(r, g, b, 0.001);
    return [x, y, r / top, g / top, b / top, smooth(LEAD_FROM, LEAD_FULL, lit - mean)];
}

// How the light falls on a surface centred at (cx, cy) of a monitor: the unit
// vector to it, the edge's axis, the colour and how much of it applies.
export function fallOn(light, monitor, cx, cy) {
    const [x, y, r, g, b, strength] = light;
    const dx = monitor.x + x * monitor.width - cx, dy = monitor.y + y * monitor.height - cy;
    const far = Math.hypot(dx, dy);
    const sun = strength * smooth(0, NEAR * monitor.height, far);
    if (sun <= 0)
        return null;
    return {x: dx / far, y: dy / far, rgb: [r, g, b], sun};
}

// The wallpaper's light alone, for the lock screen, where no window shows.
export function wallpaperLight(monitor, darkApps, cx, cy) {
    const cells = sceneCells(monitor, darkApps, COLS, ROWS, {windows: false});
    return fallOn(lightIn(cells, COLS, ROWS), monitor, cx, cy);
}

// The edge's axis for light from `x` (a unit vector's), taken by `amount`.
export function edgeAxis(x, amount) {
    const turn = MAX_TURN * x * amount;
    return [Math.sin(turn), -Math.cos(turn)];
}

// One light per monitor, eased from where it was. onChange runs at each step.
export class SceneLight {
    constructor(onChange) {
        this._onChange = onChange;
        this._lights = [];
        this._timeline = null;
    }

    update(darkApps) {
        const next = Main.layoutManager.monitors.map(m => lightIn(sceneCells(m, darkApps, COLS, ROWS), COLS, ROWS));
        const from = next.map((light, i) => this._lights[i] ?? light);
        const same = this._lights.length === next.length &&
            next.every((light, i) => light.every((v, j) => Math.abs(v - from[i][j]) < SAME));
        if (same)
            return;
        const settle = t => {
            this._lights = next.map((light, i) => mix(from[i], light, t));
            this._onChange();
        };
        this._timeline?.stop();
        this._timeline = null;
        if (!this._lights.length || !St.Settings.get().enable_animations) {
            settle(1);
            return;
        }
        const timeline = this._timeline = new Clutter.Timeline({actor: global.stage, duration: EASE_MS});
        timeline.set_progress_mode(Clutter.AnimationMode.EASE_OUT_QUAD);
        timeline.connect('new-frame', () => settle(timeline.get_progress()));
        timeline.connect('completed', () => {
            this._timeline = null;
            settle(1);
        });
        timeline.start();
    }

    on(index, cx, cy) {
        const light = this._lights[index], monitor = Main.layoutManager.monitors[index];
        return light && monitor ? fallOn(light, monitor, cx, cy) : null;
    }

    destroy() {
        this._timeline?.stop();
        this._timeline = null;
        this._lights = [];
    }
}
