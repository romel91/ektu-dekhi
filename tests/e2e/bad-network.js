// Puts a slow, lossy network between two copies of the app on this computer.
// All traffic goes through a small UDP relay that delays, drops and limits it in both directions.
const dgram = require('dgram');
const os = require('os');

const address = () =>
  Object.entries(os.networkInterfaces())
    .filter(([name]) => !/vEthernet|WSL|Loopback/i.test(name))
    .flatMap(([, list]) => list)
    .find(a => a.family === 'IPv4' && !a.internal).address;

// mbps: line speed, rtt: extra round trip in ms, loss: share of packets lost, queue: ms of data the router holds
async function badNetwork(host, viewer, { mbps, rtt, loss, queue = 250 }) {
  const ip = address();
  const bind = () =>
    new Promise(resolve => {
      const s = dgram.createSocket('udp4');
      s.bind(0, ip, () => resolve(s));
    });
  const [toHost, toViewer] = [await bind(), await bind()];
  let hostAt = null;
  let viewerAt = null;
  const free = [0, 0];
  const pass = (direction, socket, data, target) => {
    if (!target || Math.random() < loss) return;
    const now = performance.now();
    const start = Math.max(now, free[direction]);
    if (start - now > queue) return; // the router's queue is full
    free[direction] = start + (data.length * 8) / (mbps * 1000);
    setTimeout(() => socket.send(data, target.port, target.address), free[direction] - now + rtt / 2);
  };
  toViewer.on('message', (data, from) => {
    viewerAt = from;
    pass(0, toHost, data, hostAt);
  });
  toHost.on('message', (data, from) => {
    hostAt = from;
    pass(1, toViewer, data, viewerAt);
  });

  // The viewer only learns the relay's address; the host learns nothing and answers whoever calls.
  const strip = `(() => { const set = RTCPeerConnection.prototype.setRemoteDescription;
    RTCPeerConnection.prototype.setRemoteDescription = function (d) {
      return set.call(this, { type: d.type, sdp: d.sdp.replace(/^a=candidate.*\\r\\n/gm, '') }); }; })(); 1`;
  await host.run(strip);
  await viewer.run(strip);
  await host.run(`RTCPeerConnection.prototype.addIceCandidate = async () => {}; 1`);
  await viewer.run(`(() => { const add = RTCPeerConnection.prototype.addIceCandidate; window.hostPorts = [];
    RTCPeerConnection.prototype.addIceCandidate = function (c) {
      const p = c.candidate.split(' ');
      if (p[2]?.toLowerCase() !== 'udp' || p[7] !== 'host') return Promise.resolve();
      hostPorts.push([p[4], +p[5]]);
      if (hostPorts.length > 1 && p[4] !== '${ip}') return Promise.resolve();
      p[4] = '${ip}'; p[5] = '${toViewer.address().port}';
      return add.call(this, { ...c, candidate: p.join(' ') });
    }; })(); 1`);
  const learn = setInterval(async () => {
    const ports = await viewer.run('hostPorts').catch(() => []);
    const own = ports.find(([a]) => a === ip) || ports[0];
    if (own && !hostAt) hostAt = { address: ip, port: own[1] };
  }, 100);
  return () => {
    clearInterval(learn);
    toHost.close();
    toViewer.close();
  };
}

module.exports = { badNetwork };
