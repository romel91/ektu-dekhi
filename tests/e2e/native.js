// Reads the real pointer and Shift key, to check what the app did. Windows only.
function load() {
  if (process.platform !== 'win32') return null;
  const user32 = require('koffi').load('user32.dll');
  user32.func('int __stdcall SetProcessDPIAware()')();
  const getPosition = user32.func('int __stdcall GetCursorPos(void *point)');
  const moveTo = user32.func('int __stdcall SetCursorPos(int x, int y)');
  const keyState = user32.func('short __stdcall GetAsyncKeyState(int key)');
  const LEFT_SHIFT = 0xa0;
  return {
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
