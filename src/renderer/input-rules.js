// Decisions about incoming clicks and keys, without any page or network.

// Each click or key arrives twice, see sendReliably. A fast copy only counts when nothing before it is missing.
export function isNew(session, message, fast) {
  if (!Number.isSafeInteger(message.k)) return !fast || message.t === 'move';
  const last = session.lastInput || 0;
  if (message.k <= last || (fast && message.k !== last + 1)) return false;
  session.lastInput = message.k;
  return true;
}

// Mac and Windows keep copy, paste etc. on different keys, so Cmd and Ctrl are translated.
export function translateKey(code, fromMac, toMac) {
  if (fromMac && !toMac) return code.replace('Meta', 'Control');
  if (!fromMac && toMac) {
    return code.startsWith('Control') ? code.replace('Control', 'Meta') : code.replace('Meta', 'Control');
  }
  return code;
}
