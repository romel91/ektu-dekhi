// Settings on disk: config.json in the app's data folder.
const { app, safeStorage } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FILE = path.join(app.getPath('userData'), 'config.json');
const PASSWORD_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes such as l and 1

const config = load();

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

// Write to a second file first, so a crash cannot leave half a config behind.
function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(config, null, 2));
  fs.renameSync(FILE + '.tmp', FILE);
}

const randomId = () => String(crypto.randomInt(100000000, 1000000000));
const randomPassword = () =>
  Array.from({ length: 10 }, () => PASSWORD_LETTERS[crypto.randomInt(PASSWORD_LETTERS.length)]).join('');

const encrypt = text => safeStorage.encryptString(String(text)).toString('base64');
function decrypt(text) {
  try {
    return safeStorage.decryptString(Buffer.from(text, 'base64'));
  } catch {
    return '';
  }
}

if (!/^\d{9}$/.test(config.id || '')) {
  config.id = randomId();
  config.token = crypto.randomBytes(16).toString('hex');
  save();
}

module.exports = { config, save, randomId, randomPassword, encrypt, decrypt };
