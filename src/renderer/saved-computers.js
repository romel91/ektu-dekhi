// The home screen's tiles, and the password question for computers without a saved one.
import { $, digits, element, iconButton, setPicture, spaced, toast } from './dom.js';
import { askIfOnline } from './signalling.js';
import { state } from './state.js';

const ANSWER_MS = 3000; // the server reports a missing computer well within this
const live = {}; // id -> true or false once known
let missing = new Set();
let round = 0;
let menuFor = null;
let connectSaved = () => {};

export const nameOf = id => state.saved.find(pc => pc.id === id)?.name || spaced(id);
export const isOnline = id => live[id];

export function showSaved(computers = state.saved) {
  state.saved = computers;
  const text = $('rid').value.trim().toLowerCase();
  const number = digits(text);
  const shown = computers
    .filter(pc => !text || pc.name.toLowerCase().includes(text) || (number && pc.id.includes(number)))
    .sort((a, b) => b.fav - a.fav);
  $('savedbox').hidden = !shown.length;
  $('none').hidden = !!computers.length;
  $('saved').replaceChildren(...shown.map(tile));
}

function tile(pc) {
  const item = element('li');
  item.dataset.id = pc.id;
  item.dataset.ready = pc.ready;
  const name = pc.name || 'Computer';
  const status = live[pc.id] ? 'Online' : live[pc.id] === false ? 'Offline' : 'Checking...';

  const picture = element('div', '', 'scr');
  setPicture(picture, pc.pic);
  picture.dataset.go = pc.ready ? 'Connect' : 'Connect with password';
  const line = element('span', '', 'st');
  line.title = status;
  line.append(element('span', '', `dot ${live[pc.id] ? 'on' : 'off'}`), element('span', spaced(pc.id)));

  const open = element('button', '', 'pc');
  open.append(picture, element('b', name), line);
  open.setAttribute('aria-label', `Connect to ${name}, ${status}`);
  open.onclick = () => (pc.ready ? connectSaved(pc.id) : askPassword(pc.id));

  const star = iconButton('star', pc.fav ? 'Remove from favorites' : 'Add to favorites', 'fav');
  star.setAttribute('aria-pressed', pc.fav);
  star.onclick = async () => showSaved(await api.editPc(pc.id, { fav: !pc.fav }));

  const more = iconButton('more', `More for ${name}`, 'more');
  more.onclick = () => {
    const box = more.getBoundingClientRect();
    openMenu(pc, box.left, box.bottom + 4);
  };
  item.oncontextmenu = e => {
    e.preventDefault();
    openMenu(pc, e.clientX, e.clientY);
  };
  item.append(open, star, more);
  return item;
}

function openMenu(pc, x, y) {
  menuFor = pc;
  const menu = $('menu');
  menu.showPopover();
  menu.style.left = `${Math.min(x, innerWidth - menu.offsetWidth - 8)}px`;
  menu.style.top = `${Math.min(y, innerHeight - menu.offsetHeight - 8)}px`;
}

export function setLive(id, on) {
  if (!on) missing.add(id);
  if (live[id] === on) return;
  live[id] = on;
  if (state.saved.some(pc => pc.id === id)) showSaved();
}

export function checkOnline() {
  if (!state.online || state.session || document.hidden) return;
  const current = ++round;
  missing = new Set();
  for (const { id } of state.saved) askIfOnline(id);
  setTimeout(() => {
    if (current !== round || !state.online) return;
    for (const { id } of state.saved) if (!missing.has(id)) setLive(id, true);
  }, ANSWER_MS);
}

export function askPassword(id, error = '') {
  const dialog = $('ask');
  dialog.dataset.id = id;
  $('askwho').textContent = `Connect to ${nameOf(id)}`;
  $('askerr').textContent = error;
  $('rpw').value = '';
  if (!dialog.open) dialog.showModal();
  $('rpw').focus();
}

// No wallpaper from the other side (a Mac or an older version): keep a few blurred colours of its screen, nothing readable.
export async function saveBlurredPicture(id) {
  const video = $('screen');
  if (!video.videoWidth) return;
  const tiny = canvas(16, 9);
  tiny.drawImage(video, 0, 0, 16, 9);
  const large = canvas(320, 180);
  large.imageSmoothingQuality = 'high';
  large.drawImage(tiny.canvas, 0, 0, 320, 180);
  showSaved(await api.editPc(id, { pic: large.canvas.toDataURL('image/jpeg', 0.8) }));
}

function canvas(width, height) {
  const node = document.createElement('canvas');
  Object.assign(node, { width, height });
  return node.getContext('2d');
}

export function setUpSavedComputers(onConnect) {
  connectSaved = onConnect;
  $('rid').oninput = () => showSaved();
  $('mren').onclick = () => {
    $('menu').hidePopover();
    $('nick').value = menuFor.name;
    $('ren').showModal();
    $('nick').select();
  };
  $('renform').onsubmit = async e => {
    e.preventDefault();
    $('ren').close();
    showSaved(await api.editPc(menuFor.id, { nick: $('nick').value }));
  };
  $('mcopy').onclick = () => {
    $('menu').hidePopover();
    api.clipWrite(spaced(menuFor.id));
    toast('ID copied');
  };
  $('mrem').onclick = async () => {
    $('menu').hidePopover();
    showSaved(await api.forgetPc(menuFor.id));
    toast(`Removed ${menuFor.name || 'computer'}`);
  };
}
