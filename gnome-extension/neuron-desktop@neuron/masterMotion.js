// Only NEURON's own ordinary tool window participates. All positions below are in
// Mutter stage coordinates, including when the tool and Home are on different monitors.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const iface = `<node><interface name="org.gnome.Shell.Extensions.NeuronMotion">
  <method name="Prepare"><arg type="s" direction="in"/><arg type="d" direction="in"/><arg type="d" direction="in"/>
    <arg type="b" direction="in"/><arg type="b" direction="out"/></method>
  <method name="Retract"><arg type="s" direction="in"/><arg type="d" direction="in"/><arg type="d" direction="in"/>
    <arg type="b" direction="in"/><arg type="b" direction="out"/></method>
</interface></node>`;

export class MasterMotion {
    constructor(owns, desktop, revealed) {
        this.key = GLib.uuid_string_random();
        this.owns = owns;
        this.desktop = desktop;
        this.revealed = revealed;
        this.service = Gio.DBusExportedObject.wrapJSObject(iface, this);
        this.service.export(Gio.DBus.session, '/org/gnome/Shell/Extensions/NeuronMotion');
    }

    Prepare(key, x, y, reduced) {
        if (key !== this.key || !this.desktop() || !(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return false;
        this.origin = {x, y, reduced};
        return true;
    }

    matches(actor) {
        const win = actor.get_meta_window();
        return win?.get_title() === 'NEURON Master Window' && this.owns(win);
    }

    skipDefault(actor) {
        return this.origin && this.matches(actor) && (actor !== this.actor || this.closing);
    }

    // Mutter considers the whole work area covered as soon as the window maps.
    // Keep the visible parts of the avatar and grid live until the clip fills it.
    revealing(actor) {
        return this.actor === actor && this.progress < 1 && !this.closing;
    }

    mapped(actor) {
        if (!this.origin || !this.matches(actor)) return;
        this.actor = actor;
        const desktopMonitor = this.desktop()?.get_meta_window().get_monitor();
        const win = actor.get_meta_window();
        if (desktopMonitor >= 0 && win.get_monitor() !== desktopMonitor)
            win.move_to_monitor(desktopMonitor);
        actor.connect('destroy', () => { if (this.actor === actor) this.reset(); });
        this.progress = 0;
        if (this.origin.reduced || !St.Settings.get().enable_animations) {
            this.progress = 1;
            return;
        }
        actor.set_clip(0, 0, 0, 0);
        // A Wayland map can precede the maximized configure. Starting at the
        // restore size would change the destination rectangle during the reveal.
        const wait = new Clutter.Timeline({actor:global.stage, duration:450});
        let readyFrames = 0;
        const begin = () => {
            if (this.timeline !== wait) return;
            wait.stop();
            this.animate(1);
        };
        wait.connect('new-frame', () => {
            const win = actor.get_meta_window();
            const area = win.get_work_area_current_monitor(), rect = win.get_frame_rect();
            readyFrames = Math.abs(rect.width-area.width) < 2 && Math.abs(rect.height-area.height) < 2 &&
                actor.width >= rect.width-1 && actor.height >= rect.height-1 ? readyFrames+1 : 0;
            if (readyFrames >= 2) begin();
        });
        wait.connect('completed', begin);
        this.timeline = wait;
        this.finishMotion = () => {
            wait.stop();
            this.progress = 1;
            this.finishMotion = null;
            actor.remove_clip();
            this.revealed();
        };
        wait.start();
    }

    RetractAsync([key, x, y, reduced], invocation) {
        const reply = ok => invocation.return_value(new GLib.Variant('(b)', [ok]));
        if (!this.actor || this.closing || !this.Prepare(key, x, y, reduced)) { reply(false); return; }
        this.closing = true;
        this.reply = reply;
        this.animate(0);
    }

    animate(end) {
        this.timeline?.stop();
        this.finishMotion = null;
        const actor = this.actor, desktop = this.desktop();
        const start = this.progress;
        const done = () => {
            this.finishMotion = null;
            this.progress = end;
            if (end) {
                actor.remove_clip();
                actor.translation_x = actor.translation_y = 0;
                this.revealed();
            }
            else { actor.opacity = 0; this.reply?.(true); this.reply = null; }
        };
        if (!desktop || start === end || Main.overview.visible || Main.sessionMode.isLocked ||
            this.origin.reduced || !St.Settings.get().enable_animations) {
            done(); return;
        }
        const home = desktop.get_meta_window().get_frame_rect();
        const mouthX = home.x + home.width * this.origin.x;
        const mouthY = home.y + home.height * this.origin.y;
        // An interrupted opening retraces the displayed clip. A fully open window
        // keeps its actual page, scroll, position and size as the surface contracts.
        const scale = end === 0 && start === 1;
        const paint = t => {
            const [ax, ay] = actor.get_position(), [w, h] = actor.get_size();
            const dx = mouthX - ax, dy = mouthY - ay;
            if (scale) {
                actor.set_pivot_point(0, 0);
                actor.set_scale(t, t);
                actor.translation_x = dx * (1 - t);
                actor.translation_y = dy * (1 - t);
            } else {
                const x = Math.max(0, Math.min(w, dx)), y = Math.max(0, Math.min(h, dy));
                actor.set_clip(x * (1-t), y * (1-t), w*t, h*t);
                actor.translation_x = (dx-x) * (1-t);
                actor.translation_y = (dy-y) * (1-t);
            }
        };
        paint(start);
        const timeline = new Clutter.Timeline({actor:global.stage, duration:Math.max(1, Math.round(380*Math.abs(end-start)))});
        this.timeline = timeline;
        this.finishMotion = () => { timeline.stop(); done(); };
        timeline.connect('new-frame', () => {
            const p = timeline.get_progress();
            this.progress = start + (end-start)*p*p*(3-2*p);
            paint(this.progress);
        });
        timeline.connect('completed', () => { this.timeline = null; done(); });
        timeline.start();
    }

    settle() { this.finishMotion?.(); }

    reset() {
        this.finishMotion = null;
        this.timeline?.stop();
        this.timeline = null;
        this.reply?.(false);
        this.reply = null;
        this.origin = this.actor = null;
        this.closing = false;
    }

    destroy() {
        if (this.actor) {
            this.actor.remove_clip();
            this.actor.set_scale(1,1);
            this.actor.translation_x = this.actor.translation_y = 0;
            this.actor.opacity = 255;
        }
        this.reset();
        this.service.unexport();
    }
}
