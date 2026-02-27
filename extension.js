const GLib = imports.gi.GLib;
const St = imports.gi.St;
const Clutter = imports.gi.Clutter;
const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
const GObject = imports.gi.GObject;

const SETTINGS_PATH = GLib.get_home_dir() + '/.mock-ram-monitor.json';

function loadSettings() {
    try {
        const [ok, c] = GLib.file_get_contents(SETTINGS_PATH);
        if (ok) return JSON.parse(new TextDecoder().decode(c));
    } catch(e) {}
    return { totalRam: 16, usedPct: 52 };
}

function saveSettings(s) {
    try { GLib.file_set_contents(SETTINGS_PATH, JSON.stringify(s)); } catch(e) {}
}

function usageColourRGB(pct) {
    if (pct < 50) return { r: 0.3, g: 0.9, b: 0.4 };
    if (pct < 75) return { r: 1.0, g: 0.8, b: 0.1 };
    if (pct < 90) return { r: 1.0, g: 0.5, b: 0.1 };
    return               { r: 1.0, g: 0.2, b: 0.2 };
}

function usageColourHex(pct) {
    const c = usageColourRGB(pct);
    const h = v => Math.round(v * 255).toString(16).padStart(2, '0');
    return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

function segmentBar(pct) {
    const filled = Math.round((pct / 100) * 10);
    return Array.from({ length: 10 }, (_, i) => i < filled ? '▰' : '▱').join('');
}

function sparkline(history) {
    const chars = ['▁','▂','▃','▄','▅','▆','▇','█'];
    return history.map(p => chars[Math.min(7, Math.floor(p / 13))]).join('');
}

const ArcWidget = GObject.registerClass(
class ArcWidget extends St.DrawingArea {
    _init(size) {
        super._init({ width: size, height: size });
        this._pct  = 0;
        this._size = size;
        this.connect('repaint', this._draw.bind(this));
    }
    setPct(pct) {
        this._pct = pct;
        this.queue_repaint();
    }
    _draw(area) {
        const cr    = area.get_context();
        const s     = this._size;
        const cx    = s / 2, cy = s / 2, r = s / 2 - 2;
        const col   = usageColourRGB(this._pct);
        const start = -Math.PI / 2;
        const end   = start + (this._pct / 100) * 2 * Math.PI;
        cr.setLineWidth(3);
        cr.setSourceRGBA(1, 1, 1, 0.12);
        cr.arc(cx, cy, r, 0, 2 * Math.PI);
        cr.stroke();
        cr.setLineWidth(3);
        cr.setSourceRGBA(col.r, col.g, col.b, 0.95);
        cr.arc(cx, cy, r, start, end);
        cr.stroke();
        cr.$dispose();
    }
});

let indicator = null;
let timer     = null;

const MockRamIndicator = GObject.registerClass(
class MockRamIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.0, 'Mock RAM Monitor', false);
        this._settings    = loadSettings();
        this._currentUsed = (this._settings.totalRam * this._settings.usedPct) / 100;
        this._history     = Array(20).fill(this._settings.usedPct);

        const topBox = new St.BoxLayout({ style_class: 'panel-status-menu-box', y_align: Clutter.ActorAlign.CENTER });
        this._arc = new ArcWidget(16);
        this._topLabel = new St.Label({ text: 'RAM: --', y_align: Clutter.ActorAlign.CENTER, style: 'font-size: 11px; padding-left: 5px;' });
        topBox.add_child(this._arc);
        topBox.add_child(this._topLabel);
        this.add_child(topBox);

        const headerItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        const headerBox  = new St.BoxLayout({ vertical: false });
        headerBox.add_child(new St.Label({ text: 'RAM Monitor', style: 'font-weight: bold; font-size: 13px; color: #fff;', y_align: Clutter.ActorAlign.CENTER }));
        headerItem.add_child(headerBox);
        this.menu.addMenuItem(headerItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._pctLabel   = this._statRow('Usage');
        this._usedLabel  = this._statRow('Used');
        this._freeLabel  = this._statRow('Free');
        this._totalLabel = this._statRow('Total');
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const barItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._segBar  = new St.Label({ text: '', style: 'font-family: monospace; font-size: 14px; letter-spacing: 2px;' });
        barItem.add_child(this._segBar);
        this.menu.addMenuItem(barItem);

        const sparkItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._sparkLabel = new St.Label({ text: '', style: 'font-family: monospace; font-size: 10px; color: #777;' });
        sparkItem.add_child(this._sparkLabel);
        this.menu.addMenuItem(sparkItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const settingsHdr = new PopupMenu.PopupMenuItem('⚙  Settings', { reactive: false });
        settingsHdr.label.set_style('font-weight: bold; color: #aaa; font-size: 11px;');
        this.menu.addMenuItem(settingsHdr);

        const trLbl = new PopupMenu.PopupMenuItem('Total RAM', { reactive: false });
        trLbl.label.set_style('color: #777; font-size: 10px; padding-left: 6px;');
        this.menu.addMenuItem(trLbl);

        this._totalBtns = {};
        this._btnRow([4, 8, 16, 32, 64], 'GB', this._totalBtns, gb => {
            this._settings.totalRam = gb;
            this._currentUsed = Math.min(this._currentUsed, gb * 0.95);
            this._settings.usedPct = Math.round((this._currentUsed / gb) * 100);
            saveSettings(this._settings);
            this._refreshBtns();
            this.update();
        });

        const urLbl = new PopupMenu.PopupMenuItem('Used RAM', { reactive: false });
        urLbl.label.set_style('color: #777; font-size: 10px; padding-left: 6px;');
        this.menu.addMenuItem(urLbl);

        this._usedBtns = {};
        this._btnRow([25, 50, 75, 90], '%', this._usedBtns, pct => {
            this._settings.usedPct = pct;
            this._currentUsed = (this._settings.totalRam * pct) / 100;
            saveSettings(this._settings);
            this._refreshBtns();
            this.update();
        });

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const note = new PopupMenu.PopupMenuItem('⚠  Simulated values — not real RAM', { reactive: false });
        note.label.set_style('font-style: italic; font-size: 10px; color: #555;');
        this.menu.addMenuItem(note);
        this._refreshBtns();
    }

    _statRow(name) {
        const item = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        const lbl  = new St.Label({ text: name, style: 'color: #888; font-size: 11px; min-width: 55px;' });
        const val  = new St.Label({ text: '--',  style: 'color: #fff; font-size: 11px;', x_expand: true });
        item.add_child(lbl);
        item.add_child(val);
        this.menu.addMenuItem(item);
        return val;
    }

    _btnRow(values, suffix, store, onClick) {
        const row = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        const box = new St.BoxLayout({ vertical: false, x_expand: true });
        for (const v of values) {
            const label = suffix === 'GB' ? `${v} GB` : `${v}%`;
            const btn   = new St.Button({ label, style: this._bs(false), x_expand: true });
            btn.connect('clicked', () => onClick(v));
            store[v] = btn;
            box.add_child(btn);
        }
        row.add_child(box);
        this.menu.addMenuItem(row);
    }

    _bs(active) {
        return active
            ? 'background: #5294e2; color: #fff; border-radius: 5px; padding: 3px 8px; margin: 2px; font-size: 11px;'
            : 'background: #2d2d2d; color: #aaa; border-radius: 5px; padding: 3px 8px; margin: 2px; font-size: 11px;';
    }

    _refreshBtns() {
        for (const [gb,  btn] of Object.entries(this._totalBtns))
            btn.set_style(this._bs(Number(gb)  === this._settings.totalRam));
        for (const [pct, btn] of Object.entries(this._usedBtns))
            btn.set_style(this._bs(Number(pct) === this._settings.usedPct));
    }

    update() {
        const total  = this._settings.totalRam;
        const target = (total * this._settings.usedPct) / 100;
        this._currentUsed = Math.max(0.3, Math.min(total - 0.1,
            this._currentUsed
            + (target - this._currentUsed) * 0.04
            + (Math.random() * 2 - 1) * 0.12
        ));
        const used = this._currentUsed;
        const free = total - used;
        const pct  = Math.round((used / total) * 100);
        const col  = usageColourHex(pct);
        this._history.shift();
        this._history.push(pct);

        this._arc.setPct(pct);
        this._topLabel.set_style(`font-size: 11px; color: ${col}; padding-left: 5px;`);
        this._topLabel.set_text(`RAM: ${used.toFixed(1)}/${total} GB`);

        this._pctLabel.set_text(`${pct}%`);
        this._pctLabel.set_style(`color: ${col}; font-size: 12px; font-weight: bold;`);
        this._usedLabel.set_text(`${used.toFixed(2)} GB`);
        this._freeLabel.set_text(`${free.toFixed(2)} GB`);
        this._totalLabel.set_text(`${total} GB`);

        this._segBar.set_style(`font-family: monospace; font-size: 14px; color: ${col}; letter-spacing: 2px;`);
        this._segBar.set_text(segmentBar(pct));
        this._sparkLabel.set_text(`history  ${sparkline(this._history)}`);
    }
});

function init() {}

function enable() {
    indicator = new MockRamIndicator();
    Main.panel.addToStatusArea('mock-ram-monitor', indicator);
    indicator.update();
    timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
        indicator.update();
        return GLib.SOURCE_CONTINUE;
    });
}

function disable() {
    if (timer)     { GLib.source_remove(timer); timer = null; }
    if (indicator) { indicator.destroy(); indicator = null; }
}
