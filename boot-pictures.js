// NEURON's start-up picture, boot-background.jpg: the wallpaper before each login
// (session/boot-picture.sh) and while NEURON restarts (the GNOME extension); keep its name in
// sync with both. It is plain, in the background colour of the look on screen, and NEURON's
// start-up screen comes up softly on it once its window is there (src/main.tsx). A picture of a
// screen would stand still and then jump when the real one took its place.
const fs = require('node:fs');
const path = require('node:path');

// Written under a temporary name and renamed: GNOME never sees half a picture.
function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file);
}

// The look on screen, as a plain picture of its colour.
function showStartupColour(dir, jpeg) {
  writeFileAtomic(path.join(dir, 'boot-background.jpg'), jpeg);
  // NEURON 1.8.0 kept a picture of its start-up screen for each look.
  for (const look of ['light', 'dark']) fs.rmSync(path.join(dir, `boot-background-${look}.jpg`), { force: true });
}

module.exports = { showStartupColour, writeFileAtomic };
