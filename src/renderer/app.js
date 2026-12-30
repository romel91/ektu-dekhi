// Starts the page and connects its buttons.
import { deriveKey } from './auth.js';
import { $, digits, say, setPicture, spaced, toast } from './dom.js';
import { sendFiles } from './file-transfer.js';
import {
  newOneTimePassword,
  removeFixedPassword,
  replaceTakenId,
  saveFixedPassword,
  showIdentity,
} from './passwords.js';
import { sendCombo, setUpViewerInput } from './remote-input.js';
import { askPassword, checkOnline, setUpSavedComputers, showSaved } from './saved-computers.js';
import { dial, end, onSignal, setUpSession } from './session.js';
import { connect } from './signalling.js';
import { state, tell } from './state.js';

const CHECK_ONLINE_EVERY_MS = 60000;
const MAC_KEYS = [
  ['Spotlight', 'MetaLeft+Space'],
  ['Switch app', 'MetaLeft+Tab'],
  ['Mission Control', 'ControlLeft+ArrowUp'],
  ['Force quit', 'MetaLeft+AltLeft+Escape'],
  ['Lock Mac', 'ControlLeft+MetaLeft+KeyQ'],
];
const WINDOWS_KEYS = [
  ['Task Manager', 'ControlLeft+ShiftLeft+Escape'],
  ['Windows key', 'MetaLeft'],
  ['Alt + Tab', 'AltLeft+Tab'],
  ['Alt + F4', 'AltLeft+F4'],
  ['Lock PC', 'MetaLeft+KeyL'],
  ['Win + R', 'MetaLeft+KeyR'],
];

const screen = $('screen');
const connectSaved = id => dial(id, api.pcKey(id), true);

function showKeys(mac) {
  const options = (mac ? MAC_KEYS : WINDOWS_KEYS).map(([name, combo]) => new Option(name, combo));
  $('keys').replaceChildren(new Option('Send keys', ''), ...options);
}

// Permission can change while the app is open, so this runs again whenever the window gets focus.
async function checkControl() {
  const before = state.cfg.control;
  const allowed = (state.cfg.control = await api.control());
  $('allow').disabled = !allowed;
  $('why').hidden = allowed;
  $('access').hidden = !state.cfg.mac || allowed;
  if (!allowed) $('allow').checked = false;
  else if (before === false) $('allow').checked = true;
}

function onConnectForm(e) {
  e.preventDefault();
  if (state.session) return state.session.role === 'viewer' && end('Cancelled.');
  const text = $('rid').value.trim();
  const named = text ? state.saved.filter(pc => pc.name.toLowerCase().includes(text.toLowerCase())) : [];
  const id = named.length === 1 ? named[0].id : digits(text);
  if (id.length !== 9) return say('Type the 9-digit ID shown on the other computer.', true);
  if (id === state.cfg.id) return say('That is the ID of this computer.', true);
  if (state.saved.find(pc => pc.id === id)?.ready) return connectSaved(id);
  say('');
  askPassword(id);
}

function onPasswordForm(e) {
  e.preventDefault();
  const id = $('ask').dataset.id;
  const password = $('rpw').value.trim();
  if (!password) return ($('askerr').textContent = 'Type the password first.');
  $('ask').close();
  dial(id, deriveKey(password, id), false);
}

function setUpHome() {
  $('form').onsubmit = onConnectForm;
  $('pwform').onsubmit = onPasswordForm;
  document.querySelectorAll('[data-close]').forEach(b => (b.onclick = () => b.closest('dialog').close()));
  $('copy').onclick = () => {
    api.clipWrite(`Ektu Dekhi ID: ${spaced(state.cfg.id)}\nPassword: ${$('mypw').textContent}`);
    toast('Copied');
  };
  $('fresh').onclick = newOneTimePassword;
  $('allow').onchange = () => api.release();
  $('access').onclick = async () => {
    await api.macAccess();
    toast('Turn on Ektu Dekhi under Accessibility and Screen Recording, then reopen the app.');
  };
  $('hsend').onclick = () => $('pick').click();
  $('hend').onclick = () => end();
}

function setUpSettings() {
  $('opts').onclick = () => $('settings').showModal();
  $('setperm').onclick = saveFixedPassword;
  $('delperm').onclick = removeFixedPassword;
  $('auto').onchange = async e => (e.target.checked = await api.autoStart(e.target.checked));
  $('shareclip').onchange = e => setShareClipboard(e.target.checked);
  $('history').onclick = () => api.historyOpen();
  $('folder').onclick = () => api.openFolder();
  $('admin').onclick = async () => {
    if ((await api.admin()) === false) toast('Administrator restart was cancelled.');
  };
}

function setShareClipboard(on) {
  state.shareClipboard = on;
  api.shareClipboard(on);
  showShareClipboard();
}

function showShareClipboard() {
  $('shareclip').checked = state.shareClipboard;
  $('clip').classList.toggle('off', !state.shareClipboard);
}

function setUpToolbar() {
  $('disp').onchange = e => {
    tell(state.session, { t: 'display', id: e.target.value });
    screen.focus();
  };
  $('qual').onchange = e => {
    tell(state.session, { t: 'quality', q: e.target.value });
    screen.focus();
  };
  $('keys').onchange = e => {
    sendCombo(e.target.value);
    e.target.value = '';
    screen.focus();
  };
  $('snd').onclick = () => {
    screen.muted = !screen.muted;
    $('snd').classList.toggle('off', screen.muted);
  };
  $('clip').onclick = () => {
    setShareClipboard(!state.shareClipboard);
    toast(state.shareClipboard ? 'Clipboard is shared' : 'Clipboard is not shared');
  };
  $('send').onclick = () => $('pick').click();
  $('pick').onchange = e => {
    const files = [...e.target.files];
    e.target.value = '';
    sendFiles(files);
  };
  $('full').onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    await $('view').requestFullscreen();
    await navigator.keyboard?.lock?.();
    screen.focus();
    toast('Hold Esc to leave full screen. Move to the top edge for the menu.');
  };
  $('end').onclick = () => end();
}

function setUpSystemEvents() {
  api.onStop(() => end());
  api.onPointer(shape => {
    if (state.session?.role === 'host') tell(state.session, { t: 'cursor', c: shape });
  });
  api.onClip(text => {
    if (state.shareClipboard && state.session?.authed) tell(state.session, { t: 'clip', text });
  });
  document.ondragover = e => e.preventDefault();
  document.ondrop = e => {
    e.preventDefault();
    sendFiles([...e.dataTransfer.files]);
  };
}

function showSettings() {
  const { cfg } = state;
  $('auto').checked = cfg.autoStart;
  $('admin').hidden = cfg.admin;
  $('myname').textContent = cfg.name;
  setPicture($('mypic'), cfg.wallpaper);
  if (!cfg.mac) return;
  $('autotext').textContent = 'Open at login and stay in the menu bar';
  $('why').textContent =
    'Not allowed yet: click "Allow access on this Mac" below, or others can only view your screen.';
}

function showNetwork(online) {
  $('dot').className = online ? 'dot on' : 'dot';
  $('net').textContent = online ? 'Ready to connect' : 'No connection to the network. Trying again...';
}

async function start() {
  state.cfg = await api.config();
  state.permKey = state.cfg.permKey;
  state.shareClipboard = state.cfg.shareClipboard;
  showShareClipboard();
  setUpSession({ showKeys, checkControl });
  setUpSavedComputers(connectSaved);
  setUpHome();
  setUpSettings();
  setUpToolbar();
  setUpViewerInput();
  setUpSystemEvents();
  showSettings();
  await checkControl();
  window.onfocus = checkControl;
  await newOneTimePassword();
  showIdentity();
  showSaved(state.cfg.saved);
  connect({
    onOnline: () => {
      showNetwork(true);
      checkOnline();
    },
    onOffline: () => showNetwork(false),
    onIdTaken: replaceTakenId,
    onMessage: onSignal,
  });
  setInterval(checkOnline, CHECK_ONLINE_EVERY_MS);
}

start();
