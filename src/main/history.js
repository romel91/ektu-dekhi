// Who connected to this computer and when, in a text file the user can open from Settings.
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const FILE = path.join(app.getPath('userData'), 'connection-history.txt');

function add(text) {
  const time = new Date().toLocaleString('sv-SE'); // 2026-12-30 14:05:00
  fs.appendFileSync(
    FILE,
    `${time}  ${String(text)
      .replace(/[\r\n]/g, ' ')
      .slice(0, 200)}\n`,
  );
}

function open() {
  if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, '');
  shell.openPath(FILE);
}

module.exports = { add, open };
