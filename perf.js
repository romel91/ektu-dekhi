// Runs two copies on this PC and checks a real session through the public network. Moves the mouse once, taps Shift.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
let u; try { const k = require('koffi'); u = k.load('user32.dll'); } catch { console.log('SKIP mouse and keyboard checks: native library blocked by Windows'); }
if (u) u.func('int __stdcall SetProcessDPIAware()')();
const curPos = u?.func('int __stdcall GetCursorPos(void *p)'), setPos = u?.func('int __stdcall SetCursorPos(int x,int y)'), async = u?.func('short __stdcall GetAsyncKeyState(int k)');
const cursor = () => { const b = Buffer.alloc(8); curPos(b); return [b.readInt32LE(0), b.readInt32LE(4)]; };
const exe = process.argv[2] || require('electron'), pre = process.argv[2] ? [] : [process.env.RD_DIR || __dirname];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-')), procs = [];
async function launch(port) {
  procs.push(spawn(exe, [...pre, ...(process.env.X ? process.env.X.split(" ") : []), `--user-data-dir=${path.join(tmp, '' + port)}`, `--remote-debugging-port=${port}`], { stdio: 'inherit' }));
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
  return { ev, until, shot, front: () => cmd('Page.bringToFront') };
}
// Screen-to-screen delay on one PC: the host flashes its top bar, the viewer times when it sees it in the video.
(async () => {
  const [h, w] = await Promise.all([launch(9361), launch(9362)]);
  await h.until('online', 'h'); await w.until('online', 'w');
  const id = await h.ev('cfg.id'), pw = await h.ev(`$('mypw').textContent`);
  await w.ev(`$('screen').muted=true;$('rid').value='${id}';$('form').requestSubmit();$('rpw').value='${pw}';$('pwform').requestSubmit()`);
  await w.until(`$('screen').videoWidth>0`, 'video'); if (process.env.Q) await w.ev(`tell(s,{t:'quality',q:'${process.env.Q}'})`); if (process.env.PRE) await h.ev(process.env.PRE);
  console.log('delay setup: video track', await h.ev(`JSON.stringify(s.video.track.getSettings())`)); 
  for (const x of [h, w]) await x.ev(`{const e=end;end=y=>{console.error('ENDED',y,s?.pc.connectionState,new Error().stack);return e(y)}};1`);
  await sleep(6000);
  const bar = await page(9361, 'bar.html'); // always on top, so nothing can cover it
  await bar.ev(`document.body.innerHTML='<div id=F style="position:fixed;inset:0 60px 0 0;background:#000"></div><div id=A style="position:fixed;right:0;top:0;width:60px;height:44px"></div>';let k=0;(function f(){A.style.background='hsl('+(k+=9)+',90%,50%)';requestAnimationFrame(f)})();1`);
  // Calibrate: find the pixel that turns from black to white.
  await w.ev(`window.G=()=>{const c=new OffscreenCanvas(192,108).getContext('2d',{willReadFrequently:true});c.drawImage($('screen'),0,0,192,108);return c.getImageData(0,0,192,108).data};window.A=null;1`);
  await sleep(900); await w.ev('A=G();1'); await bar.ev(`F.style.background='#fff';1`); await sleep(900);
  const at = await w.ev(`(()=>{const b=G();let n=0,sx=0,sy=0;for(let i=0;i<b.length;i+=4)if(A[i]<40&&A[i+1]<40&&b[i]>215&&b[i+1]>215){n++;sx+=i/4%192;sy+=Math.floor(i/4/192)}return n>60?[sx/n*10,sy/n*10,n]:null})()`);
  if (!at) throw new Error('flash bar not found in the video');
  await bar.ev(`F.style.background='#000';1`); await sleep(500);
  await w.ev(`(()=>{window.seen=[];const v=$('screen'),k=v.videoWidth/1920,c=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true});let last=null;(function f(){c.drawImage(v,${at[0]}*k,${at[1]}*k,4,4,0,0,1,1);const b=c.getImageData(0,0,1,1).data[1]>128;if(last!==null&&b!==last)seen.push([b,Date.now()]);last=b;v.requestVideoFrameCallback(f)})()})()`);
  const stat = () => w.ev(`s.pc.getStats().then(r=>{const v=[...r.values()].find(x=>x.type==='inbound-rtp'&&x.kind==='video');return {f:v.framesDecoded,j:v.jitterBufferDelay,e:v.jitterBufferEmittedCount,dec:v.decoderImplementation,dt:v.totalDecodeTime,pd:v.totalProcessingDelay,w:v.frameWidth}})`);
  const s1 = await stat(), t1 = Date.now();
  const sent = await bar.ev(`(async()=>{const o=[];for(let i=0;i<30;i++){const on=i%2===0;await new Promise(r=>requestAnimationFrame(r));F.style.background=on?'#fff':'#000';o.push([on,Date.now()]);await new Promise(r=>setTimeout(r,330+Math.random()*60))}return o})()`);
  await sleep(700); const s2 = await stat(), seen = await w.ev('seen');
  const d = sent.map(([on, t]) => seen.find(x => x[0] === on && x[1] >= t && x[1] < t + 380)?.[1] - t).filter(x => x >= 0).sort((a, b) => a - b);
  console.log(`delay median ${d[d.length >> 1]} ms, worst ${d.at(-1)} ms, ${d.length}/30 seen | fps ${((s2.f - s1.f) / (Date.now() - t1) * 1000).toFixed(1)} | buffer ${((s2.j - s1.j) / (s2.e - s1.e) * 1000).toFixed(0)} ms | width ${s2.w} | decode ${((s2.dt-s1.dt)/(s2.f-s1.f)*1000).toFixed(1)} ms, receive-to-decoded ${((s2.pd-s1.pd)/(s2.f-s1.f)*1000).toFixed(0)} ms, ${s2.dec}`);
  console.log(await h.ev(`s.pc.getStats().then(r=>{const v=[...r.values()].find(x=>x.type==='outbound-rtp'&&x.kind==='video');return JSON.stringify({codec:r.get(v.codecId)?.mimeType,enc:v.encoderImplementation,hw:v.powerEfficientEncoder,msPerFrame:(v.totalEncodeTime/v.framesEncoded*1000).toFixed(1),limit:v.qualityLimitationReason,kbps:Math.round(v.targetBitrate/1000)})})`));
})().catch(e => { console.error('FAIL', e); process.exitCode = 1; }).finally(async () => { procs.forEach(p => p.kill()); await sleep(500); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); process.exit(); });
