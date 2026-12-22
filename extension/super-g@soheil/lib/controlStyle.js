// SPDX-License-Identifier: GPL-3.0-or-later
// Quick settings dressed as macOS 27's Control Center, in GNOME's own layout.
// Every rule hangs off ROOT: without the class GNOME's look is untouched.

export const ROOT = 'super-g-cc';
// Set while the pieces are light glass, whether by theme or by what's behind.
export const LIGHT_ROOT = `${ROOT}-light`;
// The gap between a control and its submenu; GNOME's own between rows.
export const GAP = 12;
// Between notifications.
const CARD_GAP = 8;
// macOS's system blue, for the glyph on a white badge.
const BLUE = '#0a7aff';

const DARK = {text: '#ffffff', dim: 'rgba(255,255,255,0.82)', faint: 'rgba(255,255,255,0.6)', badge: 'rgba(255,255,255,0.22)',
    track: 'rgba(255,255,255,0.3)', wash: 'rgba(255,255,255,0.1)', press: 'rgba(255,255,255,0.2)', fill: '#ffffff', halo: '0 0 4px rgba(0,0,0,0.28)'};
const LIGHT = {text: '#1b1b1f', dim: 'rgba(0,0,0,0.66)', faint: 'rgba(0,0,0,0.5)', badge: 'rgba(0,0,0,0.11)',
    track: 'rgba(0,0,0,0.16)', wash: 'rgba(0,0,0,0.05)', press: 'rgba(0,0,0,0.1)', fill: '#1b1b1f', halo: 'none'};

// Dark glass that glows under the pointer needs no fill for it, which stopped
// half way across a control with a menu. On light glass a glow barely shows.
const DARK_GLOW = {...DARK, hover: 'transparent', down: 'transparent'};

const under = root => (sel, body) => `${sel.split(',').map(s => `${root} ${s.trim()}`).join(', ')} { ${body} }`;
const states = (sel, ...names) => names.map(n => `${sel}:${n}`).join(', ');

// Our shell sheet hangs off #uiGroup and colours every state of every control.
// The class repeated outranks all of those at once; a selector for each state
// instead would slow the first opening, as St tries them all on every widget.
const SCOPE = `#uiGroup ${`.${ROOT}`.repeat(4)}`;

function colours(root, c, on) {
    const r = under(root);
    const system = '.quick-settings-system-item .icon-button';
    return [
        r('.quick-settings', `color: ${c.text};`),
        r(`.quick-toggle, .quick-toggle-has-menu, .quick-toggle-menu-button, .quick-slider, .quick-slider .icon-button, ${system}, .quick-settings-system-item .button`,
        `background-color: transparent; color: ${c.text}; border: none; box-shadow: none;`),
        r('.quick-toggle-has-menu .quick-toggle-separator, .quick-toggle-has-menu:checked .quick-toggle-separator', 'background-color: transparent; width: 0;'),
        r([states('.quick-toggle', 'hover', 'checked:hover'), states('.quick-toggle-has-menu .quick-toggle-menu-button', 'hover', 'checked:hover'),
            states(system, 'hover', 'checked:hover'), states('.quick-settings-system-item .button', 'hover'), '.quick-slider .icon-button:hover'].join(', '), `background-color: ${c.hover ?? c.wash};`),
        r([states('.quick-toggle', 'active', 'checked:active'), states('.quick-toggle-has-menu .quick-toggle-menu-button', 'active', 'checked:active'),
            states(system, 'active')].join(', '), `background-color: ${c.down ?? c.press};`),
        r('.quick-toggle .quick-toggle-title, .quick-toggle:checked .quick-toggle-title', `color: ${c.text}; text-shadow: ${c.halo};`),
        r('.quick-toggle .quick-toggle-subtitle, .quick-toggle:checked .quick-toggle-subtitle', `color: ${c.dim}; text-shadow: ${c.halo};`),
        r('.quick-toggle .quick-toggle-icon', `background-color: ${c.badge}; color: ${c.text};`),
        r('.quick-toggle:checked .quick-toggle-icon', `background-color: ${on.badge}; color: ${on.glyph};`),
        r('.quick-settings-system-item .power-item .quick-toggle-icon, .quick-settings-system-item .power-item:checked .quick-toggle-icon',
            `background-color: transparent; color: ${c.text};`),
        r(states(system, 'checked', 'checked:hover'), `background-color: ${on.badge}; color: ${on.glyph};`),
        r('.quick-toggle-has-menu .quick-toggle-menu-button StIcon, .quick-toggle-has-menu .quick-toggle-menu-button:checked StIcon', `color: ${c.faint};`),
        r('.quick-settings .slider', `color: ${c.fill}; -barlevel-background-color: ${c.track}; -barlevel-active-background-color: ${c.fill}; -slider-handle-border-color: transparent;`),
        r('.quick-toggle-menu', `background-color: transparent; color: ${c.text}; border: none; box-shadow: none;`),
        r('.quick-toggle-menu .header .title, .quick-toggle-menu .popup-menu-item', `color: ${c.text};`),
        r('.quick-toggle-menu .header .subtitle, .quick-toggle-menu .popup-inactive-menu-item, .quick-toggle-menu .popup-menu-item:insensitive', `color: ${c.dim};`),
        r('.quick-toggle-menu .popup-menu-item:hover, .quick-toggle-menu .popup-menu-item:focus, .quick-toggle-menu .popup-menu-item.selected', `background-color: ${c.wash}; color: ${c.text};`),
        r('.quick-toggle-menu .header .icon', `background-color: ${c.badge}; color: ${c.text};`),
        r('.quick-toggle-menu .header .icon.active', `background-color: ${on.badge}; color: ${on.glyph};`),
        r('.quick-toggle-menu .popup-separator-menu-item .popup-separator-menu-item-separator', `background-color: ${c.track};`),
        r('.kiwi-notifications, .kiwi-notifications .message .message-title, .kiwi-notifications .message .message-body, .kiwi-notifications .message-source-title', `color: ${c.text};`),
        r('.kiwi-notifications .message .event-time', `color: ${c.dim};`),
        r('.kiwi-notifications .message, .kiwi-notifications .message-list-clear-button', `background-color: ${c.wash}; color: ${c.text}; border: none; box-shadow: none;`),
        r('.kiwi-notifications .message-close-button, .kiwi-notifications .message-expand-button, .kiwi-notifications .message-collapse-button', `background-color: ${c.wash}; color: ${c.text};`),
        r('.kiwi-notifications .message:hover, .kiwi-notifications .message-list-clear-button:hover', `background-color: ${c.press};`),
        r(['.quick-toggle', '.quick-toggle-menu-button', system, '.quick-settings-system-item .button', '.quick-slider .icon-button', '.quick-slider .slider-bin']
            .map(s => `${s}:focus`).join(', '), `background-color: ${c.wash}; box-shadow: inset 0 0 0 2px ${c.dim} !important;`),
    ].join('\n');
}

// A control's width: GNOME's, or close to macOS's, whose labels have less air.
const WIDTHS = {compact: 180, standard: 204};

// glyph: the colour of a switched-on control's icon.
// glow: the glass itself answers the pointer.
export function controlCss({glyph = BLUE, width = 'compact', glow = false} = {}) {
    const r = under(SCOPE);
    return `/* Super G Control Center */
${[
        r('.quick-settings', 'padding: 4px 6px 12px; border-radius: 0; background-color: transparent; border: none; box-shadow: none;'),
        r('.quick-settings-grid', `spacing-rows: ${GAP}px; spacing-columns: ${GAP}px;`),
        r('.quick-toggle, .quick-toggle-has-menu', `min-width: ${WIDTHS[width]}px; max-width: ${WIDTHS[width]}px; min-height: 60px; border-radius: 999px;`),
        r('.quick-toggle-has-menu .quick-toggle', 'min-width: 0; max-width: none;'),
        r('.quick-toggle > StBoxLayout, .quick-toggle:ltr > StBoxLayout, .quick-toggle:rtl > StBoxLayout', 'padding: 0 12px; spacing: 10px;'),
        r('.quick-toggle-has-menu .quick-toggle:ltr > StBoxLayout', 'padding: 0 2px 0 12px;'),
        r('.quick-toggle-has-menu .quick-toggle:rtl > StBoxLayout', 'padding: 0 12px 0 2px;'),
        r('.quick-toggle .quick-toggle-icon', 'icon-size: 18px; padding: 9px; border-radius: 99px;'),
        r('.quick-toggle .quick-toggle-title', 'font-size: 14px; font-weight: 600;'),
        r('.quick-toggle .quick-toggle-subtitle', 'font-size: 12px; font-weight: 500;'),
        r('.quick-toggle-has-menu .quick-toggle-menu-button', 'padding: 0 14px 0 8px;'),
        r('.quick-toggle-has-menu .quick-toggle-menu-button:rtl', 'padding: 0 8px 0 14px;'),
        r('.quick-toggle-has-menu .quick-toggle-menu-button StIcon', 'icon-size: 14px;'),
        r('.background-apps-quick-toggle', 'min-width: 0; max-width: none; min-height: 44px;'),
        r('.quick-settings-system-item .icon-button, .quick-settings-system-item .button', 'min-width: 44px; min-height: 44px; padding: 0; border-radius: 99px;'),
        r('.quick-settings-system-item .icon-button StIcon', 'icon-size: 18px;'),
        r('.quick-settings-system-item .kiwi-dnd-button', 'width: 44px; height: 44px;'),
        r('.quick-settings-system-item .power-item', 'min-width: 0; max-width: none; min-height: 44px;'),
        r('.quick-settings-system-item .power-item > StBoxLayout', 'padding: 0 16px 0 14px; spacing: 7px;'),
        r('.quick-settings-system-item .power-item .quick-toggle-icon', 'icon-size: 18px; padding: 0;'),
        r('.quick-slider', 'min-height: 50px; padding: 0 10px 0 14px;'),
        r('.quick-slider > StBoxLayout', 'spacing: 6px;'),
        r('.quick-slider .icon-button', 'padding: 6px; border-radius: 99px;'),
        r('.quick-slider .icon-button StIcon', 'icon-size: 17px;'),
        r('.quick-slider .slider-bin', 'padding: 6px;'),
        r('.quick-settings .slider', '-barlevel-height: 5px; -slider-handle-radius: 0px; -slider-handle-border-width: 0px;'),
        r('.quick-toggle-menu', `margin: ${GAP}px 0 0; padding: 14px; border-radius: 26px;`),
        r('.quick-toggle-menu .header .title', 'font-size: 15px; font-weight: 700;'),
        r('.quick-toggle-menu .header .icon', 'icon-size: 18px; padding: 9px; border-radius: 99px;'),
        r('.quick-toggle-menu .popup-menu-item', 'font-size: 14px; border-radius: 12px;'),
        // The last card's gap is part of the bottom padding.
        r('.kiwi-notifications', `max-width: none; padding: 8px 10px ${10 - CARD_GAP}px;`),
        r('.kiwi-notifications .kiwi-header-label', 'font-size: 14px; font-weight: 600;'),
        r('.kiwi-notifications .message', `border-radius: 18px; margin: 0 0 ${CARD_GAP}px !important;`),
        colours(SCOPE, glow ? DARK_GLOW : DARK, {badge: '#ffffff', glyph}),
        colours(`${SCOPE}.${LIGHT_ROOT}`, LIGHT, {badge: glyph, glyph: '#ffffff'}),
    ].join('\n')}
`;
}
