// This computer's ID and the passwords that open it.
import { deriveKey } from './auth.js';
import { $, spaced, toast } from './dom.js';
import { state } from './state.js';

const MIN_FIXED_LENGTH = 10;

export function showIdentity() {
  $('myid').textContent = spaced(state.cfg.id);
  $('delperm').hidden = !state.permKey;
  $('perm').placeholder = state.permKey ? 'Saved. Type to change it' : `At least ${MIN_FIXED_LENGTH} characters`;
}

export async function newOneTimePassword() {
  const password = await api.password();
  $('mypw').textContent = password;
  state.sessionKey = deriveKey(password, state.cfg.id);
}

export async function replaceTakenId() {
  state.cfg.id = await api.newId();
  state.permKey = '';
  await newOneTimePassword();
  showIdentity();
  toast('Your ID was in use, so you have a new one. Set the fixed password again if you used one.');
}

export async function saveFixedPassword() {
  const password = $('perm').value.trim();
  if (password.length < MIN_FIXED_LENGTH) return toast(`Use at least ${MIN_FIXED_LENGTH} characters.`);
  state.permKey = await deriveKey(password, state.cfg.id);
  await api.permKey(state.permKey);
  $('perm').value = '';
  showIdentity();
  toast('Fixed password saved');
}

export async function removeFixedPassword() {
  state.permKey = '';
  await api.permKey('');
  showIdentity();
  toast('Fixed password removed');
}
