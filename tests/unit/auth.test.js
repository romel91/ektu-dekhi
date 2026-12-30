const assert = require('assert');
const { test } = require('node:test');
const auth = require('../../src/renderer/auth.js');

const session = () => ({ hostNonce: auth.nonce(), viewerNonce: auth.nonce(), fpHost: 'aa', fpViewer: 'bb' });

test('only the right password for exactly this connection is accepted', async () => {
  const s = session();
  const key = await auth.deriveKey('correct horse', '123456789');
  const wrong = await auth.deriveKey('wrong horse', '123456789');
  const proof = await auth.prove(key, 'viewer', s);
  assert(await auth.check(key, 'viewer', s, proof));
  assert(!(await auth.check(wrong, 'viewer', s, proof)), 'wrong password');
  assert(!(await auth.check(key, 'host', s, proof)), 'a proof cannot be sent back');
  assert(!(await auth.check(key, 'viewer', { ...s, fpHost: 'cc' }, proof)), 'someone in the middle');
  assert(!(await auth.check(key, 'viewer', { ...s, hostNonce: auth.nonce() }, proof)), 'an old proof');
  assert(!(await auth.check(key, 'viewer', s, undefined)), 'no proof');
});

test('a connection without a certificate is refused', async () => {
  const key = await auth.deriveKey('correct horse', '123456789');
  await assert.rejects(auth.prove(key, 'viewer', { ...session(), fpHost: '' }));
});

test('fingerprints are read from the connection description', () => {
  const line = 'a=fingerprint:sha-256 AB\r\n';
  assert.equal(auth.fingerprint(`v=0\r\n${line}a=x\r\n${line}`), 'a=fingerprint:sha-256 ab');
});
