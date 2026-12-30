const { app } = require('electron');
const { spawn } = require('child_process');

// Starts the app again as administrator. Resolves false when the user says no to the Windows prompt.
function restartAsAdmin() {
  return new Promise(resolve => {
    const refused = () => {
      app.requestSingleInstanceLock();
      resolve(false);
    };
    app.releaseSingleInstanceLock();
    const args = app.isPackaged ? '' : ` -ArgumentList ('"' + $env:RD_APP + '"')`;
    const command = `Start-Process -FilePath $env:RD_EXE${args} -Verb RunAs -ErrorAction Stop`;
    const env = { ...process.env, RD_EXE: process.execPath, RD_APP: app.getAppPath() };
    spawn('powershell.exe', ['-NoProfile', '-Command', command], { windowsHide: true, env })
      .on('error', refused)
      .on('exit', code => (code === 0 ? app.quit() : refused()));
  });
}

module.exports = { restartAsAdmin };
