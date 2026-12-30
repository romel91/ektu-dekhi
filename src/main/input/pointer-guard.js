// A second, invisible copy of the app that waits for the first one to stop and then gives the pointer back.
// Without it, stopping the app by force during a session would leave this computer without a visible pointer.
const { app } = require('electron');
const { spawn } = require('child_process');

const FLAG = '--pointer-guard=';
const CHECK_MS = 300;
const SPI_SETCURSORS = 0x57;

function start() {
  const args = [...(app.isPackaged ? [] : [app.getAppPath()]), `${FLAG}${process.pid}`];
  const guard = spawn(process.execPath, args, { detached: true, stdio: 'ignore' });
  guard.on('error', e => console.error('The pointer guard did not start:', e.message));
  guard.unref();
  return guard;
}

const watchedPid = () => Number(process.argv.find(a => a.startsWith(FLAG))?.slice(FLAG.length)) || 0;

function run(pid) {
  app.disableHardwareAcceleration();
  const user32 = require('koffi').load('user32.dll');
  const settings = user32.func('bool __stdcall SystemParametersInfoW(uint32_t a, uint32_t n, void *p, uint32_t f)');
  setInterval(() => {
    try {
      process.kill(pid, 0); // only asks whether it is still running
    } catch {
      settings(SPI_SETCURSORS, 0, null, 0);
      app.exit();
    }
  }, CHECK_MS);
}

module.exports = { start, run, watchedPid };
