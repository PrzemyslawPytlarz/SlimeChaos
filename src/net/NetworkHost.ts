import { isSecretHatId, sanitizeCosmeticHatId, sanitizeEyeStyleId } from '../core/cosmetics';
import { getSavedHostNickname } from '../core/MatchSettings';
import { getSlotPalette, MAX_PLAYERS, PlayerId, RemotePlayerInfo, SLIME_COLORS } from '../core/types';
import { MatchManager } from '../match/MatchManager';
import { VOTES_PER_PLAYER } from '../match/ModeVotePool';
import { InputProvider } from '../player/InputProvider';
import {
  ClientToHostMessage,
  ControllerStatePayload,
  generateRoomCode,
  HostToClientMessage,
  NetDataChannelLike,
  NetGameEvent,
  NetPeerLike,
  PeerFactory,
  roomCodeToPeerId,
  SerializedDraftState,
  SerializedRoomState,
} from './NetProtocol';
import { createBrowserPeer } from './PeerTransport';

export type HostConnectionStatus = 'idle' | 'starting' | 'online' | 'error';

interface PeerSlotBinding {
  info: RemotePlayerInfo;
  reliableConn: NetDataChannelLike | null;
  fastConn: NetDataChannelLike | null;
  lastSeq: number;
  lastControllerPayloadKey: string;
  disconnectTimer: number;
}

const WORLD_SNAPSHOT_INTERVAL_FAST = 1 / 50; // 50 Hz low-latency snapshots for <=4 players
const WORLD_SNAPSHOT_INTERVAL_LARGE = 1 / 36; // 36 Hz balanced snapshots for 5..16 players
const LOBBY_SNAPSHOT_INTERVAL = 1 / 40; // 40 Hz crisp walkable 3D lobby
const CONTROLLER_STATE_INTERVAL = 1 / 12; // 12 Hz lightweight updates for /controller phones
const MAX_FAST_CHANNEL_BUFFERED_BYTES = 24576; // Drop stale frames instead of queueing lag!

export class NetworkHost {
  public roomCode = '';
  public status: HostConnectionStatus = 'idle';
  public cloudConnected = false;
  public errorMessage = '';
  public hostScreenOnly = false;

  private peer: NetPeerLike | null = null;
  private bindingsBySlot: Map<PlayerId, PeerSlotBinding> = new Map();
  private slotByToken: Map<string, PlayerId> = new Map();
  private peerIdToSlot: Map<string, PlayerId> = new Map();
  private pendingFastConns: Map<string, NetDataChannelLike> = new Map();
  private queuedEvents: NetGameEvent[] = [];

  private worldSnapshotAcc = 0;
  private controllerStateAcc = 0;
  private snapshotTick = 0;
  private lastHudSig = '';
  private lastGridRev = -1;
  private lastDraftSyncKey = '';
  private lastRoundStartKey = '';
  private statusListeners: Set<() => void> = new Set();
  private unsubscribeMatch: (() => void) | null = null;

  constructor(
    private readonly match: MatchManager,
    private readonly inputProvider: InputProvider,
    private readonly peerFactory: PeerFactory = createBrowserPeer
  ) {}

  public onStatusChange(fn: () => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private emitStatus(): void {
    for (const fn of this.statusListeners) fn();
  }

  public isActive(): boolean {
    return this.status === 'starting' || this.status === 'online';
  }

  public getRemotePlayers(): RemotePlayerInfo[] {
    return [...this.bindingsBySlot.values()]
      .map((b) => ({ ...b.info }))
      .sort((a, b) => a.slotId - b.slotId);
  }

  public getRemotePlayerForSlot(slotId: PlayerId): RemotePlayerInfo | null {
    const b = this.bindingsBySlot.get(slotId);
    return b ? { ...b.info } : null;
  }

  public getDisconnectedRemoteSlots(): Set<PlayerId> {
    const out = new Set<PlayerId>();
    for (const [slotId, b] of this.bindingsBySlot) {
      if (!b.info.connected) out.add(slotId);
    }
    return out;
  }

  /**
   * Starts hosting a PeerJS room with an optional preferred room code.
   */
  public startHosting(preferredCode?: string, attempt = 0): string {
    this.stopHosting();
    const code = (preferredCode || generateRoomCode()).toUpperCase();
    this.roomCode = code;
    this.status = 'starting';
    this.errorMessage = '';
    this.emitStatus();

    const peerId = roomCodeToPeerId(code);
    let peer: NetPeerLike;
    try {
      peer = this.peerFactory(peerId);
    } catch (err) {
      this.status = 'error';
      this.errorMessage = err instanceof Error ? err.message : 'Failed to initialize PeerJS';
      this.emitStatus();
      return code;
    }

    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.status = 'online';
      this.cloudConnected = peer.cloudConnected ?? true;
      this.errorMessage = '';
      this.emitStatus();
      this.broadcastRoomState();
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      this.handleIncomingConnection(conn);
    });

    peer.on('error', (err: unknown) => {
      if (this.peer !== peer) return;
      const errType = (err as { type?: string } | null)?.type ?? '';
      if (errType === 'unavailable-id' && !preferredCode && attempt < 4) {
        this.startHosting(undefined, attempt + 1);
        return;
      }
      this.status = 'error';
      this.cloudConnected = false;
      this.errorMessage =
        err instanceof Error ? err.message : errType || 'PeerJS connection error';
      this.emitStatus();
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer) return;
      // Do NOT tight-loop peer.reconnect() here — PeerTransport keeps local tabs online
      // and exposes retryCloud() so we never flood the browser console with failed WebSockets!
      this.cloudConnected = false;
      this.emitStatus();
    });

    this.unsubscribeMatch = this.match.onStateChange(() => {
      this.onMatchStateChanged();
    });

    return code;
  }

  public stopHosting(): void {
    if (this.unsubscribeMatch) {
      this.unsubscribeMatch();
      this.unsubscribeMatch = null;
    }
    for (const b of this.bindingsBySlot.values()) {
      this.sendToBinding(b, {
        type: 'H2C_REJECT',
        reason: 'HOST_CLOSED',
        message: 'Host closed the room.',
      });
      b.reliableConn?.close();
      b.fastConn?.close();
    }
    this.bindingsBySlot.clear();
    this.slotByToken.clear();
    this.peerIdToSlot.clear();
    this.pendingFastConns.clear();
    this.queuedEvents = [];
    this.inputProvider.clearAllRemoteInputs();
    this.match.codex.clearAllRemoteOverrides();

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore teardown errors
      }
      this.peer = null;
    }

    // Revert any 'remote' slots cleanly back to open/off (keeping P1 local)
    let changed = false;
    const nextSettings = structuredClone(this.match.settings);
    for (const slot of nextSettings.players) {
      if (slot.input === 'remote') {
        slot.input = slot.id === 0 ? 'keyboard_p1' : 'off';
        if (slot.id !== 0) slot.name = `Player ${slot.id + 1}`;
        changed = true;
      }
    }
    if (changed) {
      this.match.updateSettings(nextSettings, false);
    }

    this.hostScreenOnly = false;
    this.status = 'idle';
    this.cloudConnected = false;
    this.roomCode = '';
    this.errorMessage = '';
    this.lastDraftSyncKey = '';
    this.lastRoundStartKey = '';
    this.lastHudSig = '';
    this.lastGridRev = -1;
    this.emitStatus();
  }

  public retryCloudSignaling(): void {
    if (!this.peer || this.peer.destroyed) return;
    this.peer.retryCloud?.();
    this.emitStatus();
  }

  public setHostScreenOnly(enabled: boolean): void {
    if (this.hostScreenOnly === enabled) return;
    this.hostScreenOnly = enabled;

    const next = structuredClone(this.match.settings);
    if (enabled) {
      // Free local keyboard slots to 'off' so incoming phones/remote PCs automatically claim P1..P4
      for (const slot of next.players) {
        if (slot.input === 'keyboard_p1' || slot.input === 'keyboard_p2') {
          slot.input = 'off';
          slot.name = `Open Slot ${slot.id + 1}`;
        }
      }
    } else {
      // Restore P1 to local keyboard if P1 is not occupied by a connected remote player
      if (next.players[0].input !== 'remote') {
        next.players[0].input = 'keyboard_p1';
        if (next.players[0].name.startsWith('Open Slot')) {
          next.players[0].name = getSavedHostNickname();
        }
      }
    }
    this.match.updateSettings(next, true);
    this.broadcastRoomState();
    this.emitStatus();
  }

  public kickSlot(slotId: PlayerId): void {
    const binding = this.bindingsBySlot.get(slotId);
    if (!binding) return;
    this.sendToBinding(binding, {
      type: 'H2C_REJECT',
      reason: 'KICKED',
      message: 'Removed by Host.',
    });
    binding.reliableConn?.close();
    binding.fastConn?.close();
    this.bindingsBySlot.delete(slotId);
    this.slotByToken.delete(binding.info.sessionToken);
    this.peerIdToSlot.delete(binding.info.peerId);
    this.inputProvider.clearRemoteInput(slotId);
    this.match.codex.clearRemoteProfileOverride(slotId);

    const next = structuredClone(this.match.settings);
    next.players[slotId].input = 'off';
    next.players[slotId].name = `Player ${slotId + 1}`;
    this.match.updateSettings(next, true);
    this.broadcastRoomState();
    this.emitStatus();
  }

  public enqueueEvent(event: NetGameEvent): void {
    if (!this.isActive()) return;
    this.queuedEvents.push(event);
  }

  private handleIncomingConnection(conn: NetDataChannelLike): void {
    const meta = (conn.metadata ?? {}) as { channel?: 'reliable' | 'fast' };
    const isFast = meta.channel === 'fast' || conn.reliable === false;

    if (isFast) {
      const existingSlot = this.peerIdToSlot.get(conn.peer);
      if (existingSlot !== undefined) {
        const b = this.bindingsBySlot.get(existingSlot);
        if (b) b.fastConn = conn;
      } else {
        this.pendingFastConns.set(conn.peer, conn);
      }
      conn.on('data', (raw) => this.handleMessage(conn, raw));
      conn.on('close', () => {
        this.pendingFastConns.delete(conn.peer);
        const slot = this.peerIdToSlot.get(conn.peer);
        if (slot !== undefined) {
          const b = this.bindingsBySlot.get(slot);
          if (b && b.fastConn === conn) b.fastConn = null;
        }
      });
      return;
    }

    conn.on('data', (raw) => this.handleMessage(conn, raw));
    conn.on('close', () => {
      const slot = this.peerIdToSlot.get(conn.peer);
      if (slot === undefined) return;
      const b = this.bindingsBySlot.get(slot);
      if (!b || b.reliableConn !== conn) return;

      b.reliableConn = null;
      b.fastConn = null;
      b.info.connected = false;
      b.disconnectTimer = 0;
      this.inputProvider.clearRemoteInput(slot);

      this.broadcastRoomState();
      this.emitStatus();
    });
  }

  private handleMessage(conn: NetDataChannelLike, raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as ClientToHostMessage;

    if (msg.type === 'C2H_HELLO') {
      this.handleHello(conn, msg);
      return;
    }

    if (msg.type === 'C2H_PING') {
      this.safeSend(conn, { type: 'H2C_PONG', t: msg.t });
      return;
    }

    const slotId = this.peerIdToSlot.get(conn.peer);
    if (slotId === undefined) return;
    const binding = this.bindingsBySlot.get(slotId);
    if (!binding) return;

    switch (msg.type) {
      case 'C2H_INPUT': {
        if (msg.seq >= binding.lastSeq || binding.lastSeq - msg.seq > 1000) {
          binding.lastSeq = msg.seq;
          this.inputProvider.setRemoteInput(slotId, msg.frame, {
            jumpSeq: msg.jumpSeq,
            actionSeq: msg.actionSeq,
          });
        }
        break;
      }

      case 'C2H_LOBBY_UPDATE': {
        if (this.match.phase !== 'LOBBY') return;
        let dirty = false;
        const next = structuredClone(this.match.settings);
        if (typeof msg.name === 'string') {
          const clean = msg.name.trim().slice(0, 16) || `Player ${slotId + 1}`;
          if (clean !== binding.info.name) {
            binding.info.name = clean;
            next.players[slotId].name = clean;
            dirty = true;
          }
        }
        if (
          typeof msg.colorIndex === 'number' &&
          Number.isInteger(msg.colorIndex) &&
          msg.colorIndex >= 0 &&
          msg.colorIndex < SLIME_COLORS.length
        ) {
          const takenByOther = next.players.some(
            (s) => s.id !== slotId && s.input !== 'off' && (s.colorIndex ?? s.id) === msg.colorIndex
          );
          if (!takenByOther && next.players[slotId].colorIndex !== msg.colorIndex) {
            next.players[slotId].colorIndex = msg.colorIndex;
            dirty = true;
          }
        }
        if (msg.hatId !== undefined) {
          const cleanHat = sanitizeCosmeticHatId(msg.hatId);
          const allowed =
            !isSecretHatId(cleanHat) || this.match.getUnlockedHats(slotId).includes(cleanHat);
          if (allowed && next.players[slotId].hatId !== cleanHat) {
            next.players[slotId].hatId = cleanHat;
            dirty = true;
          }
        }
        if (msg.eyeId !== undefined) {
          const cleanEye = sanitizeEyeStyleId(msg.eyeId);
          if (next.players[slotId].eyeId !== cleanEye) {
            next.players[slotId].eyeId = cleanEye;
            dirty = true;
          }
        }
        if (dirty) {
          this.match.updateSettings(next, true);
          this.broadcastRoomState();
          this.emitStatus();
        }
        break;
      }

      case 'C2H_VOTE_PICK': {
        if (this.match.phase !== 'MODE_VOTE') return;
        const allModeIds = this.match.registry.getAllModeIds();
        const ok = this.match.modeVotePool.submitPick(
          slotId,
          msg.modeId,
          this.match.codex,
          allModeIds,
          this.match.getTeamEligibleModeIds()
        );
        if (ok) {
          this.match.audio.playCardReveal();
          const activeIds = this.match.getActiveSlots().map((s) => s.id);
          if (this.match.modeVotePool.areAllPlayersDone(activeIds)) {
            this.match.finalizeModeVoteAndBegin();
          } else {
            this.match.emitChange();
          }
        }
        break;
      }

      case 'C2H_VOTE_UNDO': {
        if (this.match.phase !== 'MODE_VOTE') return;
        if (this.match.modeVotePool.undoLastPick(slotId)) {
          this.match.audio.playUiClick();
          this.match.emitChange();
        }
        break;
      }

      case 'C2H_DRAFT_PICK': {
        if (this.match.phase !== 'CHAOS_DRAFT' || !this.match.draftState) return;
        if (this.match.draftState.stage !== 'PICKING') return;
        if (this.match.draftState.winnerPlayerId !== slotId) return;
        this.match.selectDraftCard(msg.cardIndex);
        this.broadcastRoomState();
        break;
      }

      case 'C2H_SKIP_TRANSITION': {
        // Transitions (ROUND_END & CHAOS_DRAFT) cannot be skipped.
        break;
      }
    }
  }

  private handleHello(
    conn: NetDataChannelLike,
    msg: Extract<ClientToHostMessage, { type: 'C2H_HELLO' }>
  ): void {
    // 1. Check auto-reconnect via sessionToken
    const existingSlot = this.slotByToken.get(msg.sessionToken);
    if (existingSlot !== undefined) {
      const binding = this.bindingsBySlot.get(existingSlot);
      if (binding) {
        if (binding.info.peerId !== conn.peer) {
          this.peerIdToSlot.delete(binding.info.peerId);
        }
        binding.info.peerId = conn.peer;
        binding.info.connected = true;
        binding.info.kind = msg.kind;
        binding.disconnectTimer = 0;
        binding.reliableConn = conn;
        binding.fastConn = this.pendingFastConns.get(conn.peer) ?? binding.fastConn;
        this.pendingFastConns.delete(conn.peer);
        this.peerIdToSlot.set(conn.peer, existingSlot);
        if (msg.codexProfile) {
          this.match.codex.setRemoteProfileOverride(existingSlot, msg.codexProfile);
        }

        this.safeSend(conn, {
          type: 'H2C_WELCOME',
          roomCode: this.roomCode,
          assignedSlotId: existingSlot,
          sessionToken: msg.sessionToken,
          reconnected: true,
          roomState: this.buildRoomState(),
        });

        // If reconnecting mid-round as /game, immediately send round bootstrap so they see the live 3D arena!
        if (
          msg.kind === 'game' &&
          (this.match.phase === 'ROUND_INTRO' || this.match.phase === 'ROUND_ACTIVE') &&
          this.match.roundController
        ) {
          this.sendRoundStartToBinding(binding);
        }
        if (msg.kind === 'controller') {
          this.sendControllerStateToBinding(binding, true);
        }

        this.broadcastRoomState();
        this.emitStatus();
        return;
      }
    }

    // 2. New players can only join while in LOBBY
    if (this.match.phase !== 'LOBBY') {
      this.safeSend(conn, {
        type: 'H2C_REJECT',
        reason: 'MATCH_IN_PROGRESS',
        message: 'Match already in progress. Wait for the Lobby!',
      });
      return;
    }

    const freeSlot = this.findAvailableSlotForRemote();
    if (freeSlot === null) {
      this.safeSend(conn, {
        type: 'H2C_REJECT',
        reason: 'ROOM_FULL',
        message: `Room is full (${MAX_PLAYERS}/${MAX_PLAYERS} players).`,
      });
      return;
    }

    const cleanName = msg.name.trim().slice(0, 16) || `Player ${freeSlot + 1}`;
    const binding: PeerSlotBinding = {
      info: {
        slotId: freeSlot,
        peerId: conn.peer,
        sessionToken: msg.sessionToken,
        kind: msg.kind,
        name: cleanName,
        connected: true,
        pingMs: 0,
      },
      reliableConn: conn,
      fastConn: this.pendingFastConns.get(conn.peer) ?? null,
      lastSeq: -1,
      lastControllerPayloadKey: '',
      disconnectTimer: 0,
    };
    this.pendingFastConns.delete(conn.peer);

    this.bindingsBySlot.set(freeSlot, binding);
    this.slotByToken.set(msg.sessionToken, freeSlot);
    this.peerIdToSlot.set(conn.peer, freeSlot);

    if (msg.codexProfile) {
      this.match.codex.setRemoteProfileOverride(freeSlot, msg.codexProfile);
    }
    this.match.setPlayerUnlockedHats(freeSlot, msg.unlockedHats ?? []);

    const next = structuredClone(this.match.settings);
    next.players[freeSlot].input = 'remote';
    next.players[freeSlot].name = cleanName;
    if (msg.hatId !== undefined) {
      const cleanHat = sanitizeCosmeticHatId(msg.hatId);
      const allowed =
        !isSecretHatId(cleanHat) || this.match.getUnlockedHats(freeSlot).includes(cleanHat);
      next.players[freeSlot].hatId = allowed ? cleanHat : 'none';
    }
    if (msg.eyeId !== undefined) {
      next.players[freeSlot].eyeId = sanitizeEyeStyleId(msg.eyeId);
    }
    // Assign preferred color if free, otherwise pick first unused color among active players
    const takenColors = new Set(
      next.players
        .filter((s) => s.id !== freeSlot && s.input !== 'off')
        .map((s) => s.colorIndex ?? s.id)
    );
    const preferred =
      typeof msg.colorIndex === 'number' &&
      Number.isInteger(msg.colorIndex) &&
      msg.colorIndex >= 0 &&
      msg.colorIndex < SLIME_COLORS.length &&
      !takenColors.has(msg.colorIndex)
        ? msg.colorIndex
        : undefined;
    if (preferred !== undefined) {
      next.players[freeSlot].colorIndex = preferred;
    } else if (takenColors.has(next.players[freeSlot].colorIndex ?? freeSlot)) {
      for (let ci = 0; ci < SLIME_COLORS.length; ci++) {
        if (!takenColors.has(ci)) {
          next.players[freeSlot].colorIndex = ci;
          break;
        }
      }
    }
    this.match.updateSettings(next, true);

    this.safeSend(conn, {
      type: 'H2C_WELCOME',
      roomCode: this.roomCode,
      assignedSlotId: freeSlot,
      sessionToken: msg.sessionToken,
      reconnected: false,
      roomState: this.buildRoomState(),
    });

    if (msg.kind === 'controller') {
      this.sendControllerStateToBinding(binding, true);
    }

    this.broadcastRoomState();
    this.emitStatus();
  }

  private findAvailableSlotForRemote(): PlayerId | null {
    const players = this.match.settings.players;
    // Priority 1: 'off' slots
    for (const slot of players) {
      if (slot.input === 'off' && !this.bindingsBySlot.has(slot.id)) {
        return slot.id;
      }
    }
    // Priority 2: 'bot' slots (in TV mode P1 starts as 'bot' so first phone claims P1!)
    for (const slot of players) {
      if (slot.input === 'bot' && !this.bindingsBySlot.has(slot.id)) {
        return slot.id;
      }
    }
    // Priority 3: disconnected remote slot in LOBBY that hasn't reconnected
    for (const slot of players) {
      const b = this.bindingsBySlot.get(slot.id);
      if (b && !b.info.connected && b.disconnectTimer > 6) {
        this.slotByToken.delete(b.info.sessionToken);
        this.peerIdToSlot.delete(b.info.peerId);
        this.bindingsBySlot.delete(slot.id);
        return slot.id;
      }
    }
    return null;
  }

  private onMatchStateChanged(): void {
    if (!this.isActive()) return;
    if (
      (this.match.phase === 'ROUND_INTRO' || this.match.phase === 'ROUND_ACTIVE') &&
      this.match.roundController
    ) {
      // Attach network event hook cleanly
      this.match.roundController.setNetEventListener((ev) => this.enqueueEvent(ev));
      this.match.roundController.setDisconnectedRemoteSlots(this.getDisconnectedRemoteSlots());
      if (this.match.phase === 'ROUND_INTRO') {
        const roundKey = `${this.match.currentRoundIndex}:${this.match.currentModeId}:${this.match.currentMapId}:${this.match.isSuddenDeath}`;
        if (roundKey !== this.lastRoundStartKey) {
          this.lastRoundStartKey = roundKey;
          this.lastHudSig = '';
          this.lastGridRev = -1;
          for (const b of this.bindingsBySlot.values()) {
            if (b.info.connected && b.info.kind === 'game') {
              this.sendRoundStartToBinding(b);
            }
          }
        }
      }
    } else {
      this.lastRoundStartKey = '';
    }
    this.broadcastRoomState();
    for (const b of this.bindingsBySlot.values()) {
      if (b.info.connected && b.info.kind === 'controller') {
        this.sendControllerStateToBinding(b, true);
      }
    }
  }

  public tick(dt: number): void {
    if (!this.isActive()) return;

    // Track disconnected timers + auto-advance if a disconnected player blocks Vote/Draft
    const disconnectedSlots = new Set<PlayerId>();
    for (const [slotId, b] of this.bindingsBySlot) {
      if (!b.info.connected) {
        b.disconnectTimer += dt;
        disconnectedSlots.add(slotId);
        if (this.match.phase === 'MODE_VOTE' && b.disconnectTimer > 4.0) {
          if (!this.match.modeVotePool.isPlayerDone(slotId)) {
            this.match.modeVotePool.autoSubmitForBot(
              slotId,
              this.match.codex,
              this.match.registry.getAllModeIds()
            );
            const activeIds = this.match.getActiveSlots().map((s) => s.id);
            if (this.match.modeVotePool.areAllPlayersDone(activeIds)) {
              this.match.finalizeModeVoteAndBegin();
            } else {
              this.match.emitChange();
            }
          }
        } else if (
          this.match.phase === 'CHAOS_DRAFT' &&
          this.match.draftState &&
          this.match.draftState.stage === 'PICKING' &&
          this.match.draftState.winnerPlayerId === slotId &&
          b.disconnectTimer > 4.0
        ) {
          const idx = Math.floor(Math.random() * this.match.draftState.offeredCards.length);
          this.match.selectDraftCard(idx);
        }
      }
    }

    if (this.match.roundController) {
      this.match.roundController.setDisconnectedRemoteSlots(disconnectedSlots);
    }

    // Keep Chaos Draft lottery spin highlights & card updates synced cleanly across all clients
    if (this.match.phase === 'CHAOS_DRAFT' && this.match.draftState) {
      const ds = this.match.draftState;
      const offerKey = ds.offeredCards.map((o) => o.card.id).join(',');
      const key = `${ds.stage}:${ds.winnerPlayerId}:${ds.highlightedLotteryIndex}:${ds.highlightedCardIndex}:${ds.lockedCardIndex}:${offerKey}:${this.match.draftManager.getActiveCardIds().join(',')}`;
      if (key !== this.lastDraftSyncKey) {
        this.lastDraftSyncKey = key;
        this.broadcastRoomState();
        for (const b of this.bindingsBySlot.values()) {
          if (b.info.connected && b.info.kind === 'controller') {
            this.sendControllerStateToBinding(b, false);
          }
        }
      }
    } else {
      this.lastDraftSyncKey = '';
    }

    // Flush discrete VFX/SFX/Haptic events immediately
    if (this.queuedEvents.length > 0) {
      const batch = this.queuedEvents;
      this.queuedEvents = [];
      for (const b of this.bindingsBySlot.values()) {
        if (!b.info.connected) continue;
        if (b.info.kind === 'game') {
          this.sendToBinding(b, { type: 'H2C_EVENTS', events: batch });
        } else {
          // Only send personal haptics to controller phones (prefer fast UDP channel for 0 HoL delay!)
          const haptics = batch.filter(
            (e) => e.type === 'haptic' && e.playerId === b.info.slotId
          );
          if (haptics.length > 0) {
            this.sendFastToBinding(b, { type: 'H2C_EVENTS', events: haptics }, true);
          }
        }
      }
    }

    // Adaptive 40-50 Hz compact snapshots to remote /game PCs (during active rounds AND walkable 3D Lobby!)
    if (this.match.phase === 'LOBBY' && this.match.lobbyWorld) {
      this.worldSnapshotAcc += dt;
      if (this.worldSnapshotAcc >= LOBBY_SNAPSHOT_INTERVAL) {
        this.worldSnapshotAcc = Math.min(
          LOBBY_SNAPSHOT_INTERVAL,
          this.worldSnapshotAcc - LOBBY_SNAPSHOT_INTERVAL
        );
        const hasGameClients = [...this.bindingsBySlot.values()].some(
          (b) => b.info.connected && b.info.kind === 'game'
        );
        if (hasGameClients) {
          this.snapshotTick++;
          const snapshot = this.match.lobbyWorld.exportSnapshot(this.snapshotTick);
          const msg: HostToClientMessage = { type: 'H2C_LOBBY_SNAPSHOT', snapshot };
          for (const b of this.bindingsBySlot.values()) {
            if (b.info.connected && b.info.kind === 'game') {
              this.sendFastToBinding(b, msg);
            }
          }
        }
      }
    } else if (
      (this.match.phase === 'ROUND_INTRO' || this.match.phase === 'ROUND_ACTIVE') &&
      this.match.roundController
    ) {
      const rc = this.match.roundController;
      const snapInterval =
        rc.players.length <= 4 ? WORLD_SNAPSHOT_INTERVAL_FAST : WORLD_SNAPSHOT_INTERVAL_LARGE;
      this.worldSnapshotAcc += dt;
      if (this.worldSnapshotAcc >= snapInterval) {
        this.worldSnapshotAcc = Math.min(snapInterval, this.worldSnapshotAcc - snapInterval);
        const hasGameClients = [...this.bindingsBySlot.values()].some(
          (b) => b.info.connected && b.info.kind === 'game'
        );
        if (hasGameClients) {
          this.snapshotTick++;
          const isKeyframe = this.snapshotTick % 15 === 1;
          const hud = rc.ctx.hud;
          const hudSig = `${hud.bannerText ?? ''}|${hud.bannerColor}|${hud.modeStatusText ?? ''}|${hud.actionLabel ?? ''}|${Math.round(hud.actionCooldownRatio * 20)}|${hud.modeProgress ? `${Math.round(hud.modeProgress.ratio * 50)}:${hud.modeProgress.color}:${hud.modeProgress.urgent ? 1 : 0}` : ''}|${hud.standings.map((s) => `${s.playerId}:${s.displayValue}:${s.alive ? 1 : 0}`).join(',')}|${(hud.killFeed ?? []).map((k) => k.id).join(',')}`;
          const gridRev = rc.arena.getNetGridRevision();
          const includeHud = isKeyframe || hudSig !== this.lastHudSig;
          const includeGrid = isKeyframe || gridRev !== this.lastGridRev;
          this.lastHudSig = hudSig;
          this.lastGridRev = gridRev;

          const snapshot = rc.exportWorldSnapshot(this.snapshotTick, this.match.phase, {
            includeHud,
            includeGrid,
          });
          const msg: HostToClientMessage = { type: 'H2C_WORLD_SNAPSHOT', snapshot };
          for (const b of this.bindingsBySlot.values()) {
            if (b.info.connected && b.info.kind === 'game') {
              this.sendFastToBinding(b, msg);
            }
          }
        }
      }
    }

    // 12 Hz lightweight controller state updates for phones
    this.controllerStateAcc += dt;
    if (this.controllerStateAcc >= CONTROLLER_STATE_INTERVAL) {
      this.controllerStateAcc = 0;
      for (const b of this.bindingsBySlot.values()) {
        if (b.info.connected && b.info.kind === 'controller') {
          this.sendControllerStateToBinding(b, false);
        }
      }
    }
  }

  public broadcastRoomState(): void {
    if (!this.isActive()) return;
    const roomState = this.buildRoomState();
    const msg: HostToClientMessage = { type: 'H2C_ROOM_STATE', roomState };
    for (const b of this.bindingsBySlot.values()) {
      if (!b.info.connected) continue;
      if (b.info.kind === 'game') {
        this.sendToBinding(b, msg);
      } else if (b.info.kind === 'controller') {
        this.sendControllerStateToBinding(b, false);
      }
    }
  }

  private sendRoundStartToBinding(b: PeerSlotBinding): void {
    const rc = this.match.roundController;
    if (!rc) return;
    this.sendToBinding(b, {
      type: 'H2C_ROUND_START',
      modeId: rc.mode.meta.id,
      mapId: this.match.currentMapId,
      arenaScale: rc.arena.arenaScale,
      activeCardIds: [...this.match.draftManager.getActiveCardIds()],
      playerSlots: this.match.getActiveSlots(),
      roundDuration: rc.ctx.roundDuration,
      roundIndex: this.match.currentRoundIndex,
      totalPlannedRounds: this.match.totalPlannedRounds,
      isSuddenDeath: this.match.isSuddenDeath,
    });
  }

  private sendControllerStateToBinding(b: PeerSlotBinding, force: boolean): void {
    const payload = this.buildControllerPayload(b.info.slotId);
    const key = JSON.stringify(payload);
    if (!force && key === b.lastControllerPayloadKey) return;
    b.lastControllerPayloadKey = key;
    this.sendToBinding(b, { type: 'H2C_CONTROLLER_STATE', state: payload });
  }

  public buildRoomState(): SerializedRoomState {
    const scoresObj: Record<string, number> = {};
    const prevScoresObj: Record<string, number> = {};
    for (const [pid, sc] of this.match.matchScores) scoresObj[String(pid)] = sc;
    for (const [pid, sc] of this.match.previousMatchScores) prevScoresObj[String(pid)] = sc;

    let modeVote: SerializedRoomState['modeVote'] = null;
    if (this.match.phase === 'MODE_VOTE') {
      const picksByPlayer: Record<string, string[]> = {};
      const likedModesByPlayer: Record<string, string[]> = {};
      const allModeIds = this.match.registry.getAllModeIds();
      for (const slot of this.match.getActiveSlots()) {
        picksByPlayer[String(slot.id)] = [...this.match.modeVotePool.getPlayerPicks(slot.id)];
        likedModesByPlayer[String(slot.id)] = this.match.codex.getLikedIds(
          slot.id,
          'modes',
          allModeIds
        );
      }
      const combinedCounts: Record<string, number> = {};
      for (const [modeId, count] of this.match.modeVotePool.getCombinedPoolCounts()) {
        combinedCounts[modeId] = count;
      }
      modeVote = { picksByPlayer, likedModesByPlayer, combinedCounts };
    }

    let draft: SerializedDraftState | null = null;
    if (this.match.phase === 'CHAOS_DRAFT' && this.match.draftState) {
      const ds = this.match.draftState;
      draft = {
        stage: ds.stage,
        eligiblePlayerIds: [...ds.eligiblePlayerIds],
        highlightedLotteryIndex: ds.highlightedLotteryIndex,
        winnerPlayerId: ds.winnerPlayerId,
        offeredCards: ds.offeredCards.map((o) => ({
          cardId: o.card.id,
          replacesCardIds: [...o.replacesCardIds],
        })),
        highlightedCardIndex: ds.highlightedCardIndex,
        lockedCardIndex: ds.lockedCardIndex,
        lockedCardName: ds.lockedCardName,
      };
    }

    return {
      roomCode: this.roomCode,
      phase: this.match.phase,
      hostScreenOnly: this.hostScreenOnly,
      settings: structuredClone(this.match.settings),
      remotePlayers: this.getRemotePlayers(),
      currentRoundIndex: this.match.currentRoundIndex,
      totalPlannedRounds: this.match.totalPlannedRounds,
      isSuddenDeath: this.match.isSuddenDeath,
      isTeamRound: this.match.currentRoundIsTeam,
      currentModeId: this.match.currentModeId,
      currentMapId: this.match.currentMapId,
      activeCardIds: [...this.match.draftManager.getActiveCardIds()],
      matchScores: scoresObj,
      previousMatchScores: prevScoresObj,
      roundEndElapsed: this.match.roundEndElapsed,
      lastRoundOutcome: this.match.lastRoundOutcome,
      playerAwards: this.match.matchAwards,
      unlockedHatsByPlayer: this.match.exportUnlockedHatsRecord(),
      modeVote,
      draft,
    };
  }

  private buildControllerPayload(slotId: PlayerId): ControllerStatePayload {
    const slot = this.match.settings.players[slotId];
    const rc = this.match.roundController;
    const modeMeta = this.match.registry.getMode(this.match.currentModeId);
    const pView = rc?.ctx.getPlayer(slotId);

    // Determine role-aware Action button label strictly for THIS player
    let actionLabel: string | null = null;
    let actionCooldownRatio = 0;
    if (rc && pView) {
      const modeAction = rc.mode.meta.actionSpec;
      const hasDashMines = rc.ctx.hasCard('dash_mines');
      const roleAllowed = !modeAction?.roleOnly || modeAction.roleOnly === pView.role;
      let resolvedLabel = modeAction?.label ?? null;
      if (rc.mode.meta.id === 'laser_commander' && resolvedLabel) {
        resolvedLabel = pView.role === 'pilot' ? 'FIRE' : 'BLINK';
      }
      if (resolvedLabel && roleAllowed && hasDashMines) {
        actionLabel = `${resolvedLabel} + MINE`;
      } else if (resolvedLabel && roleAllowed) {
        actionLabel = resolvedLabel;
      } else if (hasDashMines) {
        actionLabel = 'DROP MINE';
      }
      if (actionLabel) {
        const baseCd = modeAction && roleAllowed ? modeAction.cooldown : 2.5;
        actionCooldownRatio = Math.min(1, pView.actionCooldown / Math.max(0.2, baseCd));
      }
    }

    // Compute live rank
    const sortedScores = [...this.match.matchScores.entries()].sort((a, b) => b[1] - a[1]);
    const rankIdx = sortedScores.findIndex(([id]) => id === slotId);
    const rank = rankIdx >= 0 ? rankIdx + 1 : 1;

    const allModeIds = this.match.registry.getAllModeIds();
    const myVotePicks =
      this.match.phase === 'MODE_VOTE'
        ? [...this.match.modeVotePool.getPlayerPicks(slotId)]
        : [];
    const likedModeIds =
      this.match.phase === 'MODE_VOTE'
        ? this.match.codex.getLikedIds(slotId, 'modes', allModeIds)
        : [];
    const combinedVoteCounts: Record<string, number> = {};
    const voteDotsByMode: Record<string, string[]> = {};
    if (this.match.phase === 'MODE_VOTE') {
      for (const [modeId, count] of this.match.modeVotePool.getCombinedPoolCounts()) {
        combinedVoteCounts[modeId] = count;
      }
      for (const activeSlot of this.match.getActiveSlots()) {
        const colorCss = getSlotPalette(activeSlot).css;
        for (const pickedModeId of this.match.modeVotePool.getPlayerPicks(activeSlot.id)) {
          (voteDotsByMode[pickedModeId] ??= []).push(colorCss);
        }
      }
    }

    const ds = this.match.phase === 'CHAOS_DRAFT' ? this.match.draftState : null;
    const isMyDraftTurn = Boolean(ds && ds.stage === 'PICKING' && ds.winnerPlayerId === slotId);
    const draftWinnerName = ds
      ? (this.match.settings.players[ds.winnerPlayerId]?.name ?? `P${ds.winnerPlayerId + 1}`)
      : '';

    const inActiveRound =
      this.match.phase === 'ROUND_ACTIVE' || this.match.phase === 'ROUND_INTRO';
    const takenColorIndices = inActiveRound
      ? []
      : this.match.settings.players
          .filter((s) => s.id !== slotId && s.input !== 'off')
          .map((s) => s.colorIndex ?? s.id);
    const nearStation =
      this.match.phase === 'LOBBY' && this.match.lobbyWorld
        ? this.match.lobbyWorld.getNearStation(slotId)
        : null;

    return {
      roomCode: this.roomCode,
      slotId,
      playerName: slot?.name ?? `Player ${slotId + 1}`,
      colorIndex: slot?.colorIndex ?? slotId,
      hatId: sanitizeCosmeticHatId(slot?.hatId),
      eyeId: sanitizeEyeStyleId(slot?.eyeId),
      unlockedHats: inActiveRound ? undefined : this.match.getUnlockedHats(slotId),
      takenColorIndices,
      nearStation,
      phase: this.match.phase,
      hostScreenOnly: this.hostScreenOnly,
      roundIndex: this.match.currentRoundIndex,
      totalPlannedRounds: this.match.totalPlannedRounds,
      modeId: this.match.currentModeId,
      modeName: modeMeta?.name ?? this.match.currentModeId,
      timeRemaining: rc ? Math.ceil(rc.ctx.timeRemaining) : 0,
      alive: pView ? pView.alive : true,
      score: pView ? Math.floor(pView.score) : 0,
      totalMatchPoints: this.match.matchScores.get(slotId) ?? 0,
      rank,
      overheadTag: pView ? pView.getOverheadTag() : null,
      modeStatusText: rc ? rc.ctx.hud.modeStatusText : null,
      actionLabel,
      actionCooldownRatio: Math.round(actionCooldownRatio * 20) * 0.05,
      voteRemaining: Math.max(0, VOTES_PER_PLAYER - myVotePicks.length),
      activeTeamCount: this.match.getActiveTeamCount(),
      isTeamRound: this.match.currentRoundIsTeam,
      likedModeIds,
      myVotePicks,
      combinedVoteCounts,
      voteDotsByMode,
      isMyDraftTurn,
      draftStage: ds?.stage ?? null,
      draftWinnerName,
      draftOffers:
        isMyDraftTurn && ds
          ? ds.offeredCards.map((o) => ({
              cardId: o.card.id,
              replacesCardIds: [...o.replacesCardIds],
            }))
          : [],
      lockedCardName: ds?.lockedCardName ?? '',
      lastRoundOutcome: this.match.phase === 'ROUND_END' ? this.match.lastRoundOutcome : null,
      remotePlayers: inActiveRound ? [] : this.getRemotePlayers(),
    };
  }

  private sendToBinding(b: PeerSlotBinding, msg: HostToClientMessage): void {
    if (b.reliableConn && b.reliableConn.open) {
      this.safeSend(b.reliableConn, msg);
    }
  }

  private sendFastToBinding(
    b: PeerSlotBinding,
    msg: HostToClientMessage,
    bypassBackpressure = false
  ): void {
    const conn =
      b.fastConn && b.fastConn.open
        ? b.fastConn
        : b.reliableConn && b.reliableConn.open
          ? b.reliableConn
          : null;
    if (!conn) return;
    if (!bypassBackpressure && (conn.dataChannel?.bufferedAmount ?? 0) > MAX_FAST_CHANNEL_BUFFERED_BYTES) {
      return;
    }
    this.safeSend(conn, msg);
  }

  private safeSend(conn: NetDataChannelLike, msg: HostToClientMessage): void {
    try {
      conn.send(msg);
    } catch {
      // Ignore closed channel write errors
    }
  }
}
