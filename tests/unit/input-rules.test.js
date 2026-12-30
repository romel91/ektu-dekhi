const assert = require('assert');
const { test } = require('node:test');
const { isNew, translateKey } = require('../../src/renderer/input-rules.js');

test('each click counts once, in order, whichever copy comes first', () => {
  const session = {};
  const down = { t: 'btn', d: 1, k: 1 };
  const up = { t: 'btn', d: 0, k: 2 };
  assert(isNew(session, down, true));
  assert(!isNew(session, down, false), 'second copy');
  assert(isNew(session, up, false));
  assert(!isNew(session, up, true));
  assert(!isNew(session, { t: 'btn', k: 4 }, true), 'number 3 is missing, so wait for the reliable copy');
  assert(isNew(session, { t: 'btn', k: 3 }, false));
  assert(isNew(session, { t: 'btn', k: 4 }, false));
});

test('older versions send no number', () => {
  assert(isNew({}, { t: 'btn', d: 1 }, false));
  assert(isNew({}, { t: 'move' }, true));
});

test('Cmd and Ctrl are swapped between Mac and Windows', () => {
  assert.equal(translateKey('MetaLeft', true, false), 'ControlLeft');
  assert.equal(translateKey('ControlLeft', false, true), 'MetaLeft');
  assert.equal(translateKey('KeyC', false, true), 'KeyC');
  assert.equal(translateKey('ControlLeft', false, false), 'ControlLeft');
});
