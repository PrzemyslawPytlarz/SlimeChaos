import Peer, { PeerOptions } from 'peerjs';
import {
  DEFAULT_RTC_CONFIG,
  NetDataChannelLike,
  NetPeerLike,
  PeerFactory,
} from './NetProtocol';

type BcPacket =
  | { kind: 'SYN'; from: string; connId: string; reliable: boolean; metadata?: unknown }
  | { kind: 'SYN_ACK'; to: string; connId: string }
  | { kind: 'DATA'; to: string; connId: string; payload: unknown }
  | { kind: 'CLOSE'; to: string; connId: string };

/**
 * Builds WebRTC ICE config with 3 fast STUN servers (<= 4 total to avoid Firefox slowdown warnings)
 * plus optional user-provided TURN server via VITE_TURN_URL or localStorage('ccp_custom_turn').
 */
function buildRtcConfig(): RTCConfiguration {
  const servers: RTCIceServer[] = [...(DEFAULT_RTC_CONFIG.iceServers ?? [])];

  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  if (env?.VITE_TURN_URL) {
    servers.push({
      urls: env.VITE_TURN_URL,
      username: env.VITE_TURN_USERNAME || undefined,
      credential: env.VITE_TURN_CREDENTIAL || undefined,
    });
  } else if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem('ccp_custom_turn');
      if (raw) {
        const parsed = JSON.parse(raw) as RTCIceServer;
        if (parsed && parsed.urls) servers.push(parsed);
      }
    } catch {
      // Ignore malformed custom TURN JSON
    }
  }

  return { iceServers: servers.slice(0, 4) };
}

/**
 * Builds PeerJS signaling options. Uses default PeerJS Cloud (0.peerjs.com) unless
 * custom server coordinates are provided via VITE_PEER_HOST or localStorage('ccp_peer_server').
 */
function buildPeerOptions(): PeerOptions {
  const opts: PeerOptions = {
    debug: 0,
    config: buildRtcConfig(),
  };

  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  if (env?.VITE_PEER_HOST) {
    opts.host = env.VITE_PEER_HOST;
    if (env.VITE_PEER_PORT) opts.port = Number(env.VITE_PEER_PORT);
    if (env.VITE_PEER_PATH) opts.path = env.VITE_PEER_PATH;
    if (env.VITE_PEER_SECURE !== undefined) opts.secure = env.VITE_PEER_SECURE !== 'false';
    return opts;
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem('ccp_peer_server');
      if (raw) {
        const parsed = JSON.parse(raw) as {
          host?: string;
          port?: number;
          path?: string;
          secure?: boolean;
          key?: string;
        };
        if (parsed && parsed.host) {
          opts.host = parsed.host;
          if (parsed.port) opts.port = parsed.port;
          if (parsed.path) opts.path = parsed.path;
          if (typeof parsed.secure === 'boolean') opts.secure = parsed.secure;
          if (parsed.key) opts.key = parsed.key;
        }
      }
    } catch {
      // Ignore malformed custom server config
    }
  }

  return opts;
}

class BroadcastDataChannel implements NetDataChannelLike {
  public open = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private handlers: Record<string, Array<(arg?: any) => void>> = {};

  constructor(
    public readonly peer: string,
    public readonly reliable: boolean,
    public readonly metadata: unknown,
    private readonly bc: BroadcastChannel,
    private readonly connId: string
  ) {}

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public on(event: 'open' | 'data' | 'close' | 'error', cb: (arg?: any) => void): void {
    (this.handlers[event] ??= []).push(cb);
  }

  public emit(event: string, arg?: unknown): void {
    for (const cb of this.handlers[event] ?? []) cb(arg);
  }

  public markOpen(): void {
    if (this.open) return;
    this.open = true;
    this.emit('open');
  }

  public send(data: unknown): void {
    if (!this.open) return;
    const pkt: BcPacket = { kind: 'DATA', to: this.peer, connId: this.connId, payload: data };
    try {
      this.bc.postMessage(pkt);
    } catch {
      // Channel already closed
    }
  }

  public close(): void {
    if (!this.open) return;
    this.open = false;
    try {
      const pkt: BcPacket = { kind: 'CLOSE', to: this.peer, connId: this.connId };
      this.bc.postMessage(pkt);
    } catch {
      // Channel already closed
    }
    this.emit('close');
  }
}

/**
 * Resilient Hybrid Peer wrapper:
 * - Same-browser tabs connect in <5ms via BroadcastChannel WITHOUT ever blocking on 0.peerjs.com!
 *   (Clients don't even open a PeerJS WebSocket when Host is found in another tab of the same browser.)
 * - Cross-device / internet players (PC <-> PC, PC <-> Phone) connect via PeerJS WebRTC P2P.
 * - If 0.peerjs.com is temporarily unreachable, Host remains cleanly online for local tabs
 *   without infinite reconnect spam and exposes retryCloud() for one-click cloud retry.
 */
class HybridBrowserPeer implements NetPeerLike {
  public destroyed = false;
  public cloudConnected = false;

  private innerPeer: Peer | null = null;
  private innerPeerOpen = false;
  private pendingCloudDials: Array<() => void> = [];
  private readonly requestedPeerId?: string;
  private readonly localPeerId: string;
  private openEmitted = false;
  private hostLocalReadyTimer: ReturnType<typeof setTimeout> | null = null;
  private hostBc: BroadcastChannel | null = null;
  private hostLocalConns: Map<string, BroadcastDataChannel> = new Map();
  private clientBcs: BroadcastChannel[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private handlers: Record<string, Array<(arg?: any) => void>> = {};

  constructor(requestedPeerId?: string) {
    this.requestedPeerId = requestedPeerId;
    this.localPeerId =
      requestedPeerId || `local-${Math.random().toString(36).slice(2, 10)}`;

    if (requestedPeerId) {
      // HOST MODE: attach BroadcastChannel IMMEDIATELY so same-browser tabs work in 0ms
      // even if 0.peerjs.com is slow or offline!
      this.attachHostBroadcastChannel(requestedPeerId);
      this.startHostCloudPeer(requestedPeerId);

      // Guarantee Host Lobby opens within 1.5s even if 0.peerjs.com is unresponsive
      this.hostLocalReadyTimer = setTimeout(() => {
        this.hostLocalReadyTimer = null;
        if (!this.destroyed && !this.openEmitted) {
          this.openEmitted = true;
          this.emit('open', this.localPeerId);
        }
      }, 1500);
    } else if (typeof BroadcastChannel !== 'undefined') {
      // CLIENT MODE (with BroadcastChannel): emit 'open' immediately so connect() probes
      // same-browser tabs first; PeerJS WebSocket is only opened lazily if no local tab answers!
      queueMicrotask(() => {
        if (!this.destroyed && !this.openEmitted) {
          this.openEmitted = true;
          this.emit('open', this.localPeerId);
        }
      });
    } else {
      // CLIENT MODE (no BroadcastChannel): open PeerJS immediately
      this.ensureClientCloudPeer();
    }
  }

  public get id(): string {
    return this.innerPeer?.id || this.localPeerId;
  }

  public retryCloud(): void {
    if (this.destroyed || !this.requestedPeerId) return;
    this.startHostCloudPeer(this.requestedPeerId);
  }

  private destroyInnerPeer(): void {
    if (!this.innerPeer) return;
    const old = this.innerPeer;
    this.innerPeer = null;
    this.innerPeerOpen = false;
    this.cloudConnected = false;
    try {
      old.destroy();
    } catch {
      // Ignore teardown errors
    }
  }

  private startHostCloudPeer(roomPeerId: string): void {
    this.destroyInnerPeer();
    const opts = buildPeerOptions();
    let peer: Peer;
    try {
      peer = new Peer(roomPeerId, opts);
    } catch {
      this.cloudConnected = false;
      if (!this.openEmitted) {
        this.openEmitted = true;
        queueMicrotask(() => {
          if (!this.destroyed) this.emit('open', this.localPeerId);
        });
      }
      return;
    }

    this.innerPeer = peer;

    peer.on('open', (id) => {
      if (this.destroyed || this.innerPeer !== peer) return;
      this.innerPeerOpen = true;
      this.cloudConnected = true;
      if (this.hostLocalReadyTimer) {
        clearTimeout(this.hostLocalReadyTimer);
        this.hostLocalReadyTimer = null;
      }
      this.openEmitted = true;
      this.emit('open', id);
    });

    peer.on('connection', (conn) => {
      if (!this.destroyed && this.innerPeer === peer) {
        this.emit('connection', conn);
      }
    });

    peer.on('error', (err) => {
      if (this.destroyed || this.innerPeer !== peer) return;
      const errType = (err as { type?: string } | null)?.type ?? '';
      if (errType === 'unavailable-id') {
        // Room code already taken on PeerJS cloud -> let NetworkHost pick a fresh code
        this.emit('error', err);
        return;
      }

      // Signaling outage (network / server-error / socket-error / socket-closed):
      // Destroy failed cloud socket cleanly so PeerJS does NOT spam retries,
      // while keeping the Host room alive for same-browser BroadcastChannel tabs!
      this.destroyInnerPeer();
      if (this.hostLocalReadyTimer) {
        clearTimeout(this.hostLocalReadyTimer);
        this.hostLocalReadyTimer = null;
      }
      if (!this.openEmitted) {
        this.openEmitted = true;
        this.emit('open', this.localPeerId);
      }
      this.emit('disconnected');
    });

    peer.on('disconnected', () => {
      if (this.destroyed || this.innerPeer !== peer) return;
      this.cloudConnected = false;
      this.emit('disconnected');
    });
  }

  private ensureClientCloudPeer(): void {
    if (this.destroyed || this.innerPeer) return;
    const opts = buildPeerOptions();
    let peer: Peer;
    try {
      peer = new Peer(opts);
    } catch (err) {
      this.emit('error', err);
      return;
    }
    this.innerPeer = peer;

    peer.on('open', (id) => {
      if (this.destroyed || this.innerPeer !== peer) return;
      this.innerPeerOpen = true;
      this.cloudConnected = true;
      if (!this.openEmitted) {
        this.openEmitted = true;
        this.emit('open', id);
      }
      const queued = this.pendingCloudDials;
      this.pendingCloudDials = [];
      for (const fn of queued) fn();
    });

    peer.on('error', (err) => {
      if (this.destroyed || this.innerPeer !== peer) return;
      this.pendingCloudDials = [];
      this.emit('error', err);
    });

    peer.on('disconnected', () => {
      if (this.destroyed || this.innerPeer !== peer) return;
      this.cloudConnected = false;
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public on(event: string, cb: (arg?: any) => void): void {
    (this.handlers[event] ??= []).push(cb);
  }

  private emit(event: string, arg?: unknown): void {
    for (const cb of this.handlers[event] ?? []) cb(arg);
  }

  private attachHostBroadcastChannel(roomPeerId: string): void {
    if (typeof BroadcastChannel === 'undefined' || this.hostBc) return;
    const bc = new BroadcastChannel(`ccp-local-${roomPeerId}`);
    this.hostBc = bc;

    bc.onmessage = (ev: MessageEvent<BcPacket>) => {
      if (this.destroyed) return;
      const pkt = ev.data;
      if (!pkt || typeof pkt !== 'object') return;

      if (pkt.kind === 'SYN') {
        const ch = new BroadcastDataChannel(
          pkt.from,
          pkt.reliable,
          pkt.metadata,
          bc,
          pkt.connId
        );
        this.hostLocalConns.set(pkt.connId, ch);
        this.emit('connection', ch);
        ch.markOpen();
        const ack: BcPacket = { kind: 'SYN_ACK', to: pkt.from, connId: pkt.connId };
        try {
          bc.postMessage(ack);
        } catch {
          // Ignore closed channel
        }
      } else if (pkt.kind === 'DATA' && pkt.to === roomPeerId) {
        const ch = this.hostLocalConns.get(pkt.connId);
        ch?.emit('data', pkt.payload);
      } else if (pkt.kind === 'CLOSE' && pkt.to === roomPeerId) {
        const ch = this.hostLocalConns.get(pkt.connId);
        if (ch) {
          this.hostLocalConns.delete(pkt.connId);
          ch.open = false;
          ch.emit('close');
        }
      }
    };
  }

  public connect(
    targetPeerId: string,
    options?: { reliable?: boolean; metadata?: unknown; serialization?: string }
  ): NetDataChannelLike {
    const reliable = options?.reliable ?? true;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listeners: Record<string, Array<(arg?: any) => void>> = {};
    let activeImpl: NetDataChannelLike | null = null;
    let settled = false;
    let closedEarly = false;

    const bindImpl = (impl: NetDataChannelLike) => {
      if (closedEarly || this.destroyed) {
        impl.close();
        return;
      }
      activeImpl = impl;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const attach = impl.on.bind(impl) as (e: string, fn: (arg?: any) => void) => void;
      for (const ev of ['open', 'data', 'close', 'error'] as const) {
        for (const cb of listeners[ev] ?? []) {
          attach(ev, cb);
        }
      }
      if (impl.open) {
        for (const cb of listeners['open'] ?? []) cb();
      }
    };

    const dialViaCloudPeer = () => {
      if (closedEarly || this.destroyed) return;
      this.ensureClientCloudPeer();
      const doDial = () => {
        if (closedEarly || this.destroyed || !this.innerPeer) return;
        const rtcConn = this.innerPeer.connect(
          targetPeerId,
          options as Parameters<Peer['connect']>[1]
        ) as unknown as NetDataChannelLike;
        bindImpl(rtcConn);
      };
      if (this.innerPeerOpen && this.innerPeer) {
        doDial();
      } else {
        this.pendingCloudDials.push(doDial);
      }
    };

    // If BroadcastChannel is unavailable, connect directly via PeerJS WebRTC
    if (typeof BroadcastChannel === 'undefined') {
      const proxy = this.createProxyChannel(
        targetPeerId,
        reliable,
        options?.metadata,
        () => activeImpl,
        listeners,
        () => {
          closedEarly = true;
          settled = true;
        }
      );
      dialViaCloudPeer();
      return proxy;
    }

    // Probe same-browser tabs via BroadcastChannel for 45ms; if no local host replies,
    // lazily open PeerJS WebRTC over the internet without wasting extra handshake latency!
    const connId = `${this.localPeerId}-${Math.random().toString(36).slice(2, 9)}`;
    const bc = new BroadcastChannel(`ccp-local-${targetPeerId}`);
    this.clientBcs.push(bc);

    const proxy = this.createProxyChannel(
      targetPeerId,
      reliable,
      options?.metadata,
      () => activeImpl,
      listeners,
      () => {
        closedEarly = true;
        settled = true;
        try {
          bc.close();
        } catch {
          // Ignore
        }
      }
    );

    const localCh = new BroadcastDataChannel(
      targetPeerId,
      reliable,
      options?.metadata,
      bc,
      connId
    );

    const fallbackTimer = setTimeout(() => {
      if (settled || closedEarly || this.destroyed) return;
      settled = true;
      try {
        bc.close();
      } catch {
        // Ignore
      }
      dialViaCloudPeer();
    }, 45);

    bc.onmessage = (ev: MessageEvent<BcPacket>) => {
      const pkt = ev.data;
      if (!pkt || typeof pkt !== 'object' || pkt.connId !== connId) return;

      if (pkt.kind === 'SYN_ACK' && pkt.to === this.localPeerId && !settled) {
        settled = true;
        clearTimeout(fallbackTimer);
        bindImpl(localCh);
        localCh.markOpen();
      } else if (pkt.kind === 'DATA' && pkt.to === this.localPeerId) {
        localCh.emit('data', pkt.payload);
      } else if (pkt.kind === 'CLOSE' && pkt.to === this.localPeerId) {
        localCh.open = false;
        localCh.emit('close');
      }
    };

    const syn: BcPacket = {
      kind: 'SYN',
      from: this.localPeerId,
      connId,
      reliable,
      metadata: options?.metadata,
    };
    bc.postMessage(syn);

    return proxy;
  }

  private createProxyChannel(
    targetPeerId: string,
    reliable: boolean,
    metadata: unknown,
    getActiveImpl: () => NetDataChannelLike | null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    listeners: Record<string, Array<(arg?: any) => void>>,
    onClose: () => void
  ): NetDataChannelLike {
    return {
      peer: targetPeerId,
      get open() {
        const impl = getActiveImpl();
        return impl ? impl.open : false;
      },
      reliable,
      metadata,
      get dataChannel() {
        return getActiveImpl()?.dataChannel;
      },
      send(data: unknown) {
        getActiveImpl()?.send(data);
      },
      close() {
        onClose();
        getActiveImpl()?.close();
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      on(event: 'open' | 'data' | 'close' | 'error', cb: (arg?: any) => void) {
        (listeners[event] ??= []).push(cb);
        const impl = getActiveImpl();
        if (impl) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (impl.on as (e: string, fn: (arg?: any) => void) => void)(event, cb);
        }
      },
    };
  }

  public destroy(): void {
    this.destroyed = true;
    this.pendingCloudDials = [];
    if (this.hostLocalReadyTimer) {
      clearTimeout(this.hostLocalReadyTimer);
      this.hostLocalReadyTimer = null;
    }
    for (const ch of this.hostLocalConns.values()) {
      ch.close();
    }
    this.hostLocalConns.clear();
    if (this.hostBc) {
      try {
        this.hostBc.close();
      } catch {
        // Ignore
      }
      this.hostBc = null;
    }
    for (const bc of this.clientBcs) {
      try {
        bc.close();
      } catch {
        // Ignore
      }
    }
    this.clientBcs = [];
    this.destroyInnerPeer();
  }
}

export const createBrowserPeer: PeerFactory = (peerId?: string): NetPeerLike => {
  return new HybridBrowserPeer(peerId);
};
