// Windows may refuse this unsigned native library (Smart App Control). Then the app still runs, view-only.
const pointer = require('./pointer-windows');

let SendInput,
  GetSystemMetrics,
  isAdmin = () => 0,
  setUpPointer = () => {},
  available = false;
try {
  const koffi = require('koffi'),
    user32 = koffi.load('user32.dll');
  SendInput = user32.func('uint32_t __stdcall SendInput(uint32_t n, const void *inputs, int size)');
  GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int i)');
  isAdmin = koffi.load('shell32.dll').func('int __stdcall IsUserAnAdmin()');
  available = true;
  setUpPointer = () => pointer.setUp(user32);
} catch (e) {
  console.error('Mouse and keyboard control is unavailable:', e.message);
}

// KeyboardEvent.code -> set 1 scan code; +0x100 marks an extended key.
const SC = {
  Escape: 1,
  Minus: 12,
  Equal: 13,
  Backspace: 14,
  Tab: 15,
  BracketLeft: 26,
  BracketRight: 27,
  Enter: 28,
  ControlLeft: 29,
  Semicolon: 39,
  Quote: 40,
  Backquote: 41,
  ShiftLeft: 42,
  Backslash: 43,
  Comma: 51,
  Period: 52,
  Slash: 53,
  ShiftRight: 54,
  NumpadMultiply: 55,
  AltLeft: 56,
  Space: 57,
  CapsLock: 58,
  ScrollLock: 70,
  Numpad7: 71,
  Numpad8: 72,
  Numpad9: 73,
  NumpadSubtract: 74,
  Numpad4: 75,
  Numpad5: 76,
  Numpad6: 77,
  NumpadAdd: 78,
  Numpad1: 79,
  Numpad2: 80,
  Numpad3: 81,
  Numpad0: 82,
  NumpadDecimal: 83,
  IntlBackslash: 86,
  F11: 87,
  F12: 88,
  NumpadEnter: 0x11c,
  ControlRight: 0x11d,
  NumpadDivide: 0x135,
  PrintScreen: 0x137,
  AltRight: 0x138,
  NumLock: 0x145,
  Home: 0x147,
  ArrowUp: 0x148,
  PageUp: 0x149,
  ArrowLeft: 0x14b,
  ArrowRight: 0x14d,
  End: 0x14f,
  ArrowDown: 0x150,
  PageDown: 0x151,
  Insert: 0x152,
  Delete: 0x153,
  MetaLeft: 0x15b,
  MetaRight: 0x15c,
  ContextMenu: 0x15d,
};
[...'1234567890'].forEach((c, i) => (SC['Digit' + c] = 2 + i));
[...'QWERTYUIOP'].forEach((c, i) => (SC['Key' + c] = 16 + i));
[...'ASDFGHJKL'].forEach((c, i) => (SC['Key' + c] = 30 + i));
[...'ZXCVBNM'].forEach((c, i) => (SC['Key' + c] = 44 + i));
for (let i = 1; i <= 10; i++) SC['F' + i] = 58 + i;

// INPUT is 40 bytes on x64; the union starts at offset 8.
function mouse(flags, dx = 0, dy = 0, data = 0) {
  const b = Buffer.alloc(40);
  b.writeInt32LE(dx, 8);
  b.writeInt32LE(dy, 12);
  b.writeInt32LE(data, 16);
  b.writeUInt32LE(flags, 20);
  return SendInput(1, b, 40);
}
function key(code, down) {
  const sc = Object.hasOwn(SC, code) ? SC[code] : 0;
  if (!sc) return 0;
  const b = Buffer.alloc(40);
  b.writeUInt32LE(1, 0);
  b.writeUInt16LE(sc & 0xff, 10);
  b.writeUInt32LE(8 | (sc & 0x100 ? 1 : 0) | (down ? 0 : 2), 12);
  return SendInput(1, b, 40);
}
// Absolute coordinates span the whole virtual desktop, 0..65535.
function toAbsolute(px, py, v) {
  const f = (p, o, s) => Math.round(((p - o) * 65535) / Math.max(1, s - 1));
  return [f(px, v.x, v.w), f(py, v.y, v.h)];
}
const BTN = [
  [2, 4],
  [0x20, 0x40],
  [8, 0x10],
]; // left, middle, right: [down, up]
const keys = new Set(),
  buttons = new Set();
const num = n => typeof n === 'number' && Number.isFinite(n);

// m comes from the other PC, so everything is checked. rect = shared display in physical pixels.
function handle(m, rect) {
  if (!m || !available) return;
  if (num(m.x) && num(m.y)) {
    const c = n => Math.min(1, Math.max(0, n));
    const v = { x: GetSystemMetrics(76), y: GetSystemMetrics(77), w: GetSystemMetrics(78), h: GetSystemMetrics(79) };
    const [x, y] = [rect.x + c(m.x) * (rect.width - 1), rect.y + c(m.y) * (rect.height - 1)];
    mouse(0xc001, ...toAbsolute(x, y, v));
    pointer.moved(x, y);
  }
  if (m.t === 'btn' && BTN[m.b]) {
    mouse(BTN[m.b][m.d ? 0 : 1]);
    m.d ? buttons.add(m.b) : buttons.delete(m.b);
  } else if (m.t === 'wheel' && num(m.dx) && num(m.dy)) {
    const c = n => Math.max(-1200, Math.min(1200, Math.round(n)));
    if (m.dy) mouse(0x800, 0, 0, c(-m.dy * 1.2));
    if (m.dx) mouse(0x1000, 0, 0, c(m.dx * 1.2));
  } else if (m.t === 'key' && typeof m.c === 'string') {
    key(m.c, !!m.d);
    m.d ? keys.add(m.c) : keys.delete(m.c);
  }
}
function releaseAll() {
  for (const k of keys) key(k, false);
  for (const b of buttons) mouse(BTN[b][1]);
  keys.clear();
  buttons.clear();
  pointer.show();
}
module.exports = { pointer, setUpPointer, available, handle, releaseAll, isAdmin: () => !!isAdmin(), toAbsolute, SC };
