// Screen-to-screen delay between two copies on this computer: the host flashes its top bar and the viewer
// times when the flash shows in the video. QUALITY=smooth picks another quality.
const { launch, openPage, finish, sleep } = require('./launch');

const FLASHES = Number(process.env.FLASHES || 30);
const { badNetwork } = require('./bad-network');
// NET="mbps,rtt,loss" for example NET=5,60,0.02 imitates a 5 Mbps line with 60 ms delay and 2% loss.
const NET = process.env.NET?.split(',').map(Number);

finish(async () => {
  const [host, viewer] = await Promise.all([launch(9361, process.argv[2]), launch(9362, process.argv[2])]);
  await Promise.all([host.until('state.online', 'host online'), viewer.until('state.online', 'viewer online')]);
  if (NET) await badNetwork(host, viewer, { mbps: NET[0], rtt: NET[1], loss: NET[2] });
  const id = await host.run('state.cfg.id');
  const password = await host.run(`$('mypw').textContent`);
  await viewer.run(`$('screen').muted = true; $('qual').value = '${process.env.QUALITY || 'balanced'}'; $('rid').value = '${id}';
    $('form').requestSubmit(); $('rpw').value = '${password}'; $('pwform').requestSubmit()`);
  await viewer.until(`$('screen').videoWidth > 0`, 'video');
  await sleep(5000);

  // A moving colour next to the flash keeps the video running at full speed.
  const bar = await openPage(9361, 'bar.html');
  await bar.run(`document.body.innerHTML = '<div id=flash style="position:fixed;inset:0 60px 0 0;background:#000"></div><div id=moving style="position:fixed;right:0;top:0;width:60px;height:44px"></div>';
    let hue = 0; (function draw() { moving.style.background = 'hsl(' + (hue += 9) + ',90%,50%)'; requestAnimationFrame(draw); })(); 1`);
  // HEAVY=1 adds a large scrolling text, like someone reading a long page.
  if (process.env.HEAVY) {
    const bounds = await bar.run(
      `window.resizeTo(1000, 640); window.moveTo(screen.width / 2 - 500, 0); new Promise(r => setTimeout(() => r([innerWidth, innerHeight]), 500))`,
    );
    console.log('scrolling area', bounds.join('x'));
    await bar.run(`flash.style.bottom = 'auto'; flash.style.height = '44px'; const text = document.createElement('div');
      text.style.cssText = 'position:fixed;inset:44px 0 0 0;overflow:hidden;background:#fff;color:#111;font:14px Segoe UI';
      text.innerHTML = '<div id=page>' + Array.from({ length: 400 }, (_, i) => '<p style="color:hsl(' + i * 37 + ',70%,30%)">' + Math.random().toString(36).repeat(18) + '</p>').join('') + '</div>';
      document.body.append(text); let y = 0; (function scroll() { page.style.transform = 'translateY(' + -(y = (y + 14) % 12000) + 'px)'; requestAnimationFrame(scroll); })(); 1`);
  }
  await sleep(900);
  // The bar sits at the top centre of the screen.
  await viewer.run(`(() => {
    const video = $('screen'), scale = video.videoWidth / screen.width;
    const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    window.seen = []; let last = null;
    (function look() {
      c.drawImage(video, video.videoWidth / 2 - 100 * scale, 20 * scale, 4, 4, 0, 0, 1, 1);
      const white = c.getImageData(0, 0, 1, 1).data[1] > 128;
      if (last !== null && white !== last) seen.push([white, Date.now()]);
      last = white; video.requestVideoFrameCallback(look);
    })();
  })()`);
  const frames = () => viewer.run(`$('screen').getVideoPlaybackQuality().totalVideoFrames`);
  const [firstFrame, start] = [await frames(), Date.now()];
  const sent = await bar.run(`(async () => { const out = []; for (let i = 0; i < ${FLASHES}; i++) {
    const white = i % 2 === 0; await new Promise(requestAnimationFrame); flash.style.background = white ? '#fff' : '#000';
    out.push([white, Date.now()]); await new Promise(r => setTimeout(r, 330 + Math.random() * 60)); } return out; })()`);
  await sleep(600);
  const fps = ((await frames()) - firstFrame) / ((Date.now() - start) / 1000);
  const seen = await viewer.run('seen');
  const delays = sent
    .map(
      ([white, at], i) => seen.find(([w, t]) => w === white && t >= at && t < (sent[i + 2]?.[1] ?? Infinity))?.[1] - at,
    )
    .filter(ms => ms >= 0)
    .sort((a, b) => a - b);
  if (delays.length < FLASHES / 2) throw new Error(`only ${delays.length} flashes seen`);
  console.log('stages', await stages(host, viewer));
  const clicks = await clickDelays(host, viewer);
  const sender = await host.run(`(async () => { const all = [...(await state.session.pc.getStats()).values()];
    const r = all.find(r => r.type === 'outbound-rtp' && r.kind === 'video'), p = all.find(r => r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded');
    return [r.encoderImplementation?.slice(0, 40), r.frameWidth + ' px', Math.round(r.totalEncodeTime / r.framesEncoded * 1000) + ' ms/frame', 'limit ' + r.qualityLimitationReason,
      Math.round(r.targetBitrate / 1000) + ' kbps', 'rtt ' + Math.round(p.currentRoundTripTime * 1000)].join(' | '); })()`);
  const percent = p => clicks[Math.floor((clicks.length - 1) * p)];
  console.log(`clicks median ${percent(0.5)} ms, slowest 10% ${percent(0.9)} ms, worst ${percent(1)} ms`);
  console.log(sender);
  console.log(
    `delay median ${delays[delays.length >> 1]} ms, worst ${delays.at(-1)} ms, ${delays.length}/${FLASHES} seen, ${fps.toFixed(0)} fps`,
  );
});

// How long a click takes to arrive while the pointer keeps moving. Control is off, so nothing here is really clicked.
async function clickDelays(host, viewer) {
  await host.run(`$('allow').checked = false; window.arrived = {}; for (const c of [state.session.ctl, state.session.moveIn].filter(Boolean))
    c.addEventListener('message', e => { try { const m = JSON.parse(e.data); if (m.t === 'btn' && m.d) arrived[m.n] ??= Date.now(); } catch {} }); 1`);
  const sent = await viewer.run(`(async () => { const v = $('screen'), r = v.getBoundingClientRect(), out = [];
    const at = i => ({ clientX: r.left + r.width / 2 + i % 90, clientY: r.top + r.height / 2, button: 0, bubbles: true, cancelable: true });
    const original = JSON.stringify;
    for (let i = 0; i < 60; i++) {
      for (let k = 0; k < 6; k++) { v.dispatchEvent(new PointerEvent('pointermove', at(i + k))); await new Promise(r => setTimeout(r, 16)); }
      const time = Date.now(); let seq;
      JSON.stringify = (m, ...a) => { if (m?.t === 'btn') seq = m.n; return original(m, ...a); };
      v.dispatchEvent(new MouseEvent('mousedown', at(i))); JSON.stringify = original; out.push([seq, time]);
      await new Promise(r => setTimeout(r, 30)); v.dispatchEvent(new MouseEvent('mouseup', at(i)));
    } return out; })()`);
  await sleep(2500);
  const arrived = await host.run('arrived');
  return sent.map(([n, time]) => (arrived[n] ?? Infinity) - time).sort((a, b) => a - b);
}

// Average time per frame in each stage during the last seconds, in ms.
async function stages(host, viewer) {
  const read = (page, type) =>
    page.run(
      `state.session.pc.getStats().then(all => [...all.values()].find(r => r.type === '${type}' && r.kind === 'video'))`,
    );
  const [out1, in1] = await Promise.all([read(host, 'outbound-rtp'), read(viewer, 'inbound-rtp')]);
  await sleep(3000);
  const [out2, in2] = await Promise.all([read(host, 'outbound-rtp'), read(viewer, 'inbound-rtp')]);
  const each = (a, b, total, count) => Math.round(((b[total] - a[total]) / Math.max(1, b[count] - a[count])) * 1000);
  return JSON.stringify({
    encode: each(out1, out2, 'totalEncodeTime', 'framesEncoded'),
    waitToSend: each(out1, out2, 'totalPacketSendDelay', 'packetsSent'),
    arriveWholeFrame: each(in1, in2, 'totalAssemblyTime', 'framesAssembledFromMultiplePackets'),
    buffer: each(in1, in2, 'jitterBufferDelay', 'jitterBufferEmittedCount'),
    receiveToShow: each(in1, in2, 'totalProcessingDelay', 'framesDecoded'),
    decode: each(in1, in2, 'totalDecodeTime', 'framesDecoded'),
    fps: Math.round((out2.framesEncoded - out1.framesEncoded) / 3),
    frameKB: Math.round(
      (out2.bytesSent - out1.bytesSent) / Math.max(1, out2.framesEncoded - out1.framesEncoded) / 1000,
    ),
    keyFrames: out2.keyFramesEncoded,
    dropped: in2.framesDropped - in1.framesDropped,
    repaired: in2.nackCount - in1.nackCount,
  });
}
