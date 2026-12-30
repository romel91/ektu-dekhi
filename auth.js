// Password proof bound to both DTLS fingerprints, so the public signalling server cannot sit in the middle.
(function (root) {
  const enc = new TextEncoder();
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const unhex = s => new Uint8Array((s.match(/../g) || []).map(x => parseInt(x, 16)));
  const nonce = () => hex(crypto.getRandomValues(new Uint8Array(16)));

  async function deriveKey(password, hostId) {
    const k = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('ektu-dekhi:' + hostId), iterations: 600000 }, k, 256));
  }
  const fingerprint = sdp =>
    [...new Set((sdp.match(/^a=fingerprint:.*$/gm) || []).map(l => l.trim().toLowerCase()))].sort().join(',');

  const text = (role, c) => {
    if (!c.fpHost || !c.fpViewer) throw new Error('missing fingerprint');
    return enc.encode([role, c.hostNonce, c.viewerNonce, c.fpHost, c.fpViewer].join('|'));
  };
  const imp = (key, use) => crypto.subtle.importKey('raw', unhex(key), { name: 'HMAC', hash: 'SHA-256' }, false, [use]);
  const prove = async (key, role, c) => hex(await crypto.subtle.sign('HMAC', await imp(key, 'sign'), text(role, c)));
  const check = async (key, role, c, proof) =>
    typeof proof === 'string' && /^[0-9a-f]{64}$/.test(proof) &&
    crypto.subtle.verify('HMAC', await imp(key, 'verify'), unhex(proof), text(role, c));

  const api = { nonce, deriveKey, fingerprint, prove, check };
  if (typeof module !== 'undefined') module.exports = api; else root.Auth = api;
})(globalThis);
