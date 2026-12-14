import { MapMetadata } from '../arena/BaseArena';
import { ChaosCardDefinition } from '../chaosCards/BaseChaosCard';
import { ModeMetadata } from '../modes/BaseGameMode';
import { getLanguage, LanguageCode } from './i18n';

export interface LocalizedText {
  name: string;
  description: string;
}

type NonEnLang = Exclude<LanguageCode, 'en'>;

export const MODE_TRANSLATIONS: Record<NonEnLang, Record<string, LocalizedText>> = {
  pl: {
    sumo_knockout: {
      name: 'Sumo Nokaut',
      description: 'Mocne zderzenia! Wypchnij rywali prosto za krawędź areny.',
    },
    hot_potato: {
      name: 'Gorący Ziemniak',
      description: 'Tykająca bomba siedzi na głowie jednego gracza — przekaż ją dotykiem przed wybuchem!',
    },
    crown_hoarder: {
      name: 'Łowca Korony',
      description: 'Trzymaj złotą koronę, aby nabijać punkty! Wbiegnięcie w posiadacza odbiera koronę.',
    },
    one_shot: {
      name: 'Jeden Strzał',
      description: 'Wystrzel zabójczy promień lasera — jedno trafienie eliminuje! Natychmiastowe przeładowanie po trafieniu.',
    },
    dodgeball: {
      name: 'Zbijak',
      description: 'Łap odbijające się piłki i rzucaj nimi, aby rozbić rywali!',
    },
    zombie_tag: {
      name: 'Berek Zombie',
      description: 'Zarażone zielone zombie zamieniają ocalałych dotykiem! Uciekaj przed hordą.',
    },
    vampire_arena: {
      name: 'Arena Wampirów',
      description: 'Twój pasek życia stale spada! Uderzaj w rywali, aby ich ugryźć i wykraść energię.',
    },
    king_of_the_ring: {
      name: 'Król Ringu',
      description: 'Zostań w kurczącej się strefie bezpieczeństwa! Użyj Fali Uderzeniowej, by wypchnąć rywali w burzę.',
    },
    boss_raid: {
      name: 'Najazd na Bossa',
      description: 'Asymetryczne 1 na Wszystkich! Wielki Boss miażdży łowców Uderzeniem, a łowcy zbijają jego HP.',
    },
    laser_commander: {
      name: 'Dowódca Lasera',
      description: 'Gracze na zmianę celują Laserem Śmierci! Ładuje się i odpala automatycznie po pasku, a uciekający robią uniki Błyskiem.',
    },
    laser_disco: {
      name: 'Laserowe Disco',
      description: 'Przeskakuj podwójnym skokiem lub z górki nad wysokimi ścianami laserów — albo użyj Błysku!',
    },
    meteor_shower: {
      name: 'Deszcz Meteorów',
      description: 'Unikaj płonących meteorów oznaczonych kręgami! Akcja uruchamia krótką Tarczę.',
    },
    floor_is_lava: {
      name: 'Podłoga to Lawa',
      description: 'Wspinaj się na podwyższenia i skrzynie, zanim podłoga zamieni się w lawę — użyj Akcji, by odepchnąć rywali!',
    },
    red_light_green_light: {
      name: 'Raz, Dwa, Trzy, Baba Jaga',
      description: 'Wielkie Oko 3D zmienia kolor: Zielony -> Żółty -> Czerwony. Ruch na Czerwonym natychmiast eliminuje!',
    },
    crumble_chaos: {
      name: 'Kruszący Chaos',
      description: 'Kafelki podłogi 7x7 pękają i spadają za Tobą! Uderzenie w Ziemię rozbija okoliczny pierścień.',
    },
    falling_blocks: {
      name: 'Spadające Klocki',
      description: 'Wielkie kolorowe klocki spadają z nieba i zostają jako przeszkody do wspinaczki!',
    },
    gold_rush: {
      name: 'Gorączka Złota',
      description: 'Zbieraj wirujące złote monety! Zderz się z rywalem, aby wysypać mu monety z zapasu.',
    },
    hill_king: {
      name: 'Król Wzgórza',
      description: 'Utrzymuj przemieszczającą się strefę przejęcia, by zdobywać punkty! Użyj Tupnięcia, by wyrzucić rywali.',
    },
    paint_war: {
      name: 'Wojna Farb',
      description: 'Siatka 8x8 maluje się w Twój kolor, gdy chodzisz! Akcja rozlewa farbę na polu 3x3.',
    },
    color_drop: {
      name: 'Kolorowy Zrzut',
      description: 'Spójrz na wielki bilbord koloru i biegnij na pasujący kafelek, zanim reszta zniknie!',
    },
  },
  de: {
    sumo_knockout: {
      name: 'Sumo-Knockout',
      description: 'Starke Rempler! Stoße Rivalen direkt über den Rand der Arena.',
    },
    hot_potato: {
      name: 'Heiße Kartoffel',
      description: 'Eine tickende Bombe sitzt auf dem Kopf eines Spielers — gib sie vor dem Knall weiter!',
    },
    crown_hoarder: {
      name: 'Kronenjäger',
      description: 'Halte die goldene Krone, um Punkte zu sammeln! Remple den Träger an, um sie zu stehlen.',
    },
    one_shot: {
      name: 'Ein Schuss',
      description: 'Feuere einen tödlichen Laserstrahl — ein Treffer eliminiert! Sofortiges Nachladen bei Treffer.',
    },
    dodgeball: {
      name: 'Völkerball',
      description: 'Schnapp dir springende Bälle und wirf sie, um Rivalen auszuschalten!',
    },
    zombie_tag: {
      name: 'Zombie-Fangen',
      description: 'Infizierte grüne Zombies verwandeln Überlebende bei Berührung! Entkomme der Horde.',
    },
    vampire_arena: {
      name: 'Vampir-Arena',
      description: 'Deine Lebensleiste sinkt ständig! Ramme Rivalen, um Lebensenergie zu stehlen.',
    },
    king_of_the_ring: {
      name: 'König des Rings',
      description: 'Bleib im schrumpfenden Sicherheitskreis! Nutze die Schockwelle, um Gegner in den Sturm zu stoßen.',
    },
    boss_raid: {
      name: 'Boss-Raid',
      description: 'Asymmetrisches 1 gegen Alle! Der Riesen-Boss stampft Jäger platt, während Jäger seine LP senken.',
    },
    laser_commander: {
      name: 'Laser-Kommandant',
      description: 'Spieler steuern abwechselnd den Todeslaser! Der Strahl lädt automatisch auf und wechselt nach dem Schuss, während Läufer per Blink ausweichen.',
    },
    laser_disco: {
      name: 'Laser-Disco',
      description: 'Überwinde hohe, sich drehende Laserwände per Doppelsprung, von Plattformen oder mit Blink!',
    },
    meteor_shower: {
      name: 'Meteorschauer',
      description: 'Weiche brennenden Meteoren aus! Aktion aktiviert kurzzeitig eine Schutzblase.',
    },
    floor_is_lava: {
      name: 'Der Boden ist Lava',
      description: 'Klettere auf Plattformen und Kisten, bevor der Boden zu Lava wird — stoße Gegner mit Aktion herunter!',
    },
    red_light_green_light: {
      name: 'Rotes Licht, Grünes Licht',
      description: 'Das riesige 3D-Auge wechselt Grün -> Gelb -> Rot. Bewegung bei Rot eliminiert sofort!',
    },
    crumble_chaos: {
      name: 'Bröckel-Chaos',
      description: 'Das 7x7-Fliesenfeld bricht hinter dir weg! Bodenschlag zerstört einen nahen Ring.',
    },
    falling_blocks: {
      name: 'Fallende Blöcke',
      description: 'Riesige bunte Blöcke krachen vom Himmel und bleiben als Kletterhindernisse stehen!',
    },
    gold_rush: {
      name: 'Goldrausch',
      description: 'Sammle goldene Münzen! Ramme Gegner, damit sie ihre Münzen verlieren.',
    },
    hill_king: {
      name: 'König des Hügels',
      description: 'Halte die wandernde Eroberungszone für Punkte! Nutze Stampfer, um Gegner rauszustoßen.',
    },
    paint_war: {
      name: 'Farbkrieg',
      description: 'Das 8x8-Feld färbt sich beim Laufen in deiner Farbe! Aktion löst einen 3x3-Farbklecks aus.',
    },
    color_drop: {
      name: 'Farbfall',
      description: 'Lies die riesige Farbtafel und renne auf eine passende Fliese, bevor der Rest verschwindet!',
    },
  },
  es: {
    sumo_knockout: {
      name: 'Sumo Nocaut',
      description: '¡Choques de alto impacto! Empuja a tus rivales fuera del borde de la arena.',
    },
    hot_potato: {
      name: 'Patata Caliente',
      description: 'Una bomba late sobre un jugador: ¡pásala al chocar antes de que explote!',
    },
    crown_hoarder: {
      name: 'Cazacoronas',
      description: '¡Sostén la corona dorada para sumar puntos! Choca contra el portador para robarla.',
    },
    one_shot: {
      name: 'Un Disparo',
      description: 'Dispara un rayo láser letal: ¡un golpe elimina! Recarga instantánea al acertar.',
    },
    dodgeball: {
      name: 'Balón Prisionero',
      description: '¡Recoge pelotas rebotadoras y lánzalas para derribar a tus rivales!',
    },
    zombie_tag: {
      name: 'Infección Zombi',
      description: '¡Los zombis verdes convierten a los supervivientes al tocarlos! Escapa de la horda.',
    },
    vampire_arena: {
      name: 'Arena Vampiro',
      description: '¡Tu barra de vida baja sin parar! Choca contra rivales para morderlos y robar vida.',
    },
    king_of_the_ring: {
      name: 'Rey del Ring',
      description: '¡Quédate dentro del círculo seguro que se encoge! Usa Onda de Choque para lanzar rivales.',
    },
    boss_raid: {
      name: 'Asalto al Jefe',
      description: '¡Asimétrico 1 contra Todos! El Jefe gigante aplasta cazadores mientras ellos bajan su vida.',
    },
    laser_commander: {
      name: 'Comandante Láser',
      description: '¡Los jugadores se turnan con la torreta láser! Se dispara automáticamente al llenarse la barra y cambia de piloto mientras los corredores usan Destello.',
    },
    laser_disco: {
      name: 'Disco Láser',
      description: '¡Supera muros láser altos con doble salto, desde una plataforma o atraviesálos con Destello!',
    },
    meteor_shower: {
      name: 'Lluvia de Meteoros',
      description: '¡Esquiva meteoros en llamas marcados por anillos! Acción activa un Escudo temporal.',
    },
    floor_is_lava: {
      name: 'El Suelo es Lava',
      description: '¡Sube a plataformas y cajas antes de que el suelo se vuelva lava y empuja a tus rivales con Acción!',
    },
    red_light_green_light: {
      name: 'Luz Roja, Luz Verde',
      description: 'El gran Ojo 3D cambia Verde -> Amarillo -> Rojo. ¡Moverte en Rojo te elimina al instante!',
    },
    crumble_chaos: {
      name: 'Caos Quebradizo',
      description: '¡El suelo de 7x7 baldosas se agrieta y cae detrás de ti! Golpe de Suelo rompe un anillo cercano.',
    },
    falling_blocks: {
      name: 'Bloques Cayendo',
      description: '¡Enormes bloques de colores caen del cielo y se quedan como obstáculos escalables!',
    },
    gold_rush: {
      name: 'Fiebre del Oro',
      description: '¡Recoge monedas doradas! Choca contra rivales para hacerles soltar sus monedas.',
    },
    hill_king: {
      name: 'Rey de la Colina',
      description: '¡Mantén la zona brillante para puntuar! Usa Pisotón para expulsar rivales.',
    },
    paint_war: {
      name: 'Guerra de Pintura',
      description: '¡El suelo 8x8 se pinta de tu color al caminar! Acción libera un Salpicón de 3x3.',
    },
    color_drop: {
      name: 'Caída de Color',
      description: '¡Mira el gran cartel de color y corre a una baldosa igual antes de que caiga el resto!',
    },
  },
};

export const MAP_TRANSLATIONS: Record<NonEnLang, Record<string, LocalizedText>> = {
  pl: {
    floating_courtyard: {
      name: 'Lewitujący Dziedziniec',
      description: 'Klasyczny podniebny plac z 4 podwyższonymi narożnikami, centralnym cokołem, skrzyniami i trampolinami.',
    },
    stepped_pyramid: {
      name: 'Schodkowa Piramida',
      description: 'Słoneczny 3-poziomowy złoty ziggurat z narożnymi trampolinami, skrzyniami i odbijaczami.',
    },
    twin_bridges: {
      name: 'Bliźniacze Mosty',
      description: 'Dwie słoneczne wyspy połączone wąskimi mostami i centralną przesuwną platformą.',
    },
    factory_conveyors: {
      name: 'Taśmy Fabryczne',
      description: 'Industrialna hala z dwoma przeciwbieżnymi taśmociągami, kładkami, odbijaczami i wyrzutniami.',
    },
    sky_platforms: {
      name: 'Podniebne Platformy',
      description: 'Centralna wyspa otoczona 4 zewnętrznymi wysepkami, 2 windami, 2 wahadłowcami i 4 trampolinami.',
    },
    pinball_palace: {
      name: 'Pałac Flippera',
      description: 'Neonowy stół arcade pełen 6 świecących bumperów, narożnych balkonów, wyrzutni i skrzyń.',
    },
    volcano_caldera: {
      name: 'Kaldera Wulkanu',
      description: 'Obsydianowy pierścień wokół otwartego krateru magmy połączony 4 wąskimi kładkami z iglicą.',
    },
    iceberg_drift: {
      name: 'Dryfująca Kra',
      description: 'Lodowa wyspa otoczona 4 dryfującymi krami, mroźnymi skrzyniami i trampolinami.',
    },
    castle_battlements: {
      name: 'Zamkowe Blanki',
      description: 'Kamienny dziedziniec z 4 wysokimi wieżami w narożnikach, centralną twierdzą i wyrzutniami.',
    },
    bamboo_garden: {
      name: 'Bambusowy Ogród',
      description: 'Spokojny staw z wiśniami, kamiennymi tarasami, filarami lilii, pływającą tratwą i lampionami.',
    },
    cyber_grid: {
      name: 'Cyfrowa Siatka',
      description: 'Neonowy pokład synthwave ze świecącym wiaduktem +, 4 wyrzutniami, bumperami i skrzyniami danych.',
    },
    candy_carousel: {
      name: 'Cukierkowa Karuzela',
      description: 'Lukrowana wyspa z 4 przesuwnymi platformami z gofrów, żelkowymi bumperami i skrzyniami pianek.',
    },
  },
  de: {
    floating_courtyard: {
      name: 'Schwebender Hof',
      description: 'Klassischer Himmelshof mit 4 erhöhten Eckterrassen, Mittelpodest, Kisten und Sprungpads.',
    },
    stepped_pyramid: {
      name: 'Stufenpyramide',
      description: 'Sonnige 3-stufige goldene Pyramide mit Eck-Sprungpads, Kisten und leuchtenden Bumpern.',
    },
    twin_bridges: {
      name: 'Zwillingsbrücken',
      description: 'Zwei sonnige Inseln, verbunden durch schmale Brücken und eine gleitende Mittelplattform.',
    },
    factory_conveyors: {
      name: 'Fabrik-Förderbänder',
      description: 'Industriehalle mit gegenläufigen Förderbändern, Laufstegen, Bumpern und Sprungpads.',
    },
    sky_platforms: {
      name: 'Himmelsplattformen',
      description: 'Zentrale Insel umgeben von 4 Außeninseln, 2 Aufzügen, 2 Shuttles und 4 Sprungpads.',
    },
    pinball_palace: {
      name: 'Flipper-Palast',
      description: 'Neon-Arcadetisch voller 6 leuchtender Flipper-Bumper, Eckbalkone, Sprungpads und Kisten.',
    },
    volcano_caldera: {
      name: 'Vulkan-Kaldera',
      description: 'Obsidianring um eine offene Magmagrube, verbunden über 4 schmale Stege mit einer Mittelspitze.',
    },
    iceberg_drift: {
      name: 'Eisberg-Drift',
      description: 'Eisige Hauptinsel umringt von 4 treibenden Eisschollen, Frostkisten und Sprungpads.',
    },
    castle_battlements: {
      name: 'Burgzinnen',
      description: 'Königlicher Steinhof mit 4 hohen Ecktürmen, zentralem Bergfried, Bumpern und Sprungpads.',
    },
    bamboo_garden: {
      name: 'Bambusgarten',
      description: 'Ruhiger Kirschblüten-Teich mit Steindecks, Seerosen-Säulen, Bambusfloß und Laternenkisten.',
    },
    cyber_grid: {
      name: 'Cyber-Gitter',
      description: 'Synthwave-Neondeck mit leuchtender +-Überführung, 4 Sprungpads, Bumpern und Datenkisten.',
    },
    candy_carousel: {
      name: 'Zucker-Karussell',
      description: 'Glasierte Kucheninsel mit 4 gleitenden Waffelplattformen, Gummibumpern und Marshmallow-Kisten.',
    },
  },
  es: {
    floating_courtyard: {
      name: 'Patio Flotante',
      description: 'Patio aéreo clásico con 4 terrazas elevadas en las esquinas, pedestal central, cajas y trampolines.',
    },
    stepped_pyramid: {
      name: 'Pirámide Escalonada',
      description: 'Zigurat dorado de 3 niveles con trampolines en esquinas, cajas y rebotadores luminosos.',
    },
    twin_bridges: {
      name: 'Puentes Gemelos',
      description: 'Dos islas soleadas unidas por puentes estrechos y una plataforma deslizante central.',
    },
    factory_conveyors: {
      name: 'Cintas de Fábrica',
      description: 'Fundición industrial con cintas móviles opuestas, pasarelas elevadas, rebotadores y trampolines.',
    },
    sky_platforms: {
      name: 'Plataformas Celestiales',
      description: 'Isla central rodeada por 4 islas flotantes, 2 ascensores, 2 lanzaderas y 4 trampolines.',
    },
    pinball_palace: {
      name: 'Palacio Pinball',
      description: 'Mesa arcade de neón con 6 rebotadores luminosos, balcones en esquina, trampolines y cajas.',
    },
    volcano_caldera: {
      name: 'Caldera Volcánica',
      description: 'Anillo de obsidiana sobre un pozo de magma abierto conectado por 4 puentes a una aguja central.',
    },
    iceberg_drift: {
      name: 'Deriva de Icebergs',
      description: 'Isla glaciar rodeada por 4 témpanos móviles, cajas heladas y trampolines.',
    },
    castle_battlements: {
      name: 'Almenas del Castillo',
      description: 'Patio real de piedra con 4 torres altas, torreón central, rebotadores y trampolines.',
    },
    bamboo_garden: {
      name: 'Jardín de Bambú',
      description: 'Estanque sereno de cerezos con terrazas de piedra, pilares de nenúfar, balsa de bambú y faroles.',
    },
    cyber_grid: {
      name: 'Red Cibernética',
      description: 'Cubierta synthwave de neón con paso elevado luminoso en +, 4 trampolines, rebotadores y cajas.',
    },
    candy_carousel: {
      name: 'Carrusel de Dulces',
      description: 'Isla de pastel glaseado con 4 gofres deslizantes, rebotadores de gominola y cajas de malvavisco.',
    },
  },
};

export const CARD_TRANSLATIONS: Record<NonEnLang, Record<string, LocalizedText>> = {
  pl: {
    move_or_die: {
      name: 'Nie Stawaj!',
      description: 'Zatrzymaj się na dłużej niż 1.5 sekundy, a rozpadniesz się! Cały czas biegnij.',
    },
    moon_gravity: {
      name: 'Księżycowa Grawitacja',
      description: 'Niska grawitacja (0.45x) sprawia, że każdy skok szybuje przez arenę.',
    },
    heavy_boots: {
      name: 'Ciężkie Buty',
      description: 'Miażdżąca grawitacja 1.85x czyni skoki krótkimi, ciężkimi i przyziemnymi.',
    },
    turbo_speed: {
      name: 'Turbo Prędkość',
      description: 'Wszyscy biegają o 42% szybciej — szalone tempo i błyskawiczne uniki.',
    },
    ice_rink: {
      name: 'Lodowisko',
      description: 'Zamienia całą podłogę areny w śliski lód! Planuj zakręty z wyprzedzeniem.',
    },
    mega_knockback: {
      name: 'Mega Odrzut',
      description: 'Wszystkie uderzenia, zderzenia i fale wysyłają graczy 1.85x dalej!',
    },
    giant_mode: {
      name: 'Tryb Giganta',
      description: 'Wszyscy rosną do 1.67x normalnego rozmiaru i rozdają potężne pchnięcia!',
    },
    tiny_mode: {
      name: 'Tryb Mini',
      description: 'Wszyscy kurczą się do 0.60x rozmiaru — zwinni, chaotyczni mikro-wojownicy!',
    },
    explosive_death: {
      name: 'Wybuchowy Koniec',
      description: 'Gdy gracz odpada, eksploduje falą uderzeniową odrzucającą pobliskich rywali!',
    },
    body_swap: {
      name: 'Zamiana Miejsc',
      description: 'Co 7.5 sekundy wszyscy gracze teleportują się i zamieniają pozycjami na arenie!',
    },
    zero_g_float: {
      name: 'Nieważkość',
      description: 'Prawie zerowa grawitacja (0.18x) pozwala płynnie szybować nad przepaściami.',
    },
    super_trampoline: {
      name: 'Super Trampolina',
      description: 'Cała arena staje się sprężysta — lądowanie natychmiast wybija Cię w górę!',
    },
    hurricane_wind: {
      name: 'Huraganowy Wiatr',
      description: 'Wirujące podmuchy spychają graczy przez arenę (z limitem, by dało się walczyć!).',
    },
    black_hole: {
      name: 'Czarna Dziura',
      description: 'Wir grawitacyjny na środku areny delikatnie przyciąga wszystkich do wewnątrz.',
    },
    hyper_time: {
      name: 'Hiper Czas',
      description: 'Przyspieszona fizyka! Wszystko na arenie działa 1.28x szybciej.',
    },
    slow_mo_matrix: {
      name: 'Zwolnione Tempo',
      description: 'Kinowe spowolnienie czasu! Cała fizyka płynie z prędkością 0.72x.',
    },
    earthquake: {
      name: 'Trzęsienie Ziemi',
      description: 'Okresowe wstrząsy trzęsą kamerą i podrzucają graczy stojących na ziemi!',
    },
    snail_pace: {
      name: 'Żółwie Tempo',
      description: 'Spowalnia bieg o 35% — każdy krok staje się taktyczną decyzją.',
    },
    double_jump: {
      name: 'Dodatkowy Skok',
      description: 'Daje +1 dodatkowy skok w powietrzu (Potrójny Skok!) na ratunek znad przepaści!',
    },
    flappy_chaos: {
      name: 'Skoki bez Limitu',
      description: 'Nieograniczone podskoki w powietrzu! Machaj przez niebo, aby przetrwać.',
    },
    grounded: {
      name: 'Uziemieni',
      description: 'Całkowicie wyłącza skakanie! Polegaj na trampolinach, ustawieniu i nerwach.',
    },
    no_brakes: {
      name: 'Bez Hamulców',
      description: 'Nie możesz przestać biec! Steruj bez przerwy albo wylecisz z mapy.',
    },
    inverted_controls: {
      name: 'Odwrócone Sterowanie',
      description: 'Lewo to prawo, a góra to dół! Przestaw swój mózg w locie.',
    },
    rapid_cooldowns: {
      name: 'Szybkie Odnowienie',
      description: 'Umiejętności trybów i miny ładują się dwa razy szybciej (0.5x czasu)!',
    },
    heavy_cooldowns: {
      name: 'Długie Odnowienie',
      description: 'Umiejętności ładują się 1.8x dłużej — każdy strzał ma znaczenie!',
    },
    jump_shockwave: {
      name: 'Fala ze Skoku',
      description: 'Skok uwalnia mini-falę uderzeniową, która odpycha pobliskich rywali!',
    },
    dash_mines: {
      name: 'Miny pod Akcją',
      description: 'Naciśnięcie Akcji zostawia uzbrojoną minę za Tobą (działa w każdym trybie!).',
    },
    player_magnets: {
      name: 'Magnesy Graczy',
      description: 'Gracze delikatnie przyciągają się nawzajem w bliskiej odległości.',
    },
    repel_field: {
      name: 'Pole Odpychania',
      description: 'Magnetyczne pole siłowe delikatnie odpycha zbliżających się graczy.',
    },
    vampire_growth: {
      name: 'Wampirzy Wzrost',
      description: 'Wyeliminowanie rywala powiększa Twoją postać o +18% i czyni ją cięższą!',
    },
    bubble_shield: {
      name: 'Tarcza Bąbelkowa',
      description: 'Zaczynasz każdą rundę z jednorazową tarczą blokującą śmiertelny cios i wybuch.',
    },
    glass_cannon: {
      name: 'Szklane Działo',
      description: 'Zadajesz 1.55x większy odrzut rywalom — ale sam też przyjmujesz 1.55x więcej!',
    },
    minefield: {
      name: 'Pole Minowe',
      description: 'Uzbrojone miny zbliżeniowe regularnie wyrastają na całej arenie!',
    },
    falling_anvils: {
      name: 'Spadające Kowadła',
      description: 'Ciężkie żelazne kowadła co chwilę spadają z nieba na oznaczone miejsca!',
    },
    lightning_storm: {
      name: 'Burza z Piorunami',
      description: 'Nagłe kręgi burzowe ostrzegają i rażą graczy błyskawicą z nieba!',
    },
    portal_edges: {
      name: 'Krawędzie Portalowe',
      description: 'Świecące portale przenoszą graczy na przeciwną stronę areny (dziury dalej zabijają!).',
    },
    mystery_crates: {
      name: 'Tajemnicze Skrzynie',
      description: 'Spadają świecące skrzynie — zgarnij niespodziankę: tarczę, falę lub super skok!',
    },
    stealth_sprint: {
      name: 'Niewidzialny Sprint',
      description: 'Szybki bieg ukrywa postać (z oczami i czapką) — na ziemi widać tylko jej cień!',
    },
    camo_freeze: {
      name: 'Kamuflaż w Bezruchu',
      description: 'Stań chwilę w miejscu, by zniknąć całkowicie razem z oczami, czapką i cieniem!',
    },
    dizzy_camera: {
      name: 'Kołysząca Kamera',
      description: 'Kamera delikatnie kołysze się i faluje przez całą rundę!',
    },
  },
  de: {
    move_or_die: {
      name: 'Nicht Stehenbleiben!',
      description: 'Bleib länger als 1,5 Sekunden stehen und du zerbrichst! Immer in Bewegung bleiben.',
    },
    moon_gravity: {
      name: 'Mondschwerkraft',
      description: 'Niedrige Schwerkraft (0,45x) lässt jeden Sprung weit über die Arena schweben.',
    },
    heavy_boots: {
      name: 'Schwere Stiefel',
      description: 'Starke 1,85x Schwerkraft hält Sprünge kurz, wuchtig und bodennah.',
    },
    turbo_speed: {
      name: 'Turbo-Tempo',
      description: 'Alle sprinten 42% schneller für wilde Ausweichmanöver.',
    },
    ice_rink: {
      name: 'Eisbahn',
      description: 'Verwandelt den gesamten Arenaboden in rutschiges Eis! Plane Kurven frühzeitig.',
    },
    mega_knockback: {
      name: 'Mega-Rückstoß',
      description: 'Alle Treffer, Rempler und Schockwellen schleudern Spieler 1,85x weiter!',
    },
    giant_mode: {
      name: 'Riesenmodus',
      description: 'Alle wachsen auf 1,67x Größe mit gewaltigen Remplern!',
    },
    tiny_mode: {
      name: 'Winzig-Modus',
      description: 'Alle schrumpfen auf 0,60x Größe — flinke, chaotische Mini-Kämpfer!',
    },
    explosive_death: {
      name: 'Explosiver Abgang',
      description: 'Wenn ein Spieler ausscheidet, sprengt eine Schockwelle nahe Rivalen weg!',
    },
    body_swap: {
      name: 'Körpertausch',
      description: 'Alle 7,5 Sekunden tauschen sämtliche Spieler ihre Positionen auf der Arena!',
    },
    zero_g_float: {
      name: 'Schwerelosigkeit',
      description: 'Fast null Schwerkraft (0,18x) lässt Spieler sanft über Abgründe gleiten.',
    },
    super_trampoline: {
      name: 'Super-Trampolin',
      description: 'Die ganze Arena federt — jede Landung katapultiert dich sofort wieder hoch!',
    },
    hurricane_wind: {
      name: 'Orkanwind',
      description: 'Wirbelnde Böen schieben Spieler über das Deck (begrenzt, damit man gegenhalten kann!).',
    },
    black_hole: {
      name: 'Schwarzes Loch',
      description: 'Ein Schwerkraftwirbel in der Mitte zieht alle sanft nach innen.',
    },
    hyper_time: {
      name: 'Hyperzeit',
      description: 'Zeitraffer-Physik! Alles läuft 1,28x schneller ab.',
    },
    slow_mo_matrix: {
      name: 'Zeitlupe',
      description: 'Kino-Zeitlupe! Die gesamte Physik läuft mit 0,72x Geschwindigkeit.',
    },
    earthquake: {
      name: 'Erdbeben',
      description: 'Regelmäßige Beben rütteln an der Kamera und schleudern Spieler vom Boden hoch!',
    },
    snail_pace: {
      name: 'Schneckentempo',
      description: 'Verlangsamt das Laufen um 35% — jeder Schritt will gut überlegt sein.',
    },
    double_jump: {
      name: 'Extrasprung',
      description: 'Gewährt +1 zusätzlichen Luftsprung (Dreifachsprung!) für knappe Rettungen!',
    },
    flappy_chaos: {
      name: 'Endlos-Sprünge',
      description: 'Unbegrenzte Luftsprünge! Hüpfe endlos durch die Luft, um zu überleben.',
    },
    grounded: {
      name: 'Bodenhaftung',
      description: 'Deaktiviert das Springen komplett! Verlass dich auf Sprungpads und Stellungsspiel.',
    },
    no_brakes: {
      name: 'Keine Bremsen',
      description: 'Du kannst nicht anhalten! Lenke ständig oder fliege von der Karte.',
    },
    inverted_controls: {
      name: 'Invertierte Steuerung',
      description: 'Links ist rechts und oben ist unten! Denk blitzschnell um.',
    },
    rapid_cooldowns: {
      name: 'Schnelle Abklingzeit',
      description: 'Modus-Fähigkeiten und Minen laden doppelt so schnell nach (0,5x)!',
    },
    heavy_cooldowns: {
      name: 'Lange Abklingzeit',
      description: 'Fähigkeiten laden 1,8x langsamer nach — jeder Einsatz zählt!',
    },
    jump_shockwave: {
      name: 'Sprung-Schockwelle',
      description: 'Springen sendet eine Mini-Schockwelle aus, die nahe Gegner wegschubst!',
    },
    dash_mines: {
      name: 'Aktions-Minen',
      description: 'Aktion legt eine scharfe Annäherungsmine hinter dir ab (in allen Modi!).',
    },
    player_magnets: {
      name: 'Spieler-Magnete',
      description: 'Spieler ziehen sich auf kurze Distanz sanft gegenseitig an.',
    },
    repel_field: {
      name: 'Abstoßungsfeld',
      description: 'Ein Magnetfeld drückt nahe Spieler sanft voneinander weg.',
    },
    vampire_growth: {
      name: 'Vampir-Wachstum',
      description: 'Jede Eliminierung lässt dich um +18% größer und schwerer werden!',
    },
    bubble_shield: {
      name: 'Blasenschild',
      description: 'Starte jede Runde mit einem Einmal-Schild gegen tödliche Treffer und Explosionen.',
    },
    glass_cannon: {
      name: 'Glaskanone',
      description: 'Teile 1,55x mehr Rückstoß aus — stecke aber auch selbst 1,55x mehr ein!',
    },
    minefield: {
      name: 'Minenfeld',
      description: 'Scharfe Annäherungsminen sprießen regelmäßig über die gesamte Arena!',
    },
    falling_anvils: {
      name: 'Fallende Ambosse',
      description: 'Schwere Eisenambosse stürzen regelmäßig auf markierte Stellen vom Himmel!',
    },
    lightning_storm: {
      name: 'Gewittersturm',
      description: 'Plötzliche Sturmringe kündigen Blitze an, die vom Himmel einschlagen!',
    },
    portal_edges: {
      name: 'Portal-Ränder',
      description: 'Leuchtende Portale bringen dich auf die Gegenseite (Löcher sind weiterhin tödlich!).',
    },
    mystery_crates: {
      name: 'Überraschungskisten',
      description: 'Leuchtende Kisten fallen herab — schnapp dir Schild, Schockwelle oder Sprungboost!',
    },
    stealth_sprint: {
      name: 'Tarn-Sprint',
      description: 'Schnelles Laufen versteckt Körper, Augen und Hut — nur der Bodenschatten bleibt sichtbar!',
    },
    camo_freeze: {
      name: 'Stillstands-Tarnung',
      description: 'Bleib kurz stehen, um komplett mit Augen, Hut und Schatten zu verschwinden!',
    },
    dizzy_camera: {
      name: 'Schwindel-Kamera',
      description: 'Die Kamera schwankt und schaukelt sanft während der gesamten Runde!',
    },
  },
  es: {
    move_or_die: {
      name: '¡No Te Detengas!',
      description: '¡Detente más de 1.5 segundos y explotarás! No dejes de moverte.',
    },
    moon_gravity: {
      name: 'Gravedad Lunar',
      description: 'La baja gravedad (0.45x) hace que cada salto vuele por la arena.',
    },
    heavy_boots: {
      name: 'Botas Pesadas',
      description: 'La gravedad de 1.85x mantiene los saltos cortos, pesados y pegados al suelo.',
    },
    turbo_speed: {
      name: 'Velocidad Turbo',
      description: 'Todos corren un 42% más rápido para esquives frenéticos.',
    },
    ice_rink: {
      name: 'Pista de Hielo',
      description: '¡Convierte todo el suelo en hielo resbaladizo! Planea tus giros antes.',
    },
    mega_knockback: {
      name: 'Mega Empuje',
      description: '¡Todos los golpes, choques y ondas lanzan a los jugadores 1.85x más lejos!',
    },
    giant_mode: {
      name: 'Modo Gigante',
      description: '¡Todos crecen a 1.67x su tamaño normal con empujones pesados!',
    },
    tiny_mode: {
      name: 'Modo Diminuto',
      description: '¡Todos se encogen a 0.60x — micro-luchadores ágiles y caóticos!',
    },
    explosive_death: {
      name: 'Muerte Explosiva',
      description: '¡Cada vez que un jugador cae, detona una onda que empuja a los rivales cercanos!',
    },
    body_swap: {
      name: 'Cambio de Cuerpos',
      description: '¡Cada 7.5 segundos todos los jugadores se teletransportan e intercambian posiciones!',
    },
    zero_g_float: {
      name: 'Gravedad Cero',
      description: 'Gravedad casi nula (0.18x) para flotar suavemente sobre los abismos.',
    },
    super_trampoline: {
      name: 'Súper Trampolín',
      description: 'Toda la arena rebota: ¡aterrizar te lanza de nuevo hacia arriba!',
    },
    hurricane_wind: {
      name: 'Viento Huracanado',
      description: 'Ráfagas giratorias empujan a los jugadores por el tablero (con límite justo).',
    },
    black_hole: {
      name: 'Agujero Negro',
      description: 'Un vórtice gravitatorio en el centro atrae suavemente a todos hacia dentro.',
    },
    hyper_time: {
      name: 'Hiper Tiempo',
      description: '¡Física acelerada! Todo transcurre 1.28x más rápido.',
    },
    slow_mo_matrix: {
      name: 'Cámara Lenta',
      description: '¡Física cinematográfica! Todo fluye a 0.72x de velocidad.',
    },
    earthquake: {
      name: 'Terremoto',
      description: '¡Temblores periódicos sacuden la cámara y lanzan al aire a quienes estén en el suelo!',
    },
    snail_pace: {
      name: 'Paso de Caracol',
      description: 'Reduce la velocidad un 35% — cada paso es una decisión táctica.',
    },
    double_jump: {
      name: 'Salto Extra',
      description: '¡Otorga +1 salto extra en el aire (Triple Salto!) para recuperaciones límite!',
    },
    flappy_chaos: {
      name: 'Saltos Infinitos',
      description: '¡Saltos aéreos ilimitados! Sigue saltando por el aire para sobrevivir.',
    },
    grounded: {
      name: 'Sin Saltos',
      description: '¡Desactiva los saltos por completo! Confía en los trampolines y tu posición.',
    },
    no_brakes: {
      name: 'Sin Frenos',
      description: '¡No puedes dejar de correr! Gira sin parar o saldrás volando del mapa.',
    },
    inverted_controls: {
      name: 'Controles Invertidos',
      description: '¡Izquierda es derecha y arriba es abajo! Reprograma tu cerebro sobre la marcha.',
    },
    rapid_cooldowns: {
      name: 'Recarga Rápida',
      description: '¡Las habilidades y minas se recargan el doble de rápido (0.5x)!',
    },
    heavy_cooldowns: {
      name: 'Recarga Lenta',
      description: '¡Las habilidades tardan 1.8x más en recargarse — haz que cada uso cuente!',
    },
    jump_shockwave: {
      name: 'Onda al Saltar',
      description: '¡Saltar emite una mini onda de choque que empuja a los rivales cercanos!',
    },
    dash_mines: {
      name: 'Minas de Acción',
      description: '¡Pulsar Acción deja una mina armada detrás de ti (funciona en todos los modos)!',
    },
    player_magnets: {
      name: 'Imanes de Jugadores',
      description: 'Los jugadores se atraen suavemente entre sí cuando están cerca.',
    },
    repel_field: {
      name: 'Campo Repulsor',
      description: 'Un campo magnético empuja suavemente a los jugadores cercanos hacia afuera.',
    },
    vampire_growth: {
      name: 'Crecimiento Vampírico',
      description: '¡Eliminar a un rival hace a tu personaje +18% más grande y pesado!',
    },
    bubble_shield: {
      name: 'Escudo Burbuja',
      description: 'Empieza cada ronda con un escudo de un golpe contra ataques letales y explosiones.',
    },
    glass_cannon: {
      name: 'Cañón de Cristal',
      description: '¡Aplica 1.55x más empuje a rivales, pero recibe 1.55x más empuje tú también!',
    },
    minefield: {
      name: 'Campo Minado',
      description: '¡Minas de proximidad armadas brotan periódicamente por toda la arena!',
    },
    falling_anvils: {
      name: 'Yunques Cayendo',
      description: '¡Pesados yunques de hierro caen del cielo en puntos marcados!',
    },
    lightning_storm: {
      name: 'Tormenta Eléctrica',
      description: '¡Anillos eléctricos avisan y golpean a los jugadores con rayos del cielo!',
    },
    portal_edges: {
      name: 'Bordes Portal',
      description: 'Bandas luminosas teletransportan de un borde al opuesto (los huecos siguen matando).',
    },
    mystery_crates: {
      name: 'Cajas Misteriosas',
      description: '¡Caen cajas luminosas con escudo, onda de choque o impulso de salto sorpresa!',
    },
    stealth_sprint: {
      name: 'Carrera Sigilosa',
      description: '¡Correr rápido oculta cuerpo, ojos y sombrero — solo queda visible tu sombra!',
    },
    camo_freeze: {
      name: 'Camuflaje Quieto',
      description: '¡Quédate quieto un momento para desaparecer por completo junto con tu sombra!',
    },
    dizzy_camera: {
      name: 'Cámara Mareada',
      description: '¡La cámara se balancea suavemente durante toda la ronda!',
    },
  },
};

const CATEGORY_LABELS: Record<LanguageCode, Record<string, string>> = {
  en: {
    ALL: 'ALL',
    PHYSICS: 'PHYSICS',
    MOVEMENT: 'MOVEMENT',
    SIZE: 'SIZE',
    COMBAT: 'COMBAT',
    HAZARD: 'HAZARD',
    RULE: 'RULE',
    CHAOS: 'CHAOS',
    VISUAL: 'VISUAL',
  },
  pl: {
    ALL: 'WSZYSTKIE',
    PHYSICS: 'FIZYKA',
    MOVEMENT: 'RUCH',
    SIZE: 'ROZMIAR',
    COMBAT: 'WALKA',
    HAZARD: 'PUŁAPKI',
    RULE: 'ZASADY',
    CHAOS: 'CHAOS',
    VISUAL: 'WIZUALNE',
  },
  de: {
    ALL: 'ALLE',
    PHYSICS: 'PHYSIK',
    MOVEMENT: 'BEWEGUNG',
    SIZE: 'GRÖSSE',
    COMBAT: 'KAMPF',
    HAZARD: 'GEFAHR',
    RULE: 'REGEL',
    CHAOS: 'CHAOS',
    VISUAL: 'OPTIK',
  },
  es: {
    ALL: 'TODAS',
    PHYSICS: 'FÍSICA',
    MOVEMENT: 'MOVIMIENTO',
    SIZE: 'TAMAÑO',
    COMBAT: 'COMBATE',
    HAZARD: 'PELIGRO',
    RULE: 'REGLA',
    CHAOS: 'CAOS',
    VISUAL: 'VISUAL',
  },
};

const ACTION_LABEL_MAP: Record<NonEnLang, Record<string, string>> = {
  pl: {
    FIRE: 'STRZAŁ',
    THROW: 'RZUT',
    SHOCKWAVE: 'FALA',
    'SLAM / BLAST': 'UDERZ / STRZAŁ',
    'GROUND SLAM': 'UDERZENIE',
    BLAST: 'STRZAŁ',
    'GROUND POUND': 'UDERZENIE',
    STOMP: 'TUPNIĘCIE',
    SPLASH: 'ROZLEW',
    OVERCHARGE: 'PRZECIĄŻENIE',
    'FIRE / BLINK': 'STRZAŁ / BŁYSK',
    BLINK: 'BŁYSK',
    SHIELD: 'TARCZA',
    'HIGH LEAP': 'WYSOKI SKOK',
    SHOVE: 'ODEPCHNIJ',
    MINE: 'MINA',
    'DROP MINE': 'MINA',
  },
  de: {
    FIRE: 'FEUERN',
    THROW: 'WERFEN',
    SHOCKWAVE: 'SCHOCKWELLE',
    'SLAM / BLAST': 'SCHLAG / SCHUSS',
    'GROUND SLAM': 'BODENSCHLAG',
    BLAST: 'SCHUSS',
    'GROUND POUND': 'BODENSCHLAG',
    STOMP: 'STAMPFEN',
    SPLASH: 'FARBKLECKS',
    OVERCHARGE: 'ÜBERLADUNG',
    'FIRE / BLINK': 'FEUERN / BLINK',
    BLINK: 'BLINK',
    SHIELD: 'SCHILD',
    'HIGH LEAP': 'HOCHSPRUNG',
    SHOVE: 'STOSSEN',
    MINE: 'MINE',
    'DROP MINE': 'MINE',
  },
  es: {
    FIRE: 'DISPARAR',
    THROW: 'LANZAR',
    SHOCKWAVE: 'ONDA',
    'SLAM / BLAST': 'GOLPE / RAYO',
    'GROUND SLAM': 'APLASTAR',
    BLAST: 'RAYO',
    'GROUND POUND': 'GOLPE SUELO',
    STOMP: 'PISOTÓN',
    SPLASH: 'SALPICÓN',
    OVERCHARGE: 'SOBRECARGA',
    'FIRE / BLINK': 'DISPARAR / DESTELLO',
    BLINK: 'DESTELLO',
    SHIELD: 'ESCUDO',
    'HIGH LEAP': 'SALTO ALTO',
    SHOVE: 'EMPUJAR',
    MINE: 'MINA',
    'DROP MINE': 'MINA',
  },
};

export function localizeModeName(mode: Pick<ModeMetadata, 'id' | 'name'>): string {
  const lang = getLanguage();
  if (lang === 'en') return mode.name;
  return MODE_TRANSLATIONS[lang][mode.id]?.name ?? mode.name;
}

export function localizeModeDesc(mode: Pick<ModeMetadata, 'id' | 'description'>): string {
  const lang = getLanguage();
  if (lang === 'en') return mode.description;
  return MODE_TRANSLATIONS[lang][mode.id]?.description ?? mode.description;
}

export function localizeMapName(map: Pick<MapMetadata, 'id' | 'name'>): string {
  const lang = getLanguage();
  if (lang === 'en') return map.name;
  return MAP_TRANSLATIONS[lang][map.id]?.name ?? map.name;
}

export function localizeMapDesc(map: Pick<MapMetadata, 'id' | 'description'>): string {
  const lang = getLanguage();
  if (lang === 'en') return map.description;
  return MAP_TRANSLATIONS[lang][map.id]?.description ?? map.description;
}

export function localizeCardName(card: Pick<ChaosCardDefinition, 'id' | 'name'>): string {
  const lang = getLanguage();
  if (lang === 'en') return card.name;
  return CARD_TRANSLATIONS[lang][card.id]?.name ?? card.name;
}

export function localizeCardDesc(card: Pick<ChaosCardDefinition, 'id' | 'description'>): string {
  const lang = getLanguage();
  if (lang === 'en') return card.description;
  return CARD_TRANSLATIONS[lang][card.id]?.description ?? card.description;
}

export function localizeCategory(cat: string): string {
  const lang = getLanguage();
  return CATEGORY_LABELS[lang][cat] ?? cat;
}

export function localizeActionLabel(label: string): string {
  const lang = getLanguage();
  if (lang === 'en') return label;
  const upper = label.trim().toUpperCase();
  return ACTION_LABEL_MAP[lang][upper] ?? label;
}
