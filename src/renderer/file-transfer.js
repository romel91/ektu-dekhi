// Each file travels on its own data channel, named "file:" plus its name and size.
import { toast } from './dom.js';
import { state } from './state.js';

const CHUNK = 65536;
const LOW_WATER = 1 << 20;
const HIGH_WATER = 4 << 20;

export const isFileChannel = channel => channel.label.startsWith('file:');

export async function sendFiles(files) {
  const session = state.session;
  if (!session?.authed) return;
  for (const file of files) {
    try {
      await sendFile(session, file);
      toast(`Sent ${file.name}`);
    } catch (e) {
      console.error(e);
      toast(`Could not send ${file.name}`);
      if (state.session !== session) return;
    }
  }
}

async function sendFile(session, file) {
  const channel = session.pc.createDataChannel('file:' + JSON.stringify({ name: file.name, size: file.size }));
  channel.binaryType = 'arraybuffer';
  channel.bufferedAmountLowThreshold = LOW_WATER;
  await new Promise((resolve, reject) => {
    channel.onclose = () => reject(new Error('closed'));
    channel.onmessage = e => (e.data === 'ok' ? resolve() : reject(new Error('refused')));
    channel.onopen = () => pump(channel, file).catch(reject);
  });
  channel.onclose = null;
  channel.close();
}

async function pump(channel, file) {
  let shownAt = 0;
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    channel.send(await file.slice(offset, offset + CHUNK).arrayBuffer());
    if (channel.bufferedAmount > HIGH_WATER) await drained(channel);
    if (Date.now() - shownAt > 500) {
      shownAt = Date.now();
      toast(`Sending ${file.name}: ${Math.floor((offset / file.size) * 100)}%`);
    }
  }
}

const drained = channel =>
  new Promise(resolve => {
    channel.onbufferedamountlow = resolve;
    channel.addEventListener('close', resolve, { once: true });
  });

export function receiveFile(channel) {
  const meta = readMeta(channel);
  if (!meta) return channel.close();
  channel.binaryType = 'arraybuffer';
  let received = 0;
  let done = false;
  let id;

  const answer = text => channel.readyState === 'open' && channel.send(text);
  const fail = async () => {
    if (done) return;
    done = true;
    if (id) await api.fileClose(id, false).catch(() => {});
    answer('no');
    toast('A file did not arrive completely.');
  };
  const finishIfComplete = async () => {
    if (done || received !== meta.size) return;
    done = true;
    const name = await api.fileClose(id, true);
    answer('ok');
    toast(`Received ${name} in Downloads\\Ektu Dekhi`);
  };
  const store = async bytes => {
    if (done) return;
    received += bytes.byteLength;
    if (!(received <= meta.size)) throw new Error('more data than announced');
    await api.fileWrite(id, new Uint8Array(bytes));
    await finishIfComplete();
  };

  // One step at a time, so the parts are written in order.
  let queue = api
    .fileOpen(meta.name)
    .then(value => {
      id = value;
      return finishIfComplete();
    })
    .catch(fail);
  channel.onmessage = e => (queue = queue.then(() => store(e.data)).catch(fail));
  channel.onclose = () => (queue = queue.then(fail));
}

function readMeta(channel) {
  try {
    const meta = JSON.parse(channel.label.slice('file:'.length));
    return typeof meta.name === 'string' && Number.isSafeInteger(meta.size) && meta.size >= 0 ? meta : null;
  } catch {
    return null;
  }
}
