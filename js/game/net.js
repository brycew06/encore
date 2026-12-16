// Peer-to-peer rooms over WebRTC using PeerJS (window.Peer from the script tag).
// The host's browser is the "server": everyone connects to it directly.

const PREFIX = 'encore-room-v1-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function makeCode() {
  let s = '';
  const r = crypto.getRandomValues(new Uint8Array(5));
  for (const b of r) s += ALPHABET[b % ALPHABET.length];
  return s;
}
export const cleanCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

function requirePeer() {
  if (!window.Peer) throw new Error("Couldn't load the multiplayer library. Check your connection and refresh.");
  return window.Peer;
}

export function createHost({ onMessage, onLeave }) {
  const Peer = requirePeer();
  const conns = new Map();
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const open = () => {
      const code = makeCode();
      const peer = new Peer(PREFIX + code);
      let opened = false;
      peer.on('open', () => {
        opened = true;
        resolve({
          code, id: peer.id,
          send(to, msg) { const c = conns.get(to); if (c?.open) c.send(msg); },
          close() { peer.destroy(); },
        });
      });
      peer.on('connection', conn => {
        conn.on('open', () => conns.set(conn.peer, conn));
        conn.on('data', d => onMessage(conn.peer, d));
        conn.on('close', () => { conns.delete(conn.peer); onLeave(conn.peer); });
        conn.on('error', () => { conns.delete(conn.peer); onLeave(conn.peer); });
      });
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
      peer.on('error', e => {
        if (!opened && e.type === 'unavailable-id' && ++attempts < 5) { peer.destroy(); open(); }
        else if (!opened) reject(new Error('Could not open a room (' + e.type + ').'));
        else console.warn('peer error', e.type);
      });
    };
    open();
  });
}

export function joinRoom(code, { onMessage, onClose }) {
  const Peer = requirePeer();
  return new Promise((resolve, reject) => {
    const peer = new Peer();
    let settled = false;
    const fail = msg => { if (!settled) { settled = true; peer.destroy(); reject(new Error(msg)); } };
    const timer = setTimeout(() => fail('Took too long to connect. Check the code and try again.'), 15000);
    peer.on('open', () => {
      const conn = peer.connect(PREFIX + cleanCode(code), { reliable: true });
      conn.on('open', () => {
        clearTimeout(timer); settled = true;
        resolve({ id: peer.id, send: m => conn.open && conn.send(m), close: () => peer.destroy() });
      });
      conn.on('data', onMessage);
      conn.on('close', () => { if (settled) onClose(); });
    });
    peer.on('error', e => {
      clearTimeout(timer);
      if (e.type === 'peer-unavailable') fail('No room with that code. It may have closed.');
      else if (!settled) fail('Connection failed (' + e.type + ').');
      else onClose();
    });
  });
}
