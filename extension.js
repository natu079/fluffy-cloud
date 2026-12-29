import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Cairo from 'gi://cairo';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {drawCloud, energyForCpu, moodFor} from './cloud.js';

const LOG_PREFIX = 'fluffy-cloud';
const CPU_SAMPLE_MS = 2000;
const FRAME_MS = 33;

const SPEED_CHOICES = [
    {value: 0.7, label: 'ゆっくり'},
    {value: 1.0, label: 'ふつう'},
    {value: 1.4, label: 'はやい'},
];

function readCpuTimes() {
    try {
        const [ok, contents] = GLib.file_get_contents('/proc/stat');
        if (!ok)
            return null;

        const text = new TextDecoder('utf-8').decode(contents);
        const fields = text.split('\n', 1)[0].trim().split(/\s+/);
        if (fields[0] !== 'cpu')
            return null;

        const nums = fields.slice(1).map(Number);
        if (nums.length < 8)
            return null;

        const idle = nums[3] + nums[4];
        const total = nums[0] + nums[1] + nums[2] + nums[3] +
            nums[4] + nums[5] + nums[6] + nums[7];
        if (!Number.isFinite(total) || !Number.isFinite(idle))
            return null;

        return {idle, total};
    } catch (e) {
        console.debug(`${LOG_PREFIX}: failed to read /proc/stat: ${e.message}`);
        return null;
    }
}

function roundedRect(cr, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    cr.newSubPath();
    cr.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI);
    cr.arc(x + width - r, y + r, r, 1.5 * Math.PI, 2 * Math.PI);
    cr.arc(x + width - r, y + height - r, r, 0, 0.5 * Math.PI);
    cr.arc(x + r, y + height - r, r, 0.5 * Math.PI, Math.PI);
    cr.closePath();
}

const CloudView = GObject.registerClass(
class CloudView extends St.DrawingArea {
    constructor(width, height) {
        super({
            style_class: 'fc-cloud',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._width = width;
        this._height = height;
        this._state = {energy: 0, phase: 0, time: 0, blink: false};
        this.connect('repaint', () => this._draw());
    }

    setState(state) {
        this._state = state;
        this.queue_repaint();
    }

    vfunc_get_preferred_width(_forHeight) {
        return [this._width, this._width];
    }

    vfunc_get_preferred_height(_forWidth) {
        return [this._height, this._height];
    }

    _draw() {
        const cr = this.get_context();
        if (!cr)
            return;

        try {
            const [width, height] = this.get_surface_size();
            if (width <= 0 || height <= 0)
                return;

            drawCloud(cr, width, height, this._state);
        } finally {
            cr.$dispose();
        }
    }
});

const GaugeBar = GObject.registerClass(
class GaugeBar extends St.DrawingArea {
    constructor(width, height) {
        super({
            style_class: 'fc-gauge',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._width = width;
        this._height = height;
        this._value = 0;
        this.connect('repaint', () => this._draw());
    }

    setValue(value) {
        this._value = Math.max(0, Math.min(1, value));
        this.queue_repaint();
    }

    vfunc_get_preferred_width(_forHeight) {
        return [this._width, this._width];
    }

    vfunc_get_preferred_height(_forWidth) {
        return [this._height, this._height];
    }

    _draw() {
        const cr = this.get_context();
        if (!cr)
            return;

        try {
            const [width, height] = this.get_surface_size();
            if (width <= 0 || height <= 0)
                return;

            const fg = this.get_theme_node().get_color('color');
            const radius = height / 2;

            cr.setSourceRGBA(fg.red / 255, fg.green / 255, fg.blue / 255, 0.16);
            roundedRect(cr, 0, 0, width, height, radius);
            cr.fill();

            if (this._value > 0) {
                const fillWidth = Math.max(height, width * this._value);
                const gradient = new Cairo.LinearGradient(0, 0, width, 0);
                gradient.addColorStopRGBA(0, 0.56, 0.80, 1.0, 1);
                gradient.addColorStopRGBA(1, 0.73, 0.65, 1.0, 1);
                cr.setSource(gradient);
                roundedRect(cr, 0, 0, Math.min(width, fillWidth), height, radius);
                cr.fill();
            }
        } finally {
            cr.$dispose();
        }
    }
});

class CloudIndicator extends PanelMenu.Button {
    static {
        GObject.registerClass(this);
    }

    constructor(extension, settings) {
        super(0.5, 'Fluffy Cloud', false);

        this._extension = extension;
        this._settings = settings;
        this._tickId = 0;
        this._cpuTimerId = 0;
        this._lastTickUs = 0;
        this._phase = 0;
        this._time = 0;
        this._energy = 0;
        this._targetEnergy = 0;
        this._cpu = null;
        this._cpuPrev = null;
        this._blinkCooldown = 2.4;
        this._blinkTime = 0;
        this._speedSetting = settings.get_double('animation-speed');

        this._buildPanel();
        this._buildMenu();
        this._syncSettings();

        this._settings.connectObject(
            'changed::show-cpu', () => this._syncSettings(),
            'changed::animation-speed', () => this._syncSettings(),
            this);

        this._startTimers();
    }

    _buildPanel() {
        const box = new St.BoxLayout({
            style_class: 'panel-status-menu-box fc-panel',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._cloud = new CloudView(40, 24);
        box.add_child(this._cloud);

        this._cpuLabel = new St.Label({
            text: '--%',
            style_class: 'fc-cpu-label',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._cpuLabel.visible = this._settings.get_boolean('show-cpu');
        box.add_child(this._cpuLabel);

        this.add_child(box);
    }

    _buildMenu() {
        const header = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'fc-header-item',
        });
        const headerBox = new St.BoxLayout({
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'fc-header',
        });

        this._preview = new CloudView(88, 52);
        this._preview.setState({
            energy: 0.55,
            phase: 0.9,
            time: 0.7,
            blink: false,
        });
        headerBox.add_child(this._preview);

        const titles = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            style_class: 'fc-titles',
        });
        titles.add_child(new St.Label({
            text: 'Fluffy Cloud',
            style_class: 'fc-title',
        }));
        titles.add_child(new St.Label({
            text: '今日もおつかれさま',
            style_class: 'fc-sub',
        }));
        headerBox.add_child(titles);
        header.add_child(headerBox);
        this.menu.addMenuItem(header);

        const cpuItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'fc-cpu-item',
        });
        const cpuBox = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            style_class: 'fc-cpu-box',
        });

        const cpuTop = new St.BoxLayout({x_expand: true});
        cpuTop.add_child(new St.Label({
            text: 'CPU',
            style_class: 'fc-section',
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
        }));
        this._cpuText = new St.Label({
            text: '--%',
            style_class: 'fc-cpu-value',
            x_align: Clutter.ActorAlign.END,
        });
        cpuTop.add_child(this._cpuText);
        cpuBox.add_child(cpuTop);

        this._gauge = new GaugeBar(240, 8);
        cpuBox.add_child(this._gauge);

        this._moodLabel = new St.Label({
            text: 'きもち: おひるね中',
            style_class: 'fc-mood',
            x_align: Clutter.ActorAlign.START,
        });
        cpuBox.add_child(this._moodLabel);

        cpuItem.add_child(cpuBox);
        this.menu.addMenuItem(cpuItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._showCpuItem = this.menu.addAction('CPU使用率を表示', () => {
            const next = !this._settings.get_boolean('show-cpu');
            this._settings.set_boolean('show-cpu', next);
        });

        this._speedMenu = new PopupMenu.PopupSubMenuMenuItem('アニメーション速度');
        this.menu.addMenuItem(this._speedMenu);
        this._speedItems = new Map();
        for (const choice of SPEED_CHOICES) {
            const item = this._speedMenu.menu.addAction(choice.label, () => {
                this._settings.set_double('animation-speed', choice.value);
            });
            this._speedItems.set(choice.value, item);
        }

        this.menu.connect('open-state-changed', (_menu, open) => {
            if (!open)
                return;
            this._syncSettings();
            this._updateCpuUi();
        });
    }

    _syncSettings() {
        const showCpu = this._settings.get_boolean('show-cpu');
        this._cpuLabel.visible = showCpu;
        this._showCpuItem.setOrnament(showCpu
            ? PopupMenu.Ornament.CHECK
            : PopupMenu.Ornament.NONE);

        const speed = this._settings.get_double('animation-speed');
        this._speedSetting = speed;
        for (const [value, item] of this._speedItems) {
            item.setOrnament(Math.abs(value - speed) < 0.01
                ? PopupMenu.Ornament.DOT
                : PopupMenu.Ornament.NONE);
        }
    }

    _startTimers() {
        this._lastTickUs = GLib.get_monotonic_time();
        this._tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, FRAME_MS, () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });

        this._sampleCpu();
        this._cpuTimerId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT, CPU_SAMPLE_MS, () => {
                this._sampleCpu();
                return GLib.SOURCE_CONTINUE;
            });
    }

    _sampleCpu() {
        const sample = readCpuTimes();
        if (!sample)
            return;

        if (this._cpuPrev) {
            const deltaTotal = sample.total - this._cpuPrev.total;
            const deltaIdle = sample.idle - this._cpuPrev.idle;
            if (deltaTotal > 0) {
                const usage = Math.max(0, Math.min(1, 1 - deltaIdle / deltaTotal));
                this._cpu = this._cpu === null
                    ? usage
                    : this._cpu * 0.6 + usage * 0.4;
                this._targetEnergy = energyForCpu(this._cpu);
            }
        }

        this._cpuPrev = sample;
        this._updateCpuUi();
    }

    _updateCpuUi() {
        if (!this._cpuText)
            return;

        const cpu = this._cpu ?? 0;
        const text = this._cpu === null ? '--%' : `${Math.round(cpu * 100)}%`;
        this._cpuLabel.text = text;
        this._cpuText.text = text;
        this._gauge.setValue(cpu);
        this._moodLabel.text = `きもち: ${moodFor(this._targetEnergy)}`;
    }

    _tick() {
        const now = GLib.get_monotonic_time();
        let dt = (now - this._lastTickUs) / 1_000_000;
        this._lastTickUs = now;
        if (!(dt > 0))
            dt = 0;
        dt = Math.min(dt, 0.1);

        this._time += dt;
        this._energy += (this._targetEnergy - this._energy) *
            Math.min(1, dt * 1.8);

        const speed = (1.4 + this._energy * 3.8) * this._speedSetting;
        this._phase += dt * speed;

        this._blinkCooldown -= dt;
        if (this._blinkCooldown <= 0) {
            this._blinkTime = 0.11;
            this._blinkCooldown = 2.6 + Math.random() * 3.0;
        }
        if (this._blinkTime > 0)
            this._blinkTime = Math.max(0, this._blinkTime - dt);

        this._cloud.setState({
            energy: this._energy,
            phase: this._phase,
            time: this._time,
            blink: this._blinkTime > 0,
        });
    }

    destroy() {
        this._settings?.disconnectObject(this);

        if (this._tickId) {
            GLib.source_remove(this._tickId);
            this._tickId = 0;
        }

        if (this._cpuTimerId) {
            GLib.source_remove(this._cpuTimerId);
            this._cpuTimerId = 0;
        }

        super.destroy();
    }
}

export default class FluffyCloudExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._indicator = new CloudIndicator(this, this._settings);
        // Public API: place it in the left box, right after Activities.
        Main.panel.addToStatusArea(this.uuid, this._indicator, 1, 'left');
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
        this._settings = null;
    }
}
