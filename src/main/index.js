const { app, Menu, session } = require('electron');
const pointerGuard = require('./input/pointer-guard');

// Show every frame the moment it is decoded instead of smoothing playback like a film.
app.commandLine.appendSwitch('force-fieldtrials', 'WebRTC-ForcePlayoutDelay/min_ms:0,max_ms:0/');

if (pointerGuard.watchedPid()) pointerGuard.run(pointerGuard.watchedPid());
else if (app.requestSingleInstanceLock()) start();
else app.quit();

function start() {
  const input = require('./input');
  const windows = require('./windows');
  const { log, watchForStalls } = require('./session-log');
  require('./ipc').register();

  app.on('second-instance', windows.show);
  app.on('activate', windows.show);
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => {
    windows.allowQuit();
    input.quit(event);
  });
  app.on('render-process-gone', input.releaseAll);

  app.whenReady().then(() => {
    // The page may capture the screen, go full screen and lock the keyboard for it. Nothing else.
    const allowed = ['media', 'display-capture', 'fullscreen', 'keyboardLock'];
    session.defaultSession.setPermissionRequestHandler((contents, name, done) => done(allowed.includes(name)));

    // macOS needs the menu for Cmd+C, Cmd+V and Cmd+Q; Windows does not.
    const macMenu = [{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }];
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate(macMenu) : null);
    windows.create();
    input.start(windows.page(), shape => windows.send('pointer', shape));
    watchForStalls();
    // Electron would open an error box, and that freezes the whole app until somebody at this computer closes it.
    const note = e => log(`unexpected error: ${e?.stack || e}`.replace(/\s+/g, ' '));
    process.on('uncaughtException', note);
    process.on('unhandledRejection', note);
  });
}
