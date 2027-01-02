// Runs in its own process on Windows. Menus, windows, files and logs can hold up the main process for a moment,
// and remote clicks must never wait for that. The page sends them here directly, through a message port.
const input = require('./windows');

const SLOW_MS = 200;
const { parentPort } = process;
let rect = null; // the shared display in physical pixels; without it, nothing is accepted

const orders = {
  ping: () => parentPort.postMessage({}),
  display: to => (rect = to),
  release: () => input.releaseAll(),
  pointer: () => input.pointer.start(shape => parentPort.postMessage({ shape })),
  stop() {
    rect = null;
    input.releaseAll();
    input.pointer.stop();
  },
  quit() {
    orders.stop();
    process.exit();
  },
};

function apply(message) {
  const start = Date.now();
  input.handle(message, rect);
  const slow = Date.now() - start;
  if (slow > SLOW_MS) parentPort.postMessage({ slow });
}

input.setUpPointer();
parentPort.on('message', ({ data, ports }) => {
  if (!ports.length) return orders[data.order](data.value);
  ports[0].on('message', e => rect && apply(e.data));
  ports[0].start();
});
