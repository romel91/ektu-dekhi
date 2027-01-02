// The main window, the "someone is connected" bar and the tray icon.
const { app, BrowserWindow, Tray, Menu, nativeImage, nativeTheme, screen } = require('electron');
const path = require('path');
const autostart = require('./autostart');

const mac = process.platform === 'darwin';
const ICON = path.join(__dirname, '../../assets/icon.png');
const PRELOAD = path.join(__dirname, '../preload.js');
const RENDERER = path.join(__dirname, '../renderer');
const BAR = { width: 400, height: 44 };

let main;
let bar;
let tray; // kept here so it is not garbage collected
let quitting = false;

function create() {
  main = createMain();
  bar = createBar();
  tray = new Tray(mac ? nativeImage.createFromPath(ICON).resize({ width: 18, height: 18 }) : ICON);
  tray.setToolTip('Ektu Dekhi');
  tray.on('click', show);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Ektu Dekhi', click: show },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
}

function createMain() {
  const hidden = process.argv.includes('--hidden') || (mac && app.getLoginItemSettings().wasOpenedAtLogin);
  const win = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 820,
    minHeight: 580,
    icon: ICON,
    show: !hidden,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17211e' : '#e9efed',
    webPreferences: {
      preload: PRELOAD,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(RENDERER, 'index.html'));

  // Closing only hides to the tray when the user asked for unattended access; otherwise it really quits.
  win.on('close', e => {
    if (quitting || !autostart.isOn()) return;
    e.preventDefault();
    win.hide();
  });
  win.on('closed', () => app.quit());
  return win;
}

function createBar() {
  const win = new BrowserWindow({
    ...BAR,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    webPreferences: { preload: PRELOAD },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(RENDERER, 'bar.html'));
  return win;
}

function show() {
  if (!main) return;
  main.show();
  main.focus();
}

function showBar(label) {
  const area = screen.getPrimaryDisplay().workArea;
  bar.setPosition(Math.round(area.x + (area.width - BAR.width) / 2), area.y);
  bar.webContents.send('bar', label);
  bar.showInactive();
}

module.exports = {
  create,
  show,
  showBar,
  hideBar: () => bar.hide(),
  allowQuit: () => (quitting = true),
  page: () => main.webContents,
  send: (channel, ...args) => main.webContents.send(channel, ...args),
  ignoreMenuShortcuts: on => main.webContents.setIgnoreMenuShortcuts(on),
};
