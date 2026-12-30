const path = require('path');

const FORBIDDEN = /[<>:"/\\|?*\x00-\x1f]/g; // eslint-disable-line no-control-regex
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i; // device names in Windows

// Turns a name sent by another computer into one that is safe to create here.
function safeName(name) {
  const base = path.posix.basename(String(name).replace(/\\/g, '/'));
  const clean =
    base
      .replace(FORBIDDEN, '_')
      .replace(/[. ]+$/, '')
      .slice(-150) || 'file';
  return RESERVED.test(clean) ? '_' + clean : clean;
}

module.exports = { safeName };
