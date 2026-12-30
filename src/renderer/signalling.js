// Finds the other computer. After that, everything goes directly between the two.
// The free public PeerJS server only accepts messages in the PeerJS format and promises no uptime.
// Set "signal" in config.json to use your own server.
import { state } from './state.js';

const SERVER = 'wss://0.peerjs.com/peerjs';
const PREFIX = 'ektudekhi-';
const HEARTBEAT_MS = 5000;
const MAX_RETRY_MS = 30000;

let socket;
let retryMs = 1000;

export const peerOf = id => PREFIX + id;
export const idOf = peer => String(peer).slice(PREFIX.length);
export const isOurs = peer => String(peer).startsWith(PREFIX);

// handlers: onOnline, onOffline, onIdTaken, onMessage
export function connect(handlers) {
  const { cfg } = state;
  const query = `key=peerjs&id=${peerOf(cfg.id)}&token=${cfg.token}&version=1.5.5`;
  socket = new WebSocket(`${cfg.signal || SERVER}?${query}`);
  const heartbeat = setInterval(() => send({ type: 'HEARTBEAT' }), HEARTBEAT_MS);

  socket.onmessage = event => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message.type === 'OPEN') {
      state.online = true;
      retryMs = 1000;
      handlers.onOnline();
    } else if (message.type === 'ID-TAKEN') handlers.onIdTaken();
    else handlers.onMessage(message);
  };
  socket.onclose = () => {
    clearInterval(heartbeat);
    state.online = false;
    handlers.onOffline();
    setTimeout(() => connect(handlers), retryMs);
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
  };
}

function send(message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

export function signal(session, type, payload) {
  send({ type, dst: session.peer, payload: { type: 'data', connectionId: session.sid, ...payload } });
}

// The server answers EXPIRE when that computer is not there, and nothing when it is. The computer itself ignores this.
export function askIfOnline(id) {
  const candidate = { candidate: '', sdpMid: '0', sdpMLineIndex: 0 };
  send({ type: 'CANDIDATE', dst: peerOf(id), payload: { type: 'data', connectionId: 'dc_probe', candidate } });
}
