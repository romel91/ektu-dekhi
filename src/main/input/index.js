// Mouse and keyboard control. Both versions export { available, handle, releaseAll, isAdmin }.
module.exports = process.platform === 'darwin' ? require('./mac') : require('./windows');
