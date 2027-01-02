// Holds up the main process, makes it fail, and blocks a mouse call. Remote control must survive all three.
// Uses fake-input.js, so the real mouse is left alone.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { launch, finish, sleep, folder } = require('./launch');

const INSPECT = 9399;
const FROZEN_MS = 4000;
const ARRIVED = path.join(folder, 'input.txt');

async function runInMain(expression) {
  const [target] = await (await fetch(`http://127.0.0.1:${INSPECT}/json`)).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(resolve => (socket.onopen = resolve));
  socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression } }));
}

finish(async () => {
  fs.writeFileSync(ARRIVED, '');
  process.env.FAKE_INPUT = ARRIVED;
  process.env.NODE_OPTIONS = `--require ${path.join(__dirname, 'fake-input.js').replaceAll('\\', '/')}`;
  process.env.EXTRA_FLAGS = `--inspect=${INSPECT}`;
  const host = await launch(9393);
  delete process.env.NODE_OPTIONS;
  process.env.EXTRA_FLAGS = '';
  const viewer = await launch(9394);
  await host.until('state.online', 'host online');
  await viewer.until('state.online', 'viewer online');
  const [id, password] = await host.run(`[state.cfg.id, $('mypw').textContent]`);
  await viewer.run(
    `$('rid').value = '${id}'; $('form').requestSubmit(); $('rpw').value = '${password}'; $('pwform').requestSubmit()`,
  );
  await viewer.until(`$('screen').videoWidth > 0`, 'video');
  await sleep(1500);

  await runInMain(`for (const end = Date.now() + ${FROZEN_MS}; Date.now() < end; ); 1`);
  await sleep(300);
  fs.writeFileSync(ARRIVED, '');
  const sent = [];
  for (let i = 0; i < 20; i++) {
    sent.push(Date.now());
    await viewer.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 400 + i * 9, y: 300 });
    await sleep(100);
  }
  await sleep(FROZEN_MS);
  const arrived = fs.readFileSync(ARRIVED, 'utf8').trim().split('\n').map(line => parseInt(line, 10)); // prettier-ignore
  assert.equal(arrived.length, sent.length, 'every movement arrives once');
  const waits = arrived.map((time, i) => time - sent[i]);
  console.log('time to arrive while the main process is stuck, ms:', waits.join(' '));
  assert(Math.max(...waits) < 300, 'the pointer waited for the main process');
  console.log('PASS control keeps working while the main process is held up');

  await runInMain(`setTimeout(() => { throw new Error('on purpose'); }); 1`);
  await sleep(500);
  const answer = await host.run(
    `Promise.race([api.sources().then(() => 'ok'), new Promise(r => setTimeout(r, 3000))])`,
  );
  assert.equal(answer, 'ok', 'an unexpected error froze the app');
  console.log('PASS an unexpected error does not freeze the app');

  fs.writeFileSync(ARRIVED + '.block', '');
  fs.writeFileSync(ARRIVED, '');
  const blockedAt = Date.now();
  for (let i = 0; i < 60; i++) {
    await viewer.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 400 + i * 5, y: 320 });
    await sleep(100);
  }
  const first = parseInt(fs.readFileSync(ARRIVED, 'utf8'), 10);
  console.log('control is back after a blocked mouse call, ms:', first - blockedAt);
  assert(first - blockedAt < 4000, 'control did not come back');
  console.log('PASS a blocked mouse call is replaced');
  const log = fs.readFileSync(path.join(folder, '9393', 'session.log'), 'utf8');
  assert(/held up/.test(log) && /on purpose/.test(log) && /was stuck/.test(log), 'the causes are in the log');
  console.log('PASS the log names all three causes');
});
