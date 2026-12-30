const { contextBridge, ipcRenderer: r } = require('electron');
const call = n => (...a) => r.invoke(n, ...a);
contextBridge.exposeInMainWorld('api', {
  config: call('config'), newId: call('new-id'), password: call('password'), permKey: call('perm-key'), savePc: call('save-pc'), pcKey: call('pc-key'), forgetPc: call('forget-pc'), editPc: call('edit-pc'),
  control: call('control'), log: call('log'), macAccess: call('mac-access'),
  autoStart: call('autostart'), admin: call('admin'), sources: call('sources'), shareDisplay: call('share-display'),
  release: call('release'), session: call('session'), clipWrite: call('clip-write'),
  fileOpen: call('file-open'), fileWrite: call('file-write'), fileClose: call('file-close'), openFolder: call('open-folder'),
  input: m => r.send('input', m), barStop: () => r.send('bar-stop'),
  onClip: f => r.on('clip', (e, t) => f(t)), onStop: f => r.on('stop', () => f()), onBar: f => r.on('bar', (e, t) => f(t))
});
