// Starts the built app and checks that it opens: node smoke.js <path to the app>
const { spawn } = require('child_process'), os = require('os'), path = require('path'), fs = require('fs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ektu-')), p = spawn(process.argv[2], [`--user-data-dir=${dir}`, '--remote-debugging-port=9391'], { stdio: 'inherit' });
  try {
    let t; for (let i = 0; i < 60 && !t; i++) { await sleep(500); try { t = (await (await fetch('http://127.0.0.1:9391/json')).json()).find(x => x.url.endsWith('index.html')); } catch {} }
    if (!t) throw new Error('the window did not open');
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let n = 0;
    const ev = x => new Promise(r => { const id = ++n; ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id === id) r(m.result.result.value); }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true } })); });
    let s; for (let i = 0; i < 40; i++) { await sleep(500); s = await ev(`JSON.stringify({ id: $('myid').textContent.length, password: $('mypw').textContent.length, online, control: cfg?.control, mac: cfg?.mac })`); if (s && JSON.parse(s).online) break; }
    console.log('app state', s); s = JSON.parse(s || '{}');
    if (s.id !== 11 || s.password !== 10) throw new Error('the home screen is not complete');
    console.log('PASS the app opens');
  } finally { p.kill(); }
})().then(() => process.exit(0), e => { console.error('FAIL', e); process.exit(1); });
