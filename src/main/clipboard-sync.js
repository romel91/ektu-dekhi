// Shares copied text with the other computer while a session is open.
const CHECK_EVERY_MS = 700;
const MAX_LENGTH = 200000;
let timer;
let last = '';
let round = 0; // a read that finishes after the session ended must not be sent

// clipboard: Electron's, whose functions all return promises
function create(clipboard) {
  async function start(onChange) {
    stop();
    const mine = round;
    last = await clipboard.readText().catch(() => '');
    if (mine === round) next(mine, onChange);
  }

  function next(mine, onChange) {
    timer = setTimeout(async () => {
      const text = await clipboard.readText().catch(() => last);
      if (mine !== round) return;
      if (text !== last) {
        last = text;
        if (text && text.length <= MAX_LENGTH) onChange(text);
      }
      next(mine, onChange);
    }, CHECK_EVERY_MS);
  }

  function stop() {
    round++;
    clearTimeout(timer);
  }

  async function write(text) {
    if (typeof text !== 'string' || text.length > MAX_LENGTH) return;
    last = text; // so it is not sent straight back
    await clipboard.writeText(text);
  }

  return { start, stop, write };
}

module.exports = { create };
