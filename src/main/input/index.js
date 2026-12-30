// Mouse and keyboard control. Both versions export { available, handle, releaseAll, isAdmin }.
// Windows adds { pointer }, which keeps the pointer out of the picture. macOS has no way to do that.
module.exports = process.platform === 'darwin' ? require('./mac') : require('./windows');
