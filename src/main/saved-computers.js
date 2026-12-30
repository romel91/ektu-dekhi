// Saved computers keep the derived key encrypted by the system, never the password itself.
const { config, save, encrypt, decrypt } = require('./config');

const MAX_SAVED = 30;
const MAX_NAME = 40;
const MAX_PICTURE = 150000;
const PICTURE = /^data:image\/jpeg;base64,[\w+/=]+$/;

const all = () => config.saved || (config.recents || []).map(id => ({ id, name: '' }));
const find = id => all().find(pc => pc.id === id);

const list = () =>
  all().map(pc => ({ id: pc.id, name: pc.nick || pc.name, fav: !!pc.fav, pic: pc.pic, ready: !!pc.key }));

function store(computers) {
  config.saved = computers;
  save();
  return list();
}

function add(id, name, key) {
  const old = find(id);
  const pc = {
    ...old,
    id: String(id),
    name: String(name).slice(0, MAX_NAME),
    key: key ? encrypt(key) : old?.key,
  };
  return store([pc, ...all().filter(p => p.id !== id)].slice(0, MAX_SAVED));
}

function edit(id, change) {
  const pc = { ...find(id) };
  if (!pc.id) return list();
  if ('fav' in change) pc.fav = !!change.fav;
  if ('nick' in change) pc.nick = String(change.nick).trim().slice(0, MAX_NAME);
  // The picture comes from the other computer, so it is checked.
  if (typeof change.pic === 'string' && change.pic.length < MAX_PICTURE && PICTURE.test(change.pic))
    pc.pic = change.pic;
  return store(all().map(p => (p.id === id ? pc : p)));
}

const remove = id => store(all().filter(pc => pc.id !== id));
const forgetKey = id => store(all().map(pc => (pc.id === id ? { ...pc, key: undefined } : pc)));
const key = id => decrypt(find(id)?.key || '');

module.exports = { list, add, edit, remove, forgetKey, key };
