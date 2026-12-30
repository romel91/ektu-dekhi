const assert = require('assert');
const { test } = require('node:test');
const { safeName } = require('../../src/main/safe-name');

test('received file names cannot leave the folder or use reserved names', () => {
  assert.equal(safeName('photo.jpg'), 'photo.jpg');
  assert.equal(safeName('..\\..\\Windows\\evil.exe'), 'evil.exe');
  assert.equal(safeName('../../etc/passwd'), 'passwd');
  assert.equal(safeName('a<b>:c?.txt'), 'a_b__c_.txt');
  assert.equal(safeName('CON.txt'), '_CON.txt');
  assert.equal(safeName('name. .'), 'name');
  assert.equal(safeName('..'), 'file');
  assert.equal(safeName(''), 'file');
});
