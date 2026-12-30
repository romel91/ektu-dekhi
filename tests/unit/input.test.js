const assert = require('assert');
const { test } = require('node:test');
const { toAbsolute, SC } = require('../../src/main/input/windows');

test('the pointer reaches both ends of a two-screen desktop', () => {
  const desktop = { x: -1920, y: 0, w: 3840, h: 1080 };
  assert.deepEqual(toAbsolute(-1920, 0, desktop), [0, 0]);
  assert.deepEqual(toAbsolute(1919, 1079, desktop), [65535, 65535]);
});

test('keys have the right Windows codes', () => {
  assert.deepEqual([SC.KeyA, SC.KeyM, SC.F10, SC.Digit0], [30, 50, 68, 11]);
});
