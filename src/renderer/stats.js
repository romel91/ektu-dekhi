// Live numbers in the bar above the other computer's screen.
import { $ } from './dom.js';
import { state } from './state.js';

const EVERY_MS = 2000;

export async function readStats(session) {
  const all = [...(await session.pc.getStats()).values()];
  return {
    all,
    pair: all.find(r => r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded'),
    find: type => all.find(r => r.type === type && r.kind === 'video'),
  };
}

// ms = network round trip, lost = share of packets lost
export function rate(ms, lost) {
  if (ms > 200 || lost > 0.05) return { dot: 'poor', text: 'Poor connection: try Slow internet' };
  if (ms > 90 || lost > 0.015) return { dot: '', text: 'Fair connection' };
  return { dot: 'on', text: 'Good connection' };
}

export function showStats(session) {
  let last;
  $('stat').textContent = '';
  session.statTimer = setInterval(async () => {
    const { pair, find } = await readStats(session);
    const video = find('inbound-rtp');
    if (state.session !== session || !video || session.lostSince) return;
    if (last) {
      const seconds = (video.timestamp - last.timestamp) / 1000;
      const ms = (pair?.currentRoundTripTime || 0) * 1000;
      const lost = Math.max(0, video.packetsLost - last.packetsLost);
      const received = video.packetsReceived - last.packetsReceived;
      const { dot, text } = rate(ms, lost / Math.max(1, lost + received));
      $('qdot').className = `dot ${dot}`;
      $('qdot').title = text;
      const fps = Math.round((video.framesDecoded - last.framesDecoded) / seconds);
      const mbps = ((video.bytesReceived - last.bytesReceived) * 8e-6) / seconds;
      $('stat').textContent = `${fps} fps, ${Math.round(ms)} ms network, ${mbps.toFixed(1)} Mbps`;
    }
    last = video;
  }, EVERY_MS);
}
