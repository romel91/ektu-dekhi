// Mouse and keyboard: the viewer sends them, the host checks and applies them.
import { $ } from './dom.js';
import { isViewing, state, tell } from './state.js';

const MAX_QUEUED = 4096; // skip pointer positions while the line is busy
const MODIFIER = /^(Meta|Shift|Alt|Control)/;
const screen = $('screen');
let sequence = 0;

// ---------- viewer ----------

// The pointer's place inside the picture, 0 to 1, without the black bars around it.
function position(e) {
  const box = screen.getBoundingClientRect();
  const scale = Math.min(box.width / screen.videoWidth, box.height / screen.videoHeight);
  const width = screen.videoWidth * scale;
  const height = screen.videoHeight * scale;
  if (!(width > 0)) return null;
  const clamp = n => Math.min(1, Math.max(0, n));
  return {
    x: clamp((e.clientX - box.left - (box.width - width) / 2) / width),
    y: clamp((e.clientY - box.top - (box.height - height) / 2) / height),
  };
}

function sendPointer(e, message) {
  const at = isViewing() && position(e);
  if (!at) return;
  const full = { ...message, ...at, n: ++sequence };
  const channel = state.session.move;
  if (message.t !== 'move' || channel?.readyState !== 'open') tell(state.session, full);
  else if (channel.bufferedAmount < MAX_QUEUED) channel.send(JSON.stringify(full));
}

const onKey = down => e => {
  if (!isViewing()) return;
  e.preventDefault();
  const send = d => tell(state.session, { t: 'key', c: e.code, d });
  // macOS sends no key-up while Cmd is held, and reports Caps Lock as a state, so tap those.
  const tap = state.cfg.mac && (e.code === 'CapsLock' || (e.metaKey && !MODIFIER.test(e.code)));
  if (!tap) return send(down);
  if (down || e.code === 'CapsLock') {
    send(1);
    send(0);
  }
};

export function setUpViewerInput() {
  screen.onpointermove = e => sendPointer(e, { t: 'move' });
  screen.onpointerdown = e => {
    // No preventDefault here: it would cancel the mouse events below, so no clicks.
    screen.focus();
    screen.setPointerCapture(e.pointerId);
  };
  // Mouse events, not pointer events: a second button pressed while one is held only fires here.
  screen.onmousedown = e => {
    e.preventDefault();
    sendPointer(e, { t: 'btn', b: e.button, d: 1 });
  };
  screen.onmouseup = e => sendPointer(e, { t: 'btn', b: e.button, d: 0 });
  screen.oncontextmenu = e => e.preventDefault();
  screen.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      sendPointer(e, { t: 'wheel', dx: e.deltaX, dy: e.deltaY });
    },
    { passive: false },
  );
  screen.onkeydown = onKey(1);
  screen.onkeyup = onKey(0);
  screen.onblur = () => isViewing() && tell(state.session, { t: 'release' });
}

// combo such as 'AltLeft+Tab'
export function sendCombo(combo) {
  const keys = combo.split('+');
  const send = d => c => tell(state.session, { t: 'key', c, d, raw: 1 });
  keys.forEach(send(1));
  keys.reverse().forEach(send(0));
}

// ---------- host ----------

export function applyInput(session, message) {
  if (state.session !== session || !state.cfg.control || !$('allow').checked) return;
  if (message.t === 'move' || message.t === 'btn') {
    const late = message.n < (session.lastSequence || 0);
    if (late && message.t === 'move') return;
    if (!late) session.lastSequence = message.n;
  }
  if (message.t === 'key' && !message.raw && typeof message.c === 'string') {
    message.c = translateKey(message.c, session.viewerMac, state.cfg.mac);
  }
  api.input(message);
}

// Mac and Windows keep copy, paste etc. on different keys, so Cmd and Ctrl are translated.
export function translateKey(code, fromMac, toMac) {
  if (fromMac && !toMac) return code.replace('Meta', 'Control');
  if (!fromMac && toMac) {
    return code.startsWith('Control') ? code.replace('Control', 'Meta') : code.replace('Meta', 'Control');
  }
  return code;
}
