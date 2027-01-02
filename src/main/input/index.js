// Mouse and keyboard control of this computer.
// Windows: done in a separate process, see process.js. macOS grants the permission to the app itself, so there
// it stays in the main process. Only Windows can keep the pointer out of the picture.
const { app, MessageChannelMain, utilityProcess } = require('electron');
const path = require('path');
const { log } = require('../session-log');
const pointerGuard = require('./pointer-guard');

const mac = process.platform === 'darwin';
const control = mac ? require('./mac') : require('./windows');
const QUIT_MS = 500;
const PING_MS = 500;
const MAX_UNANSWERED = 3; // then the process is stuck and gets replaced

let child = null;
let page = null;
let onShape = () => {};
let display = null;
let guard = null;
let quitting = false;
let unanswered = 0;

const order = (name, value) => child?.postMessage({ order: name, value });

// page: the web contents that sends the input
function start(contents, reportShape) {
  page = contents;
  onShape = reportShape;
  if (mac || !control.available) return;
  page.on('did-finish-load', connect);
  startProcess();
  setInterval(checkProcess, PING_MS);
}

// Another program can block the Windows calls that move the mouse. A new process starts without that.
// Counts pings, not time: when this process was held up itself, the answers are merely waiting to be read.
function checkProcess() {
  if (!child || quitting) return;
  if (unanswered++ < MAX_UNANSWERED) return order('ping');
  log('mouse and keyboard control was stuck, so it is started again');
  unanswered = 0;
  child.kill();
}

function startProcess() {
  unanswered = 0;
  child = utilityProcess.fork(path.join(__dirname, 'process.js'), [], { serviceName: 'Ektu Dekhi input' });
  child.on('message', ({ shape, slow }) => {
    unanswered = 0;
    if (shape) onShape(shape);
    if (slow) log(`a mouse or keyboard call took ${slow} ms`);
  });
  child.on('exit', () => {
    child = null;
    if (quitting) return;
    onShape('none');
    startProcess(); // starting it also gives the pointer back
    connect();
    if (display) order('display', display);
  });
}

function connect() {
  if (!child || page.isDestroyed()) return;
  const { port1, port2 } = new MessageChannelMain();
  child.postMessage(null, [port1]);
  page.postMessage('input-port', null, [port2]);
}

function share(rect) {
  display = rect;
  order('display', rect);
}

function viewerDrawsPointer() {
  if (!child) return;
  guard ||= pointerGuard.start();
  order('pointer');
}

function releaseAll() {
  if (mac) control.releaseAll();
  else order('release');
}

function stop() {
  display = null;
  if (mac) control.releaseAll();
  else order('stop');
  guard?.kill();
  guard = null;
}

// Lets the process release held keys and the pointer before the app is gone.
function quit(event) {
  if (mac) return control.releaseAll();
  if (!child || quitting) return;
  quitting = true;
  event.preventDefault();
  const done = () => app.quit();
  child.once('exit', done);
  setTimeout(done, QUIT_MS);
  order('quit');
}

module.exports = {
  available: control.available,
  isAdmin: control.isAdmin,
  start,
  share,
  viewerDrawsPointer,
  releaseAll,
  stop,
  quit,
  handle: message => mac && display && control.handle(message, display),
};
