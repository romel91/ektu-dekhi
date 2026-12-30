// Starts copies of the app with their own empty data folder and controls them through the debugging port.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const MODULES = ['state', 'dom', 'session', 'saved-computers', 'file-transfer', 'signalling'];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ektu-dekhi-'));
const processes = [];

// exe: the built app, or nothing to run from source
async function launch(port, exe) {
  const flags = [`--user-data-dir=${path.join(folder, String(port))}`, `--remote-debugging-port=${port}`];
  if (process.env.EXTRA_FLAGS) flags.push(...process.env.EXTRA_FLAGS.split(' '));
  const child = spawn(exe || require('electron'), exe ? flags : [ROOT, ...flags], { stdio: 'ignore' });
  processes.push(child);
  const page = await openPage(port, 'index.html');
  // The tests use the app's own modules, the same instances the page uses.
  const load = `Promise.all(${JSON.stringify(MODULES)}.map(m => import('./' + m + '.js'))).then(all => { Object.assign(globalThis, ...all); return !!state.cfg; })`;
  for (let i = 0; i < 50 && !(await page.run(load).catch(() => false)); i++) await sleep(200);
  return page;
}

async function openPage(port, file) {
  for (let i = 0; i < 60; i++) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const found = pages.find(p => p.url.endsWith(file));
      if (found) return await attach(found.webSocketDebuggerUrl, port);
    } catch {
      // not started yet
    }
    await sleep(500);
  }
  throw new Error(`${file} did not open`);
}

async function attach(url, port) {
  const socket = new WebSocket(url);
  await new Promise(resolve => (socket.onopen = resolve));
  const waiting = new Map();
  let lastId = 0;
  socket.onmessage = e => {
    const message = JSON.parse(e.data);
    if (message.id) waiting.get(message.id)(message.result);
    else if (message.method === 'Runtime.exceptionThrown')
      console.log(port, 'ERROR', JSON.stringify(message.params).slice(0, 500));
    else if (message.method === 'Runtime.consoleAPICalled')
      console.log(port, 'log', JSON.stringify(message.params.args).slice(0, 300));
  };
  const command = (method, params = {}) =>
    new Promise(resolve => {
      waiting.set(++lastId, resolve);
      socket.send(JSON.stringify({ id: lastId, method, params }));
    });
  await command('Runtime.enable');

  async function run(expression) {
    const options = { awaitPromise: true, returnByValue: true, userGesture: true };
    const { result, exceptionDetails } = await command('Runtime.evaluate', { expression, ...options });
    if (exceptionDetails)
      throw new Error(`${expression}\n${exceptionDetails.exception?.description || exceptionDetails.text}`);
    return result.value;
  }
  async function until(expression, what, ms = 30000) {
    for (const start = Date.now(); Date.now() - start < ms; await sleep(100)) if (await run(expression)) return;
    throw new Error(`Timed out: ${what}. The app says: ${await run(`document.getElementById('msg')?.textContent`)}`);
  }
  async function screenshot(name) {
    const { data } = await command('Page.captureScreenshot');
    fs.writeFileSync(path.join(folder, name), Buffer.from(data, 'base64'));
  }
  return { command, run, until, screenshot };
}

async function finish(work) {
  try {
    await work();
  } catch (e) {
    console.error('FAIL', e);
    process.exitCode = 1;
  }
  processes.forEach(p => p.kill());
  await sleep(500);
  process.exit();
}

module.exports = { launch, openPage, finish, sleep, folder, processes };
