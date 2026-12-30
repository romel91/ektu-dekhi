const $ = id => document.getElementById(id);
const PRE = 'ektudekhi-', spaced = id => id.replace(/(\d{3})(?=\d)/g, '$1 ');
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
// ponytail: free public PeerJS broker (no uptime promise) and no TURN relay, so two strict firewalls cannot connect.
// Set "signal" / "iceServers" in config.json to use your own server.
const SIGNAL = 'wss://0.peerjs.com/peerjs';
let cfg, ws, online = false, retry = 1000, sessionKey = null, permKey = '';
let s = null; // ponytail: one session at a time, make this a map if several are ever needed
let fails = 0, lockUntil = 0, clipOn = true, toastTimer, statTimer;

const toast = t => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 5000); };
const say = (t, bad) => { $('msg').textContent = t; $('msg').className = bad ? 'bad' : ''; };

// ---------- signalling ----------
function connect() {
  ws = new WebSocket(`${cfg.signal || SIGNAL}?key=peerjs&id=${PRE + cfg.id}&token=${cfg.token}&version=1.5.5`);
  const beat = setInterval(() => ws.readyState === 1 && ws.send('{"type":"HEARTBEAT"}'), 5000);
  ws.onmessage = async e => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === 'OPEN') { online = true; retry = 1000; $('dot').className = 'dot on'; $('net').textContent = 'Ready to connect'; probe(); }
    else if (m.type === 'ID-TAKEN') { cfg.id = await api.newId(); permKey = ''; await freshPassword(); paint(); toast('Your ID was in use, so you have a new one. Set the fixed password again if you used one.'); }
    else onSignal(m).catch(err => { console.error(err); end('Connection setup failed.'); });
  };
  ws.onclose = () => { clearInterval(beat); online = false; $('dot').className = 'dot'; $('net').textContent = 'No connection to the network. Trying again...'; setTimeout(connect, retry); retry = Math.min(retry * 2, 30000); };
}
const signal = (x, type, payload) => ws.readyState === 1 && ws.send(JSON.stringify({ type, dst: x.peer, payload: { type: 'data', connectionId: x.sid, ...payload } })); // PeerJS message format, the broker enforces it

async function onSignal(m) {
  const p = m.payload || {};
  if (m.type === 'OFFER') {
    if (s || typeof p.connectionId !== 'string' || !p.sdp || !String(m.src).startsWith(PRE)) return; // busy: the caller times out
    const x = open('host', m.src, p.connectionId);
    await x.pc.setRemoteDescription({ type: 'offer', sdp: p.sdp.sdp });
    await x.pc.setLocalDescription();
    signal(x, 'ANSWER', { sdp: x.pc.localDescription.toJSON(), browser: 'Chrome' });
    return ready(x);
  }
  if (m.type === 'EXPIRE') setLive(String(m.src).slice(PRE.length), false);
  if (!s || m.src !== s.peer) return;
  if (m.type === 'EXPIRE') { if (s.role === 'viewer' && !s.pc.remoteDescription) end('That PC is not online. Check the ID and that Ektu Dekhi is open there.'); return; }
  if (p.connectionId !== s.sid) return;
  if (m.type === 'ANSWER' && s.role === 'viewer' && !s.pc.remoteDescription) { const x = s; await x.pc.setRemoteDescription({ type: 'answer', sdp: p.sdp.sdp }); return ready(x); }
  if (m.type === 'CANDIDATE') { if (s.ice) s.ice.push(p.candidate); else await s.pc.addIceCandidate(p.candidate).catch(() => {}); }
}
function ready(x) { const q = x.ice || []; x.ice = null; q.forEach(c => x.pc.addIceCandidate(c).catch(() => {})); }

// ---------- session ----------
function open(role, peer, sid) {
  const pc = new RTCPeerConnection({ iceServers: cfg.iceServers || ICE });
  const x = s = { role, peer, sid, pc, ice: [], authed: false, id: peer.slice(PRE.length) };
  x.timer = setTimeout(() => s === x && !x.authed && end('Could not reach that PC. It may be in another session, or a strict firewall is blocking it.'), 25000);
  pc.onicecandidate = e => e.candidate && signal(x, 'CANDIDATE', { candidate: e.candidate.toJSON() });
  pc.onconnectionstatechange = () => { if (s === x && ['failed', 'closed'].includes(pc.connectionState)) end('The connection was lost.'); };
  pc.ondatachannel = e => {
    if (s !== x) return;
    if (e.channel.label === 'ctl' && role === 'host' && !x.ctl) control(x, e.channel);
    else if (e.channel.label === 'move' && role === 'host' && x.authed) e.channel.onmessage = ev => { try { const m = JSON.parse(ev.data); if (m.t === 'move') onInput(x, m); } catch {} };
    else if (e.channel.label.startsWith('file:') && x.authed) receive(x, e.channel);
    else e.channel.close();
  };
  pc.ontrack = e => { if (role === 'viewer' && x.authed) { if (e.track.kind === 'video') e.receiver.jitterBufferTarget = 0; // show frames at once
    $('screen').srcObject ||= new MediaStream(); $('screen').srcObject.addTrack(e.track); } };
  return x;
}
const tell = (x, m) => x.ctl?.readyState === 'open' && x.ctl.send(JSON.stringify(m));

function control(x, ch) {
  x.ctl = ch;
  let chain = Promise.resolve(); // handle messages strictly in order
  ch.onmessage = e => chain = chain.then(async () => { if (s === x) await (x.authed ? onMsg : onAuth)(x, JSON.parse(e.data)); })
    .catch(err => { console.error(err); if (s === x) end('The connection failed.'); });
  ch.onclose = () => s === x && end('The other PC disconnected.');
  if (x.role === 'host') { const go = () => { x.hostNonce = Auth.nonce(); tell(x, { t: 'hello', nonce: x.hostNonce }); }; ch.readyState === 'open' ? go() : ch.onopen = go; }
}
const binding = x => {
  const mine = Auth.fingerprint(x.pc.localDescription.sdp), theirs = Auth.fingerprint(x.pc.remoteDescription.sdp);
  return { hostNonce: x.hostNonce, viewerNonce: x.viewerNonce, fpHost: x.role === 'host' ? mine : theirs, fpViewer: x.role === 'host' ? theirs : mine };
};

async function onAuth(x, m) {
  if (x.role === 'viewer') {
    if (m.t === 'hello' && !x.hostNonce) {
      x.hostNonce = String(m.nonce); x.viewerNonce = Auth.nonce(); x.key = await x.keyReady;
      return tell(x, { t: 'auth', nonce: x.viewerNonce, proof: await Auth.prove(x.key, 'viewer', binding(x)) });
    }
    if (m.t === 'no' && x.saved && m.why !== 'locked') { paintSaved(await api.forgetPc(x.id, true)); end('The saved password no longer works.'); return ask(x.id, 'The saved password no longer works. Type the current one.'); }
    if (m.t === 'no') { const locked = m.why === 'locked'; end(locked ? 'Too many wrong passwords. Wait a few minutes and try again.' : 'Wrong password.'); return locked ? undefined : ask(x.id, 'Wrong password. Check it and try again.'); }
    if (m.t !== 'ok' || !x.viewerNonce || !await Auth.check(x.key, 'host', binding(x), m.proof)) return end('Could not verify that PC, so the connection was stopped.');
    if (s !== x) return;
    x.authed = true; $('rpw').value = ''; $('rid').value = ''; say('');
    fillDisplays(m.displays); $('who').textContent = `${String(m.name).slice(0, 40)} (${spaced(x.id)})`;
    $('home').hidden = true; $('view').hidden = false; $('screen').focus();
    x.hostMac = m.os === 'mac'; fillKeys(x.hostMac);
    x.move = x.pc.createDataChannel('move', { ordered: false, maxRetransmits: 0 }); // a lost pointer position must never hold up the next one
    await api.session('viewer'); showStats(x);
    if ($('keep').checked || x.saved) paintSaved(await api.savePc(x.id, String(m.name), m.fixed ? x.key : ''));
    setLive(x.id, true); setTimeout(() => s === x && !x.pic && blur(x), 4000);
    return tell(x, { t: 'start', quality: $('qual').value, os: cfg.mac ? 'mac' : 'win' });
  }
  if (m.t !== 'auth' || x.tried) return;
  x.tried = true;
  if (Date.now() < lockUntil) { tell(x, { t: 'no', why: 'locked' }); return setTimeout(() => s === x && end(), 500); }
  x.viewerNonce = String(m.nonce);
  let key = null;
  for (const k of [await sessionKey, permKey]) if (k && !key && await Auth.check(k, 'viewer', binding(x), m.proof)) key = k;
  if (s !== x) return;
  if (!key) {
    if (++fails >= 5) lockUntil = Date.now() + Math.min(60000 * 2 ** (fails - 5), 3600000);
    tell(x, { t: 'no' }); return setTimeout(() => s === x && end(), 500);
  }
  fails = 0;
  x.sources = await api.sources();
  const proof = await Auth.prove(key, 'host', binding(x));
  if (s !== x) return;
  x.authed = true;
  await api.session('host', `${spaced(x.id)} is connected to this PC`);
  $('hostwho').textContent = `${spaced(x.id)} is connected to this PC.`; $('hosting').hidden = false; $('form').hidden = true; $('ask').close(); say('');
  const pic = cfg.wallpaper;
  tell(x, { t: 'ok', proof, name: cfg.name, os: cfg.mac ? 'mac' : 'win', fixed: key === permKey, displays: x.sources.map(d => ({ display: d.display, name: d.name })) });
  if (pic) tell(x, { t: 'pic', pic });
}

async function onMsg(x, m) {
  if (m.t === 'clip') return clipOn && typeof m.text === 'string' ? api.clipWrite(m.text) : undefined;
  if (m.t === 'sdp' && ['offer', 'answer'].includes(m.d?.type)) {
    // start near full quality instead of ramping up from a blurry picture
    const sdp = x.role === 'host' && x.quality !== 'low' ? m.d.sdp.replace(/^(a=fmtp:\d+ .*packetization-mode.*)$/gm, l => l.trimEnd() + ';x-google-start-bitrate=1500') : m.d.sdp;
    await x.pc.setRemoteDescription({ type: m.d.type, sdp });
    if (m.d.type === 'offer') { await x.pc.setLocalDescription(); tell(x, { t: 'sdp', d: x.pc.localDescription.toJSON() }); }
    return;
  }
  if (x.role === 'viewer') { if (m.t === 'pic') { x.pic = true; paintSaved(await api.editPc(x.id, { pic: m.pic })); } if (m.t === 'note') toast(String(m.text).slice(0, 200)); return; }
  if (['move', 'btn', 'wheel', 'key'].includes(m.t)) return onInput(x, m);
  if (m.t === 'release') return api.release();
  if (m.t === 'start' && !x.video) { x.viewerMac = m.os === 'mac'; await checkControl(); if (!cfg.control) tell(x, { t: 'note', text: `View only: ${cfg.mac ? 'that Mac has not allowed' : 'Windows on that PC blocks'} mouse and keyboard control.` }); x.quality = m.quality; return share(x, x.sources[0]); }
  if (m.t === 'display') { const d = x.sources.find(v => v.display === m.id); return d && share(x, d); }
  if (m.t === 'quality') { x.quality = m.q; return tune(x); }
}

// Mac and Windows keep copy, paste etc. on different keys, so Cmd and Ctrl are translated.
function onInput(x, m) {
  if (s !== x || !cfg.control || !$('allow').checked) return;
  if (m.t === 'move' || m.t === 'btn') { if (m.n < (x.seq || 0)) { if (m.t === 'move') return; } else x.seq = m.n; } // late pointer positions are dropped
  if (m.t === 'key' && !m.raw && typeof m.c === 'string') {
    if (x.viewerMac && !cfg.mac) m.c = m.c.replace('Meta', 'Control');
    if (!x.viewerMac && cfg.mac) m.c = m.c.startsWith('Control') ? m.c.replace('Control', 'Meta') : m.c.replace('Meta', 'Control');
  }
  api.input(m);
}

// ---------- screen sharing (host) ----------
async function share(x, src) {
  if (!src) return tell(x, { t: 'note', text: 'No screen found on that PC.' });
  const video = { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: src.id, maxFrameRate: 60, maxWidth: 3840, maxHeight: 2160 } };
  const get = audio => navigator.mediaDevices.getUserMedia({ audio, video });
  const st = x.video || cfg.mac ? await get(false) : await get({ mandatory: { chromeMediaSource: 'desktop' } }).catch(() => get(false)); // no sound device is fine
  if (s !== x) return st.getTracks().forEach(t => t.stop());
  await api.release(); await api.shareDisplay(src.display);
  const track = st.getVideoTracks()[0];
  if (x.video) { x.video.track?.stop(); await x.video.replaceTrack(track); }
  else {
    x.video = x.pc.addTrack(track, st);
    if (st.getAudioTracks()[0]) x.audio = x.pc.addTrack(st.getAudioTracks()[0], new MediaStream()); // separate stream: video must not wait for sound
    const rank = c => /h264/i.test(c.mimeType) ? 0 : 1; // H.264 can use the graphics chip
    x.pc.getTransceivers().find(t => t.sender === x.video).setCodecPreferences(RTCRtpSender.getCapabilities('video').codecs.sort((a, b) => rank(a) - rank(b)));
    await x.pc.setLocalDescription();
    tell(x, { t: 'sdp', d: x.pc.localDescription.toJSON() });
  }
  await tune(x);
  clearInterval(statTimer); statTimer = setInterval(() => logHost(x), 5000);
}
// Performance numbers only, no addresses or content: session.log in the app's data folder.
async function logHost(x) {
  const all = [...(await x.pc.getStats()).values()], o = all.find(r => r.type === 'outbound-rtp' && r.kind === 'video'), far = all.find(r => r.type === 'remote-inbound-rtp' && r.kind === 'video'), pair = all.find(r => r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded');
  if (s !== x || !o) return;
  const l = x.last || {}, sec = (o.timestamp - l.timestamp) / 1000;
  if (l.timestamp) api.log(`${x.quality} ${o.frameWidth}x${o.frameHeight} fps=${((o.framesEncoded - l.framesEncoded) / sec).toFixed(0)} mbps=${((o.bytesSent - l.bytesSent) * 8e-6 / sec).toFixed(1)} rtt=${Math.round((pair?.currentRoundTripTime || 0) * 1000)}ms lost=${((far?.fractionLost || 0) * 100).toFixed(1)}% room=${((pair?.availableOutgoingBitrate || 0) / 1e6).toFixed(1)}mbps encode=${((o.totalEncodeTime - l.totalEncodeTime) / Math.max(1, o.framesEncoded - l.framesEncoded) * 1000).toFixed(0)}ms chip=${!!o.powerEfficientEncoder} limit=${o.qualityLimitationReason} route=${all.find(r => r.id === pair?.localCandidateId)?.candidateType}`);
  x.last = { timestamp: o.timestamp, framesEncoded: o.framesEncoded, bytesSent: o.bytesSent, totalEncodeTime: o.totalEncodeTime };
}
async function tune(x) {
  if (!x.video) return;
  const q = { sharp: ['detail', 8e6, 30, 1], smooth: ['motion', 6e6, 60, 1], low: ['motion', 7e5, 15, 1.5] }[x.quality] || ['motion', 3.5e6, 60, 1]; // the default must leave room on a 10 Mbps line
  x.video.track.contentHint = q[0];
  const p = x.video.getParameters();
  if (!p.encodings?.length) return;
  Object.assign(p.encodings[0], { maxBitrate: q[1], maxFramerate: q[2], scaleResolutionDownBy: q[3], priority: 'high', networkPriority: 'high' });
  p.degradationPreference = x.quality === 'sharp' ? 'maintain-resolution' : 'maintain-framerate'; // on a tight line get softer, not slower
  await x.video.setParameters(p).catch(console.error);
}

function end(why) {
  const x = s; if (!x) return;
  s = null; clearTimeout(x.timer);
  x.video?.track?.stop(); x.audio?.track?.stop();
  x.pc.close(); api.session(null);
  if (document.fullscreenElement) document.exitFullscreen();
  $('screen').srcObject = null; $('view').hidden = true; $('home').hidden = false; $('hosting').hidden = true; $('form').hidden = false; $('go').textContent = 'Connect';
  clearInterval(statTimer);
  if (x.role === 'viewer') say(why || '', !!why); else if (x.authed) { say(why || 'Session ended.'); freshPassword(); }
}

// ---------- files ----------
async function sendFiles(files) {
  const x = s; if (!x?.authed) return;
  for (const f of files) {
    try {
      const ch = x.pc.createDataChannel('file:' + JSON.stringify({ name: f.name, size: f.size }));
      ch.binaryType = 'arraybuffer'; ch.bufferedAmountLowThreshold = 1 << 20;
      await new Promise((ok, no) => {
        ch.onclose = () => no(new Error('closed')); ch.onmessage = e => e.data === 'ok' ? ok() : no(new Error('refused'));
        ch.onopen = async () => {
          try {
            let shown = 0;
            for (let o = 0; o < f.size; o += 65536) {
              ch.send(await f.slice(o, o + 65536).arrayBuffer());
              if (ch.bufferedAmount > 4 << 20) await new Promise(r => { ch.onbufferedamountlow = r; ch.addEventListener('close', r); });
              if (Date.now() - shown > 500) { shown = Date.now(); toast(`Sending ${f.name}: ${Math.floor(o / f.size * 100)}%`); }
            }
          } catch (e) { no(e); }
        };
      });
      ch.onclose = null; ch.close(); toast(`Sent ${f.name}`);
    } catch (e) { console.error(e); toast(`Could not send ${f.name}`); if (s !== x) return; }
  }
}
function receive(x, ch) {
  ch.binaryType = 'arraybuffer';
  let got = 0, done = false, meta, id;
  const fail = async () => { if (done) return; done = true; if (id) await api.fileClose(id, false).catch(() => {}); if (ch.readyState === 'open') ch.send('no'); toast('A file did not arrive completely.'); };
  try { meta = JSON.parse(ch.label.slice(5)); } catch {}
  if (!meta || typeof meta.name !== 'string' || !Number.isSafeInteger(meta.size) || meta.size < 0) return ch.close();
  let chain = api.fileOpen(meta.name).then(v => { id = v; return finish(); });
  const finish = async () => {
    if (done || got !== meta.size) return;
    done = true; const name = await api.fileClose(id, true);
    if (ch.readyState === 'open') ch.send('ok'); toast(`Received ${name} in Downloads\\Ektu Dekhi`);
  };
  chain = chain.catch(fail);
  ch.onmessage = e => chain = chain.then(async () => {
    if (done) return;
    got += e.data.byteLength; if (!(got <= meta.size)) throw new Error('size');
    await api.fileWrite(id, new Uint8Array(e.data)); await finish();
  }).catch(fail);
  ch.onclose = () => chain = chain.then(fail);
}

// ---------- viewer input ----------
const v = $('screen'), viewing = () => s?.role === 'viewer' && s.authed;
function pos(e) {
  const r = v.getBoundingClientRect(), k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k;
  if (!(w > 0)) return null;
  const c = n => Math.min(1, Math.max(0, n));
  return { x: c((e.clientX - r.left - (r.width - w) / 2) / w), y: c((e.clientY - r.top - (r.height - h) / 2) / h) };
}
let seq = 0;
const pointer = (e, m) => {
  const p = viewing() && pos(e); if (!p) return;
  const o = { ...m, ...p, n: ++seq }, ch = s.move;
  if (m.t === 'move' && ch?.readyState === 'open') { if (ch.bufferedAmount < 4096) ch.send(JSON.stringify(o)); } else tell(s, o);
};
v.onpointermove = e => pointer(e, { t: 'move' });
v.onpointerdown = e => { v.focus(); v.setPointerCapture(e.pointerId); }; // no preventDefault here: it would cancel the mouse events below, so no clicks
// mouse events, not pointer events: a second button pressed while one is held only fires here
v.onmousedown = e => { e.preventDefault(); pointer(e, { t: 'btn', b: e.button, d: 1 }); };
v.onmouseup = e => pointer(e, { t: 'btn', b: e.button, d: 0 });
v.oncontextmenu = e => e.preventDefault();
v.addEventListener('wheel', e => { e.preventDefault(); pointer(e, { t: 'wheel', dx: e.deltaX, dy: e.deltaY }); }, { passive: false });
const onKey = d => e => {
  if (!viewing()) return; e.preventDefault();
  const k = d => tell(s, { t: 'key', c: e.code, d });
  // macOS sends no key-up while Cmd is held, and reports Caps Lock as a state, so tap those.
  if (cfg.mac && (e.code === 'CapsLock' || (e.metaKey && !/^(Meta|Shift|Alt|Control)/.test(e.code)))) { if (d || e.code === 'CapsLock') { k(1); k(0); } } else k(d);
};
v.onkeydown = onKey(1); v.onkeyup = onKey(0);
v.onblur = () => viewing() && tell(s, { t: 'release' });

// ---------- buttons ----------
const freshPassword = async () => { const p = await api.password(); $('mypw').textContent = p; sessionKey = Auth.deriveKey(p, cfg.id); };
const paint = () => { $('myid').textContent = spaced(cfg.id); $('delperm').hidden = !permKey; $('perm').placeholder = permKey ? 'Saved. Type to change it' : 'At least 10 characters'; };
let saved = [], menuFor = null;
const live = {}; // id -> true/false once known
const svg = n => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + n); e.append(u); return e; };
const el = (tag, text, cls) => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; };
const setPic = (n, pic) => { n.style.backgroundImage = pic ? `url("${pic}")` : ''; n.replaceChildren(...(pic ? [] : [svg('pc')])); };
const digits = t => /^[\d\s-]*$/.test(t) ? t.replace(/\D/g, '') : '';
function paintSaved(pcs) {
  saved = pcs;
  const raw = $('rid').value.trim().toLowerCase(), n = digits(raw);
  const show = pcs.filter(p => !raw || p.name.toLowerCase().includes(raw) || (n && p.id.includes(n))).sort((a, b) => b.fav - a.fav);
  $('savedbox').hidden = !show.length; $('none').hidden = !!pcs.length;
  $('saved').replaceChildren(...show.map(p => {
    const li = el('li', ''), go = el('button', '', 'pc'), pic = el('div', '', 'scr'), st = el('span', '', 'st'), fav = el('button', '', 'ico fav'), more = el('button', '', 'ico more'), name = p.name || 'Computer';
    li.dataset.id = p.id; li.dataset.ready = p.ready; setPic(pic, p.pic); pic.dataset.go = p.ready ? 'Connect' : 'Connect with password';
    const on = live[p.id];
    st.append(el('span', '', 'dot ' + (on ? 'on' : 'off')), el('span', spaced(p.id))); st.title = on ? 'Online' : on === false ? 'Offline' : 'Checking...';
    go.append(pic, el('b', name), st); go.setAttribute('aria-label', `Connect to ${name}, ${st.title}`);
    go.onclick = () => p.ready ? dial(p.id, api.pcKey(p.id), true) : ask(p.id);
    fav.append(svg('star')); fav.title = p.fav ? 'Remove from favorites' : 'Add to favorites'; fav.setAttribute('aria-label', fav.title); fav.setAttribute('aria-pressed', p.fav);
    fav.onclick = async () => paintSaved(await api.editPc(p.id, { fav: !p.fav }));
    more.append(svg('more')); more.title = 'More'; more.setAttribute('aria-label', `More for ${name}`);
    const menu = (x, y) => { menuFor = p; const m = $('menu'); m.showPopover(); m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + 'px'; };
    more.onclick = () => { const r = more.getBoundingClientRect(); menu(r.left, r.bottom + 4); };
    li.oncontextmenu = e => { e.preventDefault(); menu(e.clientX, e.clientY); };
    li.append(go, fav, more); return li;
  }));
}
// The broker answers EXPIRE for a message to a PC that is not there, and nothing if it is. Hosts ignore this message.
let dead = new Set();
function setLive(id, on) { if (!on) dead.add(id); if (live[id] === on) return; live[id] = on; if (saved.some(p => p.id === id)) paintSaved(saved); }
let round = 0;
function probe() {
  if (!online || s || document.hidden) return;
  const n = ++round; dead = new Set();
  for (const { id } of saved) ws.send(JSON.stringify({ type: 'CANDIDATE', dst: PRE + id, payload: { type: 'data', connectionId: 'dc_probe', candidate: { candidate: '', sdpMid: '0', sdpMLineIndex: 0 } } }));
  setTimeout(() => { if (n === round && online) saved.forEach(p => dead.has(p.id) || setLive(p.id, true)); }, 3000);
}
// No wallpaper from the other side (Mac or an older version): keep a few blurred colours of its screen, nothing readable.
async function blur(x) {
  if (!v.videoWidth) return;
  const c = document.createElement('canvas'); c.width = 16; c.height = 9; c.getContext('2d').drawImage(v, 0, 0, 16, 9);
  const o = document.createElement('canvas'); o.width = 320; o.height = 180; const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, 320, 180);
  const pcs = await api.editPc(x.id, { pic: o.toDataURL('image/jpeg', .8) }); paintSaved(pcs);
}
function ask(id, err) {
  const p = saved.find(q => q.id === id);
  $('ask').dataset.id = id; $('askwho').textContent = `Connect to ${p?.name || spaced(id)}`; $('askerr').textContent = err || ''; $('rpw').value = '';
  if (!$('ask').open) $('ask').showModal(); $('rpw').focus();
}
const fillKeys = m => $('keys').replaceChildren(new Option('Send keys', ''), ...(m
  ? [['Spotlight', 'MetaLeft+Space'], ['Switch app', 'MetaLeft+Tab'], ['Mission Control', 'ControlLeft+ArrowUp'], ['Force quit', 'MetaLeft+AltLeft+Escape'], ['Lock Mac', 'ControlLeft+MetaLeft+KeyQ']]
  : [['Task Manager', 'ControlLeft+ShiftLeft+Escape'], ['Windows key', 'MetaLeft'], ['Alt + Tab', 'AltLeft+Tab'], ['Alt + F4', 'AltLeft+F4'], ['Lock PC', 'MetaLeft+KeyL'], ['Win + R', 'MetaLeft+KeyR']]).map(o => new Option(...o)));
const fillDisplays = ds => { $('disp').replaceChildren(...(Array.isArray(ds) ? ds : []).map(d => new Option(d.name, d.display))); $('disp').hidden = $('disp').options.length < 2; };

$('form').onsubmit = e => {
  e.preventDefault();
  if (s) return s.role === 'viewer' && end('Cancelled.');
  const raw = $('rid').value.trim(), named = saved.filter(p => raw && p.name.toLowerCase().includes(raw.toLowerCase())), id = named.length === 1 ? named[0].id : digits(raw);
  if (id.length !== 9) return say('Type the 9-digit ID shown on the other computer.', true);
  if (id === cfg.id) return say('That is the ID of this computer.', true);
  if (saved.find(p => p.id === id)?.ready) return dial(id, api.pcKey(id), true);
  say(''); ask(id);
};
$('rid').oninput = () => paintSaved(saved);
$('pwform').onsubmit = e => {
  e.preventDefault();
  const id = $('ask').dataset.id, pw = $('rpw').value.trim();
  if (!pw) { $('askerr').textContent = 'Type the password first.'; return; }
  $('ask').close(); dial(id, Auth.deriveKey(pw, id), false);
};
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('opts').onclick = () => $('settings').showModal();
$('mren').onclick = () => { $('menu').hidePopover(); $('nick').value = menuFor.name; $('ren').showModal(); $('nick').select(); };
$('renform').onsubmit = async e => { e.preventDefault(); $('ren').close(); paintSaved(await api.editPc(menuFor.id, { nick: $('nick').value })); };
$('mcopy').onclick = () => { $('menu').hidePopover(); api.clipWrite(spaced(menuFor.id)); toast('ID copied'); };
$('mrem').onclick = async () => { $('menu').hidePopover(); paintSaved(await api.forgetPc(menuFor.id)); toast(`Removed ${menuFor.name || 'computer'}`); };
async function dial(id, keyReady, oneClick) {
  if (!online) return say('This PC is not connected to the network yet.', true);
  if (s) return;
  $('go').textContent = 'Cancel'; say(`Connecting to ${saved.find(p => p.id === id)?.name || spaced(id)}...`);
  const x = open('viewer', PRE + id, Auth.nonce());
  x.keyReady = keyReady; x.saved = oneClick;
  control(x, x.pc.createDataChannel('ctl'));
  try { await x.pc.setLocalDescription(); signal(x, 'OFFER', { sdp: x.pc.localDescription.toJSON(), label: 'ctl', reliable: true, serialization: 'json', browser: 'Chrome', metadata: null }); } catch (err) { console.error(err); end('Connection setup failed.'); }
}
$('copy').onclick = () => { api.clipWrite(`Ektu Dekhi ID: ${spaced(cfg.id)}\nPassword: ${$('mypw').textContent}`); toast('Copied'); };
$('fresh').onclick = freshPassword;
$('setperm').onclick = async () => { const p = $('perm').value.trim(); if (p.length < 10) return toast('Use at least 10 characters.'); permKey = await Auth.deriveKey(p, cfg.id); await api.permKey(permKey); $('perm').value = ''; paint(); toast('Fixed password saved'); };
$('delperm').onclick = async () => { permKey = ''; await api.permKey(''); paint(); toast('Fixed password removed'); };
$('auto').onchange = async e => { e.target.checked = await api.autoStart(e.target.checked); };
$('allow').onchange = () => api.release();
$('access').onclick = async () => { await api.macAccess(); toast('Turn on Ektu Dekhi under Accessibility and Screen Recording, then reopen the app.'); };
$('admin').onclick = async () => { if (await api.admin() === false) toast('Administrator restart was cancelled.'); };
$('folder').onclick = () => api.openFolder();
$('disp').onchange = e => { tell(s, { t: 'display', id: e.target.value }); v.focus(); };
$('qual').onchange = e => { tell(s, { t: 'quality', q: e.target.value }); v.focus(); };
$('keys').onchange = e => { const k = e.target.value.split('+'); e.target.value = ''; k.forEach(c => tell(s, { t: 'key', c, d: 1, raw: 1 })); k.reverse().forEach(c => tell(s, { t: 'key', c, d: 0, raw: 1 })); v.focus(); };
$('snd').onclick = () => { v.muted = !v.muted; $('snd').classList.toggle('off', v.muted); };
$('clip').onclick = () => { clipOn = !clipOn; $('clip').classList.toggle('off', !clipOn); toast(clipOn ? 'Clipboard is shared' : 'Clipboard is not shared'); };
$('send').onclick = $('hsend').onclick = () => $('pick').click();
$('pick').onchange = e => { const f = [...e.target.files]; e.target.value = ''; sendFiles(f); };
$('full').onclick = async () => { if (document.fullscreenElement) return document.exitFullscreen(); await $('view').requestFullscreen(); await navigator.keyboard?.lock?.(); v.focus(); toast('Hold Esc to leave full screen. Move to the top edge for the menu.'); };
$('end').onclick = $('hend').onclick = () => end();
api.onStop(() => end());
api.onClip(t => { if (clipOn && s?.authed) tell(s, { t: 'clip', text: t }); });
document.ondragover = e => e.preventDefault();
document.ondrop = e => { e.preventDefault(); sendFiles([...e.dataTransfer.files]); };

async function checkControl() {
  const was = cfg.control; cfg.control = await api.control();
  $('allow').disabled = !cfg.control; $('why').hidden = cfg.control; $('access').hidden = !cfg.mac || cfg.control;
  if (!cfg.control) $('allow').checked = false; else if (was === false) $('allow').checked = true;
}
function showStats(x) {
  let f = 0, t = 0, n = 0, p = 0, k = 0;
  statTimer = setInterval(async () => {
    const all = [...(await x.pc.getStats()).values()], vid = all.find(r => r.type === 'inbound-rtp' && r.kind === 'video'), pair = all.find(r => r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded');
    if (s !== x || !vid) return;
    $('stat').textContent = t ? `${Math.round((vid.framesDecoded - f) / (vid.timestamp - t) * 1000)} fps, ${Math.round((pair?.currentRoundTripTime || 0) * 1000)} ms network, ${((vid.bytesReceived - n) * 8 / (vid.timestamp - t) / 1000).toFixed(1)} Mbps` : '';
    const ms = (pair?.currentRoundTripTime || 0) * 1000, lost = vid.packetsLost - p, seen = vid.packetsReceived - k, bad = seen > 0 ? lost / (lost + seen) : 0;
    $('qdot').className = 'dot ' + (ms > 200 || bad > .05 ? 'poor' : ms > 90 || bad > .015 ? '' : 'on'); $('qdot').title = ms > 200 || bad > .05 ? 'Poor connection: try Slow internet' : ms > 90 || bad > .015 ? 'Fair connection' : 'Good connection';
    p = vid.packetsLost; k = vid.packetsReceived;
    f = vid.framesDecoded; t = vid.timestamp; n = vid.bytesReceived;
  }, 2000);
}
(async () => {
  cfg = await api.config(); permKey = cfg.permKey;
  $('auto').checked = cfg.autoStart; $('admin').hidden = cfg.admin;
  if (cfg.mac) { $('autotext').textContent = 'Open at login and stay in the menu bar'; $('why').textContent = 'Not allowed yet: click "Allow access on this Mac" below, or others can only view your screen.'; }
  await checkControl(); window.onfocus = checkControl;
  await freshPassword(); paint(); setPic($('mypic'), cfg.wallpaper); $('myname').textContent = cfg.name; paintSaved(cfg.saved); connect(); setInterval(probe, 60000);
})();
