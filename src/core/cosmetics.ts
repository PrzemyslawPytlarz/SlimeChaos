import { getLanguage, LanguageCode } from './i18n';

export type CosmeticHatId =
  | 'none'
  | 'top_hat'
  | 'party_hat'
  | 'wizard'
  | 'cowboy'
  | 'chef'
  | 'cap'
  | 'beanie'
  | 'viking'
  | 'pirate'
  | 'halo'
  | 'devil_horns'
  | 'bunny_ears'
  | 'cat_ears'
  | 'propeller'
  | 'frog_hat'
  | 'sprout'
  | 'astronaut'
  | 'sombrero'
  | 'crown_mini'
  | 'traffic_cone'
  | 'mushroom'
  | 'ducky'
  | 'fried_egg'
  | 'sushi'
  | 'plunger'
  | 'graduation'
  | 'knight'
  | 'samurai'
  | 'antenna'
  | 'unicorn'
  | 'shark_fin'
  | 'cake'
  | 'headphones'
  | 'cactus'
  | 'ufo'
  | 'parkour_crown'
  | 'soccer_cap';

export type SecretCosmeticHatId = 'parkour_crown' | 'soccer_cap';

export interface CosmeticHatDef {
  id: CosmeticHatId;
  accent: string;
  names: Record<LanguageCode, string>;
  svg: string;
  secret?: true;
}

const S = (body: string) =>
  `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const COSMETIC_HATS: readonly CosmeticHatDef[] = [
  {
    id: 'none',
    accent: '#94A3B8',
    names: { en: 'No Hat', pl: 'Bez czapki', de: 'Kein Hut', es: 'Sin sombrero' },
    svg: S('<circle cx="16" cy="16" r="10"/><path d="M9 23L23 9"/>'),
  },
  {
    id: 'top_hat',
    accent: '#2B3A67',
    names: { en: 'Top Hat', pl: 'Cylinder', de: 'Zylinder', es: 'Sombrero de Copa' },
    svg: S('<path d="M5 24h22"/><path d="M9 24V9h14v15"/><path d="M9 19h14"/>'),
  },
  {
    id: 'party_hat',
    accent: '#FF4757',
    names: { en: 'Party Hat', pl: 'Czapka Imprezowa', de: 'Partyhut', es: 'Gorro de Fiesta' },
    svg: S('<path d="M7 25L16 7l9 18z"/><circle cx="16" cy="6" r="2.2"/><path d="M10.5 18h11"/>'),
  },
  {
    id: 'wizard',
    accent: '#6366F1',
    names: { en: 'Wizard Hat', pl: 'Kapelusz Maga', de: 'Zauberhut', es: 'Sombrero Mago' },
    svg: S('<path d="M4 25c6-2 18-2 24 0"/><path d="M9 24L17 5l6 19"/><path d="M15 15l2 2 2-2"/>'),
  },
  {
    id: 'cowboy',
    accent: '#B45309',
    names: { en: 'Cowboy Hat', pl: 'Kowbojski', de: 'Cowboyhut', es: 'Vaquero' },
    svg: S('<path d="M3 21c4 3 22 3 26 0"/><path d="M9 22l2-11 5 2 5-2 2 11"/>'),
  },
  {
    id: 'chef',
    accent: '#64748B',
    names: { en: 'Chef Hat', pl: 'Czapka Kucharza', de: 'Kochmütze', es: 'Gorro de Chef' },
    svg: S('<path d="M9 25h14v-7H9z"/><path d="M9 18a5 5 0 0 1 2-9.5 5.5 5.5 0 0 1 10 0 5 5 0 0 1 2 9.5"/>'),
  },
  {
    id: 'cap',
    accent: '#EF4444',
    names: { en: 'Baseball Cap', pl: 'Bejsbolówka', de: 'Baseballkappe', es: 'Gorra' },
    svg: S('<path d="M6 21a10 10 0 0 1 18 0"/><path d="M5 21h23c-1 3-5 3-8 2"/>'),
  },
  {
    id: 'beanie',
    accent: '#06B6D4',
    names: { en: 'Cozy Beanie', pl: 'Czapka Zimowa', de: 'Wollmütze', es: 'Gorro de Lana' },
    svg: S('<circle cx="16" cy="7" r="2.5"/><path d="M7 20a9 9 0 0 1 18 0"/><rect x="6" y="20" width="20" height="5" rx="2"/>'),
  },
  {
    id: 'viking',
    accent: '#475569',
    names: { en: 'Viking Helm', pl: 'Hełm Wikinga', de: 'Wikingerhelm', es: 'Casco Vikingo' },
    svg: S('<path d="M8 23a8 8 0 0 1 16 0z"/><path d="M9 18C4 16 3 11 6 8c0 4 2 6 5 7"/><path d="M23 18c5-2 6-7 3-10 0 4-2 6-5 7"/>'),
  },
  {
    id: 'pirate',
    accent: '#1E293B',
    names: { en: 'Pirate Hat', pl: 'Kapelusz Pirata', de: 'Piratenhut', es: 'Sombrero Pirata' },
    svg: S('<path d="M4 22c4-11 20-11 24 0-7 2-17 2-24 0z"/><path d="M13 15l6 4M19 15l-6 4"/>'),
  },
  {
    id: 'halo',
    accent: '#F59E0B',
    names: { en: 'Angel Halo', pl: 'Aureola', de: 'Heiligenschein', es: 'Aureola' },
    svg: S('<ellipse cx="16" cy="15" rx="11" ry="4.5"/><ellipse cx="16" cy="15" rx="6.5" ry="2"/>'),
  },
  {
    id: 'devil_horns',
    accent: '#DC2626',
    names: { en: 'Devil Horns', pl: 'Różki Diabła', de: 'Teufelshörner', es: 'Cuernos Diablo' },
    svg: S('<path d="M12 24c-5-2-7-8-5-14 2 4 5 5 7 9"/><path d="M20 24c5-2 7-8 5-14-2 4-5 5-7 9"/>'),
  },
  {
    id: 'bunny_ears',
    accent: '#EC4899',
    names: { en: 'Bunny Ears', pl: 'Uszy Królika', de: 'Hasenohren', es: 'Orejas Conejo' },
    svg: S('<ellipse cx="11.5" cy="15" rx="3.2" ry="9.5" transform="rotate(-8 11.5 15)"/><ellipse cx="20.5" cy="15" rx="3.2" ry="9.5" transform="rotate(8 20.5 15)"/>'),
  },
  {
    id: 'cat_ears',
    accent: '#A855F7',
    names: { en: 'Cat Ears', pl: 'Kocie Uszy', de: 'Katzenohren', es: 'Orejas Gato' },
    svg: S('<path d="M6 24L8 9l7 9"/><path d="M26 24L24 9l-7 9"/>'),
  },
  {
    id: 'propeller',
    accent: '#F97316',
    names: { en: 'Propeller Cap', pl: 'Czapka ze Śmigłem', de: 'Propellermütze', es: 'Gorra Hélice' },
    svg: S('<path d="M7 24a9 9 0 0 1 18 0z"/><path d="M16 15V9"/><path d="M8 9h16"/>'),
  },
  {
    id: 'frog_hat',
    accent: '#22C55E',
    names: { en: 'Frog Hood', pl: 'Czapka Żabki', de: 'Froschmütze', es: 'Gorro Rana' },
    svg: S('<path d="M6 24a10 8 0 0 1 20 0z"/><circle cx="11" cy="13" r="3.5"/><circle cx="21" cy="13" r="3.5"/>'),
  },
  {
    id: 'sprout',
    accent: '#16A34A',
    names: { en: 'Leaf Sprout', pl: 'Kiełek', de: 'Keimling', es: 'Brote Verde' },
    svg: S('<path d="M16 26V14"/><path d="M16 16c-7-1-9-7-3-9 4-1 5 4 3 9z"/><path d="M16 15c7-1 9-7 3-9-4-1-5 4-3 9z"/>'),
  },
  {
    id: 'astronaut',
    accent: '#0284C7',
    names: { en: 'Space Helmet', pl: 'Hełm Astronauty', de: 'Raumhelm', es: 'Casco Espacial' },
    svg: S('<circle cx="16" cy="17" r="9"/><rect x="10" y="13" width="12" height="7" rx="3"/><path d="M16 8V4"/><circle cx="16" cy="3.5" r="1.2"/>'),
  },
  {
    id: 'sombrero',
    accent: '#EAB308',
    names: { en: 'Sombrero', pl: 'Sombrero', de: 'Sombrero', es: 'Sombrero' },
    svg: S('<ellipse cx="16" cy="21" rx="13" ry="4"/><path d="M10 19l3-10h6l3 10"/>'),
  },
  {
    id: 'crown_mini',
    accent: '#9333EA',
    names: { en: 'Royal Tiara', pl: 'Królewska Tiara', de: 'Königstiara', es: 'Tiara Real' },
    svg: S('<path d="M6 23l2-11 5 5 3-7 3 7 5-5 2 11z"/>'),
  },
  {
    id: 'traffic_cone',
    accent: '#FF6B00',
    names: { en: 'Traffic Cone', pl: 'Pachołek', de: 'Leitkegel', es: 'Cono Vial' },
    svg: S('<path d="M5 25h22"/><path d="M9 25l5-18h4l5 18"/><path d="M11.5 16h9"/>'),
  },
  {
    id: 'mushroom',
    accent: '#E11D48',
    names: { en: 'Toadstool Cap', pl: 'Kapelusz Grzybka', de: 'Fliegenpilz', es: 'Seta Mágica' },
    svg: S('<path d="M5 21c0-9 22-9 22 0z"/><circle cx="12" cy="15" r="1.8"/><circle cx="19" cy="13" r="1.6"/><circle cx="22" cy="18" r="1.4"/>'),
  },
  {
    id: 'ducky',
    accent: '#FACC15',
    names: { en: 'Rubber Ducky', pl: 'Kaczuszka', de: 'Badeente', es: 'Patito de Goma' },
    svg: S('<circle cx="19" cy="11" r="4"/><path d="M23 11h4l-2 2"/><path d="M7 21c0-4 4-6 9-6h4c3 0 5 2 5 5 0 3-3 5-9 5s-9-1-9-4z"/>'),
  },
  {
    id: 'fried_egg',
    accent: '#F59E0B',
    names: { en: 'Fried Egg', pl: 'Sadzone Jajko', de: 'Spiegelei', es: 'Huevo Frito' },
    svg: S('<path d="M6 19c-2-5 4-11 10-10 7-1 12 5 10 10-1 5-6 7-11 6-5 1-8-1-9-6z"/><circle cx="16" cy="16" r="4"/>'),
  },
  {
    id: 'sushi',
    accent: '#FB7185',
    names: { en: 'Salmon Sushi', pl: 'Sushi Nigiri', de: 'Lachs-Sushi', es: 'Sushi Nigiri' },
    svg: S('<rect x="5" y="13" width="22" height="11" rx="5"/><path d="M14 13v11M18 13v11"/>'),
  },
  {
    id: 'plunger',
    accent: '#B91C1C',
    names: { en: 'Plunger', pl: 'Przepychaczka', de: 'Pömpel', es: 'Desatascador' },
    svg: S('<path d="M16 5v11"/><path d="M7 24a9 8 0 0 1 18 0z"/>'),
  },
  {
    id: 'graduation',
    accent: '#1E293B',
    names: { en: 'Grad Cap', pl: 'Biret', de: 'Doktorhut', es: 'Birrete' },
    svg: S('<path d="M3 14l13-6 13 6-13 6z"/><path d="M9 17v6c3 2 11 2 14 0v-6"/><path d="M27 15v8"/>'),
  },
  {
    id: 'knight',
    accent: '#64748B',
    names: { en: 'Knight Helm', pl: 'Hełm Rycerza', de: 'Ritterhelm', es: 'Yelmo Caballero' },
    svg: S('<path d="M8 24V15a8 8 0 0 1 16 0v9z"/><path d="M10 17h12"/><path d="M16 7c0-3 4-4 7-2"/>'),
  },
  {
    id: 'samurai',
    accent: '#D97706',
    names: { en: 'Samurai Kabuto', pl: 'Hełm Samuraja', de: 'Samurai-Helm', es: 'Casco Samurái' },
    svg: S('<path d="M6 23a10 9 0 0 1 20 0z"/><path d="M16 14L8 6"/><path d="M16 14l8-8"/>'),
  },
  {
    id: 'antenna',
    accent: '#84CC16',
    names: { en: 'Alien Antennae', pl: 'Anteny Kosmity', de: 'Alien-Fühler', es: 'Antenas Alien' },
    svg: S('<path d="M11 24l-3-12"/><circle cx="8" cy="9" r="3"/><path d="M21 24l3-12"/><circle cx="24" cy="9" r="3"/>'),
  },
  {
    id: 'unicorn',
    accent: '#EC4899',
    names: { en: 'Unicorn Horn', pl: 'Róg Jednorożca', de: 'Einhorn-Horn', es: 'Cuerno Unicornio' },
    svg: S('<path d="M12 24L16 5l4 19z"/><path d="M13 18h6M14 13h4"/>'),
  },
  {
    id: 'shark_fin',
    accent: '#0EA5E9',
    names: { en: 'Shark Fin', pl: 'Płetwa Rekina', de: 'Haiflosse', es: 'Aleta Tiburón' },
    svg: S('<path d="M6 24c4-10 11-16 18-17-3 5-3 11 1 17z"/>'),
  },
  {
    id: 'cake',
    accent: '#F472B6',
    names: { en: 'Birthday Cake', pl: 'Tort Urodzinowy', de: 'Geburtstagstorte', es: 'Tarta Cumpleaños' },
    svg: S('<rect x="6" y="15" width="20" height="10" rx="2"/><path d="M16 15V9"/><path d="M16 5c2 2 2 4 0 4s-2-2 0-4z"/>'),
  },
  {
    id: 'headphones',
    accent: '#06B6D4',
    names: { en: 'Headset', pl: 'Słuchawki', de: 'Kopfhörer', es: 'Auriculares' },
    svg: S('<path d="M6 19v-3a10 10 0 0 1 20 0v3"/><rect x="4" y="17" width="4" height="8" rx="2"/><rect x="24" y="17" width="4" height="8" rx="2"/>'),
  },
  {
    id: 'cactus',
    accent: '#15803D',
    names: { en: 'Potted Cactus', pl: 'Kaktus w Doniczce', de: 'Topfkaktus', es: 'Cactus Maceta' },
    svg: S('<path d="M10 21h12l-2 5h-8z"/><path d="M16 21V9"/><path d="M16 16h-5v-4"/><path d="M16 14h5v-3"/>'),
  },
  {
    id: 'ufo',
    accent: '#10B981',
    names: { en: 'Mini UFO', pl: 'Latające UFO', de: 'Mini-UFO', es: 'Mini OVNI' },
    svg: S('<ellipse cx="16" cy="18" rx="12" ry="4"/><path d="M10 16a6 6 0 0 1 12 0"/>'),
  },
  {
    id: 'parkour_crown',
    accent: '#FFD700',
    names: { en: 'Parkour Crown', pl: 'Korona Parkouru', de: 'Parkour-Krone', es: 'Corona Parkour' },
    svg: S('<path d="M5 24l2-12 5 5 4-8 4 8 5-5 2 12z"/>'),
    secret: true,
  },
  {
    id: 'soccer_cap',
    accent: '#141726',
    names: { en: 'Soccer Cap', pl: 'Czapka Piłka', de: 'Fußballkappe', es: 'Gorro Balón' },
    svg: S('<path d="M5 22a11 11 0 0 1 22 0z"/><polygon points="16,13 19,15 18,19 14,19 13,15"/>'),
    secret: true,
  },
] as const;

const HAT_MAP: Map<CosmeticHatId, CosmeticHatDef> = new Map(
  COSMETIC_HATS.map((h) => [h.id, h])
);

const UNLOCKED_HATS_STORAGE_KEY = 'slime_chaos_unlocked_hats_v1';

export function isSecretHatId(id: unknown): id is SecretCosmeticHatId {
  return id === 'parkour_crown' || id === 'soccer_cap';
}

export function sanitizeCosmeticHatId(raw: unknown): CosmeticHatId {
  if (typeof raw === 'string' && HAT_MAP.has(raw as CosmeticHatId)) {
    return raw as CosmeticHatId;
  }
  return 'none';
}

export function getVisibleCosmeticHats(unlocked?: Iterable<CosmeticHatId> | null): CosmeticHatDef[] {
  const unlockedSet = new Set<CosmeticHatId>(unlocked ?? []);
  return COSMETIC_HATS.filter((h) => !h.secret || unlockedSet.has(h.id));
}

export function getSavedUnlockedHats(): CosmeticHatId[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(UNLOCKED_HATS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((id): id is SecretCosmeticHatId => isSecretHatId(id));
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

export function saveUnlockedHats(ids: Iterable<CosmeticHatId>): void {
  const clean = [...new Set([...ids].filter((id): id is SecretCosmeticHatId => isSecretHatId(id)))];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(UNLOCKED_HATS_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore storage errors
  }
}

export function unlockSavedHat(id: CosmeticHatId): CosmeticHatId[] {
  const current = new Set<CosmeticHatId>(getSavedUnlockedHats());
  if (isSecretHatId(id)) {
    current.add(id);
    saveUnlockedHats(current);
  }
  return [...current];
}

export function getCosmeticHatDef(id: unknown): CosmeticHatDef {
  return HAT_MAP.get(sanitizeCosmeticHatId(id)) ?? COSMETIC_HATS[0];
}

export function getCosmeticHatName(id: unknown): string {
  const def = getCosmeticHatDef(id);
  const lang = getLanguage();
  return def.names[lang] ?? def.names.en;
}

export function getCosmeticHatIconSvg(id: unknown): string {
  return getCosmeticHatDef(id).svg;
}

export type EyeStyleId =
  | 'classic'
  | 'angry'
  | 'sleepy'
  | 'starry'
  | 'sunglasses'
  | 'cyclops'
  | 'cat'
  | 'dizzy'
  | 'visor'
  | 'happy'
  | 'hearts'
  | 'pixel'
  | 'monocle'
  | 'pirate_patch'
  | 'x_eyes'
  | 'alien'
  | 'anime'
  | 'derpy'
  | 'goggles'
  | 'robot'
  | 'wink'
  | 'three_eyes';

export interface EyeStyleDef {
  id: EyeStyleId;
  accent: string;
  names: Record<LanguageCode, string>;
  svg: string;
}

export const EYE_STYLES: readonly EyeStyleDef[] = [
  {
    id: 'classic',
    accent: '#3B82F6',
    names: { en: 'Classic', pl: 'Klasyczne', de: 'Klassisch', es: 'Clásicos' },
    svg: S('<circle cx="10.5" cy="16" r="5"/><circle cx="21.5" cy="16" r="5"/><circle cx="11.5" cy="16" r="2" fill="currentColor"/><circle cx="22.5" cy="16" r="2" fill="currentColor"/>'),
  },
  {
    id: 'angry',
    accent: '#EF4444',
    names: { en: 'Angry', pl: 'Groźne', de: 'Wütend', es: 'Enojados' },
    svg: S('<path d="M5 11l9 4"/><path d="M27 11l-9 4"/><circle cx="10.5" cy="18.5" r="4"/><circle cx="21.5" cy="18.5" r="4"/><circle cx="10.5" cy="18.5" r="1.6" fill="currentColor"/><circle cx="21.5" cy="18.5" r="1.6" fill="currentColor"/>'),
  },
  {
    id: 'sleepy',
    accent: '#8B5CF6',
    names: { en: 'Sleepy', pl: 'Śpiące', de: 'Schläfrig', es: 'Dormilones' },
    svg: S('<path d="M5.5 16h10a5 5 0 0 1-10 0z"/><path d="M16.5 16h10a5 5 0 0 1-10 0z"/><path d="M4.5 16h12M15.5 16h12"/>'),
  },
  {
    id: 'starry',
    accent: '#F59E0B',
    names: { en: 'Starry', pl: 'Gwiazdki', de: 'Sternenaugen', es: 'Estrellas' },
    svg: S('<path d="M10.5 9l1.6 4.8L17 15.5l-4.9 1.6-1.6 4.9-1.6-4.9L4 15.5l4.9-1.7z"/><path d="M22.5 9l1.4 4.2 4.1 1.4-4.1 1.4-1.4 4.2-1.4-4.2-4.1-1.4 4.1-1.4z"/>'),
  },
  {
    id: 'sunglasses',
    accent: '#1E293B',
    names: { en: 'Shades', pl: 'Okulary', de: 'Sonnenbrille', es: 'Gafas de Sol' },
    svg: S('<rect x="3.5" y="11" width="10.5" height="9" rx="2.5"/><rect x="18" y="11" width="10.5" height="9" rx="2.5"/><path d="M14 14h4"/><path d="M6.5 14l2.5 3M21 14l2.5 3"/>'),
  },
  {
    id: 'cyclops',
    accent: '#10B981',
    names: { en: 'Cyclops', pl: 'Cyklop', de: 'Zyklop', es: 'Cíclope' },
    svg: S('<circle cx="16" cy="16" r="9"/><circle cx="16" cy="16" r="3.6" fill="currentColor"/>'),
  },
  {
    id: 'cat',
    accent: '#EAB308',
    names: { en: 'Cat Eyes', pl: 'Kocie Oczy', de: 'Katzenaugen', es: 'Ojos de Gato' },
    svg: S('<ellipse cx="10" cy="16" rx="5.2" ry="4.2"/><ellipse cx="22" cy="16" rx="5.2" ry="4.2"/><path d="M10 12.6v6.8M22 12.6v6.8"/>'),
  },
  {
    id: 'dizzy',
    accent: '#EC4899',
    names: { en: 'Dizzy', pl: 'Zakręcone', de: 'Schwindelig', es: 'Mareados' },
    svg: S('<circle cx="10" cy="16" r="5.2"/><circle cx="10" cy="16" r="2.2"/><circle cx="22" cy="16" r="5.2"/><circle cx="22" cy="16" r="2.2"/>'),
  },
  {
    id: 'visor',
    accent: '#06B6D4',
    names: { en: 'Cyber Visor', pl: 'Cyber Wizjer', de: 'Cyber-Visier', es: 'Visor Cibernético' },
    svg: S('<rect x="3" y="11" width="26" height="10" rx="5"/><path d="M8 16h16"/>'),
  },
  {
    id: 'happy',
    accent: '#F43F5E',
    names: { en: 'Happy', pl: 'Wesołe', de: 'Fröhlich', es: 'Felices' },
    svg: S('<path d="M5.5 18.5c1.5-5 7.5-5 9 0"/><path d="M17.5 18.5c1.5-5 7.5-5 9 0"/>'),
  },
  {
    id: 'hearts',
    accent: '#EC4899',
    names: { en: 'Hearts', pl: 'Serduszka', de: 'Herzen', es: 'Corazones' },
    svg: S('<path d="M10 21s-5-3.4-5-6.8A3 3 0 0 1 10 12a3 3 0 0 1 5 2.2C15 17.6 10 21 10 21z"/><path d="M22 21s-5-3.4-5-6.8A3 3 0 0 1 22 12a3 3 0 0 1 5 2.2C27 17.6 22 21 22 21z"/>'),
  },
  {
    id: 'pixel',
    accent: '#2563EB',
    names: { en: 'Pixel', pl: 'Pikselowe', de: 'Pixelaugen', es: 'Píxel' },
    svg: S('<rect x="5" y="11" width="9" height="10"/><rect x="18" y="11" width="9" height="10"/><rect x="8" y="14" width="3" height="4" fill="currentColor"/><rect x="21" y="14" width="3" height="4" fill="currentColor"/>'),
  },
  {
    id: 'monocle',
    accent: '#D97706',
    names: { en: 'Monocle', pl: 'Monokl', de: 'Monokel', es: 'Monóculo' },
    svg: S('<circle cx="10.5" cy="15.5" r="4.5"/><circle cx="21.5" cy="15.5" r="5.5"/><path d="M26 19v7"/>'),
  },
  {
    id: 'pirate_patch',
    accent: '#1E293B',
    names: { en: 'Eyepatch', pl: 'Opaska Pirata', de: 'Augenklappe', es: 'Parche Pirata' },
    svg: S('<path d="M4 12l24 6"/><path d="M6 13h9a4.5 4.5 0 0 1-9 0z" fill="currentColor"/><circle cx="21.5" cy="17" r="4.5"/>'),
  },
  {
    id: 'x_eyes',
    accent: '#DC2626',
    names: { en: 'Knockout X', pl: 'Krzyżyki X', de: 'K.O.-Kreuze', es: 'Ojos X' },
    svg: S('<path d="M6 12l8 8M14 12l-8 8M18 12l8 8M26 12l-8 8"/>'),
  },
  {
    id: 'alien',
    accent: '#16A34A',
    names: { en: 'Alien', pl: 'Kosmiczne', de: 'Alien-Augen', es: 'Alien' },
    svg: S('<ellipse cx="10" cy="16" rx="5.5" ry="3.6" transform="rotate(24 10 16)"/><ellipse cx="22" cy="16" rx="5.5" ry="3.6" transform="rotate(-24 22 16)"/>'),
  },
  {
    id: 'anime',
    accent: '#7C3AED',
    names: { en: 'Sparkle', pl: 'Błyszczące', de: 'Glitzeraugen', es: 'Brillantes' },
    svg: S('<circle cx="10.5" cy="16" r="5.2"/><circle cx="21.5" cy="16" r="5.2"/><circle cx="12" cy="14" r="1.4" fill="currentColor"/><circle cx="23" cy="14" r="1.4" fill="currentColor"/>'),
  },
  {
    id: 'derpy',
    accent: '#F97316',
    names: { en: 'Derpy', pl: 'Zezowate', de: 'Schielend', es: 'Bizcos' },
    svg: S('<circle cx="10" cy="15" r="5.5"/><circle cx="22.5" cy="17.5" r="3.8"/><circle cx="8" cy="14" r="1.6" fill="currentColor"/><circle cx="24" cy="18" r="1.4" fill="currentColor"/>'),
  },
  {
    id: 'goggles',
    accent: '#B45309',
    names: { en: 'Goggles', pl: 'Gogle', de: 'Fliegerbrille', es: 'Gafas Aviador' },
    svg: S('<circle cx="10" cy="16" r="5.5"/><circle cx="22" cy="16" r="5.5"/><path d="M15.5 16h1M2.5 16h2M27.5 16h2"/>'),
  },
  {
    id: 'robot',
    accent: '#10B981',
    names: { en: 'Robot LED', pl: 'Robot LED', de: 'Roboter-LED', es: 'Robot LED' },
    svg: S('<rect x="3" y="10" width="26" height="12" rx="3"/><rect x="8" y="14" width="5" height="4" fill="currentColor"/><rect x="19" y="14" width="5" height="4" fill="currentColor"/>'),
  },
  {
    id: 'wink',
    accent: '#FB7185',
    names: { en: 'Wink', pl: 'Oczko', de: 'Zwinkern', es: 'Guiño' },
    svg: S('<circle cx="10.5" cy="16" r="5"/><circle cx="10.5" cy="16" r="2" fill="currentColor"/><path d="M25 13l-7 3 7 3"/>'),
  },
  {
    id: 'three_eyes',
    accent: '#06B6D4',
    names: { en: 'Tri-Eye', pl: 'Troje Oczu', de: 'Drei Augen', es: 'Tres Ojos' },
    svg: S('<circle cx="9.5" cy="19" r="4"/><circle cx="22.5" cy="19" r="4"/><circle cx="16" cy="10.5" r="3.6"/>'),
  },
] as const;

const EYE_STYLE_MAP: Map<EyeStyleId, EyeStyleDef> = new Map(
  EYE_STYLES.map((e) => [e.id, e])
);

export function sanitizeEyeStyleId(raw: unknown): EyeStyleId {
  if (typeof raw === 'string' && EYE_STYLE_MAP.has(raw as EyeStyleId)) {
    return raw as EyeStyleId;
  }
  return 'classic';
}

export function getEyeStyleDef(id: unknown): EyeStyleDef {
  return EYE_STYLE_MAP.get(sanitizeEyeStyleId(id)) ?? EYE_STYLES[0];
}

export function getEyeStyleName(id: unknown): string {
  const def = getEyeStyleDef(id);
  const lang = getLanguage();
  return def.names[lang] ?? def.names.en;
}

export function getEyeStyleIconSvg(id: unknown): string {
  return getEyeStyleDef(id).svg;
}
