// The only bridge between the windows and the main process. The handlers are in src/main/ipc.js.
const { contextBridge, ipcRenderer } = require('electron');

// On Windows, input skips the main process, see src/main/input/process.js.
let inputPort = null;
ipcRenderer.on('input-port', event => (inputPort = event.ports[0]));

const call =
  name =>
  (...args) =>
    ipcRenderer.invoke(name, ...args);

contextBridge.exposeInMainWorld('api', {
  config: call('config'),
  newId: call('new-id'),
  password: call('password'),
  permKey: call('perm-key'),
  savePc: call('save-pc'),
  editPc: call('edit-pc'),
  forgetPc: call('forget-pc'),
  forgetKey: call('forget-key'),
  pcKey: call('pc-key'),
  control: call('control'),
  macAccess: call('mac-access'),
  autoStart: call('autostart'),
  admin: call('admin'),
  sources: call('sources'),
  shareDisplay: call('share-display'),
  release: call('release'),
  viewerDrawsPointer: call('viewer-draws-pointer'),
  session: call('session'),
  clipWrite: call('clip-write'),
  fileOpen: call('file-open'),
  fileWrite: call('file-write'),
  fileClose: call('file-close'),
  openFolder: call('open-folder'),
  log: call('log'),
  historyAdd: call('history-add'),
  historyOpen: call('history-open'),
  shareClipboard: call('share-clipboard'),
  input: message => (inputPort ? inputPort.postMessage(message) : ipcRenderer.send('input', message)),
  barStop: () => ipcRenderer.send('bar-stop'),
  onClip: fn => ipcRenderer.on('clip', (event, text) => fn(text)),
  onPointer: fn => ipcRenderer.on('pointer', (event, shape) => fn(shape)),
  onStop: fn => ipcRenderer.on('stop', () => fn()),
  onBar: fn => ipcRenderer.on('bar', (event, text) => fn(text)),
});
