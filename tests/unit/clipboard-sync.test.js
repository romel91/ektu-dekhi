const assert = require('assert');
const { test } = require('node:test');
const { create } = require('../../src/main/clipboard-sync');

test('copied text is sent once, received text is not sent back, and nothing after the end', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let text = 'copied before the session';
  const sync = create({ readText: async () => text, writeText: async to => void (text = to) });
  const sent = [];
  const pass = async () => {
    t.mock.timers.tick(700);
    for (let i = 0; i < 5; i++) await null;
  };
  await sync.start(copied => sent.push(copied));
  await pass();
  assert.deepEqual(sent, [], 'older text stays private');
  text = 'new';
  await pass();
  await pass();
  assert.deepEqual(sent, ['new']);
  await sync.write('from the other side');
  await pass();
  assert.deepEqual(sent, ['new']);
  sync.stop();
  text = 'after the session';
  await pass();
  assert.deepEqual(sent, ['new']);
});
