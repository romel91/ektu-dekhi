const { app, BrowserWindow, Tray, Menu, ipcMain, desktopCapturer, screen, clipboard, safeStorage, powerSaveBlocker, shell, systemPreferences, nativeImage, nativeTheme } = require('electron');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process');
const mac = process.platform === 'darwin', input = require(mac ? './input-mac' : './input');

// Show every frame the moment it is decoded instead of smoothing playback like a film.
app.commandLine.appendSwitch('force-fieldtrials', 'WebRTC-ForcePlayoutDelay/min_ms:0,max_ms:0/');
if (!app.requestSingleInstanceLock()) app.quit(); else start();

function start() {
  const file = path.join(app.getPath('userData'), 'config.json');
  const icon = path.join(__dirname, 'build/icon.png');
  let cfg = {}, win, bar, tray, quitting = false, rect = null, blocker = null, clipTimer = null, clipLast = '';
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(cfg, null, 2)); fs.renameSync(file + '.tmp', file);
  };
  const newId = () => String(crypto.randomInt(100000000, 1000000000));
  if (!/^\d{9}$/.test(cfg.id || '')) { cfg.id = newId(); cfg.token = crypto.randomBytes(16).toString('hex'); save(); }

  const show = () => { win.show(); win.focus(); };
  // From source, Windows has to start electron.exe with this folder as its first argument.
  const login = { path: process.execPath, args: app.isPackaged ? ['--hidden'] : [__dirname, '--hidden'] };
  const autoStart = () => app.getLoginItemSettings(login).openAtLogin;

  app.on('second-instance', () => win && show());
  app.on('before-quit', () => { quitting = true; input.releaseAll(); });
  app.on('activate', () => win && show());
  app.on('window-all-closed', () => app.quit());

  app.whenReady().then(() => {
    // macOS needs the menu for Cmd+C, Cmd+V and Cmd+Q; Windows does not.
    Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
    const prefs = { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' };
    win = new BrowserWindow({ width: 1080, height: 720, minWidth: 820, minHeight: 580, icon, backgroundColor: nativeTheme.shouldUseDarkColors ? '#17211e' : '#e9efed',
      show: !process.argv.includes('--hidden') && !(mac && app.getLoginItemSettings().wasOpenedAtLogin), webPreferences: prefs });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.loadFile('index.html');
    // Closing only hides to the tray when the user asked for unattended access; otherwise it really quits.
    win.on('close', e => { if (!quitting && autoStart()) { e.preventDefault(); win.hide(); } });
    win.on('closed', () => app.quit());

    bar = new BrowserWindow({ width: 400, height: 44, show: false, frame: false, resizable: false, alwaysOnTop: true,
      skipTaskbar: true, focusable: false, webPreferences: { preload: prefs.preload } });
    bar.setAlwaysOnTop(true, 'screen-saver');
    bar.loadFile('bar.html');

    tray = new Tray(mac ? nativeImage.createFromPath(icon).resize({ width: 18, height: 18 }) : icon);
    tray.setToolTip('Ektu Dekhi');
    tray.on('click', show);
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Ektu Dekhi', click: show }, { label: 'Quit', click: () => app.quit() }]));
  });

  const pcs = () => cfg.saved || (cfg.recents || []).map(id => ({ id, name: '' }));
  const list = () => pcs().map(p => ({ id: p.id, name: p.nick || p.name, fav: !!p.fav, pic: p.pic, ready: !!p.key }));
  // Small copy of this PC's wallpaper, shown on the saved tile of whoever connects. Mac keeps it in a private format, so none there.
  const wallpaper = () => {
    if (mac) return '';
    try {
      const i = nativeImage.createFromBuffer(fs.readFileSync(path.join(app.getPath('appData'), 'Microsoft/Windows/Themes/TranscodedWallpaper')));
      return i.isEmpty() ? '' : 'data:image/jpeg;base64,' + i.resize({ width: 480 }).toJPEG(75).toString('base64');
    } catch { return ''; }
  };
  const on = (name, fn) => ipcMain.handle(name, (e, ...a) => fn(...a));
  on('config', () => {
    let permKey = '';
    try { if (cfg.permKey) permKey = safeStorage.decryptString(Buffer.from(cfg.permKey, 'base64')); } catch {}
    return { id: cfg.id, token: cfg.token, permKey, saved: list(), mac, signal: cfg.signal, iceServers: cfg.iceServers,
      autoStart: autoStart(), admin: input.isAdmin(), control: input.available, name: require('os').hostname().replace(/\.local$/, ''), wallpaper: wallpaper() };
  });
  on('new-id', () => { cfg.id = newId(); delete cfg.permKey; save(); return cfg.id; });
  on('password', () => Array.from({ length: 10 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[crypto.randomInt(31)]).join(''));
  on('perm-key', k => { if (k) cfg.permKey = safeStorage.encryptString(String(k)).toString('base64'); else delete cfg.permKey; save(); });
  // Saved PCs keep the derived key encrypted by the system, never the password itself.
  on('save-pc', (id, name, key) => {
    const old = pcs().find(p => p.id === id);
    const pc = { ...old, id: String(id), name: String(name).slice(0, 40), key: key ? safeStorage.encryptString(String(key)).toString('base64') : old?.key };
    cfg.saved = [pc, ...pcs().filter(p => p.id !== id)].slice(0, 30); save(); return list();
  });
  on('pc-key', id => { try { return safeStorage.decryptString(Buffer.from(pcs().find(p => p.id === id).key, 'base64')); } catch { return ''; } });
  on('edit-pc', (id, e) => {
    const p = pcs().find(v => v.id === id); if (!p) return list();
    if ('fav' in e) p.fav = !!e.fav;
    if ('nick' in e) p.nick = String(e.nick).trim().slice(0, 40);
    if (typeof e.pic === 'string' && e.pic.length < 150000 && /^data:image\/jpeg;base64,[\w+/=]+$/.test(e.pic)) p.pic = e.pic; // comes from the other PC
    cfg.saved = pcs(); save(); return list();
  });
  on('forget-pc', (id, keyOnly) => { cfg.saved = keyOnly ? pcs().map(p => p.id === id ? { ...p, key: undefined } : p) : pcs().filter(p => p.id !== id); save(); return list(); });
  on('log', line => {
    const f = path.join(app.getPath('userData'), 'session.log');
    try { if (fs.statSync(f).size > 500000) fs.renameSync(f, f + '.old'); } catch {}
    fs.appendFileSync(f, `${new Date().toISOString()} ${String(line).slice(0, 300)}\n`);
  });
  on('control', () => input.available && (!mac || systemPreferences.isTrustedAccessibilityClient(false)));
  on('mac-access', () => {
    systemPreferences.isTrustedAccessibilityClient(true);
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  });
  on('autostart', v => { app.setLoginItemSettings({ ...login, openAtLogin: !!v }); return autoStart(); });
  on('admin', () => new Promise(done => {
    app.releaseSingleInstanceLock();
    const args = app.isPackaged ? '' : ` -ArgumentList ('"' + $env:RD_APP + '"')`;
    spawn('powershell.exe', ['-NoProfile', '-Command', `Start-Process -FilePath $env:RD_EXE${args} -Verb RunAs -ErrorAction Stop`],
      { windowsHide: true, env: { ...process.env, RD_EXE: process.execPath, RD_APP: __dirname } })
      .on('error', () => { app.requestSingleInstanceLock(); done(false); })
      .on('exit', c => { if (c === 0) app.quit(); else { app.requestSingleInstanceLock(); done(false); } });
  }));

  on('sources', async () => {
    const primary = screen.getPrimaryDisplay().id;
    const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
    return src.map((s, i) => ({ id: s.id, display: s.display_id, name: `Screen ${i + 1}`, primary: s.display_id === String(primary) }))
      .sort((a, b) => b.primary - a.primary);
  });
  on('share-display', id => {
    const d = screen.getAllDisplays().find(x => String(x.id) === id) || screen.getPrimaryDisplay();
    rect = mac ? d.bounds : screen.dipToScreenRect(null, d.bounds);
  });
  ipcMain.on('input', (e, m) => { if (rect) input.handle(m, rect); });
  on('release', () => input.releaseAll());

  on('session', (role, label) => {
    clearInterval(clipTimer);
    if (mac) win.webContents.setIgnoreMenuShortcuts(role === 'viewer'); // Cmd shortcuts go to the other PC
    if (blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
    if (!role) { input.releaseAll(); rect = null; bar.hide(); return; }
    blocker = powerSaveBlocker.start('prevent-display-sleep');
    clipLast = clipboard.readText();
    clipTimer = setInterval(() => {
      const t = clipboard.readText();
      if (t !== clipLast) { clipLast = t; if (t && t.length <= 200000) win.webContents.send('clip', t); }
    }, 700);
    if (role === 'host') {
      const a = screen.getPrimaryDisplay().workArea;
      bar.setPosition(Math.round(a.x + a.width / 2 - 200), a.y);
      bar.webContents.send('bar', String(label));
      bar.showInactive();
    }
  });
  on('clip-write', t => { if (typeof t === 'string' && t.length <= 200000) { clipLast = t; clipboard.writeText(t); } });
  ipcMain.on('bar-stop', () => win.webContents.send('stop'));

  // Received files: new names only, never overwrite, always inside Downloads\Ektu Dekhi.
  const dir = () => path.join(app.getPath('downloads'), 'Ektu Dekhi');
  const open = new Map();
  let seq = 0;
  on('file-open', async name => {
    let base = path.basename(String(name).replace(/\\/g, '/')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(-150) || 'file';
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base)) base = '_' + base;
    await fs.promises.mkdir(dir(), { recursive: true });
    const { name: n, ext } = path.parse(base);
    for (let i = 0; ; i++) {
      const p = path.join(dir(), i ? `${n} (${i})${ext}` : base);
      try { const h = await fs.promises.open(p, 'wx'); open.set(++seq, { h, p }); return seq; }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
  });
  on('file-write', async (id, buf) => { await open.get(id).h.writeFile(Buffer.from(buf)); });
  on('file-close', async (id, ok) => {
    const f = open.get(id); if (!f) return;
    open.delete(id); await f.h.close();
    if (!ok) await fs.promises.unlink(f.p);
    return path.basename(f.p);
  });
  on('open-folder', () => { fs.mkdirSync(dir(), { recursive: true }); shell.openPath(dir()); });
}
