const { app, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

// A small copy of this computer's wallpaper, shown on the saved tile of whoever connects.
// macOS keeps its wallpaper in a private format, so there is none there.
function wallpaper() {
  if (process.platform !== 'win32') return '';
  try {
    const file = path.join(app.getPath('appData'), 'Microsoft/Windows/Themes/TranscodedWallpaper');
    const image = nativeImage.createFromBuffer(fs.readFileSync(file));
    if (image.isEmpty()) return '';
    return 'data:image/jpeg;base64,' + image.resize({ width: 480 }).toJPEG(75).toString('base64');
  } catch {
    return '';
  }
}

module.exports = { wallpaper };
