#!/bin/bash
# Runs inside the test's private D-Bus (see run.sh): starts a headless GNOME Shell with the
# NEURON Desktop extension, then checks the desktop, Activities and Show Apps.
set -u
ulimit -c 0 # a crash here must not leave a crash report for the real session
ELECTRON="$REPO/node_modules/electron/dist/electron"
RESULTS="$WORK/results"
: > "$RESULTS"
check() { if [ "$1" = true ]; then echo "PASS  $2"; else echo "FAIL  $2"; fi | tee -a "$RESULTS"; }

dconf write /org/gnome/shell/enabled-extensions "['neuron-desktop@neuron', 'neuron-test@local']"
mkdir -p "$WORK/rt/neuron" && chmod 700 "$WORK/rt/neuron"
NEURON_CORE_SOCKET="$WORK/rt/neuron/core.sock" NEURON_CORE_DATA="$WORK/core" ELECTRON_RUN_AS_NODE=1 \
  "$ELECTRON" "$REPO/core/dist/neuron-core.js" > "$WORK/core.log" 2>&1 &
CORE=$!
# Headless shells turn animations off; the transitions are part of what is checked.
extra_monitors=()
if [ "${NEURON_TEST_SECOND_MONITOR:-0}" = 1 ]; then extra_monitors+=(--virtual-monitor 1280x720); fi
gnome-shell --headless --force-animations --wayland --no-x11 --virtual-monitor 1920x1080 "${extra_monitors[@]}" \
  --wayland-display=neuron-test > "$WORK/shell.log" 2>&1 &
SHELL_PID=$!
cleanup() {
  kill "$SHELL_PID" "$CORE" 2>/dev/null
  pkill -f "$ELECTRON $REPO --neuron-desktop" 2>/dev/null
}
trap cleanup EXIT

# Eval answers "(true, '<result as JSON>')", escaped once more by gdbus; js prints the result
# plainly (a JSON object made with JSON.stringify comes out as its text, without escapes).
js() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
  --method org.gnome.Shell.Eval "$1" 2>/dev/null | sed -E "s/^\(true, '(.*)'\)$/\1/" | sed -E 's/\\//g; s/^"(.*)"$/\1/'; }
shot() { gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot \
  --method org.gnome.Shell.Screenshot.Screenshot false false "$WORK/shots/$1.png" >/dev/null 2>&1; }
visibility() { cat "$WORK/rt/neuron/visibility" 2>/dev/null; }
wait_for() { for _ in $(seq 1 80); do eval "$1" && return 0; sleep 0.25; done; return 1; }

wait_for '[ "$(js 1)" = 1 ]' || { check false 'GNOME Shell starts headless'; exit 1; }
wait_for '[ -n "$(visibility)" ]'
# The window types: 1 is DESKTOP.
check "$([ "$(js 'global.get_window_actors().filter(a => a.meta_window.get_window_type() === 1).length')" = 1 ] && echo true)" \
  "NEURON's window is the desktop"
js 'Main.overview.hide()' >/dev/null; sleep 5

# The live view of NEURON on the shown workspace: visible, with a source, laid out, rounded,
# and placed where the window is (the window actor's own position and size, scaled).
LIVE='(() => { let r = null; const walk = a => { const l = a._neuronLive; if (l && l.get_allocation_box().get_width() > 0) { const box = l.get_allocation_box(), c = l._clone.get_allocation_box(), s = l._clone.source, m = Main.layoutManager.primaryMonitor, k = box.get_width() / m.width, [x, y] = s.get_position(), [w] = s.get_size(); r = {visible: l.visible, radius: a._bgManager.backgroundActor.content.rounded_clip_radius, placed: Math.abs(c.x1 - (x - m.x) * k) < 0.5 && Math.abs(c.get_width() - w * k) < 0.5}; } a.get_children().forEach(walk); }; walk(Main.layoutManager.overviewGroup); return JSON.stringify(r); })()'
WALLPAPER="$WORK/data/neuron/desktop-background.jpg"
wallpaper_time() { stat -c %Y.%y "$WALLPAPER" 2>/dev/null; }

check "$([ "$(visibility)" = visible ] && echo true)" 'on the desktop NEURON is told it is visible'
picture=$(wallpaper_time)
js 'Main.overview.show()' >/dev/null; sleep 1.5
check "$([ "$(visibility)" = overview ] && echo true)" "in Activities NEURON is told 'overview' (keeps running, takes no pictures)"
live=$(js "$LIVE")
check "$(echo "$live" | grep -q '"visible":true' && echo "$live" | grep -q '"placed":true' && echo true)" \
  "Activities shows NEURON live, placed where its window is ($live)"
check "$(echo "$live" | grep -qE '"radius":[1-9]' && echo true)" 'its corners are rounded like GNOME rounds the wallpaper'
# Change the actual Electron surface while the wallpaper file stays fixed. Welcome
# is otherwise static, so two identical frames do not say whether the clone is live.
shot activities-1
gsettings set org.gnome.desktop.interface color-scheme prefer-dark
if /usr/bin/python3 -I -c 'import PIL' 2>/dev/null; then
  dark_workspace() {
    shot activities-2
    /usr/bin/python3 -I - "$WORK/shots/activities-1.png" "$WORK/shots/activities-2.png" <<'EOF'
import sys
from PIL import Image, ImageStat
def workspace_lightness(path):
    with Image.open(path) as image:
        w, h = image.size
        area = (w * .35, h * .38, w * .65, h * .65)
        return ImageStat.Stat(image.convert('L').crop(area)).mean[0]
sys.exit(0 if workspace_lightness(sys.argv[1]) - workspace_lightness(sys.argv[2]) > 30 else 1)
EOF
  }
  check "$(wait_for dark_workspace && echo true)" 'the live workspace shows the changed Electron surface'
else
  echo "SKIP  the view is live (python3-pil is not installed)"
fi
gsettings set org.gnome.desktop.interface color-scheme default
sleep .5
check "$([ "$(wallpaper_time)" = "$picture" ] && echo true)" 'no picture is taken while Activities is open'
js 'Main.overview.hide()' >/dev/null; sleep 2
check "$([ "$(visibility)" = visible ] && echo true)" 'back on the desktop NEURON is told it is visible'

js 'Main.overview.showApps()' >/dev/null; sleep 2; shot show-apps
check "$([ "$(visibility)" = overview ] && echo "$(js "$LIVE")" | grep -q '"visible":true' && echo true)" \
  'Show Apps shows NEURON live too'
js 'Main.overview.hide()' >/dev/null; sleep 2

# The start-up picture is a plain picture of the look on screen, no picture of a screen
# (boot-pictures.js): the next login and a restart start on NEURON's colour, and its start-up
# screen comes up on it.
start="$WORK/data/neuron/boot-background.jpg"
cp "$start" "$WORK/start-light.jpg" 2>/dev/null
check "$([ -f "$start" ] && [ "$(stat -c %s "$start")" -lt 2000 ] && ! ls "$WORK"/data/neuron/boot-background-*.jpg >/dev/null 2>&1 && echo true)" \
  'the start-up picture is a plain picture of the look on screen'
# The lock screen shows NEURON's picture of itself (the wallpaper file). GNOME's picture cache
# must let go of it when NEURON takes a new one, or the next lock would still show the old look.
shown="$WORK/data/neuron/desktop-background.jpg"
check "$(wait_for 'cmp -s "$shown" "$start"' && echo true)" 'Welcome uses a plain wallpaper without capturing the account screen'
js "(() => { const c = imports.gi.St.TextureCache.get_default(), f = imports.gi.Gio.File.new_for_path('$shown'); c.load_file_to_cairo_surface(f, 1, 1); global._neuronPictureChanged = false; global._neuronPictureId = c.connect('texture-file-changed', (_c, g) => { if (g.equal(f)) global._neuronPictureChanged = true; }); return 1; })()" >/dev/null
# The computer turns dark (System follows it): the start-up picture turns plain dark at once.
gsettings set org.gnome.desktop.interface color-scheme prefer-dark
wait_for '! cmp -s "$WORK/start-light.jpg" "$start"'
check "$([ "$(stat -c %s "$start")" -lt 2000 ] && ! cmp -s "$WORK/start-light.jpg" "$start" && echo true)" \
  'when the computer turns dark, the start-up picture turns plain dark at once'
wait_for '[ "$(js global._neuronPictureChanged)" = true ]'
check "$([ "$(js global._neuronPictureChanged)" = true ] && echo true)" \
  "NEURON takes its picture again in the new look and GNOME's picture cache lets go of the old one, so the lock screen shows it"
js 'imports.gi.St.TextureCache.get_default().disconnect(global._neuronPictureId)' >/dev/null
gsettings set org.gnome.desktop.interface color-scheme default
wait_for 'cmp -s "$WORK/start-light.jpg" "$start"'
check "$(cmp -s "$WORK/start-light.jpg" "$start" && echo true)" 'and back to light, the start-up picture is plain light again'

# The opening, ten times slower, photographed on the way (for a look; not checked).
js 'imports.gi.St.Settings.get().slow_down_factor = 10' >/dev/null
js 'Main.overview.show()' >/dev/null; sleep 0.6; shot opening-1; sleep 0.8; shot opening-2; sleep 2
js 'Main.overview.hide()' >/dev/null; sleep 0.8; shot closing; sleep 3
js 'imports.gi.St.Settings.get().slow_down_factor = 1' >/dev/null

js 'Main.extensionManager.disableExtension("neuron-desktop@neuron")' >/dev/null; sleep 2
check "$([ "$(js "$LIVE")" = null ] && [ "$(js '(() => { let n = 0; const walk = a => { if (a._neuronLive) n++; a.get_children().forEach(walk); }; walk(Main.layoutManager.overviewGroup); return n; })()')" = 0 ] && echo true)" \
  'turning the extension off removes every live view'
js 'Main.extensionManager.enableExtension("neuron-desktop@neuron")' >/dev/null
wait_for '[ "$(js "global.get_window_actors().filter(a => a.meta_window.get_window_type() === 1).length")" = 1 ]'
js 'Main.overview.show()' >/dev/null; sleep 1.5
check "$(js "$LIVE" | grep -q '"visible":true' && echo true)" 'turning it on again brings them back'
js 'Main.overview.hide()' >/dev/null; sleep 1

# Sign into this isolated test profile, then drive the native window in the test compositor.
js 'Main.extensionManager.disableExtension("neuron-desktop@neuron")' >/dev/null
sleep 1
python3 - "$WORK" <<'PYTEST'
import http.client, json, os, pathlib, socket, sys
work = pathlib.Path(sys.argv[1])
class Core(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
        self.sock.connect(str(work/'rt/neuron/core.sock'))
def post(url, body, headers):
    conn=Core('localhost')
    conn.request('POST',url,json.dumps(body),{'Content-Type':'application/json',**headers})
    reply=conn.getresponse()
    data=reply.read()
    assert reply.status in (200,201,204), reply.status
    return json.loads(data) if data else {}
token=post('/v1/household/setup',{'name':'Master Test','username':'master-test','password':'temporary test password'}, {})['token']
post('/v1/auth/recovery-key/confirm',{}, {'Authorization':'Bearer '+token})
session=work/'cfg/neuron/session'
session.write_text(token)
os.chmod(session,0o600)
PYTEST
printf '%s\n' '--remote-debugging-port=0' >> "$WORK/cfg/neuron/desktop-command"
js 'Main.extensionManager.enableExtension("neuron-desktop@neuron")' >/dev/null
wait_for '[ "$(js "global.get_window_actors().filter(a=>a.meta_window.get_window_type()===1).length")" = 1 ]'
sleep 5
MASTER="global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()==='NEURON Master Window')"
click_avatar() {
  js 'Main.overview.hide()' >/dev/null
  node "$REPO/e2e/gnome/renderer.mjs"
}
# Inspect painted stage geometry, not Electron's Wayland window-position estimates.
renderer() { node "$REPO/e2e/gnome/renderer.mjs" "$@"; }
check "$(js "!($MASTER)")" 'warming My Tools keeps the desktop clear'
for theme in light dark; do
  if [ "$theme" = dark ]; then gsettings set org.gnome.desktop.interface color-scheme prefer-dark; fi
  wait_for 'renderer home-state | grep -q "\"theme\":\"$theme\""'
  renderer home-state > "$WORK/$theme-home.json"
  js 'global.neuronTrace()' >/dev/null
  click_avatar
  wait_for '[ "$(js "Boolean($MASTER)")" = true ] && [ "$(renderer master-state)" = "My Tools" ]'
  sleep .45
  js 'JSON.stringify(global.neuronFrames)' > "$WORK/$theme-open.json"
  check "$(js "Boolean($MASTER) && ($MASTER).is_maximized()")" "$theme opens a maximized tool window"
  renderer explore
  js "($MASTER).unmaximize()" >/dev/null
  sleep .25
  target=$(js "(() => {const ms=Main.layoutManager.monitors; const m=('$theme'==='dark' && ms.length>1 ? ms.find(m=>m.index!==Main.layoutManager.primaryIndex) : Main.layoutManager.primaryMonitor); return [m.x+m.width-700,m.y+m.height-470].join(',')})()")
  js "($MASTER).move_resize_frame(true,$target,620,390)" >/dev/null
  wait_for '[ "$(js "($MASTER).get_frame_rect().x")" = "${target%,*}" ]'
  js "(() => {const r=($MASTER).get_frame_rect(); return JSON.stringify([r.x,r.y,r.width,r.height])})()" > "$WORK/$theme-source.json"
  js "JSON.stringify([Main.layoutManager.primaryMonitor.x,Main.layoutManager.primaryMonitor.y])" > "$WORK/$theme-origin.json"
  renderer home-state > "$WORK/$theme-open-home.json"
  check "$([ "$(renderer master-state)" = Explore ] && echo true)" "$theme retains Explore after move/resize"
  js 'global.neuronTrace()' >/dev/null
  renderer close
  wait_for '[ "$(js "Boolean($MASTER)")" = false ]'
  js 'JSON.stringify(global.neuronFrames)' > "$WORK/$theme-close.json"
  check "$(python3 "$REPO/e2e/gnome/mouth.py" "$WORK" "$theme" "$target" 2>"$WORK/$theme-motion.log" && echo true)" "$theme opens at the lips and returns from the moved Explore frame"
  wait_for 'renderer home-state | grep -q "\"disabled\":false"'
  click_avatar
  wait_for '[ "$(renderer master-state)" = "My Tools" ] && [ "$(js "Boolean($MASTER) && ($MASTER).is_maximized()")" = true ]'
  sleep .5
  js 'global.neuronTrace()' >/dev/null
  renderer close
  wait_for '[ "$(js "Boolean($MASTER)")" = false ]'
  check "$(js "global.neuronFrames.filter(f=>f[3]>2 && f[3]<Main.layoutManager.primaryMonitor.width*.9).length >= 4")" "$theme maximized close shrinks the actual surface"
  wait_for 'renderer home-state | grep -q "\"disabled\":false"'
done
js 'global.neuronTrace(true)' >/dev/null
click_avatar
wait_for '[ "$(js "global.neuronInterrupted === true")" = true ] && [ "$(js "Boolean($MASTER)")" = false ]'
check "$(js "global.neuronInterrupted===true && global.neuronFrames.filter(f=>f[3]>0).at(-1)?.[3] < 40")" 'native close during reveal returns from the partial window'
wait_for 'renderer home-state | grep -q "\"disabled\":false"'
click_avatar
if wait_for '[ "$(js "Boolean($MASTER)")" = true ]'; then
  check "$(js "($MASTER).get_window_type() === 0 && ($MASTER).is_maximized()")" 'the master opens as a maximized ordinary window'
  js "($MASTER).unmaximize()" >/dev/null
  sleep .5
  js "($MASTER).move_resize_frame(true,75,95,800,560)" >/dev/null
  check "$(wait_for '[ "$(js "($MASTER).get_frame_rect().width")" = 800 ]' && echo true)" 'the master restores, moves and resizes'
  js "($MASTER).minimize()" >/dev/null
  sleep .5
  # A second avatar activation must be rejected while the same renderer is minimized.
  if click_avatar 2>/dev/null; then check false 'the minimized master blocks Home input'; fi
  check "$(js "global.get_window_actors().filter(a=>a.meta_window.get_title() === 'NEURON Master Window').length === 1 && ($MASTER).minimized")" 'minimizing leaves one master and the avatar cannot reopen it'
  js "($MASTER).unminimize(); ($MASTER).delete(global.get_current_time())" >/dev/null
  check "$(wait_for '[ "$(js "Boolean($MASTER)")" = false ]' && echo true)" 'closing the native master returns to Home'
  sleep 2
  click_avatar
  check "$(wait_for '[ "$(js "Boolean($MASTER)")" = true ]' && echo true)" 'Home accepts a new click after Return'
  renderer light-setting
  check "$(wait_for 'renderer home-state | grep -q "\"theme\":\"light\""' && echo true)" 'a native Settings change reaches the Home avatar'
  renderer sign-out
  check "$(wait_for '[ "$(renderer signed-out)" = true ] && [ "$(js "Boolean($MASTER)")" = false ]' && echo true)" 'native Sign out closes tools and returns Home to sign-in'
else
  shot failed-master
  js "global.get_window_actors().map(a=>[a.meta_window.get_title(),a.meta_window.get_window_type()])"
  check false 'the native master opens from the signed-in avatar'
fi

grep -E "JS ERROR|NEURON Desktop: (cannot|launch failed)" "$WORK/shell.log" > "$WORK/errors.log"
check "$([ ! -s "$WORK/errors.log" ] && echo true)" 'GNOME Shell logged no error from the extension'
