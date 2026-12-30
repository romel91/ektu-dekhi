// Apple-chip Macs refuse unsigned code, so give the app an ad-hoc signature. Not a Developer ID: the first open still needs "Open Anyway".
exports.default = async c => {
  if (c.electronPlatformName !== 'darwin' || !process.env.RCODESIGN) return;
  require('child_process').execFileSync(process.env.RCODESIGN, ['sign', `${c.appOutDir}/${c.packager.appInfo.productFilename}.app`], { stdio: 'inherit' });
};
