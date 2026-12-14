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
    this.latestRoomState = null;
    this.latestControllerState = null;
    this.setStatus('idle', '');
  }

  public sendInput(frame: PlayerInputFrame): void {
    if (this.status !== 'connected') return;
    this.inputSeq++;
    const msg: ClientToHostMessage = {
      type: 'C2H_INPUT',
      seq: this.inputSeq,
      frame,
    };
    if (this.fastConn && this.fastConn.open) {
      this.safeSend(this.fastConn, msg);
    } else if (this.reliableConn && this.reliableConn.open) {
      this.safeSend(this.reliableConn, msg);
    }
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
        // For remote PCs (/game), optionally upgrade snapshots/inputs to a secondary UDP channel
        // AFTER primary ICE handshake succeeds (never blocks or breaks primary connection!).
        if (this.kind === 'game' && !this.fastConn && this.peer && !this.peer.destroyed) {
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
        this.pingMs = Math.max(1, Math.round(now - msg.t));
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
    }, 350);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingIntervalId = setInterval(() => {
      if (this.reliableConn && this.reliableConn.open) {
        const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.safeSend(this.reliableConn, { type: 'C2H_PING', t });
      }
    }, 2500);
  }

  private stopPingLoop(): void {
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
