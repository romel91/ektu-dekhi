// Checks that the built app opens: node tests/e2e/smoke.js <path to the app>
const assert = require('assert');
const { launch, finish } = require('./launch');

finish(async () => {
  const app = await launch(9391, process.argv[2]);
  await app.until(`$('mypw').textContent.length === 10`, 'password shown');
  assert.equal(await app.run(`$('myid').textContent.length`), 11);
  await app.until('state.online', 'online', 20000).catch(() => console.log('NOTE: not online here'));
  console.log(
    'state',
    await app.run('JSON.stringify({ online: state.online, control: state.cfg.control, mac: state.cfg.mac })'),
  );
  console.log('PASS the app opens');
});
