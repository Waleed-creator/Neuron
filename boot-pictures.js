// NEURON's start-up picture, one per look. The start-up screen ("Securing your session") is
// captured in the look it shows and kept as boot-background-<look>.jpg. boot-background.jpg is
// the one in use: the wallpaper before each login (session/boot-picture.sh) and while NEURON
// restarts or the screen is locked (the GNOME extension); keep its name in sync with both.
// It always holds the look on screen, so after a change the next login starts in the new look.
const fs = require('node:fs');
const path = require('node:path');

// Written under a temporary name and renamed: GNOME never sees half a picture.
function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file);
}

function bootPictures(dir) {
  const inUse = path.join(dir, 'boot-background.jpg');
  const kept = (look) => path.join(dir, `boot-background-${look}.jpg`);
  return {
    // The start-up screen, just captured in this look.
    save(look, jpeg) {
      writeFileAtomic(kept(look), jpeg);
      writeFileAtomic(inUse, jpeg);
    },
    // The look on screen: its own picture goes in use. A look NEURON has not started in yet
    // has none, so a plain picture of its colour (plain()) stands in until it does.
    show(look, plain) {
      let jpeg;
      try {
        jpeg = fs.readFileSync(kept(look));
      } catch {
        jpeg = plain();
      }
      writeFileAtomic(inUse, jpeg);
    },
  };
}

module.exports = { bootPictures, writeFileAtomic };
