// Apple-chip Macs refuse unsigned code, so give the app an ad-hoc signature. Not a Developer ID: the first open still needs "Open Anyway".
const { execFileSync } = require('child_process');
exports.default = async c => {
  if (c.electronPlatformName !== 'darwin') return;
  const app = `${c.appOutDir}/${c.packager.appInfo.productFilename}.app`, io = { stdio: 'inherit' };
  if (process.platform === 'darwin') execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], io);
  else if (process.env.RCODESIGN) execFileSync(process.env.RCODESIGN, ['sign', app], io);
};
