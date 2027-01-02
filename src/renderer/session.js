// One session from the first call to the end: connecting, checking the password, messages, reconnecting.
import * as auth from './auth.js';
import { $, say, spaced, toast } from './dom.js';
import { isFileChannel, receiveFile } from './file-transfer.js';
import { newOneTimePassword } from './passwords.js';
import { applyInput, showPointer } from './remote-input.js';
import { askPassword, nameOf, saveBlurredPicture, setOffline, showSaved } from './saved-computers.js';
import { applyQuality, shareScreen, withStartBitrate } from './screen-share.js';
import { idOf, isOurs, peerOf, signal } from './signalling.js';
import { state, tell } from './state.js';
import { showStats } from './stats.js';

// No TURN relay, so two strict firewalls cannot connect. Set "iceServers" in config.json to add one.
const ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const CONNECT_MS = 25000;
const RECONNECT_MS = 40000; // how long a session survives without a connection
const RECONNECT_EVERY_MS = 4000;
const FREE_ATTEMPTS = 5;
const INPUT = ['move', 'btn', 'wheel', 'key'];

let failedAttempts = 0;
let lockedUntil = 0;
let showKeys = () => {};
let checkControl = async () => {};

export function setUpSession(hooks) {
  ({ showKeys, checkControl } = hooks);
}

// ---------- connecting ----------

export async function dial(id, keyReady, oneClick) {
  if (!state.online) return say('This PC is not connected to the network yet.', true);
  if (state.session) return;
  $('go').textContent = 'Cancel';
  say(`Connecting to ${nameOf(id)}...`);
  const session = open('viewer', peerOf(id), auth.nonce());
  session.keyReady = keyReady;
  session.saved = oneClick;
  useControlChannel(session, session.pc.createDataChannel('ctl'));
  try {
    await session.pc.setLocalDescription();
    sendOffer(session);
  } catch (e) {
    console.error(e);
    end('Connection setup failed.');
  }
}

function sendOffer(session) {
  signal(session, 'OFFER', {
    connectionId: session.callId,
    sdp: session.pc.localDescription.toJSON(),
    label: 'ctl',
    reliable: true,
    serialization: 'json',
    browser: 'Chrome',
    metadata: null,
  });
}

export function onSignal(message) {
  handleSignal(message).catch(e => {
    console.error(e);
    end('Connection setup failed.');
  });
}

// The signalling server passes on only one offer and one answer per ID, so each reconnect uses a new one: 'id-1', 'id-2'.
const belongsTo = ({ sid }, id) => id === sid || String(id).startsWith(`${sid}-`);

async function handleSignal({ type, src, payload = {} }) {
  const session = state.session;
  if (!isOurs(src)) return;
  if (type === 'OFFER' && !session) return answerCall(src, payload);
  if (!session || src !== session.peer) return;
  if (type === 'EXPIRE') {
    if (session.role === 'viewer' && !session.pc.remoteDescription) {
      setOffline(session.id, true);
      end('That PC is not online. Check the ID and that Ektu Dekhi is open there.');
    }
    return;
  }
  if (type === 'OFFER' && session.lostSince && !belongsTo(session, payload.connectionId)) {
    end('The connection was lost.'); // the other side gave up on this session and is calling again
    return answerCall(src, payload);
  }
  if (!belongsTo(session, payload.connectionId)) return;
  if (type === 'OFFER') return answerReconnect(session, payload);
  if (type === 'ANSWER' && session.role === 'viewer') return acceptAnswer(session, payload);
  if (type === 'CANDIDATE') {
    if (session.waitingCandidates) session.waitingCandidates.push(payload.candidate);
    else await session.pc.addIceCandidate(payload.candidate).catch(() => {});
  }
}

async function answerCall(src, { connectionId, sdp }) {
  if (typeof connectionId !== 'string' || !sdp) return;
  const session = open('host', src, connectionId);
  await sendAnswer(session, sdp.sdp);
}

async function sendAnswer(session, sdp) {
  await session.pc.setRemoteDescription({ type: 'offer', sdp });
  await session.pc.setLocalDescription();
  signal(session, 'ANSWER', {
    connectionId: session.callId,
    sdp: session.pc.localDescription.toJSON(),
    browser: 'Chrome',
  });
  addWaitingCandidates(session);
}

async function acceptAnswer(session, { connectionId, sdp }) {
  if (connectionId !== session.callId) return; // a late answer to an earlier attempt
  if (session.pc.signalingState !== 'have-local-offer') return;
  if (session.authed && !sameComputer(session, sdp.sdp)) return;
  await session.pc.setRemoteDescription({ type: 'answer', sdp: sdp.sdp });
  addWaitingCandidates(session);
}

function addWaitingCandidates(session) {
  const waiting = session.waitingCandidates || [];
  session.waitingCandidates = null;
  waiting.forEach(candidate => session.pc.addIceCandidate(candidate).catch(() => {}));
}

function open(role, peer, sid) {
  const pc = new RTCPeerConnection({ iceServers: state.cfg.iceServers || ICE_SERVERS });
  const session = { role, peer, sid, callId: sid, pc, id: idOf(peer), waitingCandidates: [], authed: false };
  state.session = session;
  session.timer = setTimeout(() => {
    if (state.session !== session || session.authed) return;
    end('Could not reach that PC. It may be in another session, or a strict firewall is blocking it.');
  }, CONNECT_MS);
  pc.onicecandidate = e => e.candidate && signal(session, 'CANDIDATE', { candidate: e.candidate.toJSON() });
  pc.onconnectionstatechange = () => onConnectionState(session);
  pc.ondatachannel = e => onChannel(session, e.channel);
  pc.ontrack = e => onTrack(session, e);
  return session;
}

// ---------- reconnecting ----------

function onConnectionState(session) {
  if (state.session !== session) return;
  const now = session.pc.connectionState;
  if (now === 'connected') {
    if (session.lostSince && session.role === 'viewer') toast('Connected again');
    session.lostSince = 0;
    clearInterval(session.reconnectTimer);
  } else if (now === 'closed' || (now === 'failed' && !session.authed)) end('The connection was lost.');
  else if ((now === 'disconnected' || now === 'failed') && session.authed && !session.lostSince)
    startReconnect(session);
}

function startReconnect(session) {
  session.lostSince = Date.now();
  if (session.role === 'host')
    api.release(); // never leave a key or button held down
  else {
    $('qdot').className = 'dot poor';
    $('stat').textContent = 'Reconnecting...';
  }
  session.reconnectTimer = setInterval(() => {
    if (Date.now() - session.lostSince > RECONNECT_MS) return end('The connection was lost.');
    if (session.role === 'viewer' && state.online) reconnect(session).catch(console.error);
  }, RECONNECT_EVERY_MS);
}

// Finds a new network route for the same encrypted connection, so no password is needed again.
export async function reconnect(session) {
  if (session.pc.signalingState === 'have-local-offer') await session.pc.setLocalDescription({ type: 'rollback' });
  await session.pc.setLocalDescription(await session.pc.createOffer({ iceRestart: true }));
  session.calls = (session.calls || 0) + 1;
  if (session.newCallIds) session.callId = `${session.sid}-${session.calls}`;
  sendOffer(session);
}

async function answerReconnect(session, { connectionId, sdp }) {
  if (session.role !== 'host' || !session.authed || !sdp || !sameComputer(session, sdp.sdp)) return;
  session.callId = connectionId;
  await sendAnswer(session, sdp.sdp);
}

// The signalling server is not trusted: the other side must still have the certificate the password proof covered.
const sameComputer = (session, sdp) =>
  auth.fingerprint(sdp) !== '' && auth.fingerprint(sdp) === auth.fingerprint(session.pc.remoteDescription.sdp);

// ---------- channels ----------

function onChannel(session, channel) {
  if (state.session !== session) return;
  if (session.role === 'host' && channel.label === 'ctl' && !session.ctl) useControlChannel(session, channel);
  else if (session.role === 'host' && channel.label === 'move' && session.authed) usePointerChannel(session, channel);
  else if (session.authed && isFileChannel(channel)) receiveFile(channel);
  else channel.close();
}

function useControlChannel(session, channel) {
  session.ctl = channel;
  let queue = Promise.resolve(); // handle messages strictly in order
  const handle = async data => {
    if (state.session !== session) return;
    const message = JSON.parse(data);
    if (session.authed) await onMessage(session, message);
    else if (session.role === 'viewer') await proveToHost(session, message);
    else await checkViewer(session, message);
  };
  channel.onmessage = e => {
    queue = queue
      .then(() => handle(e.data))
      .catch(error => {
        console.error(error);
        if (state.session === session) end('The connection failed.');
      });
  };
  channel.onclose = () => state.session === session && end('The other PC disconnected.');
  if (session.role !== 'host') return;
  const hello = () => {
    session.hostNonce = auth.nonce();
    tell(session, { t: 'hello', nonce: session.hostNonce });
  };
  if (channel.readyState === 'open') hello();
  else channel.onopen = hello;
}

function usePointerChannel(session, channel) {
  session.moveIn = channel;
  channel.onmessage = e => {
    try {
      const message = JSON.parse(e.data);
      if (INPUT.includes(message.t)) applyInput(session, message, true);
    } catch {
      // a broken position is simply skipped
    }
  };
}

function onTrack(session, { track, receiver }) {
  if (session.role !== 'viewer' || !session.authed) return;
  if (track.kind === 'video') receiver.jitterBufferTarget = 0; // show frames at once
  $('screen').srcObject ||= new MediaStream();
  $('screen').srcObject.addTrack(track);
}

// ---------- password check ----------

// Both sides prove they know the password for exactly this encrypted connection.
function binding(session) {
  const mine = auth.fingerprint(session.pc.localDescription.sdp);
  const theirs = auth.fingerprint(session.pc.remoteDescription.sdp);
  const host = session.role === 'host';
  return {
    hostNonce: session.hostNonce,
    viewerNonce: session.viewerNonce,
    fpHost: host ? mine : theirs,
    fpViewer: host ? theirs : mine,
  };
}

async function proveToHost(session, message) {
  if (message.t === 'hello' && !session.hostNonce) {
    session.hostNonce = String(message.nonce);
    session.viewerNonce = auth.nonce();
    session.key = await session.keyReady;
    const proof = await auth.prove(session.key, 'viewer', binding(session));
    return tell(session, { t: 'auth', nonce: session.viewerNonce, proof });
  }
  if (message.t === 'no') return onRefused(session, message.why);
  const genuine =
    message.t === 'ok' &&
    session.viewerNonce &&
    (await auth.check(session.key, 'host', binding(session), message.proof));
  if (!genuine) return end('Could not verify that PC, so the connection was stopped.');
  if (state.session === session) await startViewing(session, message);
}

async function onRefused(session, why) {
  if (why === 'locked') return end('Too many wrong passwords. Wait a few minutes and try again.');
  if (session.saved) {
    showSaved(await api.forgetKey(session.id));
    end('The saved password no longer works.');
    return askPassword(session.id, 'The saved password no longer works. Type the current one.');
  }
  end('Wrong password.');
  askPassword(session.id, 'Wrong password. Check it and try again.');
}

async function startViewing(session, host) {
  session.authed = true;
  session.newCallIds = !!host.version; // 1.3.1 and older would take a new one for another caller
  $('rid').value = '';
  $('rpw').value = '';
  say('');
  $('who').textContent = `${String(host.name).slice(0, 40)} (${spaced(session.id)})`;
  showScreens(host.displays);
  showKeys(host.os === 'mac');
  $('home').hidden = true;
  $('view').hidden = false;
  $('screen').focus();
  // A lost pointer position must never hold up the next one.
  session.move = session.pc.createDataChannel('move', { ordered: false, maxRetransmits: 0 });
  await api.session('viewer');
  showStats(session);
  if ($('keep').checked || session.saved) {
    showSaved(await api.savePc(session.id, String(host.name), host.fixed ? session.key : ''));
  }
  setOffline(session.id, false);
  setTimeout(() => state.session === session && !session.hasPicture && saveBlurredPicture(session.id), 4000);
  tell(session, {
    t: 'start',
    quality: $('qual').value,
    os: state.cfg.mac ? 'mac' : 'win',
    pointer: true,
    version: state.cfg.version,
  });
}

function showScreens(displays) {
  const list = Array.isArray(displays) ? displays : [];
  $('disp').replaceChildren(...list.map(d => new Option(d.name, d.display)));
  $('disp').hidden = list.length < 2;
}

async function checkViewer(session, message) {
  if (message.t !== 'auth' || session.tried) return;
  session.tried = true;
  const refuse = why => {
    tell(session, { t: 'no', why });
    setTimeout(() => state.session === session && end(), 500);
  };
  if (Date.now() < lockedUntil) return refuse('locked');
  session.viewerNonce = String(message.nonce);
  const key = await matchingKey(session, message.proof);
  if (state.session !== session) return;
  if (!key) {
    api.historyAdd(`${spaced(session.id)}  refused: wrong password`);
    failedAttempts++;
    if (failedAttempts >= FREE_ATTEMPTS) {
      lockedUntil = Date.now() + Math.min(60000 * 2 ** (failedAttempts - FREE_ATTEMPTS), 3600000);
    }
    return refuse();
  }
  failedAttempts = 0;
  session.usedFixed = key === state.permKey;
  await startHosting(session, key);
}

async function matchingKey(session, proof) {
  for (const key of [await state.sessionKey, state.permKey]) {
    if (key && (await auth.check(key, 'viewer', binding(session), proof))) return key;
  }
  return null;
}

async function startHosting(session, key) {
  session.sources = await api.sources();
  const proof = await auth.prove(key, 'host', binding(session));
  if (state.session !== session) return;
  session.authed = true;
  const label = `${spaced(session.id)} is connected to this PC`;
  session.startedAt = Date.now();
  api.historyAdd(`${spaced(session.id)}  connected with the ${session.usedFixed ? 'fixed' : 'one-time'} password`);
  await api.session('host', label);
  $('hostwho').textContent = `${label}.`;
  $('hosting').hidden = false;
  $('form').hidden = true;
  $('ask').close();
  say('');
  const { cfg } = state;
  tell(session, {
    t: 'ok',
    proof,
    name: cfg.name,
    version: cfg.version,
    os: cfg.mac ? 'mac' : 'win',
    fixed: session.usedFixed,
    displays: session.sources.map(({ display, name }) => ({ display, name })),
  });
  if (cfg.wallpaper) tell(session, { t: 'pic', pic: cfg.wallpaper });
}

// ---------- messages after the password check ----------

async function onMessage(session, message) {
  if (message.t === 'clip') {
    // Not awaited: clicks that come after it must not wait for the clipboard.
    if (state.shareClipboard && typeof message.text === 'string') api.clipWrite(message.text).catch(console.error);
  } else if (message.t === 'sdp') await onDescription(session, message.d);
  else if (session.role === 'viewer') await onHostMessage(session, message);
  else await onViewerMessage(session, message);
}

async function onDescription(session, description) {
  if (!['offer', 'answer'].includes(description?.type)) return;
  const sdp = withStartBitrate(session, description.sdp);
  await session.pc.setRemoteDescription({ type: description.type, sdp });
  if (description.type !== 'offer') return;
  await session.pc.setLocalDescription();
  tell(session, { t: 'sdp', d: session.pc.localDescription.toJSON() });
}

async function onHostMessage(session, message) {
  if (message.t === 'cursor') return showPointer(message.c);
  if (message.t === 'note') toast(String(message.text).slice(0, 200));
  if (message.t !== 'pic') return;
  session.hasPicture = true;
  showSaved(await api.editPc(session.id, { pic: message.pic }));
}

async function onViewerMessage(session, message) {
  if (INPUT.includes(message.t)) return applyInput(session, message);
  if (message.t === 'release') return api.release();
  if (message.t === 'start' && !session.video) return onStart(session, message);
  if (message.t === 'display') {
    const source = session.sources.find(s => s.display === message.id);
    if (source) await shareScreen(session, source);
  }
  if (message.t === 'quality') {
    session.quality = message.q;
    await applyQuality(session);
  }
}

async function onStart(session, message) {
  session.viewerMac = message.os === 'mac';
  session.quality = message.quality;
  api.log(`session started, other side has version ${String(message.version || '1.3.1 or older').slice(0, 20)}`);
  await checkControl();
  if (message.pointer === true) await api.viewerDrawsPointer(); // older versions cannot draw it
  if (!state.cfg.control) {
    const reason = state.cfg.mac ? 'that Mac has not allowed' : 'Windows on that PC blocks';
    tell(session, { t: 'note', text: `View only: ${reason} mouse and keyboard control.` });
  }
  await shareScreen(session, session.sources[0]);
}

// ---------- the end ----------

export function end(why = '') {
  const session = state.session;
  if (!session) return;
  state.session = null;
  clearTimeout(session.timer);
  clearInterval(session.statTimer);
  clearInterval(session.reconnectTimer);
  session.video?.track?.stop();
  session.audio?.track?.stop();
  session.pc.close();
  api.session(null);
  if (document.fullscreenElement) document.exitFullscreen();
  $('screen').srcObject = null;
  showPointer('none');
  $('view').hidden = true;
  $('home').hidden = false;
  $('hosting').hidden = true;
  $('form').hidden = false;
  $('go').textContent = 'Connect';
  if (session.role === 'viewer') say(why, !!why);
  else if (session.authed) {
    const minutes = Math.round((Date.now() - session.startedAt) / 60000);
    api.historyAdd(`${spaced(session.id)}  disconnected after ${minutes} min`);
    say(why || 'Session ended.');
    newOneTimePassword();
  }
}
