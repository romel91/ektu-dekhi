// While someone controls this computer, its pointer is made transparent, so it is not part of the shared picture.
// The viewer draws the pointer itself, without any delay. As soon as a person here moves the mouse, it is back.
const guardProcess = require('./pointer-guard');

const CHECK_MS = 30;
const TARGET_MS = 200; // Windows may apply a position a moment later
const LOCAL_MOVE = 4; // pixels between where we put the pointer and where it is
const LOCAL_HOLD_MS = 1200; // leave the pointer to the person here for this long after they moved it
const SPI_SETCURSORS = 0x57; // loads the user's own pointers again

// Windows pointer number -> CSS name
const SHAPES = {
  32512: 'default',
  32513: 'text',
  32514: 'wait',
  32515: 'crosshair',
  32516: 'default',
  32642: 'nwse-resize',
  32643: 'nesw-resize',
  32644: 'ew-resize',
  32645: 'ns-resize',
  32646: 'move',
  32648: 'not-allowed',
  32649: 'pointer',
  32650: 'progress',
  32651: 'help',
};

let api = null;
let byHandle = null; // pointer handle -> CSS name
let onShape = null;
let timer = null;
let guard = null;
let hidden = false;
let targets = []; // where we put the pointer lately: [time, x, y]
let localUntil = 0;
let lastShape = '';

function setUp(user32) {
  api = {
    create: user32.func(
      'void * __stdcall CreateCursor(void *app, int x, int y, int w, int h, const void *and, const void *xor)',
    ),
    set: user32.func('bool __stdcall SetSystemCursor(void *cursor, uint32_t id)'),
    load: user32.func('intptr_t __stdcall LoadCursorW(void *app, intptr_t id)'),
    info: user32.func('bool __stdcall GetCursorInfo(void *info)'),
    settings: user32.func('bool __stdcall SystemParametersInfoW(uint32_t action, uint32_t n, void *p, uint32_t flags)'),
  };
  restore(); // in case an earlier run was stopped by force
  byHandle = new Map(Object.entries(SHAPES).map(([id, name]) => [Number(api.load(null, Number(id))), name]));
}

const restore = () => api.settings(SPI_SETCURSORS, 0, null, 0);

// CURSORINFO: size, flags, handle, x, y
function read() {
  const info = Buffer.alloc(24);
  info.writeUInt32LE(24, 0);
  if (!api.info(info)) return null;
  return {
    visible: info.readUInt32LE(4) === 1,
    handle: Number(info.readBigInt64LE(8)),
    x: info.readInt32LE(16),
    y: info.readInt32LE(20),
  };
}

// report gets a CSS pointer name, or 'none' when the pointer in the picture is the one to look at.
function start(report) {
  if (!api) return;
  stop();
  onShape = report;
  timer = setInterval(check, CHECK_MS);
}

function stop() {
  show();
  clearInterval(timer);
  timer = null;
  onShape = null;
  lastShape = '';
  targets = [];
  guard?.kill();
  guard = null;
}

// Called after every remote pointer position, in screen pixels.
function moved(x, y) {
  if (!onShape) return;
  const now = Date.now();
  targets = [...targets.filter(([time]) => now - time < TARGET_MS), [now, x, y]];
  if (!hidden && now > localUntil) hide();
}

function hide() {
  guard ||= guardProcess.start();
  const and = Buffer.alloc(128, 0xff);
  const xor = Buffer.alloc(128, 0);
  for (const id of Object.keys(SHAPES)) api.set(api.create(null, 0, 0, 32, 32, and, xor), Number(id));
  hidden = true;
  check();
}

function show() {
  if (!hidden) return;
  hidden = false;
  restore();
  tell('none');
}

function check() {
  const now = read();
  if (!now) return;
  const ours = targets.some(([, x, y]) => Math.hypot(now.x - x, now.y - y) <= LOCAL_MOVE);
  if (targets.length && !ours) {
    targets = [[Date.now(), now.x, now.y]];
    localUntil = Date.now() + LOCAL_HOLD_MS;
    show();
  }
  // A program's own pointer cannot be made transparent, so then the one in the picture is used.
  if (hidden) tell((now.visible && byHandle.get(now.handle)) || 'none');
}

function tell(shape) {
  if (shape === lastShape) return;
  lastShape = shape;
  onShape?.(shape);
}

module.exports = { setUp, start, stop, show, moved };
