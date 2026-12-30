// The host's side of the picture: capture, quality and performance numbers.
import { state, tell } from './state.js';
import { readStats } from './stats.js';

const LOG_EVERY_MS = 5000;
const START_KBPS = 2500; // start near full quality instead of ramping up from a blurry picture

// Upper limits; WebRTC goes lower by itself on a slower line. The default must leave room on a 10 Mbps line.
const QUALITY = {
  balanced: { hint: 'motion', bitrate: 6e6, fps: 60, scale: 1 },
  sharp: { hint: 'detail', bitrate: 8e6, fps: 30, scale: 1 },
  smooth: { hint: 'motion', bitrate: 10e6, fps: 60, scale: 1 },
  low: { hint: 'motion', bitrate: 7e5, fps: 15, scale: 1.5 },
};

export async function shareScreen(session, source) {
  if (!source) return tell(session, { t: 'note', text: 'No screen found on that PC.' });
  const stream = await capture(source, !session.video && !state.cfg.mac);
  if (state.session !== session) return stream.getTracks().forEach(track => track.stop());
  await api.release();
  await api.shareDisplay(source.display);
  const [track] = stream.getVideoTracks();
  if (session.video) {
    session.video.track?.stop();
    await session.video.replaceTrack(track);
  } else await startSending(session, stream, track);
  await applyQuality(session);
  clearInterval(session.statTimer);
  session.statTimer = setInterval(() => logPerformance(session), LOG_EVERY_MS);
}

async function capture(source, withSound) {
  const desktop = { chromeMediaSource: 'desktop' };
  const video = {
    mandatory: { ...desktop, chromeMediaSourceId: source.id, maxFrameRate: 60, maxWidth: 3840, maxHeight: 2160 },
  };
  const get = audio => navigator.mediaDevices.getUserMedia({ audio, video });
  if (!withSound) return get(false);
  return get({ mandatory: desktop }).catch(() => get(false)); // no sound device is fine
}

async function startSending(session, stream, track) {
  session.video = session.pc.addTrack(track, stream);
  const [sound] = stream.getAudioTracks();
  if (sound) session.audio = session.pc.addTrack(sound, new MediaStream()); // separate stream: video must not wait for sound
  preferH264(session);
  await session.pc.setLocalDescription();
  tell(session, { t: 'sdp', d: session.pc.localDescription.toJSON() });
}

// H.264 can use the graphics chip.
function preferH264(session) {
  const rank = codec => (/h264/i.test(codec.mimeType) ? 0 : 1);
  const codecs = RTCRtpSender.getCapabilities('video').codecs.sort((a, b) => rank(a) - rank(b));
  session.pc
    .getTransceivers()
    .find(t => t.sender === session.video)
    .setCodecPreferences(codecs);
}

export function withStartBitrate(session, sdp) {
  if (session.role !== 'host' || session.quality === 'low') return sdp;
  return sdp.replace(
    /^(a=fmtp:\d+ .*packetization-mode.*)$/gm,
    line => `${line.trimEnd()};x-google-start-bitrate=${START_KBPS}`,
  );
}

export async function applyQuality(session) {
  if (!session.video) return;
  const quality = Object.hasOwn(QUALITY, session.quality) ? QUALITY[session.quality] : QUALITY.balanced;
  session.video.track.contentHint = quality.hint;
  const params = session.video.getParameters();
  if (!params.encodings?.length) return;
  Object.assign(params.encodings[0], {
    maxBitrate: quality.bitrate,
    maxFramerate: quality.fps,
    scaleResolutionDownBy: quality.scale,
    priority: 'high',
    networkPriority: 'high',
  });
  // On a tight line get softer, not slower, except when sharp text was asked for.
  params.degradationPreference = session.quality === 'sharp' ? 'maintain-resolution' : 'maintain-framerate';
  await session.video.setParameters(params).catch(console.error);
}

async function logPerformance(session) {
  const { all, pair, find } = await readStats(session);
  const out = find('outbound-rtp');
  if (state.session !== session || !out) return;
  const last = session.lastStats;
  session.lastStats = out;
  if (!last) return;
  const seconds = (out.timestamp - last.timestamp) / 1000;
  const frames = out.framesEncoded - last.framesEncoded;
  const encodeMs = ((out.totalEncodeTime - last.totalEncodeTime) / Math.max(1, frames)) * 1000;
  const mbps = ((out.bytesSent - last.bytesSent) * 8e-6) / seconds;
  const lost = (find('remote-inbound-rtp')?.fractionLost || 0) * 100;
  api.log(
    [
      session.quality,
      `${out.frameWidth}x${out.frameHeight}`,
      `fps=${(frames / seconds).toFixed(0)}`,
      `mbps=${mbps.toFixed(1)}`,
      `rtt=${Math.round((pair?.currentRoundTripTime || 0) * 1000)}ms`,
      `lost=${lost.toFixed(1)}%`,
      `room=${((pair?.availableOutgoingBitrate || 0) / 1e6).toFixed(1)}mbps`,
      `encode=${encodeMs.toFixed(0)}ms`,
      `chip=${!!out.powerEfficientEncoder}`,
      `limit=${out.qualityLimitationReason}`,
      `route=${all.find(r => r.id === pair?.localCandidateId)?.candidateType}`,
    ].join(' '),
  );
}
