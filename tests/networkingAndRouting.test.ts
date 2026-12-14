import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ArenaCamera } from '../src/arena/ArenaCamera';
import { AudioManager } from '../src/core/AudioManager';
import { CodexPreferences } from '../src/core/CodexPreferences';
import { contentRegistry } from '../src/core/ContentRegistry';
import {
  createDefaultMatchSettings,
  getSavedHostNickname,
  saveHostNickname,
} from '../src/core/MatchSettings';
import { AppRouter, buildRoutePath, detectRuntimeBasePath, parseRoutePath } from '../src/core/Router';
import { getNearestLobbyStation, LOBBY_STATIONS } from '../src/match/LobbyWorld';
import { MatchManager } from '../src/match/MatchManager';
import { FIXED_PHYSICS_DT, RoundController } from '../src/match/RoundController';
import {
  NetDataChannelLike,
  NetPeerLike,
  PeerFactory,
  roomCodeToPeerId,
} from '../src/net/NetProtocol';
import { NetworkClient } from '../src/net/NetworkClient';
import { NetworkHost } from '../src/net/NetworkHost';
import { RemoteGameRenderer } from '../src/net/RemoteGameRenderer';
import { InputProvider } from '../src/player/InputProvider';
import { generateQrMatrix, renderQrCodeSvg } from '../src/ui/QrCodeSvg';

// ===== IN-MEMORY PEERJS MOCK FABRIC FOR DETERMINISTIC MULTIPLAYER TESTS =====

class MockDataChannel implements NetDataChannelLike {
  public open = false;
  public partner: MockDataChannel | null = null;
  public dataChannel = { bufferedAmount: 0 };
  public sentCount = 0;
  private handlers: Record<string, Array<(arg?: unknown) => void>> = {};

  constructor(
    public readonly peer: string,
    public readonly reliable: boolean,
    public readonly metadata?: unknown
  ) {}

  public on(event: 'open' | 'data' | 'close' | 'error', cb: (arg?: unknown) => void): void {
    (this.handlers[event] ??= []).push(cb);
  }

  public emit(event: string, arg?: unknown): void {
    for (const cb of this.handlers[event] ?? []) cb(arg);
  }

  public send(data: unknown): void {
    if (!this.open || !this.partner || !this.partner.open) return;
    this.sentCount++;
    // Deep-clone to mimic JSON/structured WebRTC wire serialization
    const wire = JSON.parse(JSON.stringify(data));
    this.partner.emit('data', wire);
  }

  public close(): void {
    if (!this.open) return;
    this.open = false;
    this.emit('close');
    if (this.partner && this.partner.open) {
      this.partner.open = false;
      this.partner.emit('close');
    }
  }
}

class MockPeerNetwork {
  private peers = new Map<string, MockPeer>();
  private nextClientId = 1;

  public factory: PeerFactory = (peerId?: string): NetPeerLike => {
    const id = peerId || `client-${this.nextClientId++}`;
    const p = new MockPeer(id, this);
    this.peers.set(id, p);
    queueMicrotask(() => {
      if (!p.destroyed) p.emit('open', id);
    });
    return p;
  };

  public dial(
    fromPeer: MockPeer,
    targetId: string,
    options?: { reliable?: boolean; metadata?: unknown }
  ): MockDataChannel {
    const reliable = options?.reliable ?? true;
    const clientSide = new MockDataChannel(targetId, reliable, options?.metadata);
    const target = this.peers.get(targetId);

    if (!target || target.destroyed) {
      queueMicrotask(() => fromPeer.emit('error', { type: 'peer-unavailable' }));
      return clientSide;
    }

    const hostSide = new MockDataChannel(fromPeer.id, reliable, options?.metadata);
    clientSide.partner = hostSide;
    hostSide.partner = clientSide;

    queueMicrotask(() => {
      if (fromPeer.destroyed || target.destroyed) return;
      clientSide.open = true;
      hostSide.open = true;
      target.emit('connection', hostSide);
      clientSide.emit('open');
      hostSide.emit('open');
    });

    return clientSide;
  }

  public remove(id: string): void {
    this.peers.delete(id);
  }
}

class MockPeer implements NetPeerLike {
  public destroyed = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private handlers: Record<string, Array<(arg?: any) => void>> = {};

  constructor(
    public readonly id: string,
    private readonly net: MockPeerNetwork
  ) {}

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public on(event: string, cb: (arg?: any) => void): void {
    (this.handlers[event] ??= []).push(cb);
  }

  public emit(event: string, arg?: unknown): void {
    for (const cb of this.handlers[event] ?? []) cb(arg);
  }

  public connect(
    peerId: string,
    options?: { reliable?: boolean; metadata?: unknown }
  ): NetDataChannelLike {
    return this.net.dial(this, peerId, options);
  }

  public destroy(): void {
    this.destroyed = true;
    this.net.remove(this.id);
    this.emit('close');
  }
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
};

beforeAll(async () => {
  await RAPIER.init();
});

describe('URL Router, GitHub Pages Subpaths & Offline QR Generator', () => {
  it('parses and builds clean History API routes at root and GitHub Pages subpaths', () => {
    expect(parseRoutePath('/', '/')).toEqual({ page: 'menu' });
    expect(parseRoutePath('/host', '/')).toEqual({ page: 'host' });
    expect(parseRoutePath('/game/k7xm', '/')).toEqual({ page: 'game', roomCode: 'K7XM' });
    expect(parseRoutePath('/join/ab12', '/')).toEqual({ page: 'join', roomCode: 'AB12' });
    expect(parseRoutePath('/controller/q9w2', '/')).toEqual({
      page: 'controller',
      roomCode: 'Q9W2',
    });
    expect(parseRoutePath('/controler/q9w2', '/')).toEqual({
      page: 'controller',
      roomCode: 'Q9W2',
    });
    expect(parseRoutePath('/codex', '/')).toEqual({ page: 'codex' });

    // GitHub Pages subpath (/FriendsPartyGame/)
    const ghBase = '/FriendsPartyGame/';
    expect(parseRoutePath('/FriendsPartyGame/game/K7XM', ghBase)).toEqual({
      page: 'game',
      roomCode: 'K7XM',
    });
    expect(parseRoutePath('/FriendsPartyGame/controller/K7XM', ghBase)).toEqual({
      page: 'controller',
      roomCode: 'K7XM',
    });
    expect(parseRoutePath('/FriendsPartyGame/join/index.html', ghBase)).toEqual({
      page: 'join',
    });
    expect(buildRoutePath({ page: 'controller', roomCode: 'K7XM' }, ghBase)).toBe(
      '/FriendsPartyGame/controller/K7XM'
    );
    expect(buildRoutePath({ page: 'game', roomCode: 'K7XM' }, '/')).toBe('/game/K7XM');
  });

  it('auto-detects runtime base path for portable ./ builds on root domains and subpaths', () => {
    // 1. Explicit absolute base paths are preserved verbatim
    expect(detectRuntimeBasePath('/', 'https://example.com/assets/index-abc.js', '/')).toBe('/');
    expect(
      detectRuntimeBasePath(
        '/FriendsPartyGame/',
        'https://user.github.io/FriendsPartyGame/assets/index-abc.js',
        '/FriendsPartyGame/lobby'
      )
    ).toBe('/FriendsPartyGame/');

    // 2. Portable relative build ('./') resolves via loaded Vite bundle script URL
    expect(
      detectRuntimeBasePath('./', 'https://user.github.io/FriendsPartyGame/assets/index-abc.js', '/FriendsPartyGame/')
    ).toBe('/FriendsPartyGame/');
    expect(
      detectRuntimeBasePath('./', 'https://slimechaos.example.com/assets/index-abc.js', '/game/K7XM')
    ).toBe('/');
    expect(
      detectRuntimeBasePath('./', 'https://user.github.io/org/sub/FriendsPartyGame/assets/main.js', '/org/sub/FriendsPartyGame/lobby')
    ).toBe('/org/sub/FriendsPartyGame/');

    // 3. Fallback heuristic via pathname when bundle URL has no /assets/ segment
    expect(detectRuntimeBasePath('./', '', '/FriendsPartyGame/controller/K7XM')).toBe('/FriendsPartyGame/');
    expect(detectRuntimeBasePath('./', '', '/FriendsPartyGame/')).toBe('/FriendsPartyGame/');
    expect(detectRuntimeBasePath('./', '', '/controller/K7XM')).toBe('/');
    expect(detectRuntimeBasePath('./', '', '/')).toBe('/');

    // 4. AppRouter restores clean URL from ?__spa_redirect fallback when sessionStorage is empty
    const prevWindow = globalThis.window;
    let currentPath = '/FriendsPartyGame/';
    let currentSearch = '?__spa_redirect=%2FFriendsPartyGame%2Fcontroller%2FK7XM';
    (globalThis as unknown as { window?: unknown }).window = {
      location: {
        origin: 'https://user.github.io',
        get pathname() {
          return currentPath;
        },
        get search() {
          return currentSearch;
        },
      },
      history: {
        replaceState: (_s: unknown, _t: string, url: string) => {
          const [p, q] = url.split('?');
          currentPath = p;
          currentSearch = q ? `?${q}` : '';
        },
        pushState: (_s: unknown, _t: string, url: string) => {
          currentPath = url;
          currentSearch = '';
        },
      },
      sessionStorage: {
        getItem: () => null,
        removeItem: () => {},
      },
      addEventListener: () => {},
    };
    try {
      const router = new AppRouter('/FriendsPartyGame/');
      const initial = router.init();
      expect(initial).toEqual({ page: 'controller', roomCode: 'K7XM' });
      expect(currentPath).toBe('/FriendsPartyGame/controller/K7XM');
      expect(router.buildAbsoluteUrl({ page: 'game', roomCode: 'ABCD' })).toBe(
        'https://user.github.io/FriendsPartyGame/game/ABCD'
      );
    } finally {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  });

  it('generates valid offline ISO QR code matrices and SVGs for short and long controller URLs', () => {
    const shortUrl = 'http://localhost:5173/controller/K7XM';
    const longGhUrl = 'https://example-user.github.io/FriendsPartyGame/controller/K7XM';

    const matShort = generateQrMatrix(shortUrl);
    const matLong = generateQrMatrix(longGhUrl);
    expect(matShort.length).toBeGreaterThanOrEqual(21);
    expect(matShort.length).toBe(matShort[0].length);
    expect(matLong.length).toBeGreaterThanOrEqual(29);
    expect(matLong.length).toBe(matLong[0].length);

    // Top-left 7x7 finder pattern outer border & center must be dark
    expect(matShort[0][0]).toBe(true);
    expect(matShort[3][3]).toBe(true);
    expect(matShort[1][1]).toBe(false);

    const svg = renderQrCodeSvg(longGhUrl, 132);
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg).toContain('viewBox=');
    expect(svg).toContain('<path d="M');
    expect(svg).not.toContain('<img');
  });
});

describe('World Snapshot Sync & Remote 3D Mirror Renderer', () => {
  it('exports compact snapshots and applies them cleanly to RemoteGameRenderer across diverse modes', () => {
    const modesToCheck = [
      'sumo_knockout',
      'hot_potato',
      'floor_is_lava',
      'crumble_chaos',
      'color_drop',
      'paint_war',
      'laser_commander',
    ];

    for (const modeId of modesToCheck) {
      const hostScene = new THREE.Scene();
      const hostCam = new ArenaCamera(16 / 9);
      const audio = new AudioManager();
      const modeMeta = contentRegistry.getMode(modeId)!;
      const mapMeta = contentRegistry.getMap('floating_courtyard')!;

      const rc = new RoundController(RAPIER, hostScene, hostCam, audio, {
        modeMeta,
        mapMeta,
        cardDefs: [contentRegistry.getCard('black_hole')!],
        playerSlots: [
          { id: 0, name: 'Host', input: 'bot' },
          { id: 1, name: 'Remote', input: 'bot' },
        ],
        roundDuration: 30,
        isFinalRound: false,
        doubleFinalRoundPoints: true,
        isSuddenDeath: false,
      });

      // Advance past intro freeze into active gameplay
      rc.introTimer = 0;
      const emptyInputs = new Map();
      for (let i = 0; i < 15; i++) {
        rc.stepFixed(FIXED_PHYSICS_DT, emptyInputs);
      }

      const snapshot = rc.exportWorldSnapshot(1, 'ROUND_ACTIVE');
      const serializedSize = JSON.stringify(snapshot).length;
      expect(serializedSize).toBeLessThan(16000);
      expect(snapshot.players.length).toBe(2);

      // Apply to RemoteGameRenderer (visual-only Three.js scene, zero Rapier3D!)
      const remoteScene = new THREE.Scene();
      const remoteCam = new ArenaCamera(16 / 9);
      const remoteRenderer = new RemoteGameRenderer(remoteScene, remoteCam, contentRegistry, audio);
      remoteRenderer.startRound({
        type: 'H2C_ROUND_START',
        modeId,
        mapId: mapMeta.id,
        activeCardIds: ['black_hole'],
        playerSlots: [
          { id: 0, name: 'Host', input: 'keyboard_p1' },
          { id: 1, name: 'Remote', input: 'remote' },
        ],
        roundDuration: 30,
        roundIndex: 1,
        totalPlannedRounds: 5,
        isSuddenDeath: false,
      });

      remoteRenderer.applySnapshot(snapshot);
      remoteRenderer.applyEvents([
        { type: 'shockwave', x: 0, y: 0.2, z: 0, maxRadius: 3, colorHex: 0xff5400 },
        { type: 'shatter', x: 1, y: 1, z: 0, colorHex: 0xff4757, scale: 1 },
      ]);
      remoteRenderer.update(0.016);

      expect(remoteRenderer.latestSnapshot?.tick).toBe(1);
      remoteRenderer.teardownRound();
      rc.dispose();
    }
  });
});

describe('PeerJS Host/Client Lifecycle, TV Mode, Codex Sync, Remote Inputs & Auto-Reconnect', () => {
  it('connects /game and /controller clients, syncs per-player Codex pools, latches remote inputs, and auto-reconnects to same slot', async () => {
    const mockNet = new MockPeerNetwork();
    const scene = new THREE.Scene();
    const cam = new ArenaCamera(16 / 9);
    const audio = new AudioManager();
    const hostCodex = new CodexPreferences();
    const inputProvider = new InputProvider();

    const match = new MatchManager(RAPIER, scene, cam, contentRegistry, hostCodex, audio);
    const host = new NetworkHost(match, inputProvider, mockNet.factory);

    const roomCode = host.startHosting('K7XM');
    match.goToLobby();
    await flushMicrotasks();

    expect(roomCode).toBe('K7XM');
    expect(host.status).toBe('online');

    // Toggle Host TV / Screen Only mode -> frees P1 to 'off' so remote players claim P1..P4 with zero bots!
    host.setHostScreenOnly(true);
    expect(host.hostScreenOnly).toBe(true);
    expect(match.settings.players[0].input).toBe('off');

    // Client 1: Remote PC (/game/K7XM) with custom Codex profile (only likes Sumo Knockout)
    const remotePcCodex = new CodexPreferences();
    const allModeIds = contentRegistry.getAllModeIds();
    remotePcCodex.clearTab(0, 'modes', allModeIds);
    remotePcCodex.setLiked(0, 'modes', 'sumo_knockout', true);

    const pcClient = new NetworkClient(mockNet.factory);
    pcClient.connect('K7XM', 'game', 'AlicePC', remotePcCodex.exportProfile(0));

    // Client 2: Phone Controller (/controller/K7XM)
    const phoneClient = new NetworkClient(mockNet.factory);
    phoneClient.connect('K7XM', 'controller', 'BobPhone', {
      unlikedModes: [],
      unlikedMaps: [],
      unlikedCards: [],
    });

    await flushMicrotasks();

    expect(pcClient.status).toBe('connected');
    expect(phoneClient.status).toBe('connected');
    expect(pcClient.assignedSlotId).toBe(0);
    expect(phoneClient.assignedSlotId).toBe(1);

    // Host's Codex now enforces AlicePC's personal liked mode strictly on slot 0 without overwriting Host's own slot 1
    expect(hostCodex.getLikedIds(0, 'modes', allModeIds)).toEqual(['sumo_knockout']);
    expect(hostCodex.getLikedIds(1, 'modes', allModeIds).length).toBe(20);

    // Phone updates Nickname & Wardrobe Color cleanly in Lobby (rejecting color already used by P1)
    const p0Color = match.settings.players[0].colorIndex ?? 0;
    const freeColor = (p0Color + 4) % 8;
    phoneClient.sendLobbyUpdate({ name: 'BobMobile', colorIndex: freeColor });
    expect(host.getRemotePlayerForSlot(1)?.name).toBe('BobMobile');
    expect(match.settings.players[1].colorIndex).toBe(freeColor);
    // Attempting to steal P1's color is blocked cleanly
    phoneClient.sendLobbyUpdate({ colorIndex: p0Color });
    expect(match.settings.players[1].colorIndex).toBe(freeColor);

    // Verify 3D LobbyWorld station proximity & 30 Hz lobby snapshot sync to RemoteGameRenderer
    expect(match.lobbyWorld).not.toBeNull();
    expect(getNearestLobbyStation(LOBBY_STATIONS.settings.x, LOBBY_STATIONS.settings.z + 1.0)).toBe('settings');
    expect(getNearestLobbyStation(LOBBY_STATIONS.wardrobe.x, LOBBY_STATIONS.wardrobe.z + 1.0)).toBe('wardrobe');
    expect(getNearestLobbyStation(0, 2.0)).toBeNull();
    const lobbySnap = match.lobbyWorld!.exportSnapshot(1);
    expect(lobbySnap.players.length).toBe(2);
    const remoteLobbyScene = new THREE.Scene();
    const remoteLobbyCam = new ArenaCamera(16 / 9);
    const remoteLobbyRenderer = new RemoteGameRenderer(remoteLobbyScene, remoteLobbyCam, contentRegistry, audio);
    remoteLobbyRenderer.mountLobby();
    remoteLobbyRenderer.applyLobbySnapshot(lobbySnap);
    remoteLobbyRenderer.update(0.016);
    remoteLobbyRenderer.teardownRound();

    // Start match -> enters MODE_VOTE; verify remote vote submission works!
    match.startMatch();
    expect(match.phase).toBe('MODE_VOTE');
    pcClient.sendVotePick('sumo_knockout');
    pcClient.sendVotePick('sumo_knockout');
    pcClient.sendVotePick('sumo_knockout');
    expect(match.modeVotePool.getPlayerPicks(0)).toEqual([
      'sumo_knockout',
      'sumo_knockout',
      'sumo_knockout',
    ]);

    // Verify phone received dynamic controller state for MODE_VOTE
    host.tick(0.2);
    expect(phoneClient.latestControllerState?.phase).toBe('MODE_VOTE');
    expect(phoneClient.latestControllerState?.voteRemaining).toBe(3);

    // Finish phone votes -> advances automatically into ROUND_INTRO!
    phoneClient.sendVotePick('hot_potato');
    phoneClient.sendVotePick('laser_disco');
    phoneClient.sendVotePick('color_drop');
    expect(match.phase).toBe('ROUND_INTRO');

    // Test edge-triggered remote input latching (jumpPressed survives until polled & endTick)
    phoneClient.sendInput({
      moveX: 0.8,
      moveZ: -0.6,
      jumpHeld: true,
      jumpPressed: true,
      actionHeld: false,
      actionPressed: true,
    });
    const polled = inputProvider.pollSlot('remote', 1);
    expect(polled.jumpPressed).toBe(true);
    expect(polled.actionPressed).toBe(true);
    expect(polled.moveX).toBeCloseTo(0.8, 2);
    inputProvider.endTick();
    expect(inputProvider.pollSlot('remote', 1).jumpPressed).toBe(false);

    // Simulate phone disconnecting mid-round -> AI Bot fallback activates cleanly!
    const savedToken = host.getRemotePlayerForSlot(1)!.sessionToken;
    phoneClient.disconnect();
    await flushMicrotasks();
    expect(host.getDisconnectedRemoteSlots().has(1)).toBe(true);

    // Reconnect using same sessionToken (simulating browser refresh with sessionStorage token)
    const reconnectingPhone = new NetworkClient(mockNet.factory);
    (reconnectingPhone as unknown as { sessionToken: string }).sessionToken = savedToken;
    // Inject token via sessionStorage-free direct hello check using a fresh client with matching token:
    const hostPeerId = roomCodeToPeerId('K7XM');
    expect(hostPeerId.length).toBeGreaterThanOrEqual(24);
    expect(hostPeerId.length).toBeLessThanOrEqual(64);
    const rawConn = mockNet.factory().connect(hostPeerId, {
      reliable: true,
      metadata: { channel: 'reliable' },
    });
    let welcomedSlot: number | null = null;
    let wasReconnected = false;
    rawConn.on('data', (d: unknown) => {
      const m = d as { type: string; assignedSlotId?: number; reconnected?: boolean };
      if (m.type === 'H2C_WELCOME') {
        welcomedSlot = m.assignedSlotId ?? null;
        wasReconnected = Boolean(m.reconnected);
      }
    });
    await flushMicrotasks();
    rawConn.send({
      type: 'C2H_HELLO',
      sessionToken: savedToken,
      name: 'BobPhone',
      kind: 'controller',
      codexProfile: { unlikedModes: [], unlikedMaps: [], unlikedCards: [] },
    });
    await flushMicrotasks();

    expect(welcomedSlot).toBe(1);
    expect(wasReconnected).toBe(true);
    expect(host.getDisconnectedRemoteSlots().has(1)).toBe(false);

    pcClient.disconnect();
    host.stopHosting();
    match.teardownRound();
  });

  it('persists Host nickname and propagates live Mode Vote, Undo, and Chaos Draft cards to /game and /controller clients', async () => {
    // Verify Host nickname persistence via localStorage
    const store = new Map<string, string>();
    const prevWindow = globalThis.window;
    (globalThis as unknown as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    };
    try {
      expect(getSavedHostNickname()).toBe('Player 1');
      saveHostNickname('HostKing');
      expect(getSavedHostNickname()).toBe('HostKing');
      expect(createDefaultMatchSettings().players[0].name).toBe('HostKing');
    } finally {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }

    const mockNet = new MockPeerNetwork();
    const scene = new THREE.Scene();
    const cam = new ArenaCamera(16 / 9);
    const audio = new AudioManager();
    const hostCodex = new CodexPreferences();
    const inputProvider = new InputProvider();

    const match = new MatchManager(RAPIER, scene, cam, contentRegistry, hostCodex, audio);
    const host = new NetworkHost(match, inputProvider, mockNet.factory);

    // Disable Clean First Round so finishing Mode Vote enters CHAOS_DRAFT immediately!
    const nextSettings = structuredClone(match.settings);
    nextSettings.cleanFirstRound = false;
    match.updateSettings(nextSettings, false);

    host.startHosting('V9RT');
    match.goToLobby();
    await flushMicrotasks();

    const pcClient = new NetworkClient(mockNet.factory);
    pcClient.connect('V9RT', 'game', 'GuestPC', {
      unlikedModes: [],
      unlikedMaps: [],
      unlikedCards: [],
    });
    const phoneClient = new NetworkClient(mockNet.factory);
    phoneClient.connect('V9RT', 'controller', 'GuestPhone', {
      unlikedModes: [],
      unlikedMaps: [],
      unlikedCards: [],
    });
    await flushMicrotasks();

    expect(pcClient.assignedSlotId).toBe(1);
    expect(phoneClient.assignedSlotId).toBe(2);

    match.startMatch();
    expect(match.phase).toBe('MODE_VOTE');
    expect(pcClient.latestRoomState?.phase).toBe('MODE_VOTE');

    // Host picks a mode locally and emits change -> GuestPC immediately sees updated counts!
    const allModeIds = contentRegistry.getAllModeIds();
    match.modeVotePool.submitPick(0, 'sumo_knockout', hostCodex, allModeIds);
    match.emitChange();
    expect(pcClient.latestRoomState?.modeVote?.picksByPlayer['0']).toEqual(['sumo_knockout']);
    expect(pcClient.latestRoomState?.modeVote?.combinedCounts['sumo_knockout']).toBeGreaterThanOrEqual(1);

    // GuestPC votes and then undoes -> both Host and GuestPC stay in sync!
    pcClient.sendVotePick('hot_potato');
    expect(pcClient.latestRoomState?.modeVote?.picksByPlayer['1']).toEqual(['hot_potato']);
    pcClient.sendVoteUndo();
    expect(pcClient.latestRoomState?.modeVote?.picksByPlayer['1']).toEqual([]);

    // Finalize Mode Vote -> enters CHAOS_DRAFT immediately (cleanFirstRound = false)
    match.finalizeModeVoteAndBegin();
    expect(match.phase).toBe('CHAOS_DRAFT');
    expect(pcClient.latestRoomState?.phase).toBe('CHAOS_DRAFT');
    expect(pcClient.latestRoomState?.draft?.stage).toBe('LOTTERY_PAUSE');

    // Chaos Draft lottery cannot be skipped — must advance naturally via timer ticks
    match.skipCurrentTransition();
    expect(pcClient.latestRoomState?.draft?.stage).toBe('LOTTERY_PAUSE');

    for (let i = 0; i < 120 && match.draftState?.stage !== 'PICKING'; i++) {
      match.update(0.1, inputProvider);
    }
    expect(pcClient.latestRoomState?.draft?.stage).toBe('PICKING');
    expect(pcClient.latestRoomState?.draft?.offeredCards.length).toBeGreaterThanOrEqual(3);

    const winnerId = match.draftState!.winnerPlayerId;
    if (winnerId === 1) {
      pcClient.sendDraftPick(0);
    } else if (winnerId === 2) {
      expect(phoneClient.latestControllerState?.isMyDraftTurn).toBe(true);
      expect(phoneClient.latestControllerState?.draftOffers.length).toBeGreaterThanOrEqual(3);
      phoneClient.sendDraftPick(0);
    } else {
      match.selectDraftCard(0);
    }

    expect(pcClient.latestRoomState?.draft?.stage).toBe('CARD_LOCKED');
    expect(pcClient.latestRoomState?.activeCardIds.length).toBe(1);
    expect(phoneClient.latestControllerState?.draftStage).toBe('CARD_LOCKED');

    pcClient.disconnect();
    phoneClient.disconnect();
    host.stopHosting();
    match.teardownRound();
  });

  it('recovers dropped UDP jump/action presses via monotonic seq counters, throttles duplicate idle inputs, respects backpressure, and extrapolates remote movement', async () => {
    // 1. InputProvider recovers jump/action when the first UDP packet containing jumpPressed=true is lost
    const inp = new InputProvider();
    // Simulate packet #1 (jumpSeq: 1, jumpPressed: true) dropped over Wi-Fi; packet #2 arrives with jumpPressed: false, jumpSeq: 1
    inp.setRemoteInput(
      1,
      { moveX: 0.5, moveZ: 0, jumpHeld: true, jumpPressed: false, actionHeld: false, actionPressed: false },
      { jumpSeq: 1, actionSeq: 0 }
    );
    expect(inp.pollSlot('remote', 1).jumpPressed).toBe(true);
    inp.endTick();
    // Subsequent packet with the SAME jumpSeq: 1 must NOT double-trigger jump!
    inp.setRemoteInput(
      1,
      { moveX: 0.5, moveZ: 0, jumpHeld: true, jumpPressed: false, actionHeld: false, actionPressed: false },
      { jumpSeq: 1, actionSeq: 0 }
    );
    expect(inp.pollSlot('remote', 1).jumpPressed).toBe(false);
    // New actionSeq: 1 recovers a dropped action press cleanly
    inp.setRemoteInput(
      1,
      { moveX: 0.5, moveZ: 0, jumpHeld: false, jumpPressed: false, actionHeld: true, actionPressed: false },
      { jumpSeq: 1, actionSeq: 1 }
    );
    expect(inp.pollSlot('remote', 1).actionPressed).toBe(true);
    inp.endTick();

    // 2. NetworkClient throttles duplicate idle frames (no 120-240 Hz flooding!) while sending edges immediately
    const mockNet = new MockPeerNetwork();
    const scene = new THREE.Scene();
    const cam = new ArenaCamera(16 / 9);
    const audio = new AudioManager();
    const hostCodex = new CodexPreferences();
    const hostInput = new InputProvider();
    const match = new MatchManager(RAPIER, scene, cam, contentRegistry, hostCodex, audio);
    const host = new NetworkHost(match, hostInput, mockNet.factory);
    host.startHosting('L8NC');
    match.goToLobby();
    await flushMicrotasks();

    const phoneClient = new NetworkClient(mockNet.factory);
    phoneClient.connect('L8NC', 'controller', 'FastPhone', {
      unlikedModes: [],
      unlikedMaps: [],
      unlikedCards: [],
    });
    await flushMicrotasks();

    const reliableCh = (phoneClient as unknown as { reliableConn: MockDataChannel }).reliableConn;
    const beforeIdle = reliableCh.sentCount;
    const idleFrame = {
      moveX: 0,
      moveZ: 0,
      jumpHeld: false,
      jumpPressed: false,
      actionHeld: false,
      actionPressed: false,
    };
    for (let i = 0; i < 20; i++) {
      phoneClient.sendInput(idleFrame);
    }
    // Only the very first idle frame sends within the same millisecond; the 19 duplicates are throttled!
    expect(reliableCh.sentCount - beforeIdle).toBe(1);

    // Jump press sends immediately regardless of throttle!
    phoneClient.sendInput({ ...idleFrame, jumpHeld: true, jumpPressed: true });
    expect(reliableCh.sentCount - beforeIdle).toBe(2);
    expect(hostInput.pollSlot('remote', phoneClient.assignedSlotId!).jumpPressed).toBe(true);

    // 2b. Backpressure check: congested DataChannel (bufferedAmount > 24 KB) skips snapshot instead of queueing lag
    const pcClient = new NetworkClient(mockNet.factory);
    pcClient.connect('L8NC', 'game', 'CongestedPC', {
      unlikedModes: [],
      unlikedMaps: [],
      unlikedCards: [],
    });
    await flushMicrotasks();
    const hostBindings = (
      host as unknown as { bindingsBySlot: Map<number, { reliableConn: MockDataChannel | null }> }
    ).bindingsBySlot;
    const pcHostSide = hostBindings.get(pcClient.assignedSlotId!)!.reliableConn!;
    const beforeCongested = pcHostSide.sentCount;
    pcHostSide.dataChannel.bufferedAmount = 32000;
    host.tick(0.05);
    expect(pcHostSide.sentCount).toBe(beforeCongested);
    pcHostSide.dataChannel.bufferedAmount = 0;
    host.tick(0.05);
    expect(pcHostSide.sentCount).toBeGreaterThan(beforeCongested);
    pcClient.disconnect();

    // 3. RemoteGameRenderer extrapolates velocity ahead of stale snapshots and preserves HUD across delta snapshots
    const remoteScene = new THREE.Scene();
    const remoteCam = new ArenaCamera(16 / 9);
    const remoteRenderer = new RemoteGameRenderer(remoteScene, remoteCam, contentRegistry, audio);
    remoteRenderer.startRound({
      type: 'H2C_ROUND_START',
      modeId: 'sumo_knockout',
      mapId: 'floating_courtyard',
      activeCardIds: [],
      playerSlots: [
        { id: 0, name: 'Host', input: 'keyboard_p1' },
        { id: 1, name: 'Guest', input: 'remote' },
      ],
      roundDuration: 55,
      roundIndex: 1,
      totalPlannedRounds: 5,
      isSuddenDeath: false,
    });
    remoteRenderer.setEstimatedPing(50);

    const baseSnap = {
      tick: 1,
      phase: 'ROUND_ACTIVE' as const,
      elapsed: 1.0,
      timeRemaining: 54.0,
      players: [
        {
          id: 0 as const,
          x: 0,
          y: 0.52,
          z: 0,
          vx: 3.0,
          vy: 0,
          vz: 0,
          yaw: Math.PI / 2,
          alive: true,
          grounded: true,
          scale: 1,
          hat: 'none' as const,
          held: 'none' as const,
          tint: null,
          teamColor: null,
          opacity: 1,
          bubble: false,
          bubbleColor: 0x00f5d4,
          tag: null,
          score: 0,
          health: 100,
          role: 'default',
          actionCooldownRatio: 0,
        },
      ],
      arena: { crates: [], movingPlatforms: [], lava: [-2, false] as [number, boolean] },
      entities: {
        projectiles: [],
        mines: [],
        pickups: [],
        skyHazards: [],
        fallingBlocks: [],
        blackHole: { active: false, x: 0, z: 0 },
        portalEdges: false,
      },
      modeVisuals: {},
      hud: {
        bannerText: 'GO!',
        bannerColor: '#2ED573',
        modeStatusText: 'SUMO',
        actionLabel: null,
        actionCooldownRatio: 0,
        showStandings: false,
        standings: [],
        modeProgress: null,
      },
    };

    remoteRenderer.applySnapshot(baseSnap);
    for (let i = 0; i < 4; i++) {
      remoteRenderer.update(0.016);
    }
    const posAfterPred = remoteRenderer.getRemotePlayerPosition(0)!;
    // Moving at vx = 3.0 m/s -> extrapolated position advances smoothly ahead of x = 0 without overshooting wildly
    expect(posAfterPred.x).toBeGreaterThan(0.08);
    expect(posAfterPred.x).toBeLessThan(0.45);

    // Apply delta snapshot WITHOUT hud -> latestSnapshot.hud must remain preserved!
    remoteRenderer.applySnapshot({ ...baseSnap, tick: 2, hud: undefined });
    expect(remoteRenderer.latestSnapshot?.hud?.modeStatusText).toBe('SUMO');

    remoteRenderer.teardownRound();
    phoneClient.disconnect();
    host.stopHosting();
    match.teardownRound();
  });
});
