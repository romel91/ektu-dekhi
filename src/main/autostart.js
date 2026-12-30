const { app } = require('electron');

// From source, Windows has to start electron.exe with the project folder as its first argument.
const login = {
  path: process.execPath,
  args: app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden'],
};

const isOn = () => app.getLoginItemSettings(login).openAtLogin;

function set(on) {
  app.setLoginItemSettings({ ...login, openAtLogin: on });
  return isOn();
}

module.exports = { isOn, set };
