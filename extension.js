// Mock RAM Monitor - GNOME Shell Extension
// Shows a fake/mock RAM usage in the top bar

import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

// ── CONFIG: tweak these to your liking ───────────────────────────────────────
const TOTAL_RAM_GB   = 16;      // Fake total RAM in GB
const BASE_USED_GB   = 8.4;     // Base "used" amount in GB
const FLUCTUATION_GB = 0.6;     // How much it randomly fluctuates ±
const UPDATE_INTERVAL_MS = 3000; // How often to refresh (milliseconds)
// ─────────────────────────────────────────────────────────────────────────────

export default class MockRamMonitor extends Extension {
    enable() {
        this._indicator = new PanelMenu.Button(0.0, 'Mock RAM Monitor', false);

        // Container for icon + label
        const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});

        // RAM chip icon (unicode)
        this._icon = new St.Label({
            text: '🧠',
            y_align: Clutter.ActorAlign.CENTER,
            style: 'padding-right: 4px; font-size: 14px;',
        });

        // Text label
        this._label = new St.Label({
            text: 'RAM: --',
            y_align: Clutter.ActorAlign.CENTER,
            style: 'font-size: 12px;',
        });

        box.add_child(this._icon);
        box.add_child(this._label);
        this._indicator.add_child(box);

        // ── Popup menu ────────────────────────────────────────────────────────
        this._totalItem = new PopupMenu.PopupMenuItem(`Total:  ${TOTAL_RAM_GB} GB`, {reactive: false});
        this._usedItem  = new PopupMenu.PopupMenuItem('Used:   --',                 {reactive: false});
        this._freeItem  = new PopupMenu.PopupMenuItem('Free:   --',                 {reactive: false});
        this._pctItem   = new PopupMenu.PopupMenuItem('Usage:  --',                 {reactive: false});

        const sep = new PopupMenu.PopupSeparatorMenuItem();
        const note = new PopupMenu.PopupMenuItem('⚠ Values are simulated', {reactive: false});
        note.label.set_style('font-style: italic; color: #aaa;');

        this._indicator.menu.addMenuItem(this._totalItem);
        this._indicator.menu.addMenuItem(this._usedItem);
        this._indicator.menu.addMenuItem(this._freeItem);
        this._indicator.menu.addMenuItem(this._pctItem);
        this._indicator.menu.addMenuItem(sep);
        this._indicator.menu.addMenuItem(note);

        // Add to panel (right side)
        Main.panel.addToStatusArea(this.uuid, this._indicator);

        // Start updating
        this._update();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, UPDATE_INTERVAL_MS, () => {
            this._update();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _update() {
        // Simulate slight random fluctuation
        const delta    = (Math.random() * 2 - 1) * FLUCTUATION_GB;
        const usedGB   = Math.max(0.1, Math.min(TOTAL_RAM_GB, BASE_USED_GB + delta));
        const freeGB   = TOTAL_RAM_GB - usedGB;
        const pct      = Math.round((usedGB / TOTAL_RAM_GB) * 100);

        const fmt = v => v.toFixed(1);

        // Colour the label green / yellow / red based on usage
        const colour = pct < 60 ? '#88ff88' : pct < 80 ? '#ffdd55' : '#ff6666';
        this._label.set_style(`font-size: 12px; color: ${colour};`);
        this._label.set_text(`RAM: ${fmt(usedGB)}/${TOTAL_RAM_GB} GB (${pct}%)`);

        this._usedItem.label.set_text(`Used:   ${fmt(usedGB)} GB`);
        this._freeItem.label.set_text(`Free:   ${fmt(freeGB)} GB`);
        this._pctItem.label.set_text( `Usage:  ${pct}%`);
    }

    disable() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = null;
        }
        this._indicator?.destroy();
        this._indicator = null;
    }
}
