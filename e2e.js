// Runs two copies on this PC and checks a real session through the public network. Moves the mouse once, taps Shift.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
let u; try { const k = require('koffi'); u = k.load('user32.dll'); } catch { console.log('SKIP mouse and keyboard checks: native library blocked by Windows'); }
if (u) u.func('int __stdcall SetProcessDPIAware()')();
const curPos = u?.func('int __stdcall GetCursorPos(void *p)'), setPos = u?.func('int __stdcall SetCursorPos(int x,int y)'), async = u?.func('short __stdcall GetAsyncKeyState(int k)');
const cursor = () => { const b = Buffer.alloc(8); curPos(b); return [b.readInt32LE(0), b.readInt32LE(4)]; };
const exe = process.argv[2] || require('electron'), pre = process.argv[2] ? [] : [__dirname];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-')), procs = [];
async function launch(port) {
  procs.push(spawn(exe, [...pre, `--user-data-dir=${path.join(tmp, '' + port)}`, `--remote-debugging-port=${port}`], { stdio: 'inherit' }));
  let t; for (let i = 0; i < 60 && !t; i++) { await sleep(500); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.url.endsWith('index.html')); } catch {} }
  return attach(port, t);
}
const page = async (port, end) => attach(port, (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.url.endsWith(end)));
async function attach(port, t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const wait = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) wait.get(m.id)(m.result); else if (/exceptionThrown|consoleAPI/.test(m.method)) console.log(port, JSON.stringify(m.params).slice(0, 500)); };
  const cmd = (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  await cmd('Runtime.enable');
  const ev = async x => { const r = await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  const until = async (x, what, ms = 30000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(200)) if (await ev(x)) return; throw new Error('timeout: ' + what + ' | ' + await ev(`$('msg').textContent`)); };
  const shot = async f => fs.writeFileSync(path.join(tmp, f), Buffer.from((await cmd('Page.captureScreenshot')).data, 'base64'));
  const mouse = (type, x, y, o = {}) => cmd('Input.dispatchMouseEvent', { type, x, y, ...o });
  const keyb = (type, code, key) => cmd('Input.dispatchKeyEvent', { type, code, key });
  return { ev, until, shot, mouse, keyb, front: () => cmd('Page.bringToFront') };
}
(async () => {
  const [h, w] = await Promise.all([launch(9331), launch(9332)]);
  await h.until('online', 'host online'); await w.until('online', 'viewer online'); console.log('PASS both online');
  await h.shot('home.png');
  const id = await h.ev('cfg.id'), go = pw => w.ev(`$('screen').muted=true;$('rid').value='${id}';$('form').requestSubmit();if($('ask').open){$('rpw').value='${pw}';$('pwform').requestSubmit()}`);
  await go('wrongpassword'); await w.until(`$('msg').textContent==='Wrong password.'`, 'wrong password refused'); await w.shot('ask.png');
  assert.equal(await h.ev(`$('hosting').hidden`), true); console.log('PASS wrong password refused');
  await h.until('!s', 'host idle');
  const pw = await h.ev(`$('mypw').textContent`); await go(pw);
  await w.until(`$('screen').videoWidth>0 && $('screen').currentTime>0`, 'video'); 
  console.log('PASS video', await w.ev(`$('screen').videoWidth+'x'+$('screen').videoHeight+' audio tracks '+$('screen').srcObject.getAudioTracks().length`));
  if (u) {
  // someone may be using the real mouse, so allow a few tries
  const vw = await w.ev(`[$('screen').videoWidth,$('screen').videoHeight]`), old = cursor(); let now, hit = false;
  for (let i = 0; i < 4 && !hit; i++) { await w.ev(`tell(s,{t:'move',x:.25,y:.25})`); await sleep(150); now = cursor(); hit = Math.abs(now[0] - vw[0] / 4) < 8 && Math.abs(now[1] - vw[1] / 4) < 8; }
  setPos(...old); assert(hit, `cursor ${now} for ${vw}`); console.log('PASS mouse', now);
  await w.ev(`tell(s,{t:'key',c:'ShiftLeft',d:1})`); await sleep(200); const dn = async(0xA0) < 0;
  await w.ev(`tell(s,{t:'release'})`); await sleep(200); assert(dn && async(0xA0) >= 0); console.log('PASS key down and release');
  // Real clicks on the viewer's picture must arrive as clicks on the other PC. Target: our own always-on-top bar.
  const bar = await page(9331, 'bar.html');
  await bar.ev(`window.C=[];for(const n of ['mousedown','mouseup','dblclick','contextmenu','wheel'])addEventListener(n,e=>C.push(n+(e.button||'')));1`);
  const p = await w.ev(`(()=>{const v=$('screen'),r=v.getBoundingClientRect(),k=Math.min(r.width/v.videoWidth,r.height/v.videoHeight),b=[v.videoWidth/2-60,20];return [r.left+(r.width-v.videoWidth*k)/2+b[0]*k,r.top+(r.height-v.videoHeight*k)/2+b[1]*k]})()`);
  const back = cursor();
  await w.mouse('mouseMoved', ...p); await sleep(150);
  for (const c of [1, 2]) { await w.mouse('mousePressed', ...p, { button: 'left', buttons: 1, clickCount: c }); await w.mouse('mouseReleased', ...p, { button: 'left', clickCount: c }); await sleep(60); }
  await w.mouse('mousePressed', ...p, { button: 'right', buttons: 2, clickCount: 1 }); await w.mouse('mouseReleased', ...p, { button: 'right', clickCount: 1 });
  await w.mouse('mouseWheel', ...p, { deltaX: 0, deltaY: 100 }); await sleep(500); setPos(...back);
  const C = await bar.ev('C.join()'); console.log('  other PC received:', C);
  assert(/mousedown,mouseup,mousedown,mouseup,dblclick/.test(C) && /mousedown2,mouseup2/.test(C) && /wheel/.test(C), 'clicks did not arrive'); console.log('PASS real left, double, right click and wheel');
  // Real typing: Shift only, it changes nothing on this PC.
  await h.ev(`window.K=[];{const o=onInput;onInput=(x,m)=>{if(m.t==='key')K.push(m.c+m.d);return o(x,m)}};1`);
  await w.keyb('rawKeyDown', 'ShiftLeft', 'Shift'); await w.keyb('keyUp', 'ShiftLeft', 'Shift'); await sleep(200);
  assert.equal(await h.ev('K.join()'), 'ShiftLeft1,ShiftLeft0'); console.log('PASS real typing');
  await h.ev(`$('allow').checked=false`); await w.ev(`tell(s,{t:'move',x:.6,y:.6})`); await sleep(300);
  assert(Math.abs(cursor()[0] - vw[0] * .6) > 3); await h.ev(`$('allow').checked=true`); console.log('PASS view-only blocks input');
  }
  const name = `ektu-dekhi-test-${Date.now()}.bin`;
  await w.ev(`sendFiles([new File([new Uint8Array(9e6).map((_,i)=>i*7)],'..\\\\..\\\\${name}')])`);
  const got = path.join(os.homedir(), 'Downloads', 'Ektu Dekhi', name), b = fs.readFileSync(got);
  assert(b.length === 9e6 && b.every((c, i) => c === (i * 7 & 255))); fs.unlinkSync(got); console.log('PASS 9 MB file, content identical, path stripped');
  await w.shot('session.png');
  console.log('route', await w.ev(`s.pc.getStats().then(r=>{const a=[...r.values()];const p=a.find(x=>x.type==='candidate-pair'&&x.nominated);return a.find(x=>x.id===p.localCandidateId).candidateType})`));
  await h.ev(`end()`); await w.until(`!s && !$('home').hidden`, 'viewer sees the end'); assert.notEqual(await h.ev(`$('mypw').textContent`), pw); console.log('PASS disconnect, password rotated');
  await h.ev(`$('perm').value='a fixed password';$('setperm').click()`); await h.until('!!permKey', 'perm'); await go('a fixed password');
  await w.until(`$('screen').videoWidth>0`, 'fixed password'); console.log('PASS fixed password');
  await w.ev('end()'); await h.until('!s', 'host end');
  await w.until(`document.querySelector('#saved li')?.dataset.ready==='true'`, 'saved'); 
  assert(await w.ev(`saved[0].pic?.length>2000`), 'wallpaper'); console.log('PASS saved PC has its picture');
  await w.ev('setLive(saved[0].id,false);probe()'); await w.until('live[saved[0].id]===true', 'online shown');
  await w.ev(`api.savePc('100000001','Office PC','').then(paintSaved)`); await w.ev('probe()'); await w.until(`live['100000001']===false`, 'offline shown', 40000); console.log('PASS online and offline shown');
  await w.ev(`api.editPc(saved.find(p=>p.id!=='100000001').id,{nick:'Biva desk',fav:true}).then(paintSaved)`); await sleep(400); await w.shot('saved.png');
  await w.ev(`document.querySelector('#saved .more').click()`); await sleep(200); await w.shot('menu.png'); await w.ev(`$('menu').hidePopover();$('opts').click()`); await sleep(200); await w.shot('settings.png'); await w.ev(`$('settings').close()`);
  await w.ev(`api.forgetPc('100000001').then(paintSaved)`); assert.equal(await w.ev('saved[0].name+saved.length'), 'Biva desk1'); console.log('PASS rename, favorite, remove');
  await w.ev(`document.querySelector('#saved .pc').click()`); await w.until(`$('screen').videoWidth>0`, 'one click'); console.log('PASS saved PC connects with one click');
  await sleep(500); await w.ev('blur(s)'); assert(await w.ev(`saved[0].pic.startsWith('data:image/jpeg')&&saved[0].pic.length<9000`)); console.log('PASS blurred picture when there is no wallpaper');
  assert.equal(await w.ev(`getComputedStyle($('screen')).cursor`), 'none'); console.log('PASS one pointer');
  await w.until(`/fps/.test($('stat').textContent)`, 'stats'); console.log('PASS', await w.ev(`$('stat').textContent`)); await w.shot('session2.png');
  const lf = path.join(tmp, '9331', 'session.log'); for (let i = 0; i < 40 && !fs.existsSync(lf); i++) await sleep(500);
  const log = fs.readFileSync(lf, 'utf8').trim().split('\n').at(-1); assert(/fps=\d+ mbps=/.test(log)); console.log('PASS log:', log);
  await w.ev('end()'); await h.until('!s', 'host end 2');
  await h.ev(`$('perm').value='another password';$('setperm').click()`); await sleep(1500); await w.ev(`document.querySelector('#saved .pc').click()`);
  await w.until(`/no longer works/.test($('msg').textContent) && document.querySelector('#saved li').dataset.ready==='false' && $('ask').open`, 'stale key'); console.log('PASS changed password is noticed');
})().catch(e => { console.error('FAIL', e); process.exitCode = 1; }).finally(async () => { console.log('shots', tmp); procs.forEach(p => p.kill()); await sleep(800); process.exit(); });
