// The one place for state that several modules share.
export const state = {
  cfg: null, // settings from the main process, see settings() in src/main/ipc.js
  online: false, // connected to the signalling server
  session: null, // one session at a time
  sessionKey: null, // promise of the key derived from the one-time password
  permKey: '', // key derived from the fixed password, '' when there is none
  saved: [], // saved computers
  shareClipboard: true,
};

export const isViewing = () => state.session?.role === 'viewer' && state.session.authed;

// Sends a message to the other computer over the reliable control channel.
export function tell(session, message) {
  if (session.ctl?.readyState === 'open') session.ctl.send(JSON.stringify(message));
}
