// Reads the real pointer and Shift key, to check what the app did. Windows only.
function load() {
  if (process.platform !== 'win32') return null;
  const user32 = require('koffi').load('user32.dll');
  user32.func('int __stdcall SetProcessDPIAware()')();
  const getPosition = user32.func('int __stdcall GetCursorPos(void *point)');
  const moveTo = user32.func('int __stdcall SetCursorPos(int x, int y)');
  const keyState = user32.func('short __stdcall GetAsyncKeyState(int key)');
  const LEFT_SHIFT = 0xa0;
  const loadCursor = user32.func('intptr_t __stdcall LoadCursorW(void *app, intptr_t id)');
  const iconInfo = user32.func('bool __stdcall GetIconInfo(intptr_t icon, void *info)');
  const settings = user32.func('bool __stdcall SystemParametersInfoW(uint32_t a, uint32_t n, void *p, uint32_t f)');
  return {
    // The app's transparent pointer has no colours, the normal Windows arrow does.
    arrowIsVisible() {
      const info = Buffer.alloc(32);
      iconInfo(loadCursor(null, 32512), info);
      return info.readBigInt64LE(24) !== 0n;
    },
    restorePointers: () => settings(0x57, 0, null, 0),
    moveTo,
    shiftIsDown: () => keyState(LEFT_SHIFT) < 0,
    cursor() {
      const point = Buffer.alloc(8);
      getPosition(point);
      return [point.readInt32LE(0), point.readInt32LE(4)];
    },
  };
}

module.exports = load();
