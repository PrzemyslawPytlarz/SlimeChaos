import { describe, expect, it } from 'vitest';
import { ChaosDraftManager } from '../src/chaosCards/ChaosDraftManager';
import { CodexPreferences } from '../src/core/CodexPreferences';
import { contentRegistry } from '../src/core/ContentRegistry';
import {
  createDefaultMatchSettings,
  getTotalPlannedRounds,
  MAX_ROUND_TIMER,
  sanitizeMatchSettings,
} from '../src/core/MatchSettings';
import { ModeVotePool } from '../src/match/ModeVotePool';

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('Codex Preferences, Mode Vote Pool, Chaos Draft & Match Settings', () => {
  it('enforces MatchSettings bounds including timer, picks, and draft card limits', () => {
    const s = createDefaultMatchSettings();
    s.roundTimerSeconds = 300;
    s.picksPerPlayer = 25;
    s.cardsPerDraft = 18;
    s.playerJumps = 9;
    const clean = sanitizeMatchSettings(s);
    expect(clean.roundTimerSeconds).toBe(MAX_ROUND_TIMER);
    expect(clean.picksPerPlayer).toBe(12);
    expect(clean.cardsPerDraft).toBe(10);
    expect(clean.playerJumps).toBe(5);

    // Default settings have bots OFF (only P1 enabled; P2-P4 off) and default 2 jumps (double jump)
    const def = createDefaultMatchSettings();
    expect(def.playerJumps).toBe(2);
    expect(def.players[0].input).toBe('keyboard_p1');
    expect(def.players[1].input).toBe('off');
    expect(def.players[2].input).toBe('off');
    expect(def.players[3].input).toBe('off');

    // 4 active players * 2 picks + 1 clean first round = 9 rounds
    def.players[1].input = 'bot';
    def.players[2].input = 'bot';
    def.players[3].input = 'bot';
    expect(getTotalPlannedRounds(def)).toBe(9);
    def.cleanFirstRound = false;
    expect(getTotalPlannedRounds(def)).toBe(8);
  });

  it('shares one unified local Codex across all local players while honoring per-player remote online overrides', () => {
    const storage = makeMemoryStorage();
    const codex = new CodexPreferences(storage);
    const allCards = contentRegistry.getAllCardIds();

    // Everything starts enabled by default
    expect(codex.getLikedIds(0, 'cards', allCards)).toHaveLength(40);

    // Local Codex enables only 6 specific cards -> applies to ALL local players (0, 1, 2, 3)
    codex.clearTab(0, 'cards', allCards);
    const localEnabled = ['moon_gravity', 'turbo_speed', 'ice_rink', 'tiny_mode', 'minefield', 'dizzy_camera'];
    localEnabled.forEach((id) => codex.setLiked(0, 'cards', id, true));

    expect(codex.getLikedIds(0, 'cards', allCards)).toEqual(
      allCards.filter((id) => localEnabled.includes(id))
    );
    expect(codex.getLikedIds(1, 'cards', allCards)).toHaveLength(6);
    expect(codex.getLikedIds(2, 'cards', allCards)).toHaveLength(6);

    // Reload from storage verifies persistence of shared local Codex
    const reloaded = new CodexPreferences(storage);
    expect(reloaded.getLikedIds(0, 'cards', allCards)).toHaveLength(6);
    expect(reloaded.getLikedIds(3, 'cards', allCards)).toHaveLength(6);

    // Remote online player (slot 1) uses their OWN personal Codex settings independently!
    reloaded.setRemoteProfileOverride(1, {
      unlikedModes: [],
      unlikedMaps: [],
      unlikedCards: allCards.filter((id) => id !== 'zero_g_float' && id !== 'bubble_shield'),
    });
    expect(reloaded.getLikedIds(1, 'cards', allCards)).toEqual(
      allCards.filter((id) => id === 'zero_g_float' || id === 'bubble_shield')
    );
    // Local host (slot 0) remains unaffected
    expect(reloaded.getLikedIds(0, 'cards', allCards)).toHaveLength(6);

    // Online map rotation strictly uses the Host's enabled maps (ignoring remote guests' map overrides)
    const allMaps = contentRegistry.getAllMapIds();
    reloaded.clearTab(0, 'maps', allMaps);
    reloaded.setLiked(0, 'maps', 'floating_courtyard', true);
    reloaded.setLiked(0, 'maps', 'pinball_palace', true);
    expect(reloaded.getActiveLikedMaps([0, 1], [0, 1], allMaps)).toEqual([
      'floating_courtyard',
      'pinball_palace',
    ]);
  });

  it('enforces Move-or-Die Mode Vote liked filtering, duplicates allowed, and draw-without-replacement', () => {
    const codex = new CodexPreferences(makeMemoryStorage());
    const allModes = contentRegistry.getAllModeIds();

    // Restrict local Codex (slot 0) to only sumo_knockout & hot_potato;
    // give remote online player (slot 1) their own full Codex override!
    codex.clearTab(0, 'modes', allModes);
    codex.setLiked(0, 'modes', 'sumo_knockout', true);
    codex.setLiked(0, 'modes', 'hot_potato', true);
    codex.setRemoteProfileOverride(1, { unlikedModes: [], unlikedMaps: [], unlikedCards: [] });

    const votePool = new ModeVotePool();
    votePool.reset([0, 1]);

    // P1 cannot submit an unliked mode
    expect(votePool.submitPick(0, 'paint_war', codex, allModes)).toBe(false);

    // P1 submits 3 modes WITH duplicates inside their own 3 picks!
    expect(votePool.submitPick(0, 'sumo_knockout', codex, allModes)).toBe(true);
    expect(votePool.submitPick(0, 'sumo_knockout', codex, allModes)).toBe(true);
    expect(votePool.submitPick(0, 'hot_potato', codex, allModes)).toBe(true);
    expect(votePool.isPlayerDone(0)).toBe(true);
    // 4th pick rejected
    expect(votePool.submitPick(0, 'hot_potato', codex, allModes)).toBe(false);

    // P2 also adds a duplicate sumo_knockout + 2 other modes
    expect(votePool.submitPick(1, 'sumo_knockout', codex, allModes)).toBe(true);
    expect(votePool.submitPick(1, 'gold_rush', codex, allModes)).toBe(true);
    expect(votePool.submitPick(1, 'paint_war', codex, allModes)).toBe(true);

    votePool.finalizeAndShuffle(() => 0.42);
    expect(votePool.getRemainingPool()).toHaveLength(6);

    // Drawing 6 times removes 1 each time and preserves exact duplicate counts!
    const drawn: string[] = [];
    for (let i = 0; i < 6; i++) {
      const m = votePool.drawNextMode();
      expect(m).not.toBeNull();
      drawn.push(m!);
      expect(votePool.getRemainingPool()).toHaveLength(5 - i);
    }

    expect(drawn.filter((m) => m === 'sumo_knockout')).toHaveLength(3);
    expect(drawn.filter((m) => m === 'hot_potato')).toHaveLength(1);
    expect(drawn.filter((m) => m === 'gold_rush')).toHaveLength(1);
    expect(drawn.filter((m) => m === 'paint_war')).toHaveLength(1);
  });

  it('implements bag-shuffle draft queue, 5-card personal liked offer, no duplicates, and BLOCK/REPLACE conflicts', () => {
    const codex = new CodexPreferences(makeMemoryStorage());
    const draft = new ChaosDraftManager(contentRegistry.cards);

    // Balanced bag-shuffle: 3 players * 2 picks = 6 turns, 2 per player
    draft.resetForMatch([0, 1, 2], 2);
    const queue = draft.getTurnQueueSnapshot();
    expect(queue).toHaveLength(6);
    expect(queue.filter((p) => p === 0)).toHaveLength(2);
    expect(queue.filter((p) => p === 1)).toHaveLength(2);
    expect(queue.filter((p) => p === 2)).toHaveLength(2);
    // First cycle contains each player once
    expect(new Set(queue.slice(0, 3)).size).toBe(3);

    // Restrict P1 liked cards to 6 cards including conflicting #gravity cards
    const allCardIds = contentRegistry.getAllCardIds();
    codex.clearTab(0, 'cards', allCardIds);
    const subset = [
      'moon_gravity',
      'heavy_boots',
      'zero_g_float',
      'turbo_speed',
      'ice_rink',
      'minefield',
    ];
    subset.forEach((id) => codex.setLiked(0, 'cards', id, true));

    // Initial 5-card offer strictly from P1's liked pool
    const offer1 = draft.dealOfferForPlayer(0, codex, 5, 'BLOCK');
    expect(offer1).toHaveLength(5);
    expect(offer1.every((o) => subset.includes(o.card.id))).toBe(true);

    // Lock in moon_gravity (#gravity)
    const lock1 = draft.lockInCard('moon_gravity', 'BLOCK');
    expect(lock1.added?.id).toBe('moon_gravity');
    expect(draft.getActiveCardIds()).toEqual(['moon_gravity']);

    // Under BLOCK policy: heavy_boots & zero_g_float (#gravity) AND moon_gravity (duplicate) are excluded!
    const offerBlock = draft.dealOfferForPlayer(0, codex, 5, 'BLOCK');
    const blockIds = offerBlock.map((o) => o.card.id);
    expect(blockIds).not.toContain('moon_gravity');
    expect(blockIds).not.toContain('heavy_boots');
    expect(blockIds).not.toContain('zero_g_float');
    expect(blockIds.sort()).toEqual(['ice_rink', 'minefield', 'turbo_speed']);

    // Under REPLACE policy: heavy_boots & zero_g_float ARE offered with replacesCardIds = ['moon_gravity']
    const offerReplace = draft.dealOfferForPlayer(0, codex, 5, 'REPLACE');
    const heavyOffer = offerReplace.find((o) => o.card.id === 'heavy_boots');
    expect(heavyOffer).toBeDefined();
    expect(heavyOffer?.replacesCardIds).toEqual(['moon_gravity']);

    // Locking heavy_boots under REPLACE cleanly swaps out moon_gravity
    const lock2 = draft.lockInCard('heavy_boots', 'REPLACE');
    expect(lock2.added?.id).toBe('heavy_boots');
    expect(lock2.replacedIds).toEqual(['moon_gravity']);
    expect(draft.getActiveCardIds()).toEqual(['heavy_boots']);

    // Stacking a non-conflicting card permanently accumulates both
    draft.lockInCard('ice_rink', 'REPLACE');
    expect(draft.getActiveCardIds()).toEqual(['heavy_boots', 'ice_rink']);
  });
});
