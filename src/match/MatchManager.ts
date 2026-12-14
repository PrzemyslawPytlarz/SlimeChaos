import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { ArenaCamera } from '../arena/ArenaCamera';
import { BaseArena } from '../arena/BaseArena';
import { ChaosDraftManager, DraftOfferCard } from '../chaosCards/ChaosDraftManager';
import { AudioManager } from '../core/AudioManager';
import { CodexPreferences } from '../core/CodexPreferences';
import { ContentRegistry } from '../core/ContentRegistry';
import {
  CosmeticHatId,
  getSavedUnlockedHats,
  isSecretHatId,
  saveUnlockedHats,
} from '../core/cosmetics';
import {
  createDefaultMatchSettings,
  getActiveHumanIds,
  getActivePlayerSlots,
  getTotalPlannedRounds,
  MatchSettings,
  sanitizeMatchSettings,
  saveHostHatId,
} from '../core/MatchSettings';
import { DraftStage, MatchPhase, PlayerId, PlayerSlotConfig, RoundOutcome } from '../core/types';
import { modeSupportsTeams } from '../modes/BaseGameMode';
import { InputProvider } from '../player/InputProvider';
import { LobbyStationId, LobbyWorld } from './LobbyWorld';
import { MatchStatsTracker, PlayerFunStatAward } from './MatchStatsTracker';
import { ModeVotePool } from './ModeVotePool';
import { RoundController } from './RoundController';
import {
  assignBalancedTeamsByScore,
  decodeModeVote,
  resolveLobbyTeamCount,
} from './TeamAssignment';

export interface DraftRuntimeState {
  stage: DraftStage;
  stageTimer: number;
  eligiblePlayerIds: PlayerId[];
  highlightedLotteryIndex: number;
  lotteryHopTimer: number;
  lotteryHopsRemaining: number;
  winnerPlayerId: PlayerId;
  offeredCards: DraftOfferCard[];
  highlightedCardIndex: number;
  lockedCardIndex: number;
  lockedCardName: string;
  botBrowseTimer: number;
  botTargetCardIndex: number;
}

export class MatchManager {
  public readonly registry: ContentRegistry;
  public readonly codex: CodexPreferences;
  public readonly audio: AudioManager;
  public readonly draftManager: ChaosDraftManager;
  public readonly modeVotePool: ModeVotePool;
  public readonly statsTracker = new MatchStatsTracker();

  public settings: MatchSettings = createDefaultMatchSettings();
  public phase: MatchPhase = 'MAIN_MENU';
  public isSandboxMode = false;
  public sandboxFromCodex = false;

  public currentRoundIndex = 0; // 1-based during match
  public totalPlannedRounds = 0;
  public isSuddenDeath = false;
  public matchScores: Map<PlayerId, number> = new Map();
  public previousMatchScores: Map<PlayerId, number> = new Map();
  public matchAwards: Record<string, PlayerFunStatAward> = {};
  public unlockedHatsByPlayer: Map<PlayerId, Set<CosmeticHatId>> = new Map();
  public roundEndElapsed = 0;

  public currentModeId = 'sumo_knockout';
  public currentRoundIsTeam = false;
  public currentMapId = 'floating_courtyard';
  public lastRoundOutcome: RoundOutcome | null = null;
  public draftState: DraftRuntimeState | null = null;

  public roundController: RoundController | null = null;
  public lobbyWorld: LobbyWorld | null = null;
  private backdropArena: BaseArena | null = null;
  private roundEndTimer = 0;
  private mapCycleQueue: string[] = [];
  private listeners: Set<() => void> = new Set();

  constructor(
    private readonly rapier: typeof RAPIER,
    private readonly scene: THREE.Scene,
    private readonly camera: ArenaCamera,
    registry: ContentRegistry,
    codex: CodexPreferences,
    audio: AudioManager
  ) {
    this.registry = registry;
    this.codex = codex;
    this.audio = audio;
    this.draftManager = new ChaosDraftManager(registry.cards);
    this.modeVotePool = new ModeVotePool();
    this.unlockedHatsByPlayer.set(0, new Set(getSavedUnlockedHats()));
    this.mountBackdropArena('floating_courtyard');
  }

  public getUnlockedHats(playerId: PlayerId): CosmeticHatId[] {
    return [...(this.unlockedHatsByPlayer.get(playerId) ?? [])];
  }

  public setPlayerUnlockedHats(playerId: PlayerId, hats: readonly CosmeticHatId[]): void {
    const clean = new Set<CosmeticHatId>(hats.filter((h) => isSecretHatId(h)));
    this.unlockedHatsByPlayer.set(playerId, clean);
  }

  public exportUnlockedHatsRecord(): Record<string, CosmeticHatId[]> {
    const out: Record<string, CosmeticHatId[]> = {};
    for (const [pid, set] of this.unlockedHatsByPlayer) {
      if (set.size > 0) {
        out[String(pid)] = [...set];
      }
    }
    return out;
  }

  public unlockAndEquipHat(playerId: PlayerId, hatId: CosmeticHatId): void {
    let set = this.unlockedHatsByPlayer.get(playerId);
    if (!set) {
      set = new Set();
      this.unlockedHatsByPlayer.set(playerId, set);
    }
    if (isSecretHatId(hatId)) {
      set.add(hatId);
    }
    const slot = this.settings.players[playerId];
    if (playerId === 0 && slot && slot.input !== 'remote') {
      saveUnlockedHats(set);
      saveHostHatId(hatId);
    }
    const next = structuredClone(this.settings);
    if (next.players[playerId]) {
      next.players[playerId].hatId = hatId;
      this.updateSettings(next, true);
    } else {
      this.emitChange();
    }
  }

  public onStateChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public emitChange(): void {
    for (const fn of this.listeners) fn();
  }

  public updateSettings(next: MatchSettings, emit = true): void {
    this.settings = sanitizeMatchSettings(next);
    if (this.lobbyWorld) {
      this.lobbyWorld.syncSlots(this.getActiveSlots(), this.settings.playerJumps);
    }
    if (emit) {
      this.emitChange();
    }
  }

  public getActiveSlots(): PlayerSlotConfig[] {
    return getActivePlayerSlots(this.settings);
  }

  public getActiveTeamCount(): number | null {
    return resolveLobbyTeamCount(
      this.getActiveSlots().length,
      this.settings.teamCountMode,
      this.settings.fairTeamsOnly
    );
  }

  public getTeamEligibleModeIds(): string[] {
    if (this.getActiveTeamCount() === null) return [];
    return this.registry.modes.filter((m) => modeSupportsTeams(m)).map((m) => m.id);
  }

  public goToMainMenu(): void {
    this.teardownRound();
    this.teardownLobbyWorld();
    this.isSandboxMode = false;
    this.sandboxFromCodex = false;
    this.draftState = null;
    this.phase = 'MAIN_MENU';
    this.mountBackdropArena(this.currentMapId);
    this.emitChange();
  }

  public goToCodex(): void {
    this.teardownRound();
    this.teardownLobbyWorld();
    this.isSandboxMode = false;
    this.sandboxFromCodex = false;
    this.phase = 'CODEX';
    this.mountBackdropArena(this.currentMapId);
    this.emitChange();
  }

  public goToLobby(): void {
    this.teardownRound();
    this.teardownBackdropArena();
    this.isSandboxMode = false;
    this.sandboxFromCodex = false;
    this.phase = 'LOBBY';
    this.mountLobbyWorld();
    this.emitChange();
  }

  /**
   * Starts a full match from Lobby settings.
   */
  public startMatch(): void {
    this.settings = sanitizeMatchSettings(this.settings);
    if (getActivePlayerSlots(this.settings).length < 2) {
      return;
    }
    this.teardownRound();
    this.teardownLobbyWorld();
    this.isSandboxMode = false;
    this.sandboxFromCodex = false;
    this.isSuddenDeath = false;
    this.currentRoundIndex = 0;
    this.totalPlannedRounds = getTotalPlannedRounds(this.settings);
    this.lastRoundOutcome = null;

    const slots = this.getActiveSlots();
    const activeIds = slots.map((s) => s.id);
    this.matchScores.clear();
    this.previousMatchScores.clear();
    this.matchAwards = {};
    this.statsTracker.reset(activeIds);
    for (const pid of activeIds) {
      this.matchScores.set(pid, 0);
      this.previousMatchScores.set(pid, 0);
    }

    this.draftManager.resetForMatch(activeIds, this.settings.picksPerPlayer);
    this.rebuildMapQueue();

    if (this.settings.modeRotation === 'vote_pool') {
      this.modeVotePool.reset(activeIds);
      // Auto-submit votes for AI bots right away
      const allModeIds = this.registry.getAllModeIds();
      const teamEligible = this.getTeamEligibleModeIds();
      for (const slot of slots) {
        if (slot.input === 'bot') {
          this.modeVotePool.autoSubmitForBot(slot.id, this.codex, allModeIds, Math.random, teamEligible);
        }
      }
      this.phase = 'MODE_VOTE';
      this.mountBackdropArena(this.currentMapId);
      this.emitChange();

      // If all players are bots, finalize immediately
      if (this.modeVotePool.areAllPlayersDone(activeIds)) {
        this.finalizeModeVoteAndBegin();
      }
    } else {
      const decoded = decodeModeVote(this.settings.modeRotation);
      this.currentModeId = decoded.modeId;
      this.currentRoundIsTeam = decoded.isTeam;
      this.beginFirstRoundOrDraft();
    }
  }

  public finalizeModeVoteAndBegin(): void {
    const activeIds = this.getActiveSlots().map((s) => s.id);
    const allModeIds = this.registry.getAllModeIds();
    const teamEligible = this.getTeamEligibleModeIds();
    for (const pid of activeIds) {
      if (!this.modeVotePool.isPlayerDone(pid)) {
        this.modeVotePool.autoSubmitForBot(pid, this.codex, allModeIds, Math.random, teamEligible);
      }
    }
    this.modeVotePool.finalizeAndShuffle();
    this.beginFirstRoundOrDraft();
  }

  private beginFirstRoundOrDraft(): void {
    if (this.settings.cleanFirstRound) {
      this.launchNextMatchRound();
    } else {
      this.beginChaosDraft();
    }
  }

  /**
   * Launches an instant Dev / Codex Sandbox round with chosen Mode + Map + Chaos Cards.
   */
  public launchSandbox(
    modeId: string,
    mapId: string,
    cardIds: readonly string[],
    fromCodex = false
  ): void {
    this.teardownRound();
    this.teardownLobbyWorld();
    this.isSandboxMode = true;
    this.sandboxFromCodex = fromCodex;
    this.isSuddenDeath = false;
    this.currentModeId = modeId;
    this.currentMapId = mapId;
    this.draftManager.setActiveCardIds(cardIds);
    this.currentRoundIndex = 1;
    this.totalPlannedRounds = 1;

    this.startRoundWith(modeId, mapId, cardIds, false, false);
  }

  public restartSandboxRound(): void {
    if (!this.isSandboxMode) return;
    this.launchSandbox(
      this.currentModeId,
      this.currentMapId,
      this.draftManager.getActiveCardIds(),
      this.sandboxFromCodex
    );
  }

  private rebuildMapQueue(): void {
    const allMapIds = this.registry.getAllMapIds();
    const humanIds = getActiveHumanIds(this.settings);
    const activeIds = this.getActiveSlots().map((s) => s.id);
    const likedMaps = this.codex.getActiveLikedMaps(humanIds, activeIds, allMapIds);
    this.mapCycleQueue = [...likedMaps].sort(() => Math.random() - 0.5);
  }

  private drawNextMapId(): string {
    if (this.settings.mapRotation !== 'liked_pool') {
      return this.settings.mapRotation;
    }
    if (this.mapCycleQueue.length === 0) {
      this.rebuildMapQueue();
    }
    return this.mapCycleQueue.shift() ?? 'floating_courtyard';
  }

  private drawNextModeEntry(): { modeId: string; isTeam: boolean } {
    if (this.settings.modeRotation !== 'vote_pool') {
      return decodeModeVote(this.settings.modeRotation);
    }
    return decodeModeVote(this.modeVotePool.drawNextMode() ?? 'sumo_knockout');
  }

  private launchNextMatchRound(suddenDeath = false): void {
    this.isSuddenDeath = suddenDeath;
    if (!suddenDeath) {
      this.currentRoundIndex++;
    }
    const drawn = this.drawNextModeEntry();
    const mapId = this.drawNextMapId();
    this.currentModeId = drawn.modeId;
    this.currentMapId = mapId;

    const isFinalRound = !suddenDeath && this.currentRoundIndex >= this.totalPlannedRounds;
    this.startRoundWith(
      drawn.modeId,
      mapId,
      this.draftManager.getActiveCardIds(),
      isFinalRound,
      suddenDeath,
      drawn.isTeam && !suddenDeath
    );
  }

  private startRoundWith(
    modeId: string,
    mapId: string,
    cardIds: readonly string[],
    isFinalRound: boolean,
    isSuddenDeath: boolean,
    wantTeamRound = false
  ): void {
    this.teardownBackdropArena();
    this.teardownRound();

    const modeMeta = this.registry.getMode(modeId) ?? this.registry.modes[0];
    const mapMeta = this.registry.getMap(mapId) ?? this.registry.maps[0];
    const cardDefs = cardIds
      .map((id) => this.registry.getCard(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    let roundSlots = this.getActiveSlots();
    if (this.isSandboxMode && roundSlots.length < 2) {
      // Ensure 1-click Dev/Codex Sandbox always has at least 2 participants without mutating Lobby slots
      const hasP1 = roundSlots.some((s) => s.id === 0);
      roundSlots = hasP1
        ? [...roundSlots, { id: 1, name: 'Sandbox Bot', input: 'bot' }]
        : [
            { id: 0, name: this.settings.players[0].name, input: 'keyboard_p1' },
            { id: 1, name: 'Sandbox Bot', input: 'bot' },
          ];
    }

    const resolvedTeamCount =
      wantTeamRound && modeSupportsTeams(modeMeta)
        ? resolveLobbyTeamCount(
            roundSlots.length,
            this.settings.teamCountMode,
            this.settings.fairTeamsOnly
          )
        : null;
    const isTeamRound = resolvedTeamCount !== null && resolvedTeamCount >= 2;
    this.currentRoundIsTeam = isTeamRound;
    const teamAssignments = isTeamRound
      ? assignBalancedTeamsByScore(
          roundSlots.map((s) => s.id),
          this.matchScores,
          resolvedTeamCount!
        )
      : undefined;

    if (!this.isSandboxMode) {
      this.statsTracker.startRound();
    }

    this.roundController = new RoundController(this.rapier, this.scene, this.camera, this.audio, {
      modeMeta,
      mapMeta,
      cardDefs,
      playerSlots: roundSlots,
      roundDuration: this.settings.roundTimerSeconds,
      isFinalRound,
      doubleFinalRoundPoints: this.settings.doubleFinalRoundPoints,
      isSuddenDeath,
      playerJumps: this.settings.playerJumps,
      statsTracker: this.isSandboxMode ? undefined : this.statsTracker,
      teamAssignments,
      teamCount: isTeamRound ? resolvedTeamCount! : undefined,
    });

    this.phase = 'ROUND_INTRO';
    this.emitChange();
  }

  private beginChaosDraft(): void {
    const pickerId = this.draftManager.popNextPicker();
    if (pickerId === null) {
      this.matchAwards = this.statsTracker.computeFunniestPlayerAwards(
        this.getActiveSlots().map((s) => s.id)
      );
      this.phase = 'MATCH_SUMMARY';
      this.mountBackdropArena(this.currentMapId);
      this.emitChange();
      return;
    }

    const offered = this.draftManager.dealOfferForPlayer(
      pickerId,
      this.codex,
      this.settings.cardsPerDraft,
      this.settings.conflictPolicy
    );

    if (offered.length === 0) {
      // No eligible cards left for this player — proceed cleanly to next round
      this.launchNextMatchRound();
      return;
    }

    const slots = this.getActiveSlots();
    const eligiblePlayerIds = slots.map((s) => s.id);
    const targetCardIdx = Math.floor(Math.random() * offered.length);

    this.draftState = {
      stage: 'LOTTERY_PAUSE',
      stageTimer: 0.6,
      eligiblePlayerIds,
      highlightedLotteryIndex: 0,
      lotteryHopTimer: 0.08,
      lotteryHopsRemaining: 14 + Math.floor(Math.random() * 6),
      winnerPlayerId: pickerId,
      offeredCards: offered,
      highlightedCardIndex: -1,
      lockedCardIndex: -1,
      lockedCardName: '',
      botBrowseTimer: 2.4,
      botTargetCardIndex: targetCardIdx,
    };

    this.teardownRound();
    this.mountBackdropArena(this.currentMapId);
    this.phase = 'CHAOS_DRAFT';
    this.emitChange();
  }

  /**
   * Player or Bot confirms one of the offered Chaos Cards (0..offeredCards.length-1).
   */
  public selectDraftCard(cardIndex: number): void {
    const ds = this.draftState;
    if (!ds || this.phase !== 'CHAOS_DRAFT' || ds.stage !== 'PICKING') return;
    if (cardIndex < 0 || cardIndex >= ds.offeredCards.length) return;

    const chosen = ds.offeredCards[cardIndex];
    this.draftManager.lockInCard(chosen.card.id, this.settings.conflictPolicy);
    ds.stage = 'CARD_LOCKED';
    ds.lockedCardIndex = cardIndex;
    ds.lockedCardName = chosen.card.name;
    ds.stageTimer = 1.85;
    this.audio.playCardLock();
    this.emitChange();
  }

  /**
   * Transitions (Chaos Draft lottery & Round End point absorption) play out naturally
   * without manual skipping so everyone sees all points and picks clearly.
   */
  public skipCurrentTransition(): void {
    // Intentionally disabled: neither ROUND_END nor CHAOS_DRAFT can be skipped.
  }

  public update(
    dt: number,
    inputProvider: InputProvider,
    frozenLobbySlots?: ReadonlySet<PlayerId>,
    onLobbyStationInteract?: (playerId: PlayerId, station: LobbyStationId) => void
  ): void {
    // 0. Interactive 3D Walkable Lobby
    if (this.phase === 'LOBBY' && this.lobbyWorld) {
      this.lobbyWorld.update(dt, inputProvider, frozenLobbySlots, onLobbyStationInteract);
      return;
    }

    // 1. Live orbiting 3D backdrop arena during menu/draft/summary screens
    if (this.backdropArena) {
      this.backdropArena.update(dt);
      this.camera.update(dt);
    }

    // 2. Active Round simulation
    if (this.roundController && (this.phase === 'ROUND_INTRO' || this.phase === 'ROUND_ACTIVE')) {
      this.roundController.updateFrame(dt, inputProvider);
      if (this.phase === 'ROUND_INTRO' && this.roundController.introTimer <= 0) {
        this.phase = 'ROUND_ACTIVE';
        this.emitChange();
      }
      if (this.roundController.isFinished && this.roundController.outcome) {
        this.handleRoundFinished(this.roundController.outcome);
      }
      return;
    }

    // 3. Post-Round Point Absorption Stage (~3.5s, skippable with Space/Enter)
    if (this.phase === 'ROUND_END') {
      this.roundEndElapsed += dt;
      this.roundEndTimer -= dt;
      if (this.roundEndTimer <= 0) {
        this.advanceAfterRoundEnd();
      }
      return;
    }

    // 4. 3-Stage Chaos Draft state progression
    if (this.phase === 'CHAOS_DRAFT' && this.draftState) {
      this.updateChaosDraft(dt, inputProvider);
    }
  }

  private handleRoundFinished(outcome: RoundOutcome): void {
    this.lastRoundOutcome = outcome;

    this.previousMatchScores.clear();
    for (const slot of this.getActiveSlots()) {
      const prev = this.matchScores.get(slot.id) ?? 0;
      this.previousMatchScores.set(slot.id, prev);
    }

    for (const pl of outcome.placements) {
      const prev = this.previousMatchScores.get(pl.playerId) ?? 0;
      this.matchScores.set(pl.playerId, prev + pl.pointsAwarded);
    }

    const maxAwarded = Math.max(0, ...outcome.placements.map((p) => p.pointsAwarded));
    const lastOrbAbsorbTime = maxAwarded > 0 ? 0.35 + (maxAwarded - 1) * 0.28 + 0.42 : 0.4;

    this.phase = 'ROUND_END';
    this.roundEndElapsed = 0;
    // Wait ~3.0s AFTER the final point orb finishes absorbing so players can admire scores!
    this.roundEndTimer = Math.max(4.6, lastOrbAbsorbTime + 3.0);
    this.emitChange();
  }

  private advanceAfterRoundEnd(): void {
    if (this.isSandboxMode) {
      this.restartSandboxRound();
      return;
    }

    // Did we finish the final scheduled round (or Sudden Death)?
    if (this.isSuddenDeath || this.currentRoundIndex >= this.totalPlannedRounds) {
      // Check for a tie for 1st place -> Sudden Death!
      const sorted = [...this.matchScores.entries()].sort((a, b) => b[1] - a[1]);
      const topScore = sorted[0]?.[1] ?? 0;
      const tiedLeaders = sorted.filter(([, s]) => s === topScore);

      if (tiedLeaders.length > 1 && !this.isSuddenDeath) {
        this.launchNextMatchRound(true);
        return;
      }

      this.teardownRound();
      this.matchAwards = this.statsTracker.computeFunniestPlayerAwards(
        this.getActiveSlots().map((s) => s.id)
      );
      this.mountBackdropArena(this.currentMapId);
      this.phase = 'MATCH_SUMMARY';
      this.emitChange();
      return;
    }

    // Otherwise run the inter-round Chaos Draft!
    if (this.draftManager.getRemainingDrafts() > 0) {
      this.beginChaosDraft();
    } else {
      this.launchNextMatchRound(false);
    }
  }

  private updateChaosDraft(dt: number, inputProvider: InputProvider): void {
    const ds = this.draftState!;
    if (ds.stage === 'LOTTERY_PAUSE') {
      ds.stageTimer -= dt;
      if (ds.stageTimer <= 0) {
        ds.stage = 'LOTTERY_SPIN';
        ds.lotteryHopTimer = 0.06;
        this.emitChange();
      }
    } else if (ds.stage === 'LOTTERY_SPIN') {
      ds.lotteryHopTimer -= dt;
      if (ds.lotteryHopTimer <= 0) {
        ds.lotteryHopsRemaining--;
        if (ds.lotteryHopsRemaining <= 0) {
          ds.highlightedLotteryIndex = Math.max(0, ds.eligiblePlayerIds.indexOf(ds.winnerPlayerId));
          ds.stage = 'LOTTERY_REVEAL';
          ds.stageTimer = 2.1;
          this.audio.playCardReveal();
          this.emitChange();
        } else {
          ds.highlightedLotteryIndex = (ds.highlightedLotteryIndex + 1) % ds.eligiblePlayerIds.length;
          // Smooth deceleration curve as hops decrease
          const slowFactor = Math.max(0, 1 - ds.lotteryHopsRemaining / 16);
          ds.lotteryHopTimer = 0.065 + slowFactor * slowFactor * 0.24;
          this.audio.playLotteryTick();
          this.emitChange();
        }
      }
    } else if (ds.stage === 'LOTTERY_REVEAL') {
      ds.stageTimer -= dt;
      if (ds.stageTimer <= 0) {
        const winnerSlot = this.settings.players[ds.winnerPlayerId];
        ds.stage = 'PICKING';
        ds.highlightedCardIndex = winnerSlot?.input === 'bot' ? 0 : -1;
        ds.botBrowseTimer = 2.4;
        this.emitChange();
      }
    } else if (ds.stage === 'PICKING') {
      const winnerSlot = this.settings.players[ds.winnerPlayerId];
      if (winnerSlot.input === 'bot') {
        // AI Bot visibly browses & highlights cards for ~2.4s before locking in!
        const prevTick = Math.floor(ds.botBrowseTimer * 3.2);
        ds.botBrowseTimer -= dt;
        const nextTick = Math.floor(ds.botBrowseTimer * 3.2);
        if (nextTick !== prevTick && ds.botBrowseTimer > 0.35) {
          ds.highlightedCardIndex = (ds.highlightedCardIndex + 1) % ds.offeredCards.length;
          this.audio.playLotteryTick();
          this.emitChange();
        } else if (ds.botBrowseTimer <= 0.35 && ds.highlightedCardIndex !== ds.botTargetCardIndex) {
          ds.highlightedCardIndex = ds.botTargetCardIndex;
          this.emitChange();
        }
        if (ds.botBrowseTimer <= 0) {
          this.selectDraftCard(ds.botTargetCardIndex);
        }
      } else {
        // Winning human player can navigate cards with their bound keyboard/gamepad!
        const nav = inputProvider.pollUiNav(winnerSlot.input, dt);
        if (nav.dx !== 0) {
          const baseIdx = ds.highlightedCardIndex < 0 ? 0 : ds.highlightedCardIndex;
          ds.highlightedCardIndex =
            (baseIdx + nav.dx + ds.offeredCards.length) % ds.offeredCards.length;
          this.audio.playUiClick();
          this.emitChange();
        }
        if (nav.confirm) {
          this.selectDraftCard(Math.max(0, ds.highlightedCardIndex));
        }
        inputProvider.endTick();
      }
    } else if (ds.stage === 'CARD_LOCKED') {
      ds.stageTimer -= dt;
      if (ds.stageTimer <= 0) {
        this.draftState = null;
        this.launchNextMatchRound(false);
      }
    }
  }

  public mountLobbyWorld(): void {
    if (this.lobbyWorld) {
      this.lobbyWorld.syncSlots(this.getActiveSlots(), this.settings.playerJumps);
      return;
    }
    this.teardownBackdropArena();
    this.lobbyWorld = new LobbyWorld(
      this.rapier,
      this.scene,
      this.camera,
      this.audio,
      this.getActiveSlots(),
      this.settings.playerJumps,
      (playerId, hatId) => this.unlockAndEquipHat(playerId, hatId)
    );
  }

  public teardownLobbyWorld(): void {
    if (this.lobbyWorld) {
      this.lobbyWorld.dispose();
      this.lobbyWorld = null;
    }
  }

  public mountBackdropArena(mapId: string): void {
    this.teardownLobbyWorld();
    this.teardownBackdropArena();
    const meta = this.registry.getMap(mapId) ?? this.registry.maps[0];
    this.backdropArena = new BaseArena(meta, this.scene, null, null, 'none');
    this.camera.resetEffects();
    this.camera.setMode('menu_orbit', this.backdropArena.halfExtent);
  }

  public teardownBackdropArena(): void {
    if (this.backdropArena) {
      this.backdropArena.dispose();
      this.backdropArena = null;
    }
  }

  public teardownRound(): void {
    if (this.roundController) {
      this.roundController.dispose();
      this.roundController = null;
    }
  }

  public dispose(): void {
    this.teardownRound();
    this.teardownLobbyWorld();
    this.teardownBackdropArena();
  }
}
