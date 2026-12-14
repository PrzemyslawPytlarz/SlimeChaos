import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { ArenaCamera } from './arena/ArenaCamera';
import { AudioManager } from './core/AudioManager';
import { MusicManager, MusicMood } from './core/MusicManager';
import { CodexPreferences } from './core/CodexPreferences';
import { contentRegistry } from './core/ContentRegistry';
import { getLanguage, onLanguageChange } from './core/i18n';
import { inputBindings } from './core/InputBindings';
import { AppRoute, AppRouter, sanitizeRoomCode } from './core/Router';
import { MatchManager } from './match/MatchManager';
import { NetworkClient } from './net/NetworkClient';
import { NetworkHost } from './net/NetworkHost';
import { RemoteGameRenderer } from './net/RemoteGameRenderer';
import { InputProvider } from './player/InputProvider';
import { ChaosDraftUI } from './ui/ChaosDraftUI';
import { ContentCodexUI } from './ui/ContentCodexUI';
import { DevPanel } from './ui/DevPanel';
import { DynamicControllerUI } from './ui/DynamicControllerUI';
import {
  getSavedColorIndex,
  getSavedEyeId,
  getSavedHatId,
  getSavedNickname,
  JoinRoomUI,
} from './ui/JoinRoomUI';
import { LobbyUI } from './ui/LobbyUI';
import { MainMenuUI } from './ui/MainMenuUI';
import { MatchSummaryUI } from './ui/MatchSummaryUI';
import { ModeVoteUI } from './ui/ModeVoteUI';
import { PauseMenuUI } from './ui/PauseMenuUI';
import { RemoteGameUI } from './ui/RemoteGameUI';
import { RoundEndUI } from './ui/RoundEndUI';
import { RoundHUD } from './ui/RoundHUD';
import './ui/styles.css';

type AppRunMode = 'host_or_local' | 'join' | 'remote_game' | 'controller';

async function bootstrap(): Promise<void> {
  const router = new AppRouter();
  const initialRoute = router.init();

  // Only initialize Rapier3D WASM when not purely in lightweight phone controller mode
  // (or initialize eagerly so switching from /controller -> / menu works seamlessly too!)
  await RAPIER.init();

  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;
  const devRoot = document.getElementById('dev-root') as HTMLElement;
  const pauseRoot = document.getElementById('pause-root') as HTMLElement;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = getLanguage();
  }

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  const arenaCamera = new ArenaCamera(window.innerWidth / window.innerHeight);

  const audio = new AudioManager();
  const music = new MusicManager(audio);
  const codex = new CodexPreferences();
  const inputProvider = new InputProvider();
  inputProvider.attach();

  const unlockAudio = () => {
    audio.unlock();
    music.startIfUnlocked();
  };
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('keydown', unlockAudio, { once: true });

  const match = new MatchManager(RAPIER, scene, arenaCamera, contentRegistry, codex, audio);
  const netHost = new NetworkHost(match, inputProvider);
  const netClient = new NetworkClient();
  const remoteRenderer = new RemoteGameRenderer(scene, arenaCamera, contentRegistry, audio);

  let appMode: AppRunMode = 'host_or_local';
  let activeJoinCode = '';
  let activeControllerCode = '';
  let activeRemoteGameCode = '';
  let lastClientNick = getSavedNickname();
  let renderedPhase = '';

  const devPanel = new DevPanel(match, devRoot);

  const goHome = () => {
    pauseMenu.close();
    lobbyUI.unmount();
    chaosDraftUI.unmount();
    roundEndUI.unmount();
    summaryUI.unmount();
    netHost.stopHosting();
    netClient.disconnect();
    remoteRenderer.teardownRound();
    controllerUI.deactivateFullscreenGuard(true);
    controllerUI.reset();
    remoteGameUI.reset();
    appMode = 'host_or_local';
    canvas.style.display = 'block';
    router.navigate({ page: 'menu' }, { silent: true });
    match.goToMainMenu();
  };

  const pauseMenu = new PauseMenuUI(pauseRoot, audio, inputProvider, {
    getContext: () => ({
      canReturnToLobby:
        appMode === 'host_or_local' &&
        match.phase !== 'MAIN_MENU' &&
        match.phase !== 'LOBBY' &&
        match.phase !== 'CODEX' &&
        !(match.isSandboxMode && match.sandboxFromCodex),
      canReturnToCodex:
        appMode === 'host_or_local' &&
        match.isSandboxMode &&
        match.sandboxFromCodex &&
        match.phase !== 'CODEX',
      isRemoteClient: appMode === 'remote_game' || appMode === 'controller',
      isMainMenu: appMode === 'host_or_local' && match.phase === 'MAIN_MENU',
    }),
    onReturnToLobby: () => {
      lobbyUI.setInviteVisible(false);
      match.teardownRound();
      match.goToLobby();
    },
    onReturnToCodex: () => {
      router.navigate({ page: 'codex' }, { silent: true });
      match.goToCodex();
    },
    onGoToMainMenu: () => goHome(),
    onOpenChange: (open) => {
      inputProvider.setGameplaySuspended(open);
    },
  }, music);

  const startOnlineHostRoom = () => {
    netClient.disconnect();
    remoteRenderer.teardownRound();
    appMode = 'host_or_local';
    canvas.style.display = 'block';
    lobbyUI.setInviteVisible(true);
    const code = netHost.startHosting();
    router.navigate({ page: 'game', roomCode: code }, { replace: router.getCurrent().page === 'host', silent: true });
    match.goToLobby();
  };

  const stopOnlineHostRoom = () => {
    netHost.stopHosting();
    router.navigate({ page: 'lobby' }, { replace: true, silent: true });
    match.goToLobby();
  };

  const mainMenuUI = new MainMenuUI(match, {
    onPlayLocal: () => {
      netHost.stopHosting();
      appMode = 'host_or_local';
      router.navigate({ page: 'lobby' }, { silent: true });
      match.goToLobby();
    },
    onHostOnline: () => startOnlineHostRoom(),
    onJoinOnline: () => {
      netHost.stopHosting();
      appMode = 'join';
      activeJoinCode = '';
      router.navigate({ page: 'join' }, { silent: true });
      joinRoomUI.render(uiRoot, '');
    },
    onOpenCodex: () => {
      appMode = 'host_or_local';
      router.navigate({ page: 'codex' }, { silent: true });
      match.goToCodex();
    },
    onOpenSettings: () => pauseMenu.openSettings(true),
  });

  const codexUI = new ContentCodexUI(match);
  const lobbyUI = new LobbyUI(match, netHost, router, {
    onBackToMenu: () => goHome(),
    onOpenCodex: () => {
      router.navigate({ page: 'codex' }, { silent: true });
      match.goToCodex();
    },
    onStartOnlineHost: () => startOnlineHostRoom(),
    onStopOnlineHost: () => stopOnlineHostRoom(),
  });
  const modeVoteUI = new ModeVoteUI(match);
  const chaosDraftUI = new ChaosDraftUI(match);
  const roundHUD = new RoundHUD(match);
  const roundEndUI = new RoundEndUI(match);
  const summaryUI = new MatchSummaryUI(match);

  const connectAsRemoteGame = (code: string, nickname: string) => {
    const cleanCode = sanitizeRoomCode(code);
    netHost.stopHosting();
    match.teardownRound();
    match.teardownBackdropArena();
    codexUI.unmount();
    controllerUI.deactivateFullscreenGuard(true);
    appMode = 'remote_game';
    activeRemoteGameCode = cleanCode;
    lastClientNick = nickname;
    canvas.style.display = 'block';
    router.navigate({ page: 'game', roomCode: cleanCode }, { silent: true });
    remoteGameUI.reset();
    remoteRenderer.mountLobby();
    netClient.connect(cleanCode, 'game', nickname, codex.exportProfile(0), getSavedColorIndex(), getSavedHatId(), getSavedEyeId());
    remoteGameUI.render(uiRoot, netClient.status, netClient.statusMessage, null, null);
  };

  const connectAsController = (code: string, nickname: string) => {
    const cleanCode = sanitizeRoomCode(code);
    netHost.stopHosting();
    match.teardownRound();
    match.teardownBackdropArena();
    remoteRenderer.teardownRound();
    codexUI.unmount();
    appMode = 'controller';
    activeControllerCode = cleanCode;
    lastClientNick = nickname;
    canvas.style.display = 'none';
    router.navigate({ page: 'controller', roomCode: cleanCode }, { silent: true });
    controllerUI.reset();
    controllerUI.activateFullscreenGuard();
    netClient.connect(cleanCode, 'controller', nickname, codex.exportProfile(0), getSavedColorIndex(), getSavedHatId(), getSavedEyeId());
    controllerUI.setConnectionStatus(netClient.status, netClient.statusMessage);
    controllerUI.render(uiRoot, cleanCode);
  };

  const joinRoomUI = new JoinRoomUI({
    onJoin: (code, kind, nickname) => {
      audio.playUiClick();
      if (kind === 'controller') {
        connectAsController(code, nickname);
      } else {
        connectAsRemoteGame(code, nickname);
      }
    },
    onBack: () => {
      audio.playUiClick();
      goHome();
    },
  });

  const controllerUI = new DynamicControllerUI(
    netClient,
    contentRegistry,
    (code, nickname) => connectAsController(code, nickname),
    () => goHome(),
    () => {
      if (appMode !== 'controller' || netClient.status !== 'connected') return;
      const st = netClient.latestControllerState;
      if (
        st &&
        (st.phase === 'ROUND_INTRO' || st.phase === 'ROUND_ACTIVE' || st.phase === 'LOBBY')
      ) {
        const frame = controllerUI.sampleCombinedInput(inputProvider);
        netClient.sendInput(frame, true);
      }
    }
  );

  const remoteGameUI = new RemoteGameUI(
    netClient,
    contentRegistry,
    audio,
    () => goHome(),
    () => {
      if (activeRemoteGameCode) {
        connectAsRemoteGame(activeRemoteGameCode, lastClientNick);
      }
    }
  );

  // Wire NetworkClient callbacks
  netClient.setCallbacks({
    onStatusChange: (status, message) => {
      if (appMode === 'controller') {
        controllerUI.setConnectionStatus(status, message);
        controllerUI.render(uiRoot, activeControllerCode);
      } else if (appMode === 'remote_game') {
        remoteGameUI.render(
          uiRoot,
          status,
          message,
          netClient.latestRoomState,
          remoteRenderer.latestSnapshot
        );
      }
    },
    onWelcome: (_slotId, _reconnected, roomState) => {
      if (appMode === 'remote_game') {
        if (roomState.phase === 'LOBBY') {
          remoteRenderer.mountLobby();
        } else if (roomState.phase !== 'ROUND_INTRO' && roomState.phase !== 'ROUND_ACTIVE') {
          remoteRenderer.mountBackdrop(roomState.currentMapId || 'floating_courtyard');
        }
        remoteGameUI.render(
          uiRoot,
          netClient.status,
          netClient.statusMessage,
          roomState,
          remoteRenderer.latestSnapshot
        );
      }
    },
    onRoomState: (roomState) => {
      if (appMode === 'remote_game') {
        if (roomState.phase === 'LOBBY') {
          if (!remoteRenderer.isLobbyMounted()) {
            remoteRenderer.mountLobby();
          }
        } else if (
          roomState.phase !== 'ROUND_INTRO' &&
          roomState.phase !== 'ROUND_ACTIVE' &&
          (remoteRenderer.latestSnapshot !== null || remoteRenderer.isLobbyMounted())
        ) {
          remoteRenderer.mountBackdrop(roomState.currentMapId || 'floating_courtyard');
        }
        remoteGameUI.render(
          uiRoot,
          netClient.status,
          netClient.statusMessage,
          roomState,
          remoteRenderer.latestSnapshot
        );
      }
    },
    onRoundStart: (msg) => {
      if (appMode === 'remote_game') {
        remoteGameUI.reset();
        remoteRenderer.startRound(msg);
      }
    },
    onWorldSnapshot: (snapshot) => {
      if (appMode === 'remote_game') {
        remoteRenderer.applySnapshot(snapshot);
      }
    },
    onLobbySnapshot: (snapshot) => {
      if (appMode === 'remote_game' && netClient.latestRoomState?.phase === 'LOBBY') {
        remoteRenderer.applyLobbySnapshot(snapshot);
      }
    },
    onEvents: (events) => {
      if (appMode === 'remote_game') {
        remoteRenderer.applyEvents(events);
      } else if (appMode === 'controller') {
        controllerUI.handleEvents(events);
      }
    },
    onControllerState: (state) => {
      if (appMode === 'controller') {
        controllerUI.setControllerState(state);
        controllerUI.render(uiRoot, activeControllerCode);
      }
    },
    onPingUpdate: (pingMs) => {
      remoteRenderer.setEstimatedPing(pingMs);
      if (appMode === 'remote_game' && netClient.latestRoomState?.phase === 'LOBBY') {
        remoteGameUI.updatePing(uiRoot, pingMs);
      }
    },
  });

  const renderUiForPhase = () => {
    if (appMode !== 'host_or_local') return;

    if (renderedPhase === 'CODEX' && match.phase !== 'CODEX') {
      codexUI.unmount();
    }
    if (renderedPhase === 'LOBBY' && match.phase !== 'LOBBY') {
      lobbyUI.unmount();
    }
    if (renderedPhase === 'CHAOS_DRAFT' && match.phase !== 'CHAOS_DRAFT') {
      chaosDraftUI.unmount();
    }
    if (renderedPhase === 'ROUND_END' && match.phase !== 'ROUND_END') {
      roundEndUI.unmount();
    }
    if (renderedPhase === 'MATCH_SUMMARY' && match.phase !== 'MATCH_SUMMARY') {
      summaryUI.unmount();
    }
    if (match.phase === 'MODE_VOTE' && renderedPhase !== 'MODE_VOTE') {
      modeVoteUI.resetCursors();
    }
    // When returning to Lobby after a match (or Mode Vote), automatically tuck away the big Room Code & QR card!
    if (
      match.phase === 'LOBBY' &&
      renderedPhase !== '' &&
      renderedPhase !== 'MAIN_MENU' &&
      renderedPhase !== 'CODEX' &&
      renderedPhase !== 'LOBBY'
    ) {
      lobbyUI.setInviteVisible(false);
    }
    renderedPhase = match.phase;

    switch (match.phase) {
      case 'MAIN_MENU':
        if (router.getCurrent().page !== 'menu' && !netHost.isActive()) {
          router.navigate({ page: 'menu' }, { replace: true, silent: true });
        }
        mainMenuUI.render(uiRoot);
        break;
      case 'CODEX':
        codexUI.render(uiRoot);
        break;
      case 'LOBBY':
        lobbyUI.render(uiRoot);
        break;
      case 'MODE_VOTE':
        modeVoteUI.render(uiRoot);
        break;
      case 'CHAOS_DRAFT':
        chaosDraftUI.render(uiRoot);
        break;
      case 'ROUND_INTRO':
      case 'ROUND_ACTIVE':
        roundHUD.reset();
        roundHUD.renderLive(uiRoot);
        break;
      case 'ROUND_END':
        roundEndUI.render(uiRoot);
        break;
      case 'MATCH_SUMMARY':
        summaryUI.render(uiRoot);
        break;
    }
  };

  match.onStateChange(renderUiForPhase);
  netHost.onStatusChange(() => {
    if (appMode === 'host_or_local' && match.phase === 'LOBBY') {
      lobbyUI.render(uiRoot);
    }
  });

  const refreshActiveUi = () => {
    if (appMode === 'host_or_local') {
      roundHUD.reset();
      renderUiForPhase();
    } else if (appMode === 'join') {
      joinRoomUI.render(uiRoot, activeJoinCode);
    } else if (appMode === 'remote_game') {
      remoteGameUI.invalidate();
      remoteGameUI.render(
        uiRoot,
        netClient.status,
        netClient.statusMessage,
        netClient.latestRoomState,
        remoteRenderer.latestSnapshot
      );
    } else if (appMode === 'controller') {
      controllerUI.invalidate();
      controllerUI.render(uiRoot, activeControllerCode);
    }
  };

  onLanguageChange(() => {
    refreshActiveUi();
    if (devPanel.isOpen()) devPanel.render();
    if (pauseMenu.isOpen()) pauseMenu.render();
  });
  inputBindings.onChange(() => {
    refreshActiveUi();
  });

  const applyRoute = (route: AppRoute) => {
    if (route.page !== 'controller') {
      controllerUI.deactivateFullscreenGuard(true);
    }
    if (route.page === 'menu') {
      goHome();
      return;
    }
    if (route.page === 'codex') {
      netClient.disconnect();
      remoteRenderer.teardownRound();
      appMode = 'host_or_local';
      canvas.style.display = 'block';
      match.goToCodex();
      return;
    }
    if (route.page === 'lobby') {
      netClient.disconnect();
      remoteRenderer.teardownRound();
      appMode = 'host_or_local';
      canvas.style.display = 'block';
      match.goToLobby();
      return;
    }
    if (route.page === 'host') {
      startOnlineHostRoom();
      return;
    }
    if (route.page === 'join') {
      netHost.stopHosting();
      netClient.disconnect();
      remoteRenderer.teardownRound();
      codexUI.unmount();
      appMode = 'join';
      activeJoinCode = route.roomCode ?? '';
      canvas.style.display = 'block';
      joinRoomUI.render(uiRoot, activeJoinCode);
      return;
    }
    if (route.page === 'game') {
      const code = sanitizeRoomCode(route.roomCode);
      if (netHost.isActive() && netHost.roomCode === code) {
        appMode = 'host_or_local';
        renderUiForPhase();
        return;
      }
      connectAsRemoteGame(code, getSavedNickname());
      return;
    }
    if (route.page === 'controller') {
      const code = sanitizeRoomCode(route.roomCode);
      if (code) {
        connectAsController(code, getSavedNickname());
      } else {
        netHost.stopHosting();
        netClient.disconnect();
        remoteRenderer.teardownRound();
        codexUI.unmount();
        appMode = 'controller';
        activeControllerCode = '';
        canvas.style.display = 'none';
        controllerUI.reset();
        controllerUI.activateFullscreenGuard();
        controllerUI.render(uiRoot, '');
      }
    }
  };

  router.onChange(applyRoute);
  applyRoute(initialRoute);

  // Global hotkeys: F1 Dev Panel, [1]-[6] Chaos Draft card pick, Space/Enter skip transitions
  inputProvider.onGlobalKeyDown((code) => {
    if (code === 'F1' && appMode === 'host_or_local') {
      audio.playUiClick();
      devPanel.toggle();
      return;
    }
    if (code === 'Escape') {
      if (pauseMenu.handleEscape()) {
        return;
      }
      if (devPanel.isOpen()) {
        devPanel.close();
        return;
      }
      if (appMode === 'host_or_local' && match.phase === 'LOBBY' && lobbyUI.isModalOpen()) {
        audio.playUiClick();
        lobbyUI.closeModal();
        return;
      }
      if (appMode === 'remote_game' && remoteGameUI.isLobbyModalOpen()) {
        audio.playUiClick();
        remoteGameUI.closeLobbyModal();
        return;
      }
      if (!(appMode === 'host_or_local' && match.phase === 'MAIN_MENU')) {
        pauseMenu.openPause();
        return;
      }
    }

    if (pauseMenu.isOpen()) {
      return;
    }

    if (appMode === 'remote_game' && netClient.status === 'connected') {
      const room = netClient.latestRoomState;
      if (room?.phase === 'CHAOS_DRAFT' && room.draft) {
        if (
          room.draft.stage === 'PICKING' &&
          room.draft.winnerPlayerId === netClient.assignedSlotId &&
          code.startsWith('Digit')
        ) {
          const num = Number(code.replace('Digit', ''));
          if (num >= 1 && num <= room.draft.offeredCards.length) {
            audio.playCardLock();
            netClient.sendDraftPick(num - 1);
          }
        }
      }
      return;
    }

    if (appMode !== 'host_or_local') return;

    if (match.phase === 'CHAOS_DRAFT' && match.draftState) {
      const ds = match.draftState;
      if (ds.stage === 'PICKING' && code.startsWith('Digit')) {
        const winnerSlot = match.settings.players[ds.winnerPlayerId];
        if (winnerSlot.input !== 'bot' && winnerSlot.input !== 'remote') {
          const num = Number(code.replace('Digit', ''));
          if (num >= 1 && num <= ds.offeredCards.length) {
            match.selectDraftCard(num - 1);
          }
        }
      }
    }
  });

  // Click directly on the 3D Settings PC or 3D Wardrobe in the walkable Lobby!
  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);

    if (appMode === 'host_or_local' && match.phase === 'LOBBY' && match.lobbyWorld && !lobbyUI.isModalOpen()) {
      const station = match.lobbyWorld.env.pickStationAtNdc(ndcX, ndcY, arenaCamera.camera);
      if (station) {
        lobbyUI.openStation(station);
      }
    } else if (
      appMode === 'remote_game' &&
      netClient.latestRoomState?.phase === 'LOBBY' &&
      !remoteGameUI.isLobbyModalOpen()
    ) {
      const station = remoteRenderer.pickLobbyStationAtNdc(ndcX, ndcY);
      if (station) {
        remoteGameUI.openLobbyStation(station);
      }
    }
  });

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    arenaCamera.setAspect(window.innerWidth / window.innerHeight);
  });

  // Expose debug handle cleanly on window for verification & diagnostics
  (window as unknown as { __CHAOS_PARTY__?: unknown }).__CHAOS_PARTY__ = {
    match,
    registry: contentRegistry,
    codex,
    devPanel,
    router,
    netHost,
    netClient,
    music,
  };

  const syncMusicMood = () => {
    if (appMode === 'controller') {
      music.setMood('none', false);
      return;
    }
    let phase: string = match.phase;
    let timeRemaining = match.roundController?.ctx.timeRemaining ?? 99;
    if (appMode === 'remote_game') {
      phase = netClient.latestRoomState?.phase ?? 'LOBBY';
      timeRemaining = remoteRenderer.latestSnapshot?.timeRemaining ?? 99;
    }
    let mood: MusicMood = 'lobby';
    let urgent = false;
    if (phase === 'ROUND_ACTIVE' || phase === 'ROUND_INTRO') {
      mood = 'round';
      urgent = phase === 'ROUND_ACTIVE' && timeRemaining <= 10;
    } else if (phase === 'MODE_VOTE' || phase === 'CHAOS_DRAFT') {
      mood = 'draft';
    }
    music.setMood(mood, urgent);
  };

  let lastFrame = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;

    pauseMenu.tickGamepad();
    syncMusicMood();

    if (appMode === 'host_or_local') {
      if (match.phase === 'MODE_VOTE' && !pauseMenu.isOpen()) {
        modeVoteUI.updateInputs(dt, inputProvider, uiRoot);
      }

      if (match.phase === 'LOBBY') {
        match.update(dt, inputProvider, lobbyUI.getFrozenSlotIds(), (pid, station) => {
          if (!lobbyUI.isModalOpen() && !pauseMenu.isOpen()) {
            lobbyUI.openStation(station, pid);
          }
        });
        lobbyUI.updateProximityPrompt(uiRoot);
      } else {
        match.update(dt, inputProvider);
      }
      netHost.tick(dt);

      if (match.phase === 'ROUND_INTRO' || match.phase === 'ROUND_ACTIVE') {
        roundHUD.renderLive(uiRoot);
      } else if (match.phase === 'ROUND_END') {
        roundEndUI.update(match.roundEndElapsed);
      }

      renderer.render(scene, arenaCamera.camera);
    } else if (appMode === 'join') {
      match.update(dt, inputProvider);
      renderer.render(scene, arenaCamera.camera);
    } else if (appMode === 'remote_game') {
      const room = netClient.latestRoomState;
      let consumedTick = false;
      if (
        netClient.status === 'connected' &&
        room?.phase === 'LOBBY'
      ) {
        if (!remoteGameUI.isLobbyModalOpen() && !pauseMenu.isOpen()) {
          const frame = inputProvider.pollPrimaryLocal();
          const near =
            netClient.assignedSlotId !== null
              ? remoteRenderer.getNearLobbyStationForSlot(netClient.assignedSlotId)
              : null;
          remoteGameUI.updateLobbyProximityPrompt(uiRoot, near);
          if (frame.actionPressed && near) {
            remoteGameUI.openLobbyStation(near);
            remoteRenderer.setLocalControlHint(netClient.assignedSlotId, 0, 0);
            netClient.sendInput({
              moveX: 0,
              moveZ: 0,
              jumpHeld: false,
              jumpPressed: false,
              actionHeld: false,
              actionPressed: false,
            });
          } else {
            remoteRenderer.setLocalControlHint(netClient.assignedSlotId, frame.moveX, frame.moveZ);
            netClient.sendInput(frame);
          }
          inputProvider.endTick();
          consumedTick = true;
        } else {
          remoteRenderer.setLocalControlHint(netClient.assignedSlotId, 0, 0);
          netClient.sendInput({
            moveX: 0,
            moveZ: 0,
            jumpHeld: false,
            jumpPressed: false,
            actionHeld: false,
            actionPressed: false,
          });
          inputProvider.endTick();
          consumedTick = true;
        }
      } else if (
        netClient.status === 'connected' &&
        (room?.phase === 'ROUND_INTRO' || room?.phase === 'ROUND_ACTIVE')
      ) {
        const frame = inputProvider.pollPrimaryLocal();
        remoteRenderer.setLocalControlHint(netClient.assignedSlotId, frame.moveX, frame.moveZ);
        netClient.sendInput(frame);
        inputProvider.endTick();
        consumedTick = true;
        remoteGameUI.render(
          uiRoot,
          netClient.status,
          netClient.statusMessage,
          room,
          remoteRenderer.latestSnapshot
        );
      } else if (netClient.status === 'connected' && room?.phase === 'ROUND_END') {
        remoteGameUI.tickRoundEnd(dt);
      }
      if (!consumedTick) {
        inputProvider.endTick();
      }
      remoteRenderer.update(dt);
      renderer.render(scene, arenaCamera.camera);
    } else if (appMode === 'controller') {
      const st = netClient.latestControllerState;
      if (
        netClient.status === 'connected' &&
        st &&
        (st.phase === 'ROUND_INTRO' || st.phase === 'ROUND_ACTIVE' || st.phase === 'LOBBY')
      ) {
        const frame = controllerUI.sampleCombinedInput(inputProvider);
        netClient.sendInput(frame);
      }
      inputProvider.endTick();
    }

    requestAnimationFrame(loop);
  };

  requestAnimationFrame(loop);
}

void bootstrap();
