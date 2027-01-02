// Performance numbers of past sessions. Never screen content, addresses or passwords.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const FILE = path.join(app.getPath('userData'), 'session.log');
const MAX_BYTES = 500000;
const STALL_CHECK_MS = 500;
const STALL_MS = 1000;

function log(line) {
  try {
    if (fs.statSync(FILE).size > MAX_BYTES) fs.renameSync(FILE, FILE + '.old');
  } catch {
    // no log yet
  }
  fs.appendFileSync(FILE, `${new Date().toISOString()} ${String(line).slice(0, 300)}\n`);
}

// Notes when this process was held up, to find the cause of a stutter later.
function watchForStalls() {
  let last = Date.now();
  setInterval(() => {
    const late = Date.now() - last - STALL_CHECK_MS;
    last = Date.now();
    if (late > STALL_MS) log(`main process held up for ${(late / 1000).toFixed(1)} s`);
  }, STALL_CHECK_MS);
}

module.exports = { log, watchForStalls };
