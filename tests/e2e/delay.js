// Screen-to-screen delay between two copies on this computer: the host flashes its top bar and the viewer
// times when the flash shows in the video. QUALITY=smooth picks another quality.
const { launch, openPage, finish, sleep } = require('./launch');

const FLASHES = 30;

finish(async () => {
  const [host, viewer] = await Promise.all([launch(9361, process.argv[2]), launch(9362, process.argv[2])]);
  await Promise.all([host.until('state.online', 'host online'), viewer.until('state.online', 'viewer online')]);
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
    .map(([white, at]) => seen.find(([w, t]) => w === white && t >= at && t < at + 380)?.[1] - at)
    .filter(ms => ms >= 0)
    .sort((a, b) => a - b);
  if (delays.length < FLASHES / 2) throw new Error(`only ${delays.length} flashes seen`);
  console.log(
    `delay median ${delays[delays.length >> 1]} ms, worst ${delays.at(-1)} ms, ${delays.length}/${FLASHES} seen, ${fps.toFixed(0)} fps`,
  );
});
