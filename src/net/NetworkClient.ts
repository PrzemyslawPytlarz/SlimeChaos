import { SerializedCodexProfile } from '../core/CodexPreferences';
import {
  CosmeticHatId,
  EyeStyleId,
  getSavedUnlockedHats,
  sanitizeCosmeticHatId,
  sanitizeEyeStyleId,
  saveUnlockedHats,
} from '../core/cosmetics';
import { ClientKind, PlayerId } from '../core/types';
import { PlayerInputFrame } from '../player/InputProvider';
import {
  ClientToHostMessage,
  ControllerStatePayload,
  generateSessionToken,
  HostToClientMessage,
  LobbyWorldNetSnapshot,
  NetDataChannelLike,
  NetGameEvent,
  NetPeerLike,
  PeerFactory,
  roomCodeToPeerId,
  SerializedRoomState,
  WorldNetSnapshot,
} from './NetProtocol';
import { createBrowserPeer } from './PeerTransport';

export type ClientConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'rejected'
  | 'error';

export interface NetworkClientCallbacks {
  onStatusChange?: (status: ClientConnectionStatus, message: string) => void;
  onWelcome?: (slotId: PlayerId, reconnected: boolean, roomState: SerializedRoomState) => void;
  onRoomState?: (roomState: SerializedRoomState) => void;
  onRoundStart?: (msg: Extract<HostToClientMessage, { type: 'H2C_ROUND_START' }>) => void;
  onWorldSnapshot?: (snapshot: WorldNetSnapshot) => void;
  onLobbySnapshot?: (snapshot: LobbyWorldNetSnapshot) => void;
  onEvents?: (events: NetGameEvent[]) => void;
  onControllerState?: (state: ControllerStatePayload) => void;
  onPingUpdate?: (pingMs: number) => void;
}

function getOrCreateToken(roomCode: string): string {
  const key = `ccp_session_${roomCode.toUpperCase()}`;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const existing = window.sessionStorage.getItem(key);
      if (existing) return existing;
      const created = generateSessionToken();
      window.sessionStorage.setItem(key, created);
      return created;
    }
  } catch {
    // Fallback to in-memory token
  }
  return generateSessionToken();
}

export class NetworkClient {
  public status: ClientConnectionStatus = 'idle';
  public statusMessage = '';
  public roomCode = '';
  public assignedSlotId: PlayerId | null = null;
  public pingMs = 0;
  public kind: ClientKind = 'game';
  public latestRoomState: SerializedRoomState | null = null;
  public latestControllerState: ControllerStatePayload | null = null;

  private peer: NetPeerLike | null = null;
  private reliableConn: NetDataChannelLike | null = null;
  private fastConn: NetDataChannelLike | null = null;
  private inputSeq = 0;
  private jumpPressSeq = 0;
  private actionPressSeq = 0;
  private lastSentFrame: PlayerInputFrame | null = null;
  private lastInputSendTimeMs = 0;
  private sessionToken = '';
  private playerName = 'Player';
  private preferredColorIndex?: number;
  private preferredHatId: CosmeticHatId = 'none';
  private preferredEyeId: EyeStyleId = 'classic';
  private codexProfile: SerializedCodexProfile = {
    unlikedModes: [],
    unlikedMaps: [],
    unlikedCards: [],
  };
  private pingIntervalId: ReturnType<typeof setInterval> | null = null;
  private pingInitTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private connectWatchdogId: ReturnType<typeof setTimeout> | null = null;
  private fastChannelTimerId: ReturnType<typeof setTimeout> | null = null;
  private intentionallyClosed = false;
  private callbacks: NetworkClientCallbacks = {};

  constructor(private readonly peerFactory: PeerFactory = createBrowserPeer) {}

  public setCallbacks(cb: NetworkClientCallbacks): void {
    this.callbacks = cb;
  }

  public connect(
    roomCode: string,
    kind: ClientKind,
    name: string,
    codexProfile: SerializedCodexProfile,
    preferredColorIndex?: number,
    preferredHatId?: CosmeticHatId,
    preferredEyeId?: EyeStyleId
  ): void {
    this.disconnect();
    this.intentionallyClosed = false;
    this.roomCode = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
    this.kind = kind;
    this.playerName = name.trim().slice(0, 16) || 'Player';
    this.preferredColorIndex = preferredColorIndex;
    this.preferredHatId = sanitizeCosmeticHatId(preferredHatId);
    this.preferredEyeId = sanitizeEyeStyleId(preferredEyeId);
    this.codexProfile = codexProfile;
    this.sessionToken = getOrCreateToken(this.roomCode);

    this.setStatus('connecting', `Connecting to room ${this.roomCode}...`);
    this.openPeerAndDial();
  }

  private openPeerAndDial(): void {
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore teardown errors
      }
      this.peer = null;
    }

    let peer: NetPeerLike;
    try {
      peer = this.peerFactory();
    } catch (err) {
      this.setStatus(
        'error',
        err instanceof Error ? err.message : 'Failed to create PeerJS client'
      );
      return;
    }

    this.peer = peer;
    const hostPeerId = roomCodeToPeerId(this.roomCode);

    this.clearWatchdog();
    this.connectWatchdogId = setTimeout(() => {
      if (this.status === 'connecting' || this.status === 'reconnecting') {
        this.setStatus('error', `Room ${this.roomCode} did not respond. Check the code and retry.`);
      }
    }, 10000);

    peer.on('open', () => {
      if (this.peer !== peer || this.intentionallyClosed) return;

      // Open ONE single primary PeerJS DataConnection first (avoids Firefox dual-ICE race!)
      const reliable = peer.connect(hostPeerId, {
        reliable: true,
        serialization: 'json',
        metadata: { channel: 'reliable' },
      });

      this.reliableConn = reliable;
      this.fastConn = null;

      reliable.on('open', () => {
        if (this.reliableConn !== reliable) return;
        this.clearWatchdog();
        this.sendReliable({
          type: 'C2H_HELLO',
          sessionToken: this.sessionToken,
          name: this.playerName,
          colorIndex: this.preferredColorIndex,
          hatId: this.preferredHatId,
          eyeId: this.preferredEyeId,
          unlockedHats: getSavedUnlockedHats(),
          kind: this.kind,
          codexProfile: this.codexProfile,
        });
        this.startPingLoop();
      });

      reliable.on('data', (raw) => this.handleHostMessage(raw));

      reliable.on('close', () => {
        if (this.reliableConn !== reliable) return;
        this.stopPingLoop();
        if (!this.intentionallyClosed && this.status !== 'rejected') {
          this.scheduleReconnect();
        }
      });

      reliable.on('error', () => {
        if (this.reliableConn !== reliable) return;
        if (!this.intentionallyClosed && this.status !== 'rejected') {
          this.scheduleReconnect();
        }
      });
    });

    peer.on('error', (err: unknown) => {
      if (this.peer !== peer || this.intentionallyClosed) return;
      const errType = (err as { type?: string } | null)?.type ?? '';
      if (errType === 'peer-unavailable') {
        this.clearWatchdog();
        this.setStatus('error', `Room ${this.roomCode} not found.`);
        return;
      }
      if (
        errType === 'network' ||
        errType === 'server-error' ||
        errType === 'socket-error' ||
        errType === 'socket-closed'
      ) {
        this.clearWatchdog();
        this.setStatus(
          'error',
          'PeerJS signaling server (0.peerjs.com) is currently unreachable. Click RETRY.'
        );
        return;
      }
      if (this.assignedSlotId !== null && this.status !== 'rejected') {
        this.scheduleReconnect();
      } else {
        this.clearWatchdog();
        this.setStatus('error', errType || 'Connection error.');
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.intentionallyClosed || this.reconnectTimeoutId) return;
    this.setStatus('reconnecting', 'Connection lost — reconnecting to your slot...');
    this.reconnectTimeoutId = setTimeout(() => {
      this.reconnectTimeoutId = null;
      if (!this.intentionallyClosed) {
        this.openPeerAndDial();
      }
    }, 1500);
  }

  public disconnect(): void {
    this.intentionallyClosed = true;
    this.stopPingLoop();
    this.clearWatchdog();
    if (this.reconnectTimeoutId) {
      clearTimeout(this.reconnectTimeoutId);
      this.reconnectTimeoutId = null;
    }
    if (this.fastChannelTimerId) {
      clearTimeout(this.fastChannelTimerId);
      this.fastChannelTimerId = null;
    }
    this.reliableConn?.close();
    this.fastConn?.close();
    this.reliableConn = null;
    this.fastConn = null;
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore teardown errors
      }
      this.peer = null;
    }
    this.assignedSlotId = null;
    this.inputSeq = 0;
    this.jumpPressSeq = 0;
    this.actionPressSeq = 0;
    this.lastSentFrame = null;
    this.lastInputSendTimeMs = 0;
    this.pingMs = 0;
    this.latestRoomState = null;
    this.latestControllerState = null;
    this.setStatus('idle', '');
  }

  public getTransportStats(): { pingMs: number; usingFastChannel: boolean } {
    return {
      pingMs: this.pingMs,
      usingFastChannel: Boolean(this.fastConn && this.fastConn.open),
    };
  }

  /**
   * Event-driven, rate-capped low-latency input transmission:
   * - Sends immediately on Jump/Action presses, state edges, or direction changes.
   * - Caps continuous high-refresh-rate frames (120/144/240 Hz monitors/phones) to <=60 Hz
   *   and idles at 12 Hz to eliminate WebRTC DataChannel bufferbloat.
   * - Attaches monotonic `jumpSeq` / `actionSeq` counters so even dropped UDP packets never lose a jump/shot.
   */
  public sendInput(frame: PlayerInputFrame, forceImmediate = false): void {
    if (this.status !== 'connected') return;

    if (frame.jumpPressed) this.jumpPressSeq++;
    if (frame.actionPressed) this.actionPressSeq++;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastSentFrame;
    const isCriticalEdge = frame.jumpPressed || frame.actionPressed;
    const buttonEdgeChanged =
      !prev || prev.jumpHeld !== frame.jumpHeld || prev.actionHeld !== frame.actionHeld;
    const stickMoved =
      !prev ||
      Math.abs(frame.moveX - prev.moveX) > 0.025 ||
      Math.abs(frame.moveZ - prev.moveZ) > 0.025;
    const isActive =
      Math.abs(frame.moveX) > 0.01 ||
      Math.abs(frame.moveZ) > 0.01 ||
      frame.jumpHeld ||
      frame.actionHeld;
    const elapsedMs = now - this.lastInputSendTimeMs;

    let shouldSend = forceImmediate || isCriticalEdge || buttonEdgeChanged;
    if (!shouldSend && stickMoved && elapsedMs >= 12) {
      shouldSend = true;
    } else if (!shouldSend && isActive && elapsedMs >= 16) {
      shouldSend = true;
    } else if (!shouldSend && elapsedMs >= 83) {
      shouldSend = true;
    }

    if (!shouldSend) return;

    const conn =
      this.fastConn && this.fastConn.open
        ? this.fastConn
        : this.reliableConn && this.reliableConn.open
          ? this.reliableConn
          : null;
    if (!conn) return;

    // Backpressure guard: drop non-critical heartbeats if the DataChannel queue is backed up
    const buffered = conn.dataChannel?.bufferedAmount ?? 0;
    if (buffered > 8192 && !isCriticalEdge && !buttonEdgeChanged && !forceImmediate) {
      return;
    }

    this.inputSeq++;
    this.lastInputSendTimeMs = now;
    this.lastSentFrame = {
      moveX: frame.moveX,
      moveZ: frame.moveZ,
      jumpHeld: frame.jumpHeld,
      jumpPressed: false,
      actionHeld: frame.actionHeld,
      actionPressed: false,
    };

    const msg: ClientToHostMessage = {
      type: 'C2H_INPUT',
      seq: this.inputSeq,
      frame,
      jumpSeq: this.jumpPressSeq,
      actionSeq: this.actionPressSeq,
    };
    this.safeSend(conn, msg);
  }

  public sendLobbyUpdate(update: {
    name?: string;
    colorIndex?: number;
    hatId?: CosmeticHatId;
    eyeId?: EyeStyleId;
  }): void {
    if (update.name) this.playerName = update.name.trim().slice(0, 16) || this.playerName;
    if (typeof update.colorIndex === 'number') this.preferredColorIndex = update.colorIndex;
    if (update.hatId !== undefined) this.preferredHatId = sanitizeCosmeticHatId(update.hatId);
    if (update.eyeId !== undefined) this.preferredEyeId = sanitizeEyeStyleId(update.eyeId);
    this.sendReliable({ type: 'C2H_LOBBY_UPDATE', ...update });
  }

  public sendVotePick(modeId: string): void {
    this.sendReliable({ type: 'C2H_VOTE_PICK', modeId });
  }

  public sendVoteUndo(): void {
    this.sendReliable({ type: 'C2H_VOTE_UNDO' });
  }

  public sendDraftPick(cardIndex: number): void {
    this.sendReliable({ type: 'C2H_DRAFT_PICK', cardIndex });
  }

  public sendSkipTransition(): void {
    this.sendReliable({ type: 'C2H_SKIP_TRANSITION' });
  }

  private handleHostMessage(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as HostToClientMessage;

    switch (msg.type) {
      case 'H2C_WELCOME':
        this.clearWatchdog();
        this.assignedSlotId = msg.assignedSlotId;
        this.latestRoomState = msg.roomState;
        this.setStatus('connected', `Connected as P${msg.assignedSlotId + 1}`);
        this.callbacks.onWelcome?.(msg.assignedSlotId, msg.reconnected, msg.roomState);
        // Upgrade BOTH remote PCs (/game) AND phone controllers (/controller) to a secondary
        // unordered UDP channel AFTER primary ICE handshake succeeds (eliminates Wi-Fi HoL stalls!).
        if (!this.fastConn && this.peer && !this.peer.destroyed) {
          this.openOptionalFastChannel();
        }
        break;

      case 'H2C_REJECT':
        this.clearWatchdog();
        this.intentionallyClosed = true;
        this.setStatus('rejected', msg.message);
        break;

      case 'H2C_ROOM_STATE':
        this.latestRoomState = msg.roomState;
        if (this.assignedSlotId !== null) {
          const unlocked = msg.roomState.unlockedHatsByPlayer?.[String(this.assignedSlotId)];
          if (unlocked && unlocked.length > 0) {
            saveUnlockedHats([...getSavedUnlockedHats(), ...unlocked]);
          }
          const mySlot = msg.roomState.settings.players[this.assignedSlotId];
          if (mySlot?.hatId) {
            this.preferredHatId = sanitizeCosmeticHatId(mySlot.hatId);
          }
        }
        this.callbacks.onRoomState?.(msg.roomState);
        break;

      case 'H2C_ROUND_START':
        this.callbacks.onRoundStart?.(msg);
        break;

      case 'H2C_WORLD_SNAPSHOT':
        this.callbacks.onWorldSnapshot?.(msg.snapshot);
        break;

      case 'H2C_LOBBY_SNAPSHOT':
        this.callbacks.onLobbySnapshot?.(msg.snapshot);
        break;

      case 'H2C_EVENTS':
        this.callbacks.onEvents?.(msg.events);
        break;

      case 'H2C_CONTROLLER_STATE':
        this.latestControllerState = msg.state;
        if (msg.state.unlockedHats && msg.state.unlockedHats.length > 0) {
          saveUnlockedHats([...getSavedUnlockedHats(), ...msg.state.unlockedHats]);
        }
        if (msg.state.hatId) {
          this.preferredHatId = sanitizeCosmeticHatId(msg.state.hatId);
        }
        this.callbacks.onControllerState?.(msg.state);
        break;

      case 'H2C_PONG': {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const sample = Math.max(1, Math.round(now - msg.t));
        this.pingMs =
          this.pingMs === 0 ? sample : Math.max(1, Math.round(this.pingMs * 0.65 + sample * 0.35));
        this.callbacks.onPingUpdate?.(this.pingMs);
        break;
      }
    }
  }

  private openOptionalFastChannel(): void {
    if (this.fastChannelTimerId) clearTimeout(this.fastChannelTimerId);
    const peerRef = this.peer;
    if (!peerRef || peerRef.destroyed) return;
    const hostPeerId = roomCodeToPeerId(this.roomCode);

    this.fastChannelTimerId = setTimeout(() => {
      this.fastChannelTimerId = null;
      if (this.peer !== peerRef || peerRef.destroyed || this.intentionallyClosed) return;
      if (this.status !== 'connected' || this.fastConn) return;
      try {
        const fast = peerRef.connect(hostPeerId, {
          reliable: false,
          serialization: 'json',
          metadata: { channel: 'fast' },
        });
        this.fastConn = fast;
        fast.on('data', (raw) => this.handleHostMessage(raw));
        fast.on('close', () => {
          if (this.fastConn === fast) this.fastConn = null;
        });
        fast.on('error', () => {
          if (this.fastConn === fast) this.fastConn = null;
        });
      } catch {
        this.fastConn = null;
      }
    }, 120);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const sendPing = () => {
      const conn =
        this.fastConn && this.fastConn.open
          ? this.fastConn
          : this.reliableConn && this.reliableConn.open
            ? this.reliableConn
            : null;
      if (conn) {
        const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.safeSend(conn, { type: 'C2H_PING', t });
      }
    };
    this.pingInitTimeoutId = setTimeout(() => {
      this.pingInitTimeoutId = null;
      if (this.status === 'connected') sendPing();
    }, 250);
    this.pingIntervalId = setInterval(sendPing, 2000);
  }

  private stopPingLoop(): void {
    if (this.pingInitTimeoutId) {
      clearTimeout(this.pingInitTimeoutId);
      this.pingInitTimeoutId = null;
    }
    if (this.pingIntervalId) {
      clearInterval(this.pingIntervalId);
      this.pingIntervalId = null;
    }
  }

  private clearWatchdog(): void {
    if (this.connectWatchdogId) {
      clearTimeout(this.connectWatchdogId);
      this.connectWatchdogId = null;
    }
  }

  private setStatus(status: ClientConnectionStatus, message: string): void {
    this.status = status;
    this.statusMessage = message;
    this.callbacks.onStatusChange?.(status, message);
  }

  private sendReliable(msg: ClientToHostMessage): void {
    if (this.reliableConn && this.reliableConn.open) {
      this.safeSend(this.reliableConn, msg);
    }
  }

  private safeSend(conn: NetDataChannelLike, msg: ClientToHostMessage): void {
    try {
      conn.send(msg);
    } catch {
      // Ignore closed channel errors
    }
  }
}
