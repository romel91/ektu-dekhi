const assert = require('assert'), A = require('./auth'), I = require('./input');
(async () => {
  const c = { hostNonce: A.nonce(), viewerNonce: A.nonce(), fpHost: 'aa', fpViewer: 'bb' };
  const k = await A.deriveKey('correct horse', '123456789'), bad = await A.deriveKey('wrong horse', '123456789');
  const p = await A.prove(k, 'viewer', c);
  assert(await A.check(k, 'viewer', c, p));
  assert(!await A.check(bad, 'viewer', c, p), 'wrong password');
  assert(!await A.check(k, 'host', c, p), 'proof cannot be reflected');
  assert(!await A.check(k, 'viewer', { ...c, fpHost: 'cc' }, p), 'man in the middle');
  assert(!await A.check(k, 'viewer', { ...c, hostNonce: A.nonce() }, p), 'replay');
  assert(!await A.check(k, 'viewer', c, undefined));
  await assert.rejects(A.prove(k, 'viewer', { ...c, fpHost: '' }));
  assert.equal(A.fingerprint('v=0\r\na=fingerprint:sha-256 AB\r\na=x\r\na=fingerprint:sha-256 AB\r\n'), 'a=fingerprint:sha-256 ab');
  const v = { x: -1920, y: 0, w: 3840, h: 1080 };
  assert.deepEqual(I.toAbsolute(-1920, 0, v), [0, 0]);
  assert.deepEqual(I.toAbsolute(1919, 1079, v), [65535, 65535]);
  assert.equal(I.SC.KeyA, 30); assert.equal(I.SC.KeyM, 50); assert.equal(I.SC.F10, 68); assert.equal(I.SC.Digit0, 11);
  console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });
