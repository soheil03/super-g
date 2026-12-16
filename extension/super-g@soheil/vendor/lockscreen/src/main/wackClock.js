import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Gettext from 'gettext';

import { HINT_TIMEOUT, CROSSFADE_TIME, getPrettyDate } from './constants.js';
import { getHintTextStyle } from './colorUtils.js';
import { stripLuminance } from '../../../../lib/wallpaper.js';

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

const shellGettext = Gettext.domain('gnome-shell').gettext.bind(Gettext.domain('gnome-shell'));

/**
 * WackClock handles the custom clock widget for the lock screen.
 * It manages the time, date, and the interaction hint (e.g., "Swipe up to unlock").
 */
export const WackClock = GObject.registerClass(
    class WackClock extends St.BoxLayout {
        _init() {
            super._init({
                style_class: 'unlock-dialog-clock',
                vertical: true,
                y_align: Clutter.ActorAlign.CENTER,
            });

            // Initialize UI components for the clock
            this._dateOutput = new St.Label({
                style_class: 'wack-date',
                x_align: Clutter.ActorAlign.CENTER,
            });

            this._time = new St.Label({
                style_class: 'unlock-dialog-clock-time wack-time',
                x_align: Clutter.ActorAlign.CENTER,
            });

            this._hint = new St.Label({
                style_class: 'unlock-dialog-clock-hint',
                x_align: Clutter.ActorAlign.CENTER,
                opacity: 0,
                visible: true,
            });

            this.add_child(this._dateOutput);
            this.add_child(this._time);

            // Setup the wall clock to update every minute
            this._wallClock = new GnomeDesktop.WallClock({ time_only: true });
            this._wallClock.connectObject('notify::clock',
                this._updateTime.bind(this), this);

            // 12h/24h preference — may be overridden externally via setClockFormat()
            this._clockFormatOverride = null;
            this._interfaceSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
            this._interfaceSettings.connectObject(
                'changed::clock-format', () => this._updateTime(), this);

            // Update the hint based on whether the device is in touch mode
            // get_context() was added in GNOME 48; fall back to Clutter.get_default_backend() on 47.
            const backend = global.stage.context.get_backend();
            this._seat = backend.get_default_seat();
            this._seat.connectObject('notify::touch-mode',
                this._updateHint.bind(this), this);

            // Handle power save mode changes to prevent flicker
            this._monitorManager = global.backend.get_monitor_manager();
            this._monitorManager.connectObject('power-save-mode-changed',
                () => (this._hint.opacity = 0), this);

            // Show the hint only after a period of user inactivity
            this._idleMonitor = global.backend.get_core_idle_monitor();
            this._idleWatchId = this._idleMonitor.add_idle_watch(HINT_TIMEOUT * 1000, () => {
                this._hint.ease({ opacity: 255, duration: CROSSFADE_TIME });
            });

            // Periodically refresh the date string
            this._dateTimeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60,
                () => { this._updateDate(); return GLib.SOURCE_CONTINUE; });

            this._dateStyle = 'full';

            this._updateTime();
            this._updateDate();
            this._updateHint();
        }

        /**
         * Override the 12h/24h format independently of the system gsettings.
         * Pass null to revert to the system setting.
         * @param {'12h'|'24h'|null} format
         */
        setClockFormat(format) {
            this._clockFormatOverride = format;
            this._updateTime();
        }

        /**
         * Set the date style ('short' or 'full').
         * @param {'short'|'full'} style
         */
        setDateStyle(style) {
            if (this._dateStyle === style)
                return;
            this._dateStyle = style ?? 'full';
            this._updateDate();
        }

        /**
         * Set the locale override for date formatting.
         * Pass null or undefined to follow the system/environment default.
         * @param {string|null} locale
         */
        setLocale(locale) {
            if (this._locale === locale)
                return;
            this._locale = locale ?? null;
            this._updateDate();
            this._updateHint();
        }

        _updateTime() {
            const clockFormat = this._clockFormatOverride
                ?? this._interfaceSettings.get_string('clock-format');

            const now = GLib.DateTime.new_now_local();

            if (clockFormat === '12h') {
                // %-I strips leading zero on hour (Linux only)
                this._time.text = now.format('%-I:%M');
            } else {
                this._time.text = now.format('%H:%M');
            }
        }

        _updateDate() {
            this._dateOutput.text = getPrettyDate(this._dateStyle, this._wallClock, this._locale);
        }

        /**
         * Standardizes the unlock hint text for desktop and touch devices.
         */
        _updateHint() {
            this._hint.text = this._authHint || (this._seat.touch_mode
                ? shellGettext('Swipe up to unlock')
                : shellGettext('Click or press a key to unlock'));
        }

        // GNOME 51's dialog calls this when the way to sign in changes.
        selectAuthHint(hint) {
            this._authHint = hint;
            this._updateHint();
        }

        /**
         * Gets the relative luminance of the clock's current base text color.
         * @returns {number}
         */
        getTextLuminance() {
            return 1.0; // Statically white text
        }

        setWallpaperAlpha(alpha, promptColor = null, uri = null) {
            const y = uri ? stripLuminance(uri, 'top', 0.35, 0.25, 0.75) : null;
            const tone = clockTone(y, alpha);
            this.luminance = y;
            // lib/clockGlass.js draws the digits its own way.
            this._time.set_style(this.timeStyle?.(y, tone) ?? tone);
            this._dateOutput.set_style(tone);
            if (this._hint)
                this._hint.set_style(getHintTextStyle(promptColor, alpha));
        }



        /**
         * Clean up timers, monitors, and signal handlers.
         */
        destroy() {
            this._wallClock.disconnectObject(this);
            this._wallClock = null;

            this._interfaceSettings.disconnectObject(this);
            this._interfaceSettings = null;
            this._clockFormatOverride = null;

            this._seat.disconnectObject(this);
            this._seat = null;

            this._monitorManager.disconnectObject(this);
            this._monitorManager = null;

            if (this._idleMonitor && this._idleWatchId) {
                this._idleMonitor.remove_watch(this._idleWatchId);
                this._idleWatchId = null;
            }
            this._idleMonitor = null;

            if (this._dateTimeoutId) {
                GLib.source_remove(this._dateTimeoutId);
                this._dateTimeoutId = null;
            }

            super.destroy();
        }
    });
