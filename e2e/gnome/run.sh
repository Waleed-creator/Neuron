#!/bin/bash
# End-to-end test of the GNOME extension (Activities and Show Apps show NEURON live) in a
# headless GNOME Shell of its own: its own D-Bus, settings, runtime and data folders, its
# own NEURON and core. Nothing of the real session is used or changed. Needs GNOME Shell 50
# on this computer; run with `npm run e2e:gnome` (it builds NEURON first).
#
# Every XDG folder points into the test folder BEFORE the private D-Bus starts: services it
# starts (dconf above all) take the environment the bus had, so a variable exported later
# would leave them writing into the user's real settings.
set -u
REPO=$(cd "$(dirname "$0")/../.." && pwd)
# Short path: Unix socket paths (the core's, Wayland's) must stay under about 107 bytes.
WORK=$(mktemp -d /tmp/neuron-gnome-XXXXXX)
mkdir -p "$WORK"/{rt,cfg/neuron,data/gnome-shell/extensions,cache,state,core,shots}
chmod 700 "$WORK/rt"
ln -s "$REPO/gnome-extension/neuron-desktop@neuron" "$WORK/data/gnome-shell/extensions/neuron-desktop@neuron"
ln -s "$REPO/e2e/gnome/neuron-test@local" "$WORK/data/gnome-shell/extensions/neuron-test@local"
# The extension starts this NEURON (the working copy) instead of the installed one.
printf '%s\n%s\n' "$REPO/node_modules/electron/dist/electron" "$REPO" > "$WORK/cfg/neuron/desktop-command"

REAL_DCONF="$HOME/.config/dconf/user"
before=$(stat -c %y "$REAL_DCONF" 2>/dev/null)
env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" LANG="${LANG:-C.UTF-8}" \
  PATH="$REPO/e2e/gnome/bin:/usr/local/bin:/usr/bin:/bin" \
  XDG_DATA_DIRS=/usr/share/ubuntu:/usr/share/gnome:/usr/local/share:/usr/share \
  XDG_CONFIG_HOME="$WORK/cfg" XDG_DATA_HOME="$WORK/data" XDG_RUNTIME_DIR="$WORK/rt" \
  XDG_CACHE_HOME="$WORK/cache" XDG_STATE_HOME="$WORK/state" XDG_SESSION_TYPE=wayland \
  NEURON_TEST_SECOND_MONITOR="${NEURON_TEST_SECOND_MONITOR:-0}" REPO="$REPO" WORK="$WORK" \
  dbus-run-session -- "$REPO/e2e/gnome/session.sh" 2>/dev/null
after=$(stat -c %y "$REAL_DCONF" 2>/dev/null)

failed=$(grep -c '^FAIL' "$WORK/results" 2>/dev/null)
[ -f "$WORK/results" ] || failed=1
if [ "$before" = "$after" ]; then
  echo "PASS  the real session's settings were not touched"
else
  echo "FAIL  the real session's settings changed ($REAL_DCONF): check org.gnome.shell enabled-extensions"
  failed=$((failed + 1))
fi
echo
echo "screenshots and logs: $WORK"
[ "$failed" -eq 0 ] && echo "ALL PASSED" || echo "$failed FAILED"
[ "$failed" -eq 0 ]
