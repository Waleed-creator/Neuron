/* NEURON Desktop
 *
 * Makes NEURON the desktop on GNOME Wayland:
 *  - launches NEURON as soon as GNOME Shell is ready (before autostart apps)
 *  - turns its window into a desktop window: always below every other window,
 *    on every workspace, never minimized, hidden from the dock, Alt+Tab and window picker
 *  - tells NEURON when it is completely covered, so it can pause its animations
 *  - shows NEURON live in Activities and Show Apps, rounded like GNOME's wallpaper there
 *  - uses NEURON's own picture as the wallpaper (seen while NEURON starts or restarts)
 *  - shows NEURON's picture of itself on the lock screen, and its start-up picture while it restarts
 *  - relaunches NEURON if it exits or crashes
 *  - stops NEURON and restores the previous wallpaper when this extension is disabled
 *
 * Wayland does not let an app place itself below other windows, so NEURON is started
 * through Meta.WaylandClient: that lets the shell know which windows really belong to it.
 */
import {MasterMotion} from './masterMotion.js';
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as UnlockDialogUI from 'resource:///org/gnome/shell/ui/unlockDialog.js';
import * as WorkspaceUI from 'resource:///org/gnome/shell/ui/workspace.js';
import * as WorkspaceThumbnailUI from 'resource:///org/gnome/shell/ui/workspaceThumbnail.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const DEFAULT_COMMAND = ['/opt/NEURON/neuron'];
// Optional override for development: one argument per line, e.g. the path of a dev build.
const COMMAND_FILE = GLib.build_filenamev([GLib.get_user_config_dir(), 'neuron', 'desktop-command']);
const NEURON_ARGS = ['--neuron-desktop', '--neuron-shell-motion', '--ozone-platform=wayland'];

// Shared with NEURON (main.js): keep these paths in sync.
const RUNTIME_DIR = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'neuron']);
const VISIBILITY_FILE = GLib.build_filenamev([RUNTIME_DIR, 'visibility']);
const WALLPAPER_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'neuron']);
const WALLPAPER_FILE = GLib.build_filenamev([WALLPAPER_DIR, 'desktop-background.jpg']);
// NEURON's start-up picture: plain, in the colour of NEURON's look (boot-pictures.js).
const BOOT_PICTURE_FILE = GLib.build_filenamev([WALLPAPER_DIR, 'boot-background.jpg']);
const ORIGINAL_WALLPAPER_FILE = GLib.build_filenamev([GLib.get_user_config_dir(), 'neuron', 'original-background.json']);
const BACKGROUND_SCHEMA = 'org.gnome.desktop.background';
const BACKGROUND_KEYS = ['picture-uri', 'picture-uri-dark', 'picture-options'];

// Crash-loop guard: if NEURON stops this many times within the window, stop relaunching.
const MAX_RESTARTS = 5;
const RESTART_WINDOW_US = 60 * GLib.USEC_PER_SEC;
const QUICK_EXIT_US = 5 * GLib.USEC_PER_SEC;
const TERM_GRACE_MS = 3000;
const VISIBILITY_DELAY_MS = 100;

// ---- Activities: NEURON live ---------------------------------------------------
// In Activities and Show Apps each workspace shows the desktop, which GNOME draws as the
// wallpaper with rounded corners. On NEURON's monitor a clone of NEURON's window is laid
// over that wallpaper, so the workspace shows NEURON itself, live, as it is on screen.

// Rounds the work area's corners inside a picture of the whole monitor, the way GNOME
// rounds its wallpaper (Meta.BackgroundContent's rounded clip). Units: monitor pixels.
const CORNER_DECLARATIONS = `
uniform vec2 size;    // the whole monitor
uniform vec4 bounds;  // the work area in it: x, y, width, height
uniform float radius;
`;
const CORNER_CODE = `
vec2 p = cogl_tex_coord_in[0].xy * size - bounds.xy;
vec2 edge = min(p, bounds.zw - p); // distance to the nearest side and to the nearest top/bottom
float alpha = 1.0;
if (edge.x < 0.0 || edge.y < 0.0)
    alpha = 0.0;
else if (edge.x < radius && edge.y < radius)
    alpha = clamp(radius - distance(edge, vec2(radius)) + 0.5, 0.0, 1.0);
cogl_color_out *= alpha;
`;

const RoundedCorners = GObject.registerClass(
class RoundedCorners extends Shell.GLSLEffect {
    vfunc_build_pipeline() {
        this.add_glsl_snippet(Cogl.SnippetHook.FRAGMENT, CORNER_DECLARATIONS, CORNER_CODE, false);
    }

    update(size, bounds, radius) {
        this.set_uniform_float(this.get_uniform_location('size'), 2, size);
        this.set_uniform_float(this.get_uniform_location('bounds'), 4, bounds);
        this.set_uniform_float(this.get_uniform_location('radius'), 1, [radius]);
        this.queue_repaint();
    }
});

// NEURON on one workspace in Activities. It fills the workspace's wallpaper group, which
// stands for the whole monitor, and draws NEURON's window where it is on that monitor.
const NeuronLive = GObject.registerClass(
class NeuronLive extends Clutter.Actor {
    _init(background) {
        super._init({x_expand: true, y_expand: true, clip_to_allocation: true});
        this._background = background;
        this._clone = new Clutter.Clone();
        this.add_child(this._clone);
        this._corners = new RoundedCorners();
        this.add_effect(this._corners);
        // GNOME rounds the corners more as Activities opens, and less as it closes.
        background._stateAdjustment?.connectObject('notify::value', () => this._updateCorners(), this);
        this.visible = false;
    }

    setSource(actor) {
        if (this._clone.source === actor)
            return;
        this._clone.source?.disconnectObject(this);
        this._clone.source = actor;
        actor?.connectObject('notify::allocation', () => this.queue_relayout(),
            'damaged', () => {
                if (this.mapped)
                    this._clone.queue_redraw();
            }, this);
        this.visible = !!actor;
        this.queue_relayout();
    }

    vfunc_map() {
        super.vfunc_map();
        this._clone.queue_redraw();
    }

    // No size of its own: GNOME sizes the workspaces by what they contain, and a clone
    // would ask for the whole screen.
    vfunc_get_preferred_width(_forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(_forWidth) {
        return [0, 0];
    }

    vfunc_allocate(box) {
        this.set_allocation(box);
        const monitor = Main.layoutManager.monitors[this._background._monitorIndex];
        const source = this._clone.source;
        if (!monitor || !source)
            return;
        // The window's own position and size (not the screen's): a window actor can be a
        // little bigger than the window, and the clone has to line up with the wallpaper.
        const [width, height] = box.get_size();
        const scaleX = width / monitor.width;
        const scaleY = height / monitor.height;
        const [x, y] = source.get_position();
        const [sourceWidth, sourceHeight] = source.get_size();
        const child = new Clutter.ActorBox();
        child.set_origin((x - monitor.x) * scaleX, (y - monitor.y) * scaleY);
        child.set_size(sourceWidth * scaleX, sourceHeight * scaleY);
        this._clone.allocate(child);
        this._updateCorners();
    }

    _updateCorners() {
        const background = this._background;
        const monitor = Main.layoutManager.monitors[background._monitorIndex];
        const area = background._workarea;
        const content = background._bgManager?.backgroundActor?.content;
        if (!monitor || !area || !content)
            return;
        this._corners.update(
            [monitor.width, monitor.height],
            [area.x - monitor.x, area.y - monitor.y, area.width, area.height],
            content.rounded_clip_radius);
    }
});

export default class NeuronDesktopExtension extends Extension {
    enable() {
        this._enabled = true;
        this._client = null;
        this._subprocess = null;
        this._windows = new Map(); // MetaWindow -> signal ids
        this._restartTimes = [];
        this._relaunchId = 0;
        this._refreshId = 0;
        this._visibilityId = 0;
        this._visibility = null;
        this._shellSignals = [];
        this._patches = [];
        this._liveBackgrounds = new Set(); // Activities' workspace backgrounds showing NEURON

        GLib.mkdir_with_parents(RUNTIME_DIR, 0o700);
        GLib.mkdir_with_parents(WALLPAPER_DIR, 0o755);

        this._masterMotion = new MasterMotion(win => this._ownsWindow(win),
            () => this._desktopActor(), () => this._queueVisibility());
        this._patchShell();
        this._watchWallpaper();

        this._connect(global.window_manager, 'map', (_wm, actor) => {
            this._masterMotion.mapped(actor);
            const win = actor.get_meta_window();
            if (win && this._ownsWindow(win))
                this._manage(win);
            this._queueVisibility();
        }, true);
        this._connect(global.window_manager, 'switch-workspace', () => {
            this._queueRefresh();
            this._queueVisibility();
        });
        this._connect(global.window_manager, 'destroy', () => {
            this._queueRefresh();
            this._queueVisibility();
        });
        for (const signal of ['minimize', 'unminimize', 'size-changed'])
            this._connect(global.window_manager, signal, () => this._queueVisibility());
        for (const signal of ['restacked', 'in-fullscreen-changed', 'grab-op-end', 'workareas-changed'])
            this._connect(global.display, signal, () => this._queueVisibility());
        this._connect(Main.overview, 'showing', () => {
            this._masterMotion.settle();
            this._queueVisibility('overview');
        });
        this._connect(Main.overview, 'hidden', () => this._queueVisibility());
        this._connect(Main.overview, 'hiding', () => this._queueRefresh());
        this._connect(Main.sessionMode, 'updated', () => {
            if (Main.sessionMode.isLocked) this._masterMotion.settle();
            this._queueVisibility();
        });
        this._connect(Main.layoutManager, 'monitors-changed', () => {
            this._masterMotion.settle();
            this._queueRefresh();
            this._queueVisibility();
        });

        if (Main.layoutManager._startingUp)
            this._connect(Main.layoutManager, 'startup-complete', () => this._launch());
        else
            this._launch();
    }

    disable() {
        this._enabled = false;

        for (const id of [this._relaunchId, this._refreshId, this._visibilityId]) {
            if (id)
                GLib.source_remove(id);
        }
        this._relaunchId = this._refreshId = this._visibilityId = 0;

        for (const [obj, id] of this._shellSignals)
            obj.disconnect(id);
        this._shellSignals = [];

        for (const win of [...this._windows.keys()])
            this._forget(win);

        this._masterMotion.destroy();
        this._unpatchShell();
        this._unwatchWallpaper();
        this._restoreOriginalWallpaper();
        this._stopNeuron();
        GLib.unlink(VISIBILITY_FILE);
    }

    // ---- process --------------------------------------------------------

    _command() {
        try {
            const [ok, bytes] = GLib.file_get_contents(COMMAND_FILE);
            if (ok) {
                const argv = new TextDecoder().decode(bytes)
                    .split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#'));
                if (argv.length)
                    return argv;
            }
        } catch {
            // no override file: use the installed app
        }
        return DEFAULT_COMMAND;
    }

    _launch() {
        if (!this._enabled || this._subprocess)
            return;

        const argv = [...this._command(), ...NEURON_ARGS];
        if (!GLib.file_test(argv[0], GLib.FileTest.IS_EXECUTABLE)) {
            this._giveUp(`NEURON was not found at ${argv[0]}`);
            return;
        }

        // Start NEURON in a systemd scope of its own, so its helper processes (zygote, GPU,
        // renderer) live there too instead of in GNOME Shell's cgroup. Otherwise systemd
        // stops them together with GNOME Shell at logout or shutdown, before NEURON itself,
        // and Chromium aborts ("GPU process isn't usable"), leaving a crash report for the
        // next boot. systemd-run --scope execs NEURON in place: same PID, fds and env.
        const scopeArgv = ['systemd-run', '--user', '--scope', '--quiet', '--slice=app.slice',
            `--unit=neuron-desktop-${GLib.get_real_time()}`, '--', ...argv];

        // Output is inherited, so NEURON's logs end up in the journal next to GNOME Shell's.
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
        launcher.set_cwd(GLib.get_home_dir());
        launcher.setenv('NEURON_SHELL_MOTION_KEY', this._masterMotion.key, true);

        let client, subprocess;
        try {
            if (Meta.WaylandClient.new_subprocess) {
                client = Meta.WaylandClient.new_subprocess(global.context, launcher, scopeArgv);
                subprocess = client.get_subprocess();
            } else {
                client = Meta.WaylandClient.new(global.context, launcher);
                subprocess = client.spawnv(global.display, scopeArgv);
            }
        } catch (e) {
            console.error(`NEURON Desktop: launch failed: ${e.message}`);
            this._scheduleRelaunch(0);
            return;
        } finally {
            launcher.close?.();
        }

        this._client = client;
        this._subprocess = subprocess;
        const startedAt = GLib.get_monotonic_time();
        console.log(`NEURON Desktop: started ${argv.join(' ')}`);

        subprocess.wait_async(null, (proc, res) => {
            try {
                proc.wait_finish(res);
            } catch {
                // the exit status is not needed
            }
            if (proc !== this._subprocess)
                return;
            this._subprocess = null;
            this._client = null;
            for (const win of [...this._windows.keys()])
                this._forget(win);
            if (this._enabled) {
                // Its window is gone: until it is back, the desktop shows the start-up
                // picture, not the last screen of NEURON.
                this._showBootPicture();
                this._scheduleRelaunch(GLib.get_monotonic_time() - startedAt);
            }
        });
    }

    _scheduleRelaunch(ranForUs) {
        const now = GLib.get_monotonic_time();
        this._restartTimes = this._restartTimes.filter(t => now - t < RESTART_WINDOW_US);
        this._restartTimes.push(now);
        if (this._restartTimes.length > MAX_RESTARTS) {
            this._giveUp('NEURON keeps stopping, so it will not be restarted again. ' +
                'Turn the NEURON Desktop extension off and on to try again.');
            return;
        }
        const delayMs = ranForUs < QUICK_EXIT_US ? 2000 : 500;
        console.log(`NEURON Desktop: NEURON stopped, restarting in ${delayMs} ms`);
        this._relaunchId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delayMs, () => {
            this._relaunchId = 0;
            this._launch();
            return GLib.SOURCE_REMOVE;
        });
    }

    _giveUp(message) {
        console.error(`NEURON Desktop: ${message}`);
        try {
            Main.notifyError('NEURON', message);
        } catch {
            // notifications unavailable (e.g. very early in startup)
        }
    }

    _stopNeuron() {
        const proc = this._subprocess;
        this._subprocess = null;
        this._client = null;
        if (!proc)
            return;
        proc.send_signal(15); // SIGTERM: NEURON quits cleanly
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, TERM_GRACE_MS, () => {
            if (proc.get_identifier())
                proc.force_exit();
            return GLib.SOURCE_REMOVE;
        });
    }

    _ownsWindow(win) {
        if (!this._client)
            return false;
        try {
            return this._client.owns_window(win);
        } catch {
            return false;
        }
    }

    // ---- window ---------------------------------------------------------

    _manage(win) {
        if (this._windows.has(win))
            return;
        // Dialogs NEURON may open stay ordinary windows.
        if (win.get_title() === 'NEURON Master Window' || win.get_transient_for() || win.get_window_type() !== Meta.WindowType.NORMAL)
            return;

        win.set_type?.(Meta.WindowType.DESKTOP);
        if (win.hide_from_window_list)
            win.hide_from_window_list();
        else
            this._client.hide_from_window_list(win);

        const ids = [
            win.connect_after('raised', () => win.lower()),
            win.connect('notify::above', () => {
                if (win.above)
                    win.unmake_above();
            }),
            win.connect('notify::minimized', () => {
                if (win.minimized)
                    win.unminimize();
            }),
            win.connect('position-changed', () => this._place(win)),
            win.connect('unmanaged', () => this._forget(win)),
        ];
        this._windows.set(win, ids);

        this._place(win);
        this._refreshWindow(win);
        this._updateLive();
        console.log('NEURON Desktop: window is now the desktop');
    }

    _forget(win) {
        const ids = this._windows.get(win);
        if (!ids)
            return;
        this._windows.delete(win);
        for (const id of ids) {
            try {
                win.disconnect(id);
            } catch {
                // window already destroyed
            }
        }
        this._updateLive();
    }

    _desktopActor() {
        for (const win of this._windows.keys()) {
            const actor = win.get_compositor_private();
            if (actor)
                return actor;
        }
        return null;
    }

    _place(win) {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const rect = win.get_frame_rect();
        if (rect.x !== monitor.x || rect.y !== monitor.y)
            win.move_frame(true, monitor.x, monitor.y);
    }

    _refreshWindow(win) {
        // Like the normal desktop: present on whichever workspace is active.
        // (stick() misbehaves with popup menus, so the window follows the workspace instead.)
        if (!Main.overview.visible) {
            const active = global.workspace_manager.get_active_workspace();
            if (!win.located_on_workspace(active))
                win.change_workspace(active);
        }
        this._place(win);
        win.lower();
    }

    _queueRefresh() {
        if (this._refreshId)
            return;
        this._refreshId = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._refreshId = 0;
            for (const win of this._windows.keys())
                this._refreshWindow(win);
            return GLib.SOURCE_REMOVE;
        });
    }

    // ---- visibility: lets NEURON pause when nobody can see it -------------

    _queueVisibility(state = this._computeVisibility()) {
        // Wake on reveal, before the dock or workspace transition exposes the desktop.
        // Delay only suspension so a short-lived cover cannot freeze a visible frame.
        if (state !== 'hidden') {
            if (this._visibilityId) {
                GLib.source_remove(this._visibilityId);
                this._visibilityId = 0;
            }
            this._writeVisibility(state);
            return;
        }
        if (this._visibilityId || this._visibility === 'hidden')
            return;
        this._visibilityId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, VISIBILITY_DELAY_MS, () => {
            this._visibilityId = 0;
            this._writeVisibility(this._computeVisibility());
            return GLib.SOURCE_REMOVE;
        });
    }

    _computeVisibility() {
        if (Main.sessionMode.isLocked)
            return 'hidden';
        // Activities and Show Apps show NEURON live, so it keeps running there. It takes no
        // picture meanwhile: a new wallpaper would make GNOME swap it in on screen.
        if (Main.overview.visible)
            return this._windows.size ? 'overview' : 'hidden';
        if (this._windows.size === 0)
            return 'visible';

        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return 'visible';
        const workspace = global.workspace_manager.get_active_workspace();
        const area = workspace.get_work_area_for_monitor(monitor.index);

        // Covered when a normal window fills the whole work area (maximized or fullscreen).
        for (const actor of global.get_window_actors()) {
            const win = actor.get_meta_window();
            if (!win || this._windows.has(win) || win.minimized || this._masterMotion.revealing(actor))
                continue;
            if (win.get_window_type() !== Meta.WindowType.NORMAL)
                continue;
            if (win.get_monitor() !== monitor.index || !win.located_on_workspace(workspace))
                continue;
            if (!win.showing_on_its_workspace())
                continue;
            const r = win.get_frame_rect();
            if (r.x <= area.x && r.y <= area.y &&
                r.x + r.width >= area.x + area.width &&
                r.y + r.height >= area.y + area.height)
                return 'hidden';
        }
        return 'visible';
    }

    _writeVisibility(state) {
        if (state === this._visibility)
            return;
        this._visibility = state;
        try {
            GLib.file_set_contents(VISIBILITY_FILE, state);
        } catch (e) {
            console.error(`NEURON Desktop: could not write visibility: ${e.message}`);
        }
    }

    // ---- GNOME Shell patches: lock screen, Activities ---------------------------

    _patchShell() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- the patched functions run with GNOME's object as this
        const ext = this;
        this._patch(Main.wm, '_shouldAnimateActor', original => function (actor, ...args) {
            if (ext._masterMotion.skipDefault(actor)) return false;
            return original.call(this, actor, ...args);
        });

        // The lock screen shows NEURON's picture of its clear home (the wallpaper file, taken
        // with nothing open on it), blurred like GNOME's own; until NEURON has taken one after
        // the login, the plain start-up picture that file holds.
        this._patch(UnlockDialogUI.UnlockDialog.prototype, '_createBackground', original => function (monitorIndex) {
            if (!GLib.file_test(WALLPAPER_FILE, GLib.FileTest.EXISTS))
                return original.call(this, monitorIndex);
            try {
                const monitor = Main.layoutManager.monitors[monitorIndex];
                const widget = new St.Widget({
                    style_class: 'screen-shield-background',
                    x: monitor.x,
                    y: monitor.y,
                    width: monitor.width,
                    height: monitor.height,
                    effect: new Shell.BlurEffect({name: 'blur'}),
                });
                const uri = Gio.File.new_for_path(WALLPAPER_FILE).get_uri();
                widget.add_child(new St.Widget({
                    width: monitor.width,
                    height: monitor.height,
                    style: `background-image: url("${uri}"); background-size: cover; background-position: center;`,
                }));
                this._backgroundGroup.add_child(widget);
            } catch (e) {
                console.error(`NEURON Desktop: lock screen picture failed, using the wallpaper: ${e.message}`);
                return original.call(this, monitorIndex);
            }
            return undefined;
        });

        // Activities and Show Apps: NEURON live on each workspace of its monitor (NeuronLive),
        // for the workspaces made from now on and those that already exist.
        this._patch(WorkspaceUI.WorkspaceBackground.prototype, '_init', original => function (...args) {
            original.apply(this, args);
            ext._addLive(this);
        });
        for (const background of this._findBackgrounds(Main.layoutManager.overviewGroup))
            this._addLive(background);

        // Never offer NEURON as a window to pick, even if the window-list hint is ignored.
        this._patch(WorkspaceUI.Workspace.prototype, '_isOverviewWindow', original => function (win) {
            return !ext._windows.has(win) && original.call(this, win);
        });
        this._patch(WorkspaceThumbnailUI.WorkspaceThumbnail.prototype, '_isOverviewWindow', original => function (actor) {
            const win = actor.get_meta_window?.() ?? actor.meta_window;
            return !ext._windows.has(win) && original.call(this, actor);
        });
    }

    _patch(proto, name, makeReplacement) {
        const original = proto[name];
        if (typeof original !== 'function') {
            console.error(`NEURON Desktop: cannot patch ${name}`);
            return;
        }
        proto[name] = makeReplacement(original);
        this._patches.push([proto, name, original]);
    }

    _unpatchShell() {
        for (const [proto, name, original] of this._patches.reverse())
            proto[name] = original;
        this._patches = [];
        for (const background of this._liveBackgrounds) {
            background._neuronLive?.destroy();
            delete background._neuronLive;
        }
        this._liveBackgrounds.clear();
    }

    _findBackgrounds(actor, found = []) {
        if (actor instanceof WorkspaceUI.WorkspaceBackground)
            found.push(actor);
        for (const child of actor.get_children())
            this._findBackgrounds(child, found);
        return found;
    }

    _addLive(background) {
        if (background._neuronLive || background._monitorIndex !== Main.layoutManager.primaryIndex ||
            !background._backgroundGroup)
            return;
        try {
            const live = new NeuronLive(background);
            const group = background._backgroundGroup;
            group.add_child(live);
            // GNOME adds a new wallpaper actor when the picture changes: stay above it.
            group.connectObject('child-added', (_group, child) => {
                if (child !== live)
                    group.set_child_above_sibling(live, null);
            }, live);
            background.connectObject('destroy', () => this._liveBackgrounds.delete(background), live);
            background._neuronLive = live;
            this._liveBackgrounds.add(background);
            live.setSource(this._desktopActor());
        } catch (e) {
            console.error(`NEURON Desktop: cannot show NEURON live in Activities: ${e.message}`);
        }
    }

    _updateLive() {
        const actor = this._desktopActor();
        for (const background of this._liveBackgrounds)
            background._neuronLive?.setSource(actor);
    }

    // ---- wallpaper ----------------------------------------------------------

    _watchWallpaper() {
        this._backgroundSettings = new Gio.Settings({schema_id: BACKGROUND_SCHEMA});
        this._useNeuronWallpaper();
        // NEURON writes a fresh picture of itself; switch to it as soon as the first one exists.
        this._wallpaperMonitor = Gio.File.new_for_path(WALLPAPER_FILE)
            .monitor_file(Gio.FileMonitorFlags.NONE, null);
        this._wallpaperMonitor.connect('changed', (_m, _file, _other, event) => {
            if (event === Gio.FileMonitorEvent.CREATED ||
                event === Gio.FileMonitorEvent.CHANGES_DONE_HINT)
                this._useNeuronWallpaper();
        });
    }

    _unwatchWallpaper() {
        this._wallpaperMonitor?.cancel();
        this._wallpaperMonitor = null;
    }

    _backgroundKeys() {
        const schema = this._backgroundSettings.settings_schema;
        return BACKGROUND_KEYS.filter(key => schema.has_key(key));
    }

    // Puts the start-up picture in the wallpaper file (GNOME picks the change up).
    _showBootPicture() {
        try {
            const boot = Gio.File.new_for_path(BOOT_PICTURE_FILE);
            if (!boot.query_exists(null))
                return;
            const temporary = Gio.File.new_for_path(`${WALLPAPER_FILE}.tmp`);
            boot.copy(temporary, Gio.FileCopyFlags.OVERWRITE, null, null);
            temporary.move(Gio.File.new_for_path(WALLPAPER_FILE), Gio.FileCopyFlags.OVERWRITE, null, null);
        } catch (e) {
            console.error(`NEURON Desktop: could not show the start-up picture: ${e.message}`);
        }
    }

    _useNeuronWallpaper() {
        if (!GLib.file_test(WALLPAPER_FILE, GLib.FileTest.EXISTS))
            return;
        const settings = this._backgroundSettings;
        const uri = Gio.File.new_for_path(WALLPAPER_FILE).get_uri();
        const keys = this._backgroundKeys();
        if (keys.every(key => key === 'picture-options' || settings.get_string(key) === uri))
            return;

        // Remember the user's own wallpaper once, to give it back when NEURON is turned off.
        if (!GLib.file_test(ORIGINAL_WALLPAPER_FILE, GLib.FileTest.EXISTS)) {
            const original = {};
            for (const key of keys)
                original[key] = settings.get_string(key);
            GLib.mkdir_with_parents(GLib.path_get_dirname(ORIGINAL_WALLPAPER_FILE), 0o755);
            GLib.file_set_contents(ORIGINAL_WALLPAPER_FILE, JSON.stringify(original, null, 2));
        }
        for (const key of keys)
            settings.set_string(key, key === 'picture-options' ? 'zoom' : uri);
    }

    _restoreOriginalWallpaper() {
        try {
            const [ok, bytes] = GLib.file_get_contents(ORIGINAL_WALLPAPER_FILE);
            if (!ok)
                return;
            const original = JSON.parse(new TextDecoder().decode(bytes));
            for (const key of this._backgroundKeys()) {
                if (typeof original[key] === 'string')
                    this._backgroundSettings.set_string(key, original[key]);
            }
            GLib.unlink(ORIGINAL_WALLPAPER_FILE);
        } catch {
            // nothing saved: the wallpaper was never changed
        } finally {
            this._backgroundSettings = null;
        }
    }

    _connect(obj, signal, handler, after = false) {
        const id = after ? obj.connect_after(signal, handler) : obj.connect(signal, handler);
        this._shellSignals.push([obj, id]);
    }
}
