// Shares copied text with the other computer while a session is open.
const { clipboard } = require('electron');

const CHECK_EVERY_MS = 700;
const MAX_LENGTH = 200000;
let timer;
let last = '';

function start(onChange) {
  stop();
  last = clipboard.readText();
  timer = setInterval(() => {
    const text = clipboard.readText();
    if (text === last) return;
    last = text;
    if (text && text.length <= MAX_LENGTH) onChange(text);
  }, CHECK_EVERY_MS);
}

const stop = () => clearInterval(timer);

function write(text) {
  if (typeof text !== 'string' || text.length > MAX_LENGTH) return;
  last = text; // so it is not sent straight back
  clipboard.writeText(text);
}

module.exports = { start, stop, write };
