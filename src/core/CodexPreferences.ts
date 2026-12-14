import { PlayerId } from './types';

export type CodexItemKind = 'modes' | 'maps' | 'cards';

export interface SerializedCodexProfile {
  unlikedModes: string[];
  unlikedMaps: string[];
  unlikedCards: string[];
}

interface SerializedCodexData {
  version: number;
  shared?: SerializedCodexProfile;
  profiles?: Record<string, SerializedCodexProfile>;
}

const STORAGE_KEY = 'chaos_cards_party_codex_v1';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getSafeStorage(customStorage?: StorageLike): StorageLike | null {
  if (customStorage) return customStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Tracks a single shared local Codex (enabled Modes, Maps, and Chaos Cards) for all local players,
 * while supporting independent per-slot remote profiles (`remoteOverrides`) sent by online players.
 * Internally stores disabled IDs so newly added content defaults to ENABLED automatically.
 */
export class CodexPreferences {
  private localUnliked: Record<CodexItemKind, Set<string>> = {
    modes: new Set(),
    maps: new Set(),
    cards: new Set(),
  };
  private remoteOverrides: Map<PlayerId, Record<CodexItemKind, Set<string>>> = new Map();
  private storage: StorageLike | null;
  private listeners: Set<() => void> = new Set();

  constructor(customStorage?: StorageLike) {
    this.storage = getSafeStorage(customStorage);
    this.load();
  }

  public onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.save();
    for (const fn of this.listeners) fn();
  }

  public exportProfile(_playerId: PlayerId = 0): SerializedCodexProfile {
    return {
      unlikedModes: [...this.localUnliked.modes],
      unlikedMaps: [...this.localUnliked.maps],
      unlikedCards: [...this.localUnliked.cards],
    };
  }

  public setRemoteProfileOverride(playerId: PlayerId, profile: SerializedCodexProfile): void {
    this.remoteOverrides.set(playerId, {
      modes: new Set(Array.isArray(profile.unlikedModes) ? profile.unlikedModes : []),
      maps: new Set(Array.isArray(profile.unlikedMaps) ? profile.unlikedMaps : []),
      cards: new Set(Array.isArray(profile.unlikedCards) ? profile.unlikedCards : []),
    });
  }

  public clearRemoteProfileOverride(playerId: PlayerId): void {
    this.remoteOverrides.delete(playerId);
  }

  public clearAllRemoteOverrides(): void {
    this.remoteOverrides.clear();
  }

  private getEffectiveUnliked(playerId: PlayerId, kind: CodexItemKind): Set<string> {
    const override = this.remoteOverrides.get(playerId);
    return override ? override[kind] : this.localUnliked[kind];
  }

  public isLiked(playerId: PlayerId, kind: CodexItemKind, id: string): boolean {
    return !this.getEffectiveUnliked(playerId, kind).has(id);
  }

  public setLiked(_playerId: PlayerId, kind: CodexItemKind, id: string, liked: boolean): void {
    const set = this.localUnliked[kind];
    if (liked) {
      set.delete(id);
    } else {
      set.add(id);
    }
    this.emit();
  }

  public toggleLiked(playerId: PlayerId, kind: CodexItemKind, id: string): boolean {
    const next = !this.isLiked(playerId, kind, id);
    this.setLiked(playerId, kind, id, next);
    return next;
  }

  public likeAll(_playerId: PlayerId, kind: CodexItemKind): void {
    this.localUnliked[kind].clear();
    this.emit();
  }

  public clearTab(_playerId: PlayerId, kind: CodexItemKind, allIds: readonly string[]): void {
    const set = this.localUnliked[kind];
    set.clear();
    for (const id of allIds) {
      set.add(id);
    }
    this.emit();
  }

  public copyProfileToAll(_sourcePlayerId: PlayerId): void {
    // Local Codex is unified across all local players; emit to keep listeners synced.
    this.emit();
  }

  /**
   * Strictly returns only the IDs enabled for the given player (remote profile if online, shared local Codex otherwise).
   */
  public getLikedIds(playerId: PlayerId, kind: CodexItemKind, allIds: readonly string[]): string[] {
    const unlikedSet = this.getEffectiveUnliked(playerId, kind);
    return allIds.filter((id) => !unlikedSet.has(id));
  }

  public getLikedCount(playerId: PlayerId, kind: CodexItemKind, allIds: readonly string[]): number {
    return this.getLikedIds(playerId, kind, allIds).length;
  }

  /**
   * Returns the host's enabled map pool (used both locally and online so the host controls map rotation).
   */
  public getActiveLikedMaps(
    _humanPlayerIds: readonly PlayerId[],
    _fallbackPlayerIds: readonly PlayerId[],
    allMapIds: readonly string[]
  ): string[] {
    const result = allMapIds.filter((id) => !this.localUnliked.maps.has(id));
    return result.length > 0 ? result : [...allMapIds];
  }

  public resetAll(): void {
    this.localUnliked.modes.clear();
    this.localUnliked.maps.clear();
    this.localUnliked.cards.clear();
    this.emit();
  }

  private save(): void {
    if (!this.storage) return;
    try {
      const shared: SerializedCodexProfile = {
        unlikedModes: [...this.localUnliked.modes],
        unlikedMaps: [...this.localUnliked.maps],
        unlikedCards: [...this.localUnliked.cards],
      };
      const payload: SerializedCodexData = {
        version: 2,
        shared,
        profiles: { '0': shared },
      };
      this.storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota / storage access errors
    }
  }

  private load(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SerializedCodexData>;
      if (!parsed || typeof parsed !== 'object') return;
      const prof = parsed.shared ?? parsed.profiles?.['0'];
      if (!prof) return;
      this.localUnliked.modes = new Set(Array.isArray(prof.unlikedModes) ? prof.unlikedModes : []);
      this.localUnliked.maps = new Set(Array.isArray(prof.unlikedMaps) ? prof.unlikedMaps : []);
      this.localUnliked.cards = new Set(Array.isArray(prof.unlikedCards) ? prof.unlikedCards : []);
    } catch {
      // Corrupted storage falls back to defaults
    }
  }
}
