// Performance numbers of past sessions. Never screen content, addresses or passwords.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const FILE = path.join(app.getPath('userData'), 'session.log');
const MAX_BYTES = 500000;

function log(line) {
  try {
    if (fs.statSync(FILE).size > MAX_BYTES) fs.renameSync(FILE, FILE + '.old');
  } catch {
    // no log yet
  }
  fs.appendFileSync(FILE, `${new Date().toISOString()} ${String(line).slice(0, 300)}\n`);
}

module.exports = { log };
