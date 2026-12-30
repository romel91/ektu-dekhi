// Received files get new names only, never overwrite, and always land in Downloads/Ektu Dekhi.
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { safeName } = require('./safe-name');

const folder = () => path.join(app.getPath('downloads'), 'Ektu Dekhi');
const openFiles = new Map();
let lastId = 0;

async function open(name) {
  const { name: base, ext } = path.parse(safeName(name));
  await fs.promises.mkdir(folder(), { recursive: true });
  for (let i = 0; ; i++) {
    const file = path.join(folder(), i ? `${base} (${i})${ext}` : base + ext);
    try {
      const handle = await fs.promises.open(file, 'wx');
      openFiles.set(++lastId, { handle, file });
      return lastId;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}

const write = (id, bytes) => openFiles.get(id).handle.writeFile(Buffer.from(bytes));

async function close(id, complete) {
  const entry = openFiles.get(id);
  if (!entry) return undefined;
  openFiles.delete(id);
  await entry.handle.close();
  if (!complete) await fs.promises.unlink(entry.file);
  return path.basename(entry.file);
}

function openFolder() {
  fs.mkdirSync(folder(), { recursive: true });
  shell.openPath(folder());
}

module.exports = { open, write, close, openFolder };
