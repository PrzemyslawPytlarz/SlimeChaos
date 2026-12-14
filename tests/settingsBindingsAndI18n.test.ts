import { describe, expect, it } from 'vitest';
import { AudioManager } from '../src/core/AudioManager';
import {
  COSMETIC_HATS,
  EYE_STYLES,
  getCosmeticHatName,
  getEyeStyleName,
  getVisibleCosmeticHats,
  sanitizeCosmeticHatId,
  sanitizeEyeStyleId,
} from '../src/core/cosmetics';
import {
  applyMatchPreset,
  createDefaultMatchSettings,
  detectActiveMatchPreset,
  MATCH_PRESETS,
} from '../src/core/MatchSettings';
import { CodexPreferences } from '../src/core/CodexPreferences';
import { MusicManager } from '../src/core/MusicManager';
import { formatFunStatAward, MatchStatsTracker } from '../src/match/MatchStatsTracker';
import { ModeVotePool } from '../src/match/ModeVotePool';
import {
  assignBalancedTeamsByScore,
  decodeModeVote,
  encodeModeVote,
  resolveLobbyTeamCount,
} from '../src/match/TeamAssignment';
import { localizeColorName, localizeInRoundText, localizeStandingsValue } from '../src/core/gameTextI18n';
import {
  CARD_TRANSLATIONS,
  localizeActionLabel,
  localizeCardName,
  localizeMapName,
  localizeModeName,
  MAP_TRANSLATIONS,
  MODE_TRANSLATIONS,
} from '../src/core/contentI18n';
import { contentRegistry } from '../src/core/ContentRegistry';
import {
  detectBrowserLanguage,
  DICTIONARIES,
  getLanguage,
  setLanguage,
  SUPPORTED_LANGUAGES,
  t,
} from '../src/core/i18n';
import {
  createDefaultBindings,
  formatGamepadButton,
  formatKeyCode,
  formatMoveKeysSummary,
  InputBindingsStore,
} from '../src/core/InputBindings';
import { InputProvider } from '../src/player/InputProvider';
import { CharacterMesh } from '../src/player/CharacterMesh';

describe('Settings: i18n, InputBindings, Audio Volume & Input Suspension', () => {
  it('provides complete translations across all 4 supported languages (en, pl, de, es)', () => {
    expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual(['en', 'pl', 'de', 'es']);
    const enKeys = Object.keys(DICTIONARIES.en).sort();
    expect(enKeys.length).toBeGreaterThan(80);

    for (const lang of SUPPORTED_LANGUAGES) {
      const dict = DICTIONARIES[lang.code];
      expect(Object.keys(dict).sort()).toEqual(enKeys);
      for (const k of enKeys) {
        expect(dict[k as keyof typeof dict].trim().length, `Empty translation ${lang.code}.${k}`).toBeGreaterThan(0);
      }
    }

    const prev = getLanguage();
    setLanguage('pl');
    expect(t('pause.title')).toBe('MENU PAUZY');
    expect(t('draft.stackLabel', { count: 3 })).toBe('AKTYWNE KARTY CHAOSU (3)');
    setLanguage('de');
    expect(t('settings.title')).toBe('EINSTELLUNGEN');
    setLanguage('es');
    expect(t('settings.title')).toBe('AJUSTES');
    setLanguage(prev);
  });

  it('auto-detects default language from browser locale list with English fallback', () => {
    expect(detectBrowserLanguage(['pl-PL', 'en-US'])).toBe('pl');
    expect(detectBrowserLanguage(['de-AT'])).toBe('de');
    expect(detectBrowserLanguage(['es-419', 'en'])).toBe('es');
    expect(detectBrowserLanguage(['fr-FR', 'pl'])).toBe('pl');
    expect(detectBrowserLanguage(['fr-FR', 'ja-JP'])).toBe('en');
    expect(detectBrowserLanguage([])).toBe('en');
  });

  it('translates all 20 modes, 12 maps, and 40 Chaos Cards across pl, de, and es', () => {
    const modeIds = contentRegistry.getAllModeIds();
    const mapIds = contentRegistry.getAllMapIds();
    const cardIds = contentRegistry.getAllCardIds();

    for (const lang of ['pl', 'de', 'es'] as const) {
      for (const id of modeIds) {
        const entry = MODE_TRANSLATIONS[lang][id];
        expect(entry?.name.trim().length, `Missing mode name ${lang}.${id}`).toBeGreaterThan(0);
        expect(entry?.description.trim().length, `Missing mode desc ${lang}.${id}`).toBeGreaterThan(0);
      }
      for (const id of mapIds) {
        const entry = MAP_TRANSLATIONS[lang][id];
        expect(entry?.name.trim().length, `Missing map name ${lang}.${id}`).toBeGreaterThan(0);
        expect(entry?.description.trim().length, `Missing map desc ${lang}.${id}`).toBeGreaterThan(0);
      }
      for (const id of cardIds) {
        const entry = CARD_TRANSLATIONS[lang][id];
        expect(entry?.name.trim().length, `Missing card name ${lang}.${id}`).toBeGreaterThan(0);
        expect(entry?.description.trim().length, `Missing card desc ${lang}.${id}`).toBeGreaterThan(0);
      }
    }

    const prev = getLanguage();
    setLanguage('pl');
    expect(localizeModeName(contentRegistry.getMode('hot_potato')!)).toBe('Gorący Ziemniak');
    expect(localizeMapName(contentRegistry.getMap('floating_courtyard')!)).toBe('Lewitujący Dziedziniec');
    expect(localizeCardName(contentRegistry.getCard('moon_gravity')!)).toBe('Księżycowa Grawitacja');
    expect(localizeActionLabel('THROW')).toBe('RZUT');
    setLanguage(prev);
  });

  it('rebinds keyboard and gamepad inputs with automatic swap-on-conflict and clean reset', () => {
    const store = new InputBindingsStore(createDefaultBindings());

    expect(formatMoveKeysSummary(store.get().keyboardP1)).toBe('WASD');
    expect(formatMoveKeysSummary(store.get().keyboardP2)).toBe('ARROWS');

    // Swapping jump (Space) and action (KeyE) inside P1
    store.setKeyboardKey('keyboardP1', 'jump', 'KeyE');
    expect(store.get().keyboardP1.jump).toBe('KeyE');
    expect(store.get().keyboardP1.action).toBe('Space');

    // Escape cannot be bound as a gameplay key
    store.setKeyboardKey('keyboardP1', 'up', 'Escape');
    expect(store.get().keyboardP1.up).toBe('KeyW');

    // Custom move keys format cleanly
    store.setKeyboardKey('keyboardP1', 'up', 'KeyI');
    store.setKeyboardKey('keyboardP1', 'left', 'KeyJ');
    store.setKeyboardKey('keyboardP1', 'down', 'KeyK');
    store.setKeyboardKey('keyboardP1', 'right', 'KeyL');
    expect(formatMoveKeysSummary(store.get().keyboardP1)).toBe('I/J/K/L');
    expect(formatKeyCode('ShiftLeft')).toBe('L-SHIFT');

    // Gamepad swap: bind jump (0) to current action (2) -> action becomes 0
    store.setGamepadButton('jump', 2);
    expect(store.get().gamepad.jump).toBe(2);
    expect(store.get().gamepad.action).toBe(0);
    expect(formatGamepadButton(9)).toBe('START / OPTIONS');

    store.setGamepadStick('right');
    expect(store.get().gamepad.stick).toBe('right');

    // Profile reset restores only that profile
    store.resetProfile('gamepad');
    expect(store.get().gamepad).toEqual(createDefaultBindings().gamepad);
    expect(store.get().keyboardP1.up).toBe('KeyI');

    store.resetProfile('keyboardP1');
    expect(store.get().keyboardP1).toEqual(createDefaultBindings().keyboardP1);
  });

  it('suspends local gameplay input while Pause Menu is open without blocking remote inputs', () => {
    const store = new InputBindingsStore(createDefaultBindings());
    const provider = new InputProvider(store);

    provider.setRemoteInput(1, {
      moveX: 1,
      moveZ: 0,
      jumpHeld: true,
      jumpPressed: true,
      actionHeld: false,
      actionPressed: false,
    });

    provider.setGameplaySuspended(true);
    expect(provider.isGameplaySuspended()).toBe(true);

    // Local slot is frozen while menu is open
    const localFrame = provider.pollPrimaryLocal();
    expect(localFrame.moveX).toBe(0);
    expect(localFrame.jumpHeld).toBe(false);

    // Remote players keep moving seamlessly because match does not pause
    const remoteFrame = provider.pollSlot('remote', 1);
    expect(remoteFrame.moveX).toBe(1);
    expect(remoteFrame.jumpHeld).toBe(true);
  });

  it('clamps and persists SFX volume cleanly in AudioManager', () => {
    const audio = new AudioManager();
    audio.setVolume(0.65);
    expect(audio.getVolume()).toBeCloseTo(0.65, 2);
    audio.setVolume(2.5);
    expect(audio.getVolume()).toBe(1);
    audio.setVolume(-0.4);
    expect(audio.getVolume()).toBe(0);
    audio.setVolume(1);
  });

  it('builds all procedural 3D cosmetic hats, keeps secret hats hidden until unlocked, and preserves cosmetic hat after mode hat override', () => {
    expect(COSMETIC_HATS.length).toBe(38); // none + 35 standard + 2 secret (parkour_crown, soccer_cap)
    const defaultVisible = getVisibleCosmeticHats([]);
    expect(defaultVisible.length).toBe(36);
    expect(defaultVisible.some((h) => h.id === 'parkour_crown')).toBe(false);
    expect(defaultVisible.some((h) => h.id === 'soccer_cap')).toBe(false);
    const afterUnlock = getVisibleCosmeticHats(['parkour_crown', 'soccer_cap']);
    expect(afterUnlock.length).toBe(38);
    expect(afterUnlock.some((h) => h.id === 'parkour_crown')).toBe(true);
    expect(afterUnlock.some((h) => h.id === 'soccer_cap')).toBe(true);
    expect(sanitizeCosmeticHatId('wizard')).toBe('wizard');
    expect(sanitizeCosmeticHatId('unknown_hat')).toBe('none');

    for (const h of COSMETIC_HATS) {
      expect(h.svg).toContain('<svg');
      for (const lang of ['en', 'pl', 'de', 'es'] as const) {
        expect(h.names[lang].trim().length, `Missing hat name ${lang}.${h.id}`).toBeGreaterThan(0);
      }
    }

    const mesh = new CharacterMesh('HatTester', 0xff4757, '#FF4757');
    for (const h of COSMETIC_HATS) {
      mesh.setCosmeticHat(h.id);
      expect(mesh.getHatType()).toBe(h.id);
    }

    // Headgear mode hats (e.g. Crown) override cosmetic hat & restore it when cleared;
    // held items (bomb, dodgeball) are carried at the right side while keeping the cosmetic hat!
    mesh.setCosmeticHat('propeller');
    expect(mesh.getHatType()).toBe('propeller');
    mesh.setHatType('crown');
    expect(mesh.getHatType()).toBe('crown');
    expect(mesh.getHeldItemType()).toBe('none');
    mesh.setHatType('none');
    expect(mesh.getHatType()).toBe('propeller');

    mesh.setHatType('bomb');
    expect(mesh.getHeldItemType()).toBe('bomb');
    expect(mesh.getHatType()).toBe('propeller');
    mesh.setHatType('ball');
    expect(mesh.getHeldItemType()).toBe('ball');
    expect(mesh.getHatType()).toBe('propeller');
    mesh.setHatType('none');
    expect(mesh.getHeldItemType()).toBe('none');
    expect(mesh.getHatType()).toBe('propeller');

    const prev = getLanguage();
    setLanguage('pl');
    expect(getCosmeticHatName('top_hat')).toBe('Cylinder');
    setLanguage(prev);

    mesh.dispose();
  });

  it('localizes live in-round mode statuses, banners, overhead tags, and color-codes color prompts', () => {
    const prev = getLanguage();
    setLanguage('pl');

    const redTimer = localizeInRoundText('RED (2.5s)');
    expect(redTimer.text).toBe('CZERWONY (2.5s)');
    expect(redTimer.textColor).toBe('#FF5C6C');
    expect(redTimer.accentColor).toBe('#FF4757');

    const blueOnly = localizeInRoundText('BLUE ONLY!');
    expect(blueOnly.text).toBe('TYLKO NIEBIESKI!');
    expect(blueOnly.accentColor).toBe('#1E90FF');

    const redLight = localizeInRoundText('RED! FREEZE');
    expect(redLight.text).toBe('CZERWONE! STÓJ!');
    expect(redLight.accentColor).toBe('#FF4757');

    const greenLight = localizeInRoundText('GREEN');
    expect(greenLight.text).toBe('ZIELONE');
    expect(greenLight.accentColor).toBe('#2ED573');

    expect(localizeColorName('ORANGE')).toBe('POMARAŃCZOWY');
    expect(localizeInRoundText('GRAB CROWN').text).toBe('ZŁAP KORONĘ');
    expect(localizeInRoundText('BOMB 3.2s').text).toBe('BOMBA 3.2s');
    expect(localizeInRoundText('GET READY!').text).toBe('PRZYGOTUJ SIĘ!');
    expect(localizeStandingsValue('14 coins')).toBe('14 monet');

    setLanguage('de');
    expect(localizeInRoundText('GREEN').text).toBe('GRÜN');
    expect(localizeInRoundText('LAVA SOON!').text).toBe('BALD LAVA!');

    setLanguage('es');
    expect(localizeInRoundText('BLUE ONLY!').text).toBe('¡SOLO AZUL!');

    setLanguage(prev);
  });

  it('clamps music volume and switches moods cleanly in MusicManager', () => {
    const audio = new AudioManager();
    const music = new MusicManager(audio);
    music.setVolume(0.75);
    expect(music.getVolume()).toBeCloseTo(0.75, 2);
    music.setVolume(3.0);
    expect(music.getVolume()).toBe(1);
    music.setVolume(-0.2);
    expect(music.getVolume()).toBe(0);
    music.setMood('lobby');
    expect(music.getMood()).toBe('lobby');
    music.setMood('draft');
    expect(music.getMood()).toBe('draft');
    music.setMood('round', true);
    expect(music.getMood()).toBe('round');
    music.setMood('none');
    expect(music.getMood()).toBe('none');
  });

  it('builds all 22 procedural 3D slime eye styles with 4-language names and switches cleanly on CharacterMesh', () => {
    expect(EYE_STYLES.length).toBe(22);
    expect(sanitizeEyeStyleId('visor')).toBe('visor');
    expect(sanitizeEyeStyleId('invalid_eye')).toBe('classic');

    for (const e of EYE_STYLES) {
      expect(e.svg).toContain('<svg');
      for (const lang of ['en', 'pl', 'de', 'es'] as const) {
        expect(e.names[lang].trim().length, `Missing eye name ${lang}.${e.id}`).toBeGreaterThan(0);
      }
    }

    const mesh = new CharacterMesh('EyeTester', 0x00b4d8, '#00B4D8');
    for (const e of EYE_STYLES) {
      mesh.setEyeStyle(e.id);
      expect(mesh.getEyeStyle()).toBe(e.id);
    }

    const prev = getLanguage();
    setLanguage('pl');
    expect(getEyeStyleName('cyclops')).toBe('Cyklop');
    expect(getEyeStyleName('sunglasses')).toBe('Okulary');
    setLanguage(prev);

    mesh.dispose();
  });

  it('applies and detects all 4 quick Match Presets while preserving player slots and rotations', () => {
    expect(MATCH_PRESETS.length).toBe(4);
    const base = createDefaultMatchSettings();
    base.players[0].name = 'CustomHost';
    base.modeRotation = 'sumo_knockout';
    base.mapRotation = 'pinball_palace';
    expect(detectActiveMatchPreset(base)).toBe('classic_chaos');

    for (const preset of MATCH_PRESETS) {
      const next = applyMatchPreset(base, preset.id);
      expect(detectActiveMatchPreset(next)).toBe(preset.id);
      expect(next.players[0].name).toBe('CustomHost');
      expect(next.modeRotation).toBe('sumo_knockout');
      expect(next.mapRotation).toBe('pinball_palace');
    }

    const custom = applyMatchPreset(base, 'quick_party');
    custom.roundTimerSeconds = 77;
    expect(detectActiveMatchPreset(custom)).toBeNull();
  });

  it('tracks match stats and assigns ONE unique funniest stat per player where they lead', () => {
    const tracker = new MatchStatsTracker();
    tracker.reset([0, 1, 2]);
    tracker.startRound();

    // P0 jumps constantly and falls first out
    for (let i = 0; i < 15; i++) tracker.recordJump(0);
    tracker.recordElimination(0, 1, true); // P0 first out + void fall, P1 gets elimination

    // P1 gets multiple eliminations & bumps
    tracker.recordElimination(2, 1, false);
    for (let i = 0; i < 6; i++) tracker.recordBump(1, 2);

    // P2 stands still forever (Arena Statue)
    tracker.recordMotionTick(2, 8.5, 0, true);
    tracker.recordMotionTick(0, 3.0, 4.0, true);
    tracker.recordMotionTick(1, 3.0, 4.5, true);

    const awards = tracker.computeFunniestPlayerAwards([0, 1, 2]);
    expect(Object.keys(awards).sort()).toEqual(['0', '1', '2']);
    const usedKeys = new Set(Object.values(awards).map((a) => a.statKey));
    expect(usedKeys.size).toBe(3); // All 3 players receive distinct funniest stats!
    expect(awards['0'].statKey).toBe('firstOuts');
    expect(awards['1'].statKey).toBe('eliminations');

    const prev = getLanguage();
    setLanguage('pl');
    const formatted = formatFunStatAward(awards['0']);
    expect(formatted.title).toBe('Magnes na Kłopoty');
    expect(formatted.detail).toContain('1');
    setLanguage(prev);
  });

  it('resolves fair/auto team counts and deals balanced teams 1,2,1,2 by match score', () => {
    // Auto default table with fairTeamsOnly = true
    for (const n of [2, 4, 8, 10, 14]) {
      expect(resolveLobbyTeamCount(n, 'auto', true)).toBe(2);
    }
    for (const n of [6, 9, 15]) {
      expect(resolveLobbyTeamCount(n, 'auto', true)).toBe(3);
    }
    for (const n of [12, 16]) {
      expect(resolveLobbyTeamCount(n, 'auto', true)).toBe(4);
    }
    // Uneven counts blocked when fairTeamsOnly = true, allowed when false
    for (const n of [3, 5, 7, 11, 13]) {
      expect(resolveLobbyTeamCount(n, 'auto', true)).toBeNull();
      expect(resolveLobbyTeamCount(n, 'auto', false)).toBe(2);
    }
    // Manual host team count respects fairTeamsOnly and min 1 player per team
    expect(resolveLobbyTeamCount(4, 3, true)).toBeNull();
    expect(resolveLobbyTeamCount(4, 3, false)).toBe(3);
    expect(resolveLobbyTeamCount(2, 3, false)).toBeNull(); // fewer players than teams!
    expect(resolveLobbyTeamCount(6, 3, true)).toBe(3);

    // Balanced score dealing: 1st & 2nd place strictly on opposite teams (1,2,1,2)
    const scores4 = new Map<number, number>([
      [0, 12],
      [1, 9],
      [2, 5],
      [3, 1],
    ]);
    const teams2 = assignBalancedTeamsByScore([0, 1, 2, 3], scores4, 2, () => 0.5);
    expect(teams2.get(0)).toBe(0);
    expect(teams2.get(1)).toBe(1);
    expect(teams2.get(2)).toBe(0);
    expect(teams2.get(3)).toBe(1);

    // 3 teams for 6 players: 1,2,3,1,2,3
    const scores6 = new Map<number, number>([
      [0, 20],
      [1, 18],
      [2, 15],
      [3, 12],
      [4, 8],
      [5, 3],
    ]);
    const teams3 = assignBalancedTeamsByScore([0, 1, 2, 3, 4, 5], scores6, 3, () => 0.5);
    expect([0, 1, 2, 3, 4, 5].map((id) => teams3.get(id))).toEqual([0, 1, 2, 0, 1, 2]);

    // ModeVotePool accepts FFA and :team only for eligible modes
    const pool = new ModeVotePool();
    const codex = new CodexPreferences();
    pool.reset([0]);
    const allIds = contentRegistry.getAllModeIds();
    expect(pool.submitPick(0, encodeModeVote('sumo_knockout', true), codex, allIds, ['sumo_knockout'])).toBe(true);
    expect(pool.submitPick(0, encodeModeVote('boss_raid', true), codex, allIds, ['sumo_knockout'])).toBe(false);
    expect(pool.submitPick(0, 'sumo_knockout', codex, allIds, ['sumo_knockout'])).toBe(true);
    expect(decodeModeVote('sumo_knockout:team')).toEqual({ modeId: 'sumo_knockout', isTeam: true });
    expect(decodeModeVote('sumo_knockout')).toEqual({ modeId: 'sumo_knockout', isTeam: false });
  });
});
