// Runs two copies on this computer and checks a real session through the public network.
// Usage: node tests/e2e/session.js [path to the built app]. It moves the mouse for a moment and taps Shift.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch, openPage, finish, sleep, folder, processes } = require('./launch');
const native = require('./native');

const HOST_PORT = 9331;
const VIEWER_PORT = 9332;
const FIXED = 'a fixed password';
const VIDEO = `$('screen').videoWidth > 0 && $('screen').currentTime > 0`;
const pass = (...text) => console.log('PASS', ...text);

let host;
let viewer;
let hostId;

const connect = password =>
  viewer.run(`$('screen').muted = true; $('rid').value = '${hostId}'; $('form').requestSubmit();
    if ($('ask').open) { $('rpw').value = '${password}'; $('pwform').requestSubmit(); }`);
const send = message => viewer.run(`tell(state.session, ${JSON.stringify(message)})`);
const clickTile = () => viewer.run(`document.querySelector('#saved .pc').click()`);
async function disconnect() {
  await viewer.run('end()');
  await host.until('!state.session', 'the host sees the end');
}

async function wrongPassword() {
  await connect('wrongpassword');
  await viewer.until(`$('msg').textContent === 'Wrong password.'`, 'wrong password refused');
  assert.equal(await host.run(`$('hosting').hidden`), true);
  await viewer.screenshot('password.png');
  await host.until('!state.session', 'host free again');
  pass('wrong password refused');
}

async function oneTimePassword() {
  const password = await host.run(`$('mypw').textContent`);
  await connect(password);
  await viewer.until(VIDEO, 'video');
  // Both copies share one mouse and keyboard. What the viewer's own window receives would be sent once more.
  await viewer.run('moveTo(screen.width - 60, 300)');
  await host.command('Page.bringToFront');
  const size = `$('screen').videoWidth + 'x' + $('screen').videoHeight`;
  pass('video', await viewer.run(`${size} + ', sound tracks ' + $('screen').srcObject.getAudioTracks().length`));
  return password;
}

async function mouseAndKeyboard() {
  if (!native) return console.log('SKIP mouse and keyboard: Windows only');
  const [width, height] = await viewer.run(`[$('screen').videoWidth, $('screen').videoHeight]`);
  const before = native.cursor();
  let hit = false;
  // Someone may be using the real mouse, so allow a few tries.
  for (let i = 0; i < 4 && !hit; i++) {
    await send({ t: 'move', x: 0.25, y: 0.25 });
    await sleep(150);
    const [x, y] = native.cursor();
    hit = Math.abs(x - width / 4) < 8 && Math.abs(y - height / 4) < 8;
  }
  native.moveTo(...before);
  assert(hit, 'the pointer did not move');
  pass('pointer');

  await realClicks();

  // Shift only: it changes nothing on this computer.
  const key = type => viewer.command('Input.dispatchKeyEvent', { type, code: 'ShiftLeft', key: 'Shift' });
  await key('rawKeyDown');
  await sleep(200);
  const down = native.shiftIsDown();
  await key('keyUp');
  await sleep(200);
  assert(down && !native.shiftIsDown(), 'typing did not arrive');
  pass('real typing');

  await send({ t: 'key', c: 'ShiftLeft', d: 1 });
  await sleep(200);
  assert(native.shiftIsDown());
  await send({ t: 'release' });
  await sleep(200);
  assert(!native.shiftIsDown());
  pass('held keys are released');

  await host.run(`$('allow').checked = false`);
  await send({ t: 'move', x: 0.6, y: 0.6 });
  await sleep(300);
  assert(Math.abs(native.cursor()[0] - width * 0.6) > 3);
  await host.run(`$('allow').checked = true`);
  pass('view-only blocks input');
}

// Clicks on the viewer's picture must arrive as clicks on the other computer. Target: the app's own always-on-top bar.
async function realClicks() {
  const bar = await openPage(HOST_PORT, 'bar.html');
  await bar.run(`window.events = []; for (const n of ['mousedown', 'mouseup', 'dblclick', 'contextmenu', 'wheel'])
    addEventListener(n, e => events.push(n + (e.button || ''))); 1`);
  const [x, y] = await viewer.run(`(() => {
    const v = $('screen'), r = v.getBoundingClientRect(), k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
    return [r.left + (r.width - v.videoWidth * k) / 2 + (v.videoWidth / 2 - 60) * k, r.top + (r.height - v.videoHeight * k) / 2 + 20 * k];
  })()`);
  const mouse = (type, more = {}) => viewer.command('Input.dispatchMouseEvent', { type, x, y, ...more });
  const click = async (button, clickCount) => {
    await mouse('mousePressed', { button, buttons: button === 'left' ? 1 : 2, clickCount });
    await mouse('mouseReleased', { button, clickCount });
    await sleep(60);
  };
  const before = native.cursor();
  await mouse('mouseMoved');
  await sleep(150);
  await click('left', 1);
  await click('left', 2);
  await click('right', 1);
  await mouse('mouseWheel', { deltaX: 0, deltaY: 100 });
  await sleep(500);
  native.moveTo(...before);
  const events = await bar.run('events.join()');
  assert.match(events, /mousedown,mouseup,mousedown,mouseup,dblclick/);
  assert.match(events, /mousedown2,mouseup2/);
  assert.match(events, /wheel/);
  pass('real left, double and right click, and wheel');
}

async function instantPointer() {
  if (!native) return;
  assert(native.arrowIsVisible(), 'this computer has no coloured arrow to test with');
  const cursor = `getComputedStyle($('screen')).cursor`;
  const move = x => viewer.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 300 });
  const before = native.cursor();
  for (let i = 0; i < 40 && native.arrowIsVisible(); i++) {
    await move(400 + i);
    await sleep(100);
  }
  assert(!native.arrowIsVisible(), 'the pointer is still in the picture');
  await viewer.until(`${cursor} !== 'none'`, 'the viewer draws the pointer', 3000);
  pass('the viewer draws the pointer itself:', await viewer.run(cursor));

  native.moveTo(before[0] + 40, before[1] + 40); // the person at this computer moves the mouse
  await viewer.until(`${cursor} === 'none'`, 'the pointer goes back', 3000);
  assert(native.arrowIsVisible());
  native.moveTo(...before);
  pass('a person at the computer gets the pointer back at once');
}

// Stopping the app by force must not leave this computer without a pointer. Runs last.
async function pointerAfterCrash() {
  if (!native) return;
  await connect('another password');
  await viewer.until(VIDEO, 'connected for the crash test');
  await sleep(1500);
  for (let i = 0; i < 40 && native.arrowIsVisible(); i++) {
    await viewer.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 420 + i, y: 320 });
    await sleep(100);
  }
  assert(!native.arrowIsVisible());
  await sleep(3000); // the helper needs a moment to start
  processes[0].kill('SIGKILL');
  for (let i = 0; i < 60 && !native.arrowIsVisible(); i++) await sleep(100);
  assert(native.arrowIsVisible(), 'the pointer did not come back');
  pass('the pointer comes back after a crash');
}

async function fileTransfer() {
  const name = `ektu-dekhi-test-${Date.now()}.bin`;
  await viewer.run(`sendFiles([new File([new Uint8Array(9e6).map((_, i) => i * 7)], '..\\\\..\\\\${name}')])`);
  const file = path.join(os.homedir(), 'Downloads', 'Ektu Dekhi', name);
  const bytes = fs.readFileSync(file);
  fs.unlinkSync(file);
  assert(bytes.length === 9e6 && bytes.every((byte, i) => byte === ((i * 7) & 255)));
  pass('9 MB file is identical and stays in its folder');
}

async function reconnects() {
  const route = page => page.run(`state.session.pc.remoteDescription.sdp.match(/ice-ufrag:(\\S+)/)[1]`);
  const before = await route(viewer);
  await viewer.run('reconnect(state.session)');
  for (let i = 0; i < 50 && (await route(viewer)) === before; i++) await sleep(100);
  assert.notEqual(await route(viewer), before, 'no new route');
  await viewer.until(`state.session?.pc.connectionState === 'connected'`, 'connected again');
  const at = await viewer.run(`$('screen').currentTime`);
  await viewer.until(`$('screen').currentTime > ${at + 0.5}`, 'the picture continues');
  await sleep(300);
  // A new route offered by someone with another certificate must be ignored.
  const kept = await route(host);
  await viewer.run(`signal(state.session, 'OFFER', {
    connectionId: state.session.sid + '-evil',
    sdp: { type: 'offer', sdp: state.session.pc.localDescription.sdp
      .replace(/(a=fingerprint:sha-256 )../g, '$100').replace(/ice-ufrag:\\S+/g, 'ice-ufrag:evil') },
    label: 'ctl', reliable: true, serialization: 'json', browser: 'Chrome', metadata: null })`);
  await sleep(1500);
  assert.equal(await route(host), kept);
  assert.equal(await host.run('!!state.session && state.online'), true);
  assert.equal(await viewer.run('state.online'), true, 'the server refused the test message');
  pass('reconnects on a new route, and refuses a stranger');
}

async function passwordChanges(old) {
  await host.run('end()');
  await viewer.until(`!state.session && !$('home').hidden`, 'the viewer sees the end');
  assert.notEqual(await host.run(`$('mypw').textContent`), old);
  pass('disconnect, and the one-time password changed');
}

async function savedComputer() {
  await host.run(`$('perm').value = '${FIXED}'; $('setperm').click()`);
  await host.until('!!state.permKey', 'fixed password saved');
  await connect(FIXED);
  await viewer.until(VIDEO, 'fixed password');
  await disconnect();
  await viewer.until(`document.querySelector('#saved li')?.dataset.ready === 'true'`, 'saved');
  assert(await viewer.run(`state.saved[0].pic?.length > 2000`), 'no picture');
  pass('fixed password, saved with its picture');

  await viewer.run(`api.savePc('100000001', 'Office PC', '').then(showSaved)`);
  await viewer.run(`askPassword('100000001'); $('rpw').value = '${FIXED}'; $('pwform').requestSubmit()`);
  await viewer.until(`isOffline('100000001') && !state.session`, 'shown as offline');
  assert.equal(await viewer.run(`isOffline('${hostId}')`), false);
  pass('a computer that is off is shown as offline');

  await viewer.run(`api.editPc('${hostId}', { nick: 'My desk', fav: true }).then(showSaved)`);
  await viewer.screenshot('home.png');
  await viewer.run(`api.forgetPc('100000001').then(showSaved)`);
  assert.equal(await viewer.run('state.saved.map(pc => pc.name).join()'), 'My desk');
  pass('rename, favorite and remove');
}

async function oneClick() {
  await clickTile();
  await viewer.until(VIDEO, 'one click');
  pass('saved computer connects with one click');
  await viewer.until(`/fps/.test($('stat').textContent)`, 'numbers');
  pass('numbers:', await viewer.run(`$('stat').textContent`));
  await viewer.screenshot('session.png');

  await sleep(500);
  await viewer.run('saveBlurredPicture(state.session.id)');
  assert(await viewer.run(`state.saved[0].pic.length < 9000`));
  pass('blurred picture when there is no wallpaper');

  const log = path.join(folder, String(HOST_PORT), 'session.log');
  for (let i = 0; i < 40 && !/fps=/.test(fs.readFileSync(log, 'utf8')); i++) await sleep(500);
  assert.match(fs.readFileSync(log, 'utf8'), /fps=\d+ mbps=/);
  pass('performance log');
  await disconnect();
  if (native) assert(native.arrowIsVisible(), 'the pointer was not restored after the session');

  const history = fs.readFileSync(path.join(folder, String(HOST_PORT), 'connection-history.txt'), 'utf8');
  assert.match(history, /refused: wrong password/);
  assert.match(history, /connected with the one-time password/);
  assert.match(history, /connected with the fixed password/);
  assert.match(history, /disconnected after/);
  pass('connection history');
}

async function changedPassword() {
  const old = await host.run('state.permKey');
  await host.run(`$('perm').value = 'another password'; $('setperm').click()`);
  await host.until(`state.permKey !== '${old}'`, 'password changed');
  await clickTile();
  await viewer.until(`/no longer works/.test($('msg').textContent) && $('ask').open`, 'old password noticed');
  assert.equal(await viewer.run(`document.querySelector('#saved li').dataset.ready`), 'false');
  pass('changed password is noticed');
}

if (native) process.on('exit', native.restorePointers);

finish(async () => {
  const exe = process.argv[2];
  [host, viewer] = await Promise.all([launch(HOST_PORT, exe), launch(VIEWER_PORT, exe)]);
  await Promise.all([host.until('state.online', 'host online'), viewer.until('state.online', 'viewer online')]);
  hostId = await host.run('state.cfg.id');
  pass('both online');
  await wrongPassword();
  const password = await oneTimePassword();
  await mouseAndKeyboard();
  await instantPointer();
  await fileTransfer();
  await reconnects();
  await passwordChanges(password);
  await savedComputer();
  await oneClick();
  await changedPassword();
  await viewer.run(`$('ask').close()`);
  await pointerAfterCrash();
  console.log('All passed. Screenshots:', folder);
});
