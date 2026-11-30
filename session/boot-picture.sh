#!/bin/sh
# Runs before GNOME Shell starts (systemd user unit neuron-boot-picture): the session starts
# on NEURON's start-up picture, not on the last screen of the previous session, even after
# a crash or a power cut. Keep the paths in sync with main.js and the GNOME extension.
dir="${XDG_DATA_HOME:-$HOME/.local/share}/neuron"
[ -f "$dir/boot-background.jpg" ] || exit 0
cp -f "$dir/boot-background.jpg" "$dir/desktop-background.jpg.tmp" &&
  mv -f "$dir/desktop-background.jpg.tmp" "$dir/desktop-background.jpg"
