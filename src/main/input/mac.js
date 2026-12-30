// macOS mouse and keyboard through CoreGraphics. Same interface as windows.js. rect = display in points.
let cg,
  available = false;
try {
  const koffi = require('koffi');
  const lib = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices');
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
  koffi.struct('CGPoint', { x: 'double', y: 'double' });
  cg = {
    mouse: lib.func('void *CGEventCreateMouseEvent(void *source, uint32_t type, CGPoint p, uint32_t button)'),
    key: lib.func('void *CGEventCreateKeyboardEvent(void *source, uint16_t key, bool down)'),
    wheel: lib.func(
      'void *CGEventCreateScrollWheelEvent2(void *source, uint32_t units, uint32_t count, int32_t w1, int32_t w2, int32_t w3)',
    ),
    flags: lib.func('void CGEventSetFlags(void *event, uint64_t flags)'),
    field: lib.func('void CGEventSetIntegerValueField(void *event, uint32_t field, int64_t value)'),
    post: lib.func('void CGEventPost(uint32_t tap, void *event)'),
    release: cf.func('void CFRelease(void *cf)'),
  };
  available = true;
} catch (e) {
  console.error('Mouse and keyboard control is unavailable:', e.message);
}

const SC = {
  KeyA: 0,
  KeyS: 1,
  KeyD: 2,
  KeyF: 3,
  KeyH: 4,
  KeyG: 5,
  KeyZ: 6,
  KeyX: 7,
  KeyC: 8,
  KeyV: 9,
  IntlBackslash: 10,
  KeyB: 11,
  KeyQ: 12,
  KeyW: 13,
  KeyE: 14,
  KeyR: 15,
  KeyY: 16,
  KeyT: 17,
  Digit1: 18,
  Digit2: 19,
  Digit3: 20,
  Digit4: 21,
  Digit6: 22,
  Digit5: 23,
  Equal: 24,
  Digit9: 25,
  Digit7: 26,
  Minus: 27,
  Digit8: 28,
  Digit0: 29,
  BracketRight: 30,
  KeyO: 31,
  KeyU: 32,
  BracketLeft: 33,
  KeyI: 34,
  KeyP: 35,
  Enter: 36,
  KeyL: 37,
  KeyJ: 38,
  Quote: 39,
  KeyK: 40,
  Semicolon: 41,
  Backslash: 42,
  Comma: 43,
  Slash: 44,
  KeyN: 45,
  KeyM: 46,
  Period: 47,
  Tab: 48,
  Space: 49,
  Backquote: 50,
  Backspace: 51,
  Escape: 53,
  MetaRight: 54,
  MetaLeft: 55,
  ShiftLeft: 56,
  CapsLock: 57,
  AltLeft: 58,
  ControlLeft: 59,
  ShiftRight: 60,
  AltRight: 61,
  ControlRight: 62,
  NumpadDecimal: 65,
  NumpadMultiply: 67,
  NumpadAdd: 69,
  NumLock: 71,
  NumpadDivide: 75,
  NumpadEnter: 76,
  NumpadSubtract: 78,
  Numpad0: 82,
  Numpad1: 83,
  Numpad2: 84,
  Numpad3: 85,
  Numpad4: 86,
  Numpad5: 87,
  Numpad6: 88,
  Numpad7: 89,
  Numpad8: 91,
  Numpad9: 92,
  F5: 96,
  F6: 97,
  F7: 98,
  F3: 99,
  F8: 100,
  F9: 101,
  F11: 103,
  F10: 109,
  F12: 111,
  Insert: 114,
  Home: 115,
  PageUp: 116,
  Delete: 117,
  F4: 118,
  End: 119,
  F2: 120,
  PageDown: 121,
  F1: 122,
  ArrowLeft: 123,
  ArrowRight: 124,
  ArrowDown: 125,
  ArrowUp: 126,
};
const MOD = { Shift: 0x20000, Control: 0x40000, Alt: 0x80000, Meta: 0x100000 };
const keys = new Set(),
  buttons = new Set();
let at = { x: 0, y: 0 },
  click = { t: 0, n: 0, b: -1, x: 0, y: 0 };
const num = n => typeof n === 'number' && Number.isFinite(n);
const flags = () => [...keys].reduce((f, k) => f | (MOD[k.replace(/(Left|Right)$/, '')] || 0), 0);

function send(ev, count) {
  if (!ev) return;
  cg.flags(ev, flags());
  if (count) cg.field(ev, 1, count); // click count, so double-click works
  cg.post(0, ev);
  cg.release(ev);
}
const B = [0, 2, 1]; // DOM left, middle, right -> CoreGraphics button number
function button(b, down) {
  if (down) {
    const again = b === click.b && Date.now() - click.t < 450 && Math.hypot(at.x - click.x, at.y - click.y) < 5;
    click = { t: Date.now(), n: again ? click.n + 1 : 1, b, ...at };
  }
  down ? buttons.add(b) : buttons.delete(b);
  send(cg.mouse(null, [down ? 1 : 2, down ? 25 : 26, down ? 3 : 4][b], at, B[b]), click.n);
}
function key(code, down) {
  if (!Object.hasOwn(SC, code)) return;
  down ? keys.add(code) : keys.delete(code);
  send(cg.key(null, SC[code], down));
}
function handle(m, rect) {
  if (!m || !available) return;
  if (num(m.x) && num(m.y)) {
    const c = n => Math.min(1, Math.max(0, n));
    at = { x: rect.x + c(m.x) * (rect.width - 1), y: rect.y + c(m.y) * (rect.height - 1) };
    if (m.t === 'move') {
      const b = [...buttons][0];
      send(cg.mouse(null, b === undefined ? 5 : [6, 27, 7][b], at, b === undefined ? 0 : B[b]));
    }
  }
  if (m.t === 'btn' && [0, 1, 2].includes(m.b)) button(m.b, !!m.d);
  else if (m.t === 'wheel' && num(m.dx) && num(m.dy)) {
    const c = n => Math.max(-1200, Math.min(1200, Math.round(n)));
    send(cg.wheel(null, 0, 2, c(-m.dy), c(-m.dx), 0));
  } else if (m.t === 'key' && typeof m.c === 'string') key(m.c, !!m.d);
}
function releaseAll() {
  if (!available) return;
  for (const k of [...keys]) key(k, false);
  for (const b of [...buttons]) button(b, false);
}
module.exports = { available, handle, releaseAll, isAdmin: () => true, SC };
