/**
 * Peer-to-Peer 1v1 Multiplayer Netcode via PeerJS (WebRTC DataChannels).
 * Works directly on static hosting (GitHub Pages / Netlify / localhost) with zero backend server.
 */

const ROOM_PREFIX = 'echo1v1-duel-';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `ECHO-${code}`;
}

export function normalizeRoomCode(raw) {
  const cleaned = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  return cleaned.startsWith('ECHO-') ? cleaned : `ECHO-${cleaned}`;
}

export class P2PClient {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.peer = null;
    this.conn = null;
    this.role = null; // 'host' | 'guest'
    this.roomCode = null;
    this.connected = false;
    this.pingMs = null;
    this._pingInterval = null;
    this._destroyed = false;
  }

  _requirePeerJS() {
    if (typeof window.Peer !== 'function') {
      throw new Error('PeerJS library failed to load.');
    }
  }

  hostRoom(code = generateRoomCode()) {
    this.disconnect();
    this._requirePeerJS();
    this._destroyed = false;
    this.role = 'host';
    this.roomCode = normalizeRoomCode(code);
    const peerId = ROOM_PREFIX + this.roomCode.toLowerCase();

    this.cb.onStatus?.('Opening room on signaling network...', 'connecting');

    this.peer = new window.Peer(peerId, {
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });

    this.peer.on('open', () => {
      if (this._destroyed) return;
      this.cb.onRoomHosted?.(this.roomCode);
      this.cb.onStatus?.('Waiting for your friend to join...', 'waiting');
    });

    this.peer.on('connection', (conn) => {
      if (this._destroyed) return;
      if (this.conn && this.connected) {
        conn.close(); // 1v1 room already full
        return;
      }
      this._attachConnection(conn);
    });

    this.peer.on('error', (err) => {
      if (this._destroyed) return;
      if (err.type === 'unavailable-id') {
        // Collision on room code — retry with fresh code
        this.hostRoom(generateRoomCode());
        return;
      }
      this.cb.onError?.(this._friendlyError(err));
    });
  }

  joinRoom(code) {
    this.disconnect();
    this._requirePeerJS();
    const norm = normalizeRoomCode(code);
    if (!norm) {
      this.cb.onError?.('Please enter a valid room code (e.g. ECHO-4821).');
      return;
    }

    this._destroyed = false;
    this.role = 'guest';
    this.roomCode = norm;
    const hostPeerId = ROOM_PREFIX + norm.toLowerCase();

    this.cb.onStatus?.(`Connecting to room ${norm}...`, 'connecting');

    this.peer = new window.Peer(undefined, {
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });

    this.peer.on('open', () => {
      if (this._destroyed) return;
      const conn = this.peer.connect(hostPeerId, {
        reliable: true,
        serialization: 'json',
      });
      this._attachConnection(conn);
    });

    this.peer.on('error', (err) => {
      if (this._destroyed) return;
      this.cb.onError?.(this._friendlyError(err));
    });
  }

  _attachConnection(conn) {
    this.conn = conn;

    const onOpen = () => {
      if (this._destroyed || this.connected) return;
      this.connected = true;
      this._startPingLoop();
      this.cb.onConnected?.(this.role, this.roomCode);
    };

    if (conn.open) onOpen();
    conn.on('open', onOpen);

    conn.on('data', (msg) => {
      if (this._destroyed || !msg || typeof msg !== 'object') return;
      if (msg.t === 'ping') {
        this.send({ t: 'pong', ts: msg.ts });
        return;
      }
      if (msg.t === 'pong') {
        const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
        this.pingMs = this.pingMs === null ? rtt : Math.round(this.pingMs * 0.65 + rtt * 0.35);
        this.cb.onPing?.(this.pingMs);
        return;
      }
      this.cb.onMessage?.(msg);
    });

    conn.on('close', () => {
      if (this._destroyed) return;
      const wasConnected = this.connected;
      this.connected = false;
      this._stopPingLoop();
      if (wasConnected) {
        this.cb.onDisconnected?.('Your friend disconnected from the duel.');
      }
    });

    conn.on('error', (err) => {
      if (this._destroyed) return;
      this.cb.onError?.(this._friendlyError(err));
    });
  }

  _startPingLoop() {
    this._stopPingLoop();
    this.send({ t: 'ping', ts: performance.now() });
    this._pingInterval = setInterval(() => {
      if (this.connected) {
        this.send({ t: 'ping', ts: performance.now() });
      }
    }, 1500);
  }

  _stopPingLoop() {
    if (this._pingInterval) {
      clearInterval(this._pingInterval);
      this._pingInterval = null;
    }
  }

  send(msg) {
    if (this.conn && this.connected) {
      try {
        this.conn.send(msg);
      } catch {
        // Ignore transient send errors during disconnect
      }
    }
  }

  disconnect() {
    this._destroyed = true;
    this.connected = false;
    this.pingMs = null;
    this._stopPingLoop();
    if (this.conn) {
      try { this.conn.close(); } catch {}
      this.conn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.role = null;
    this.roomCode = null;
  }

  _friendlyError(err) {
    const type = err?.type || '';
    if (type === 'peer-unavailable') return `Room ${this.roomCode} not found. Ask your friend to host a fresh link.`;
    if (type === 'network' || type === 'disconnected') return 'Network connection lost. Check your internet and try again.';
    if (type === 'browser-incompatible') return 'Your browser does not support WebRTC peer-to-peer connections.';
    return err?.message || 'Connection failed (your firewall/NAT may block direct P2P).';
  }
}
