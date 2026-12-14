import { getLanguage, LanguageCode } from './i18n';

export interface ColorTextEntry {
  hexCss: string;
  /** Brighter readable version for dark HUD backgrounds */
  hudTextCss: string;
  names: Record<LanguageCode, string>;
  /** Neuter/adjective form for traffic light phrases ("GREEN", "YELLOW", "RED") */
  lightNames: Record<LanguageCode, string>;
}

const GAME_COLORS: Record<string, ColorTextEntry> = {
  RED: {
    hexCss: '#FF4757',
    hudTextCss: '#FF5C6C',
    names: { en: 'RED', pl: 'CZERWONY', de: 'ROT', es: 'ROJO' },
    lightNames: { en: 'RED', pl: 'CZERWONE', de: 'ROT', es: 'ROJO' },
  },
  BLUE: {
    hexCss: '#1E90FF',
    hudTextCss: '#4DA6FF',
    names: { en: 'BLUE', pl: 'NIEBIESKI', de: 'BLAU', es: 'AZUL' },
    lightNames: { en: 'BLUE', pl: 'NIEBIESKIE', de: 'BLAU', es: 'AZUL' },
  },
  GOLD: {
    hexCss: '#FFC312',
    hudTextCss: '#FFD43B',
    names: { en: 'GOLD', pl: 'ZŁOTY', de: 'GOLD', es: 'DORADO' },
    lightNames: { en: 'GOLD', pl: 'ZŁOTE', de: 'GOLD', es: 'DORADO' },
  },
  YELLOW: {
    hexCss: '#FFC312',
    hudTextCss: '#FFD43B',
    names: { en: 'YELLOW', pl: 'ŻÓŁTY', de: 'GELB', es: 'AMARILLO' },
    lightNames: { en: 'YELLOW', pl: 'ŻÓŁTE', de: 'GELB', es: 'AMARILLO' },
  },
  GREEN: {
    hexCss: '#2ED573',
    hudTextCss: '#3AE374',
    names: { en: 'GREEN', pl: 'ZIELONY', de: 'GRÜN', es: 'VERDE' },
    lightNames: { en: 'GREEN', pl: 'ZIELONE', de: 'GRÜN', es: 'VERDE' },
  },
  PURPLE: {
    hexCss: '#A55EEA',
    hudTextCss: '#C084FC',
    names: { en: 'PURPLE', pl: 'FIOLETOWY', de: 'LILA', es: 'MORADO' },
    lightNames: { en: 'PURPLE', pl: 'FIOLETOWE', de: 'LILA', es: 'MORADO' },
  },
  ORANGE: {
    hexCss: '#FF7F50',
    hudTextCss: '#FF8C5A',
    names: { en: 'ORANGE', pl: 'POMARAŃCZOWY', de: 'ORANGE', es: 'NARANJA' },
    lightNames: { en: 'ORANGE', pl: 'POMARAŃCZOWE', de: 'ORANGE', es: 'NARANJA' },
  },
};

export interface LocalizedInRoundText {
  text: string;
  /** High-contrast color for text rendered on dark HUD pills (null = default white/yellow) */
  textColor: string | null;
  /** Vivid border/accent color matching the referenced color (null = default) */
  accentColor: string | null;
}

const EXACT_PHRASES: Record<
  string,
  { labels: Record<LanguageCode, string>; colorKey?: keyof typeof GAME_COLORS; customColor?: string }
> = {
  'GET READY!': {
    labels: { en: 'GET READY!', pl: 'PRZYGOTUJ SIĘ!', de: 'MACH DICH BEREIT!', es: '¡PREPÁRATE!' },
  },
  'GO!': {
    labels: { en: 'GO!', pl: 'START!', de: 'LOS!', es: '¡YA!' },
  },
  'BODY SWAP!': {
    labels: { en: 'BODY SWAP!', pl: 'ZAMIANA CIAŁ!', de: 'KÖRPERTAUSCH!', es: '¡CAMBIO DE CUERPO!' },
  },
  'STAY IN RING': {
    labels: { en: 'STAY IN RING', pl: 'ZOSTAŃ W KRĘGU', de: 'BLEIB IM RING', es: 'QUÉDATE EN EL ARO' },
  },
  'GRAB CROWN': {
    labels: { en: 'GRAB CROWN', pl: 'ZŁAP KORONĘ', de: 'SCHNAPP DIE KRONE', es: 'AGARRA LA CORONA' },
  },
  'CROWN DROPPED': {
    labels: {
      en: 'CROWN DROPPED',
      pl: 'KORONA UPUSZCZONA',
      de: 'KRONE FALLENGELASSEN',
      es: 'CORONA CAÍDA',
    },
  },
  'HOLD HILL': {
    labels: { en: 'HOLD HILL', pl: 'UTRZYMAJ WZGÓRZE', de: 'HALTE DEN HÜGEL', es: 'MANTÉN LA COLINA' },
  },
  'HILL MOVED': {
    labels: { en: 'HILL MOVED', pl: 'WZGÓRZE PRZENIESIONE', de: 'HÜGEL VERLEGT', es: 'COLINA MOVIDA' },
  },
  'OVERCHARGE!': {
    labels: { en: 'OVERCHARGE!', pl: 'PRZECIĄŻENIE!', de: 'ÜBERLADUNG!', es: '¡SOBRECARGA!' },
  },
  'LAVA SOON!': {
    labels: { en: 'LAVA SOON!', pl: 'ZARAZ LAWA!', de: 'BALD LAVA!', es: '¡LAVA PRONTO!' },
    customColor: '#FF8C5A',
  },
  'LAVA!': {
    labels: { en: 'LAVA!', pl: 'LAWA!', de: 'LAVA!', es: '¡LAVA!' },
    customColor: '#FF5C6C',
  },
  SAFE: {
    labels: { en: 'SAFE', pl: 'BEZPIECZNIE', de: 'SICHER', es: 'A SALVO' },
    customColor: '#3AE374',
  },
  GREEN: {
    labels: { en: 'GREEN', pl: 'ZIELONE', de: 'GRÜN', es: 'VERDE' },
    colorKey: 'GREEN',
  },
  YELLOW: {
    labels: { en: 'YELLOW', pl: 'ŻÓŁTE', de: 'GELB', es: 'AMARILLO' },
    colorKey: 'YELLOW',
  },
  'RED! FREEZE': {
    labels: { en: 'RED! FREEZE!', pl: 'CZERWONE! STÓJ!', de: 'ROT! STOPP!', es: '¡ROJO! ¡QUIETO!' },
    colorKey: 'RED',
  },
  HUNTER: {
    labels: { en: 'HUNTER', pl: 'ŁOWCA', de: 'JÄGER', es: 'CAZADOR' },
  },
  ZOMBIE: {
    labels: { en: 'ZOMBIE', pl: 'ZOMBIE', de: 'ZOMBIE', es: 'ZOMBI' },
  },
  PILOT: {
    labels: { en: 'PILOT', pl: 'PILOT', de: 'PILOT', es: 'PILOTO' },
  },
  RUNNER: {
    labels: { en: 'RUNNER', pl: 'UCIEKINIER', de: 'LÄUFER', es: 'CORREDOR' },
  },
};

const ONLY_WORD: Record<LanguageCode, string> = {
  en: 'ONLY!',
  pl: 'TYLKO',
  de: 'NUR',
  es: '¡SOLO',
};

export function localizeColorName(raw: string): string {
  const lang = getLanguage();
  const entry = GAME_COLORS[raw.trim().toUpperCase()];
  if (!entry) return raw;
  return entry.names[lang] ?? entry.names.en;
}

/**
 * Translates any live in-round mode status, banner, or overhead tag into the active language
 * AND returns matching highlight colors whenever a color (RED, BLUE, GREEN, GOLD, YELLOW, PURPLE, ORANGE)
 * is referenced.
 */
export function localizeInRoundText(raw: string | null | undefined): LocalizedInRoundText {
  if (!raw) return { text: '', textColor: null, accentColor: null };
  const lang = getLanguage();
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();

  // 1. Exact phrase matches (Red Light / Green Light, Lava, Crown, Hill, Banners, Role tags)
  const exact = EXACT_PHRASES[upper];
  if (exact) {
    const col = exact.colorKey ? GAME_COLORS[exact.colorKey] : null;
    return {
      text: exact.labels[lang] ?? exact.labels.en,
      textColor: col ? col.hudTextCss : (exact.customColor ?? null),
      accentColor: col ? col.hexCss : (exact.customColor ?? null),
    };
  }

  // 2. Color Drop patterns: "RED (2.1s)" and "RED ONLY!"
  const colorTimerMatch = /^([A-Z]+)\s*\(([^)]+)\)$/.exec(upper);
  if (colorTimerMatch && GAME_COLORS[colorTimerMatch[1]]) {
    const c = GAME_COLORS[colorTimerMatch[1]];
    const localizedCol = c.names[lang] ?? c.names.en;
    return {
      text: `${localizedCol} (${colorTimerMatch[2].toLowerCase()})`,
      textColor: c.hudTextCss,
      accentColor: c.hexCss,
    };
  }
  const colorOnlyMatch = /^([A-Z]+)\s+ONLY!$/.exec(upper);
  if (colorOnlyMatch && GAME_COLORS[colorOnlyMatch[1]]) {
    const c = GAME_COLORS[colorOnlyMatch[1]];
    const localizedCol = c.names[lang] ?? c.names.en;
    const text =
      lang === 'en'
        ? `${localizedCol} ${ONLY_WORD.en}`
        : lang === 'es'
          ? `${ONLY_WORD.es} ${localizedCol}!`
          : `${ONLY_WORD[lang]} ${localizedCol}!`;
    return {
      text,
      textColor: c.hudTextCss,
      accentColor: c.hexCss,
    };
  }

  // 3. Dynamic player-name & timer templates
  const bombColon = /^BOMB:\s*(.+)$/i.exec(trimmed);
  if (bombColon) {
    const prefix = lang === 'de' ? 'BOMBE' : lang === 'en' ? 'BOMB' : 'BOMBA';
    return { text: `${prefix}: ${bombColon[1]}`, textColor: '#FF5C6C', accentColor: '#FF4757' };
  }
  const bombFuse = /^BOMB\s+(.+)$/i.exec(trimmed);
  if (bombFuse) {
    const prefix = lang === 'de' ? 'BOMBE' : lang === 'en' ? 'BOMB' : 'BOMBA';
    return { text: `${prefix} ${bombFuse[1]}`, textColor: '#FF5C6C', accentColor: '#FF4757' };
  }
  const stormFuse = /^STORM\s+(.+)$/i.exec(trimmed);
  if (stormFuse) {
    const prefix = { en: 'STORM', pl: 'BURZA', de: 'STURM', es: 'TORMENTA' }[lang];
    return { text: `${prefix} ${stormFuse[1]}`, textColor: '#C084FC', accentColor: '#A55EEA' };
  }
  const crownColon = /^CROWN:\s*(.+)$/i.exec(trimmed);
  if (crownColon) {
    const prefix = { en: 'CROWN', pl: 'KORONA', de: 'KRONE', es: 'CORONA' }[lang];
    return { text: `${prefix}: ${crownColon[1]}`, textColor: '#FFD43B', accentColor: '#FFC312' };
  }
  const crownScore = /^CROWN\s+(.+)$/i.exec(trimmed);
  if (crownScore) {
    const prefix = { en: 'CROWN', pl: 'KORONA', de: 'KRONE', es: 'CORONA' }[lang];
    return { text: `${prefix} ${crownScore[1]}`, textColor: '#FFD43B', accentColor: '#FFC312' };
  }
  const coinsTag = /^(\d+)\s+COINS$/i.exec(trimmed);
  if (coinsTag) {
    const unit = { en: 'COINS', pl: 'MONET', de: 'MÜNZEN', es: 'MONEDAS' }[lang];
    return { text: `${coinsTag[1]} ${unit}`, textColor: null, accentColor: null };
  }
  const bossColon = /^BOSS:\s*(.+)$/i.exec(trimmed);
  if (bossColon) {
    const prefix = lang === 'es' ? 'JEFE' : 'BOSS';
    return { text: `${prefix}: ${bossColon[1]}`, textColor: null, accentColor: null };
  }
  const bossHp = /^BOSS\s+(.+)$/i.exec(trimmed);
  if (bossHp) {
    const prefix = lang === 'es' ? 'JEFE' : 'BOSS';
    return { text: `${prefix} ${bossHp[1]}`, textColor: null, accentColor: null };
  }
  const zombieColon = /^ZOMBIE:\s*(.+)$/i.exec(trimmed);
  if (zombieColon) {
    const prefix = lang === 'es' ? 'ZOMBI' : 'ZOMBIE';
    return { text: `${prefix}: ${zombieColon[1]}`, textColor: '#3AE374', accentColor: '#2ED573' };
  }
  const infectedColon = /^INFECTED:\s*(.+)$/i.exec(trimmed);
  if (infectedColon) {
    const prefix = { en: 'INFECTED', pl: 'ZARAŻONY', de: 'INFIZIERT', es: 'INFECTADO' }[lang];
    return { text: `${prefix}: ${infectedColon[1]}`, textColor: '#3AE374', accentColor: '#2ED573' };
  }
  const pilotColon = /^PILOT:\s*(.+)$/i.exec(trimmed);
  if (pilotColon) {
    const prefix = lang === 'es' ? 'PILOTO' : 'PILOT';
    return { text: `${prefix}: ${pilotColon[1]}`, textColor: null, accentColor: null };
  }
  const bitMatch = /^(.+)\s+BIT\s+(.+)$/.exec(trimmed);
  if (bitMatch) {
    const verb = { en: 'BIT', pl: 'UGRYZŁ', de: 'BISS', es: 'MORDIÓ A' }[lang];
    return { text: `${bitMatch[1]} ${verb} ${bitMatch[2]}`, textColor: null, accentColor: null };
  }
  const reloadMatch = /^(.+)\s+RELOAD!$/.exec(trimmed);
  if (reloadMatch) {
    const word = { en: 'RELOAD!', pl: 'PRZEŁADOWANIE!', de: 'NACHLADEN!', es: '¡RECARGA!' }[lang];
    return { text: `${reloadMatch[1]} ${word}`, textColor: null, accentColor: null };
  }
  const outMatch = /^(.+)\s+OUT!$/.exec(trimmed);
  if (outMatch) {
    const word = { en: 'OUT!', pl: 'ODPADA!', de: 'RAUS!', es: '¡FUERA!' }[lang];
    return { text: `${outMatch[1]} ${word}`, textColor: null, accentColor: null };
  }
  const powerMatch = /^(.+):\s*(SHIELD|BLAST|BOOST)$/.exec(trimmed);
  if (powerMatch) {
    const map: Record<string, Record<LanguageCode, string>> = {
      SHIELD: { en: 'SHIELD', pl: 'TARCZA', de: 'SCHILD', es: 'ESCUDO' },
      BLAST: { en: 'BLAST', pl: 'WYBUCH', de: 'EXPLOSION', es: 'ONDA' },
      BOOST: { en: 'BOOST', pl: 'PRZYSPIESZENIE', de: 'TURBO', es: 'IMPULSO' },
    };
    return {
      text: `${powerMatch[1]}: ${map[powerMatch[2]][lang]}`,
      textColor: null,
      accentColor: null,
    };
  }

  return { text: trimmed, textColor: null, accentColor: null };
}

/**
 * Localizes standings display values such as "12 pts", "5 coins", "45 DMG".
 */
export function localizeStandingsValue(raw: string): string {
  const lang = getLanguage();
  const pts = /^(\d+)\s+pts$/i.exec(raw.trim());
  if (pts) {
    const unit = { en: 'pts', pl: 'pkt', de: 'Pkt', es: 'pts' }[lang];
    return `${pts[1]} ${unit}`;
  }
  const coins = /^(\d+)\s+coins$/i.exec(raw.trim());
  if (coins) {
    const unit = { en: 'coins', pl: 'monet', de: 'Münzen', es: 'monedas' }[lang];
    return `${coins[1]} ${unit}`;
  }
  const dmg = /^(\d+)\s+DMG$/i.exec(raw.trim());
  if (dmg) {
    const unit = { en: 'DMG', pl: 'OBR', de: 'SCH', es: 'DAÑO' }[lang];
    return `${dmg[1]} ${unit}`;
  }
  return raw;
}
