// Everything the windows may ask the main process to do. The matching list is in src/preload.js.
const { ipcMain, desktopCapturer, powerSaveBlocker, screen, shell, systemPreferences } = require('electron');
const os = require('os');
const { restartAsAdmin } = require('./admin');
const autostart = require('./autostart');
const clipboardSync = require('./clipboard-sync');
const { config, save, randomId, randomPassword, encrypt, decrypt } = require('./config');
const history = require('./history');
const input = require('./input');
const files = require('./received-files');
const computers = require('./saved-computers');
const { log } = require('./session-log');
const { wallpaper } = require('./wallpaper');
const windows = require('./windows');

const mac = process.platform === 'darwin';
const SCREEN_RECORDING = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';

let sharedRect = null; // the display being shared, in the units the input module needs
let awake = null;

const settings = () => ({
  id: config.id,
  token: config.token,
  permKey: decrypt(config.permKey || ''),
  signal: config.signal,
  iceServers: config.iceServers,
  saved: computers.list(),
  shareClipboard: config.shareClipboard !== false,
  mac,
  name: os.hostname().replace(/\.local$/, ''),
  wallpaper: wallpaper(),
  autoStart: autostart.isOn(),
  admin: input.isAdmin(),
  control: input.available,
});

function newId() {
  config.id = randomId();
  delete config.permKey; // it was derived from the old ID
  save();
  return config.id;
}

function setPermKey(key) {
  if (key) config.permKey = encrypt(key);
  else delete config.permKey;
  save();
}

function setShareClipboard(on) {
  config.shareClipboard = !!on;
  save();
}

async function listScreens() {
  const primary = String(screen.getPrimaryDisplay().id);
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  return sources
    .map((s, i) => ({ id: s.id, display: s.display_id, name: `Screen ${i + 1}`, primary: s.display_id === primary }))
    .sort((a, b) => b.primary - a.primary);
}

function shareDisplay(id) {
  const display = screen.getAllDisplays().find(d => String(d.id) === id) || screen.getPrimaryDisplay();
  sharedRect = mac ? display.bounds : screen.dipToScreenRect(null, display.bounds);
}

function askMacAccess() {
  systemPreferences.isTrustedAccessibilityClient(true);
  if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') shell.openExternal(SCREEN_RECORDING);
}

// role is 'host', 'viewer' or null when the session is over.
function setSession(role, label) {
  if (mac) windows.ignoreMenuShortcuts(role === 'viewer'); // Cmd shortcuts go to the other computer
  if (awake !== null) powerSaveBlocker.stop(awake);
  awake = null;
  if (!role) {
    clipboardSync.stop();
    input.releaseAll();
    input.pointer?.stop();
    sharedRect = null;
    windows.hideBar();
    return;
  }
  awake = powerSaveBlocker.start('prevent-display-sleep');
  clipboardSync.start(text => windows.send('clip', text));
  if (role === 'host') windows.showBar(String(label));
}

function register() {
  const handlers = {
    config: settings,
    'new-id': newId,
    password: randomPassword,
    'perm-key': setPermKey,
    'save-pc': computers.add,
    'edit-pc': computers.edit,
    'forget-pc': computers.remove,
    'forget-key': computers.forgetKey,
    'pc-key': computers.key,
    control: () => input.available && (!mac || systemPreferences.isTrustedAccessibilityClient(false)),
    'mac-access': askMacAccess,
    autostart: on => autostart.set(!!on),
    admin: restartAsAdmin,
    sources: listScreens,
    'share-display': shareDisplay,
    release: input.releaseAll,
    'viewer-draws-pointer': () => input.pointer?.start(shape => windows.send('pointer', shape)),
    session: setSession,
    'clip-write': clipboardSync.write,
    'file-open': files.open,
    'file-write': files.write,
    'file-close': files.close,
    'open-folder': files.openFolder,
    log,
    'history-add': history.add,
    'history-open': history.open,
    'share-clipboard': setShareClipboard,
  };
  for (const [name, handler] of Object.entries(handlers)) ipcMain.handle(name, (event, ...args) => handler(...args));
  ipcMain.on('input', (event, message) => sharedRect && input.handle(message, sharedRect));
  ipcMain.on('bar-stop', () => windows.send('stop'));
}

module.exports = { register };
