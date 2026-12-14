import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { ArenaCamera } from '../arena/ArenaCamera';
import { AudioManager } from '../core/AudioManager';
import { SecretCosmeticHatId } from '../core/cosmetics';
import { onLanguageChange, t } from '../core/i18n';
import { PlayerId, PlayerSlotConfig, SLIME_COLORS } from '../core/types';
import { LobbyWorldNetSnapshot } from '../net/NetProtocol';
import { SoftbodyNodeHit } from '../player/CharacterMesh';
import { buildHatMesh3D } from '../player/HatMeshFactory';
import { createEmptyInputFrame, InputProvider, PlayerInputFrame } from '../player/InputProvider';
import { PlayerController } from '../player/PlayerController';
import { FIXED_PHYSICS_DT } from './RoundController';

export type LobbyStationId = 'settings' | 'wardrobe';

export const LOBBY_HALF_X = 10.4;
export const LOBBY_HALF_Z = 8.4;
export const LOBBY_CAMERA_HALF_EXTENT = 9.5;

export const LOBBY_PITCH_MIN_Z = -2.2;
export const LOBBY_PITCH_MAX_Z = 3.4;
export const LOBBY_PITCH_WALL_HEIGHT = 0.96;
export const LOBBY_PITCH_WALL_HALF_Z = 0.12;

export const LOBBY_BALL_RADIUS = 0.44;
export const LOBBY_GOAL_Z = (LOBBY_PITCH_MIN_Z + LOBBY_PITCH_MAX_Z) * 0.5; // 0.6
export const LOBBY_BALL_SPAWN = { x: 0, y: 0.74, z: LOBBY_GOAL_Z } as const;
export const LOBBY_GOAL_HALF_Z = 1.65;
export const LOBBY_GOAL_HEIGHT = 1.75;
export const LOBBY_BOUNCE_PAD = { x: -8.7, z: 6.9, radius: 1.0 } as const;

export interface LobbyParkourBlock {
  x: number;
  z: number;
  hx: number;
  hz: number;
  height: number;
  color: number;
  isGoal?: boolean;
}

// Challenging 8-pillar zigzag Parkour course climbing to 7.55m -> awards the secret Lobby Crown!
export const LOBBY_PARKOUR_BLOCKS: readonly LobbyParkourBlock[] = [
  { x: -6.1, z: 4.5, hx: 0.72, hz: 0.72, height: 1.55, color: 0x22c55e },
  { x: -3.7, z: 7.3, hx: 0.64, hz: 0.64, height: 2.45, color: 0x00b4d8 },
  { x: -1.4, z: 4.5, hx: 0.58, hz: 0.58, height: 3.35, color: 0x3b82f6 },
  { x: 0.9, z: 7.3, hx: 0.56, hz: 0.56, height: 4.25, color: 0xffb703 },
  { x: 3.1, z: 4.5, hx: 0.54, hz: 0.54, height: 5.15, color: 0x8b5cf6 },
  { x: 5.2, z: 7.2, hx: 0.54, hz: 0.54, height: 6.0, color: 0xec4899 },
  { x: 6.9, z: 4.6, hx: 0.52, hz: 0.52, height: 6.85, color: 0xf97316 },
  { x: 8.8, z: 6.2, hx: 0.95, hz: 0.95, height: 7.55, color: 0xfacc15, isGoal: true },
];

export const LOBBY_STATIONS: Record<
  LobbyStationId,
  { x: number; z: number; interactRadius: number; boxHalfX: number; boxHalfZ: number; boxHeight: number }
> = {
  settings: {
    x: -6.6,
    z: -5.8,
    interactRadius: 2.75,
    boxHalfX: 1.05,
    boxHalfZ: 0.65,
    boxHeight: 1.65,
  },
  wardrobe: {
    x: 6.6,
    z: -5.8,
    interactRadius: 2.75,
    boxHalfX: 1.05,
    boxHalfZ: 0.62,
    boxHeight: 2.1,
  },
};

// All 16 player spawn points cleanly grouped along the TOP of the Lobby deck (between Settings PC & Wardrobe)
export const LOBBY_SPAWN_POINTS: ReadonlyArray<{ x: number; y: number; z: number }> = [
  { x: -1.4, y: 1.15, z: -6.9 },
  { x: 1.4, y: 1.15, z: -6.9 },
  { x: -3.2, y: 1.15, z: -6.5 },
  { x: 3.2, y: 1.15, z: -6.5 },
  { x: 0.0, y: 1.15, z: -5.6 },
  { x: -2.2, y: 1.15, z: -5.4 },
  { x: 2.2, y: 1.15, z: -5.4 },
  { x: -4.2, y: 1.15, z: -4.8 },
  { x: 4.2, y: 1.15, z: -4.8 },
  { x: -1.2, y: 1.15, z: -4.3 },
  { x: 1.2, y: 1.15, z: -4.3 },
  { x: -3.2, y: 1.15, z: -3.9 },
  { x: 3.2, y: 1.15, z: -3.9 },
  { x: 0.0, y: 1.15, z: -7.3 },
  { x: -4.6, y: 1.15, z: -7.1 },
  { x: 4.6, y: 1.15, z: -7.1 },
];

/**
 * Shared 3D Lobby Deck + Interactive Stations (Settings Computer & Wardrobe Closet).
 * Mounted identically by both Host (LobbyWorld) and Remote /game/:CODE Clients (RemoteGameRenderer)!
 */
export class LobbyEnvironment3D {
  public readonly root = new THREE.Group();
  private readonly settingsRingMat: THREE.MeshBasicMaterial;
  private readonly wardrobeRingMat: THREE.MeshBasicMaterial;
  private readonly settingsRingMesh: THREE.Mesh;
  private readonly wardrobeRingMesh: THREE.Mesh;
  private readonly monitorScreenMat: THREE.MeshStandardMaterial;
  private readonly settingsSignSprite: THREE.Sprite;
  private readonly wardrobeSignSprite: THREE.Sprite;
  private readonly soccerBallMesh: THREE.Mesh;
  private readonly bouncePadCapMesh: THREE.Mesh;
  private readonly bouncePadRingMat: THREE.MeshBasicMaterial;
  private readonly goalFlashRingMesh: THREE.Mesh;
  private readonly goalFlashRingMat: THREE.MeshBasicMaterial;
  private readonly goalScoreSprite: THREE.Sprite;
  private readonly parkourTrophyMesh: THREE.Object3D | null = null;
  private readonly goalScoreCanvas: HTMLCanvasElement | null = null;
  private readonly goalScoreTexture: THREE.CanvasTexture | null = null;
  private lastGoalScores: [number, number] = [0, 0];
  private goalFlashTimer = 0;
  private bouncePadPulse = 0;
  private readonly signHandles: Array<{
    canvas: HTMLCanvasElement;
    texture: THREE.CanvasTexture;
    accentHexCss: string;
    getLabel: () => string;
  }> = [];
  private readonly unsubLanguage: () => void;
  private disposed = false;
  private readonly clickableGroups: Array<{ station: LobbyStationId; group: THREE.Object3D }> = [];
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly raycaster = new THREE.Raycaster();

  constructor(private readonly scene: THREE.Scene) {
    // Bright cheerful toy-arcade sky
    scene.background = new THREE.Color(0x52c7f7);
    scene.fog = new THREE.Fog(0x7be0ff, 34, 78);

    // Lighting
    const hemi = new THREE.HemisphereLight(0xffffff, 0x89d6ff, 1.05);
    const sun = new THREE.DirectionalLight(0xfff9eb, 1.2);
    sun.position.set(14, 22, 15);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 52;
    sun.shadow.camera.left = -15;
    sun.shadow.camera.right = 15;
    sun.shadow.camera.top = 15;
    sun.shadow.camera.bottom = -15;
    this.root.add(hemi, sun);

    // Main chunky lobby deck platform
    const deckGeo = new THREE.BoxGeometry(LOBBY_HALF_X * 2, 1.2, LOBBY_HALF_Z * 2);
    const deckMat = new THREE.MeshStandardMaterial({ color: 0xf4f7ff, roughness: 0.55 });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.y = -0.6;
    deck.receiveShadow = true;
    this.root.add(deck);
    this.track(deckGeo, deckMat);

    // Dark cartoon base rim under deck
    const rimGeo = new THREE.BoxGeometry(LOBBY_HALF_X * 2 + 0.5, 0.72, LOBBY_HALF_Z * 2 + 0.5);
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x1d233d, roughness: 0.7 });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = -0.96;
    this.root.add(rim);
    this.track(rimGeo, rimMat);

    // Subtle checkered arcade floor tiles
    const tileGeo = new THREE.PlaneGeometry(1.75, 1.75);
    tileGeo.rotateX(-Math.PI / 2);
    const tileMat = new THREE.MeshStandardMaterial({ color: 0xe3ecff, roughness: 0.65 });
    this.track(tileGeo, tileMat);
    for (let gx = -5; gx <= 5; gx++) {
      for (let gz = -4; gz <= 4; gz++) {
        if ((gx + gz) % 2 !== 0) continue;
        const t = new THREE.Mesh(tileGeo, tileMat);
        t.position.set(gx * 1.9, 0.011, gz * 1.95);
        t.receiveShadow = true;
        this.root.add(t);
      }
    }

    // Welcome party rug in the TOP spawn lounge (between Settings PC & Wardrobe)
    const rugGeo = new THREE.CylinderGeometry(2.45, 2.45, 0.03, 40);
    const rugMat = new THREE.MeshStandardMaterial({ color: 0xffe66d, roughness: 0.75 });
    const rug = new THREE.Mesh(rugGeo, rugMat);
    rug.position.set(0, 0.015, -5.7);
    rug.receiveShadow = true;
    const rugInnerGeo = new THREE.CylinderGeometry(1.9, 1.9, 0.035, 40);
    const rugInnerMat = new THREE.MeshStandardMaterial({ color: 0xff6b6b, roughness: 0.75 });
    const rugInner = new THREE.Mesh(rugInnerGeo, rugInnerMat);
    rugInner.position.set(0, 0.017, -5.7);
    this.root.add(rug, rugInner);
    this.track(rugGeo, rugMat, rugInnerGeo, rugInnerMat);

    // Translucent perimeter safety railings + corner posts (keeps everyone safely on the Lobby deck!)
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xa8e6ff,
      transparent: true,
      opacity: 0.36,
      roughness: 0.15,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x202744, roughness: 0.5 });
    const railTopMat = new THREE.MeshStandardMaterial({ color: 0x00b4d8, roughness: 0.35 });
    this.track(railMat, postMat, railTopMat);

    const addWallRail = (w: number, d: number, x: number, z: number) => {
      const g = new THREE.BoxGeometry(w, 0.95, d);
      const m = new THREE.Mesh(g, railMat);
      m.position.set(x, 0.48, z);
      const barGeo = new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08);
      const bar = new THREE.Mesh(barGeo, railTopMat);
      bar.position.set(x, 0.96, z);
      this.root.add(m, bar);
      this.track(g, barGeo);
    };
    addWallRail(LOBBY_HALF_X * 2, 0.18, 0, -LOBBY_HALF_Z + 0.09);
    addWallRail(LOBBY_HALF_X * 2, 0.18, 0, LOBBY_HALF_Z - 0.09);
    addWallRail(0.18, LOBBY_HALF_Z * 2, -LOBBY_HALF_X + 0.09, 0);
    addWallRail(0.18, LOBBY_HALF_Z * 2, LOBBY_HALF_X - 0.09, 0);

    const postGeo = new THREE.CylinderGeometry(0.22, 0.24, 1.2, 12);
    this.track(postGeo);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(sx * (LOBBY_HALF_X - 0.12), 0.6, sz * (LOBBY_HALF_Z - 0.12));
        post.castShadow = true;
        this.root.add(post);
      }
    }

    // ===== STATION 1: SETTINGS COMPUTER DESK (LEFT) =====
    const sPos = LOBBY_STATIONS.settings;
    const settingsGroup = new THREE.Group();
    settingsGroup.position.set(sPos.x, 0, sPos.z);

    const deskGeo = new THREE.BoxGeometry(2.05, 0.88, 1.15);
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x2b3356, roughness: 0.45 });
    const desk = new THREE.Mesh(deskGeo, deskMat);
    desk.position.y = 0.44;
    desk.castShadow = true;
    desk.receiveShadow = true;

    const deskTopGeo = new THREE.BoxGeometry(2.18, 0.14, 1.28);
    const deskTopMat = new THREE.MeshStandardMaterial({ color: 0x00b4d8, roughness: 0.35 });
    const deskTop = new THREE.Mesh(deskTopGeo, deskTopMat);
    deskTop.position.y = 0.92;
    deskTop.castShadow = true;

    const monitorBodyGeo = new THREE.BoxGeometry(1.36, 0.92, 0.34);
    const monitorBodyMat = new THREE.MeshStandardMaterial({ color: 0x1a1f36, roughness: 0.4 });
    const monitorBody = new THREE.Mesh(monitorBodyGeo, monitorBodyMat);
    monitorBody.position.set(0, 1.54, -0.14);
    monitorBody.castShadow = true;

    const screenGeo = new THREE.PlaneGeometry(1.14, 0.68);
    this.monitorScreenMat = new THREE.MeshStandardMaterial({
      color: 0x48e5ff,
      emissive: 0x00c8ff,
      emissiveIntensity: 0.72,
      roughness: 0.2,
    });
    const screen = new THREE.Mesh(screenGeo, this.monitorScreenMat);
    screen.position.set(0, 1.55, 0.04);

    const standGeo = new THREE.BoxGeometry(0.32, 0.26, 0.22);
    const stand = new THREE.Mesh(standGeo, monitorBodyMat);
    stand.position.set(0, 1.06, -0.14);

    const kbGeo = new THREE.BoxGeometry(0.92, 0.08, 0.36);
    const kbMat = new THREE.MeshStandardMaterial({ color: 0xe6eeff, roughness: 0.45 });
    const kb = new THREE.Mesh(kbGeo, kbMat);
    kb.position.set(0, 1.02, 0.34);

    settingsGroup.add(desk, deskTop, monitorBody, screen, stand, kb);
    this.root.add(settingsGroup);
    this.clickableGroups.push({ station: 'settings', group: settingsGroup });
    this.track(deskGeo, deskMat, deskTopGeo, deskTopMat, monitorBodyGeo, monitorBodyMat, screenGeo, this.monitorScreenMat, standGeo, kbGeo, kbMat);

    // Settings proximity floor ring + floating 3D label
    const ringGeo = new THREE.RingGeometry(1.85, 2.22, 40);
    ringGeo.rotateX(-Math.PI / 2);
    this.settingsRingMat = new THREE.MeshBasicMaterial({
      color: 0x00b4d8,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    });
    this.settingsRingMesh = new THREE.Mesh(ringGeo, this.settingsRingMat);
    this.settingsRingMesh.position.set(sPos.x, 0.04, sPos.z + 0.35);
    this.root.add(this.settingsRingMesh);
    this.track(ringGeo, this.settingsRingMat);

    this.settingsSignSprite = this.createStationSign(() => t('lobby.settingsPc'), '#00B4D8');
    this.settingsSignSprite.position.set(sPos.x, 2.65, sPos.z);
    this.root.add(this.settingsSignSprite);

    // ===== STATION 2: WARDROBE CLOSET (RIGHT) =====
    const wPos = LOBBY_STATIONS.wardrobe;
    const wardrobeGroup = new THREE.Group();
    wardrobeGroup.position.set(wPos.x, 0, wPos.z);

    const closetGeo = new THREE.BoxGeometry(2.0, 2.12, 1.1);
    const closetMat = new THREE.MeshStandardMaterial({ color: 0xff6b6b, roughness: 0.48 });
    const closet = new THREE.Mesh(closetGeo, closetMat);
    closet.position.y = 1.06;
    closet.castShadow = true;
    closet.receiveShadow = true;

    const closetTopGeo = new THREE.BoxGeometry(2.18, 0.2, 1.24);
    const closetTopMat = new THREE.MeshStandardMaterial({ color: 0xffb703, roughness: 0.4 });
    const closetTop = new THREE.Mesh(closetTopGeo, closetTopMat);
    closetTop.position.y = 2.18;
    closetTop.castShadow = true;

    // Two wardrobe doors + handles
    const doorGeo = new THREE.BoxGeometry(0.84, 1.72, 0.08);
    const doorMat = new THREE.MeshStandardMaterial({ color: 0xfff3d6, roughness: 0.45 });
    const leftDoor = new THREE.Mesh(doorGeo, doorMat);
    leftDoor.position.set(-0.46, 1.06, 0.56);
    const rightDoor = new THREE.Mesh(doorGeo, doorMat);
    rightDoor.position.set(0.46, 1.06, 0.56);

    const handleGeo = new THREE.SphereGeometry(0.08, 10, 8);
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x1d233d, roughness: 0.3 });
    const hLeft = new THREE.Mesh(handleGeo, handleMat);
    hLeft.position.set(-0.12, 1.02, 0.63);
    const hRight = new THREE.Mesh(handleGeo, handleMat);
    hRight.position.set(0.12, 1.02, 0.63);

    // Colorful paint/costume swatches perched along the wardrobe crown
    const swatchGeo = new THREE.SphereGeometry(0.16, 12, 10);
    this.track(swatchGeo);
    for (let i = 0; i < 4; i++) {
      const sMat = new THREE.MeshStandardMaterial({ color: SLIME_COLORS[i].hex, roughness: 0.35 });
      this.track(sMat);
      const orb = new THREE.Mesh(swatchGeo, sMat);
      orb.position.set(-0.66 + i * 0.44, 2.42, 0.05);
      orb.castShadow = true;
      wardrobeGroup.add(orb);
    }

    wardrobeGroup.add(closet, closetTop, leftDoor, rightDoor, hLeft, hRight);
    this.root.add(wardrobeGroup);
    this.clickableGroups.push({ station: 'wardrobe', group: wardrobeGroup });
    this.track(closetGeo, closetMat, closetTopGeo, closetTopMat, doorGeo, doorMat, handleGeo, handleMat);

    // Wardrobe proximity floor ring + floating 3D label
    const wRingGeo = new THREE.RingGeometry(1.85, 2.22, 40);
    wRingGeo.rotateX(-Math.PI / 2);
    this.wardrobeRingMat = new THREE.MeshBasicMaterial({
      color: 0xffb703,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    });
    this.wardrobeRingMesh = new THREE.Mesh(wRingGeo, this.wardrobeRingMat);
    this.wardrobeRingMesh.position.set(wPos.x, 0.04, wPos.z + 0.35);
    this.root.add(this.wardrobeRingMesh);
    this.track(wRingGeo, this.wardrobeRingMat);

    this.wardrobeSignSprite = this.createStationSign(() => t('lobby.wardrobe'), '#FFB703');
    this.wardrobeSignSprite.position.set(wPos.x, 3.05, wPos.z);
    this.root.add(this.wardrobeSignSprite);

    // ===== INTERACTIVE LOBBY TOYS: Enclosed Soccer Pitch + 2 Goals + Soccer Ball + Bottom Parkour & Bounce Pad =====
    // Crisp green soccer turf strictly inside the enclosed pitch lane
    const pitchDepth = LOBBY_PITCH_MAX_Z - LOBBY_PITCH_MIN_Z;
    const pitchWidth = LOBBY_HALF_X * 2 - 0.52;
    const turfGeo = new THREE.PlaneGeometry(pitchWidth, pitchDepth);
    turfGeo.rotateX(-Math.PI / 2);
    const turfMat = new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.8 });
    const turf = new THREE.Mesh(turfGeo, turfMat);
    turf.position.set(0, 0.014, LOBBY_GOAL_Z);
    turf.receiveShadow = true;
    this.root.add(turf);
    this.track(turfGeo, turfMat);

    // Center pitch circle & halfway line
    const lineMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const centerLineGeo = new THREE.PlaneGeometry(0.14, pitchDepth - 0.2);
    centerLineGeo.rotateX(-Math.PI / 2);
    const centerLine = new THREE.Mesh(centerLineGeo, lineMat);
    centerLine.position.set(0, 0.018, LOBBY_GOAL_Z);
    const centerRingGeo = new THREE.RingGeometry(1.38, 1.54, 36);
    centerRingGeo.rotateX(-Math.PI / 2);
    const centerRing = new THREE.Mesh(centerRingGeo, lineMat);
    centerRing.position.set(0, 0.019, LOBBY_GOAL_Z);
    this.root.add(centerLine, centerRing);
    this.track(lineMat, centerLineGeo, centerRingGeo);

    // Two dividing pitch barrier walls (separating pitch from Settings/Wardrobe/Spawn on top & Parkour on bottom!)
    const dividerGlassMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.42,
      roughness: 0.16,
    });
    const dividerCapMat = new THREE.MeshStandardMaterial({ color: 0xffb703, roughness: 0.35 });
    const dividerBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
    this.track(dividerGlassMat, dividerCapMat, dividerBaseMat);
    for (const wallZ of [LOBBY_PITCH_MIN_Z, LOBBY_PITCH_MAX_Z]) {
      const glassGeo = new THREE.BoxGeometry(pitchWidth, LOBBY_PITCH_WALL_HEIGHT - 0.16, LOBBY_PITCH_WALL_HALF_Z * 2);
      const glassMesh = new THREE.Mesh(glassGeo, dividerGlassMat);
      glassMesh.position.set(0, (LOBBY_PITCH_WALL_HEIGHT - 0.16) * 0.5 + 0.08, wallZ);
      const capGeo = new THREE.BoxGeometry(pitchWidth + 0.06, 0.13, LOBBY_PITCH_WALL_HALF_Z * 2 + 0.08);
      const capMesh = new THREE.Mesh(capGeo, dividerCapMat);
      capMesh.position.set(0, LOBBY_PITCH_WALL_HEIGHT, wallZ);
      const baseGeo = new THREE.BoxGeometry(pitchWidth + 0.04, 0.12, LOBBY_PITCH_WALL_HALF_Z * 2 + 0.06);
      const baseMesh = new THREE.Mesh(baseGeo, dividerBaseMat);
      baseMesh.position.set(0, 0.06, wallZ);
      this.root.add(glassMesh, capMesh, baseMesh);
      this.track(glassGeo, capGeo, baseGeo);
    }

    // Goal celebration flash ring
    const flashRingGeo = new THREE.RingGeometry(0.6, 2.2, 36);
    flashRingGeo.rotateX(-Math.PI / 2);
    this.goalFlashRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd43b,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.goalFlashRingMesh = new THREE.Mesh(flashRingGeo, this.goalFlashRingMat);
    this.goalFlashRingMesh.position.set(0, 0.03, LOBBY_GOAL_Z);
    this.goalFlashRingMesh.visible = false;
    this.root.add(this.goalFlashRingMesh);
    this.track(flashRingGeo, this.goalFlashRingMat);

    // Left (Blue) & Right (Coral) Mini-Goals
    const buildGoal = (side: -1 | 1, accentHex: number) => {
      const g = new THREE.Group();
      const frontX = side * (LOBBY_HALF_X - 0.85);
      const backX = side * (LOBBY_HALF_X - 0.14);
      const postMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.35 });
      const netMat = new THREE.MeshBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const postGeo = new THREE.CylinderGeometry(0.085, 0.085, LOBBY_GOAL_HEIGHT, 10);
      const barGeo = new THREE.CylinderGeometry(0.085, 0.085, LOBBY_GOAL_HALF_Z * 2 + 0.16, 10);
      barGeo.rotateX(Math.PI / 2);
      const depthLen = Math.abs(backX - frontX);
      const sideBarGeo = new THREE.CylinderGeometry(0.065, 0.065, depthLen, 8);
      sideBarGeo.rotateZ(Math.PI / 2);

      const postA = new THREE.Mesh(postGeo, postMat);
      postA.position.set(frontX, LOBBY_GOAL_HEIGHT * 0.5, LOBBY_GOAL_Z - LOBBY_GOAL_HALF_Z);
      postA.castShadow = true;
      const postB = new THREE.Mesh(postGeo, postMat);
      postB.position.set(frontX, LOBBY_GOAL_HEIGHT * 0.5, LOBBY_GOAL_Z + LOBBY_GOAL_HALF_Z);
      postB.castShadow = true;
      const crossbar = new THREE.Mesh(barGeo, postMat);
      crossbar.position.set(frontX, LOBBY_GOAL_HEIGHT, LOBBY_GOAL_Z);
      crossbar.castShadow = true;

      const midX = (frontX + backX) * 0.5;
      const topSideA = new THREE.Mesh(sideBarGeo, postMat);
      topSideA.position.set(midX, LOBBY_GOAL_HEIGHT, LOBBY_GOAL_Z - LOBBY_GOAL_HALF_Z);
      const topSideB = new THREE.Mesh(sideBarGeo, postMat);
      topSideB.position.set(midX, LOBBY_GOAL_HEIGHT, LOBBY_GOAL_Z + LOBBY_GOAL_HALF_Z);

      const backNetGeo = new THREE.PlaneGeometry(LOBBY_GOAL_HALF_Z * 2, LOBBY_GOAL_HEIGHT);
      backNetGeo.rotateY(Math.PI / 2);
      const backNet = new THREE.Mesh(backNetGeo, netMat);
      backNet.position.set(backX, LOBBY_GOAL_HEIGHT * 0.5, LOBBY_GOAL_Z);

      const topNetGeo = new THREE.PlaneGeometry(depthLen, LOBBY_GOAL_HALF_Z * 2);
      topNetGeo.rotateX(-Math.PI / 2);
      const topNet = new THREE.Mesh(topNetGeo, netMat);
      topNet.position.set(midX, LOBBY_GOAL_HEIGHT - 0.02, LOBBY_GOAL_Z);

      const floorCreaseGeo = new THREE.PlaneGeometry(depthLen + 0.35, LOBBY_GOAL_HALF_Z * 2);
      floorCreaseGeo.rotateX(-Math.PI / 2);
      const floorCrease = new THREE.Mesh(floorCreaseGeo, netMat);
      floorCrease.position.set(midX - side * 0.12, 0.015, LOBBY_GOAL_Z);

      g.add(postA, postB, crossbar, topSideA, topSideB, backNet, topNet, floorCrease);
      this.root.add(g);
      this.track(postMat, netMat, postGeo, barGeo, sideBarGeo, backNetGeo, topNetGeo, floorCreaseGeo);
    };
    buildGoal(-1, 0x00b4d8);
    buildGoal(1, 0xff4757);

    // Floating 3D Scoreboard above the center back of the lobby deck
    let scoreMat: THREE.SpriteMaterial;
    if (typeof document !== 'undefined') {
      this.goalScoreCanvas = document.createElement('canvas');
      this.goalScoreCanvas.width = 320;
      this.goalScoreCanvas.height = 96;
      this.drawGoalScoreCanvas(0, 0);
      this.goalScoreTexture = new THREE.CanvasTexture(this.goalScoreCanvas);
      this.goalScoreTexture.colorSpace = THREE.SRGBColorSpace;
      this.track(this.goalScoreTexture);
      scoreMat = new THREE.SpriteMaterial({
        map: this.goalScoreTexture,
        transparent: true,
        depthTest: false,
        toneMapped: false,
        fog: false,
      });
    } else {
      scoreMat = new THREE.SpriteMaterial({ color: 0xffffff, transparent: true });
    }
    this.track(scoreMat);
    this.goalScoreSprite = new THREE.Sprite(scoreMat);
    this.goalScoreSprite.scale.set(2.75, 0.84, 1);
    this.goalScoreSprite.position.set(0, 2.55, LOBBY_PITCH_MIN_Z - 0.12);
    this.root.add(this.goalScoreSprite);

    // 3D Soccer Ball mesh with crisp black-and-white patterned texture
    const ballGeo = new THREE.SphereGeometry(LOBBY_BALL_RADIUS, 20, 16);
    let ballMat: THREE.MeshStandardMaterial;
    if (typeof document !== 'undefined') {
      const bCanvas = document.createElement('canvas');
      bCanvas.width = 256;
      bCanvas.height = 128;
      const bCtx = bCanvas.getContext('2d');
      if (bCtx) {
        bCtx.fillStyle = '#FFFFFF';
        bCtx.fillRect(0, 0, 256, 128);
        bCtx.fillStyle = '#171A2B';
        const spots: Array<[number, number, number]> = [
          [32, 32, 16], [96, 32, 16], [160, 32, 16], [224, 32, 16],
          [0, 64, 15], [64, 64, 17], [128, 64, 17], [192, 64, 17], [256, 64, 15],
          [32, 96, 16], [96, 96, 16], [160, 96, 16], [224, 96, 16],
        ];
        for (const [cx, cy, r] of spots) {
          bCtx.beginPath();
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
            const px = cx + Math.cos(a) * r;
            const py = cy + Math.sin(a) * r;
            if (i === 0) bCtx.moveTo(px, py);
            else bCtx.lineTo(px, py);
          }
          bCtx.closePath();
          bCtx.fill();
        }
      }
      const ballTex = new THREE.CanvasTexture(bCanvas);
      ballTex.colorSpace = THREE.SRGBColorSpace;
      this.track(ballTex);
      ballMat = new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.35, metalness: 0.05 });
    } else {
      ballMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
    }
    this.soccerBallMesh = new THREE.Mesh(ballGeo, ballMat);
    this.soccerBallMesh.position.set(LOBBY_BALL_SPAWN.x, LOBBY_BALL_SPAWN.y, LOBBY_BALL_SPAWN.z);
    this.soccerBallMesh.castShadow = true;
    this.root.add(this.soccerBallMesh);
    this.track(ballGeo, ballMat);

    // Corner Bounce Pad (front-left corner)
    const padGroup = new THREE.Group();
    padGroup.position.set(LOBBY_BOUNCE_PAD.x, 0, LOBBY_BOUNCE_PAD.z);
    const padBaseGeo = new THREE.CylinderGeometry(LOBBY_BOUNCE_PAD.radius, LOBBY_BOUNCE_PAD.radius * 1.08, 0.14, 24);
    const padBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55 });
    const padBase = new THREE.Mesh(padBaseGeo, padBaseMat);
    padBase.position.y = 0.07;

    const padCapGeo = new THREE.CylinderGeometry(LOBBY_BOUNCE_PAD.radius * 0.82, LOBBY_BOUNCE_PAD.radius * 0.86, 0.1, 24);
    const padCapMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
    this.bouncePadCapMesh = new THREE.Mesh(padCapGeo, padCapMat);
    this.bouncePadCapMesh.position.y = 0.16;

    const padRingGeo = new THREE.RingGeometry(LOBBY_BOUNCE_PAD.radius * 0.94, LOBBY_BOUNCE_PAD.radius * 1.18, 28);
    padRingGeo.rotateX(-Math.PI / 2);
    this.bouncePadRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const padRing = new THREE.Mesh(padRingGeo, this.bouncePadRingMat);
    padRing.position.y = 0.02;

    padGroup.add(padBase, this.bouncePadCapMesh, padRing);
    this.root.add(padGroup);
    this.track(padBaseGeo, padBaseMat, padCapGeo, padCapMat, padRingGeo, this.bouncePadRingMat);

    // Bottom-zone elevated Parkour blocks leading from the Bounce Pad to the Golden Summit!
    const pillarBodyMat = new THREE.MeshStandardMaterial({ color: 0x1f2544, roughness: 0.6 });
    this.track(pillarBodyMat);
    for (const blk of LOBBY_PARKOUR_BLOCKS) {
      const bodyH = Math.max(0.2, blk.height - 0.16);
      const bodyGeo = new THREE.BoxGeometry(blk.hx * 2, bodyH, blk.hz * 2);
      const bodyMesh = new THREE.Mesh(bodyGeo, pillarBodyMat);
      bodyMesh.position.set(blk.x, bodyH * 0.5, blk.z);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;

      const capGeo = new THREE.BoxGeometry(blk.hx * 2 + 0.08, 0.18, blk.hz * 2 + 0.08);
      const capMat = new THREE.MeshStandardMaterial({ color: blk.color, roughness: 0.38 });
      const capMesh = new THREE.Mesh(capGeo, capMat);
      capMesh.position.set(blk.x, blk.height - 0.09, blk.z);
      capMesh.castShadow = true;
      capMesh.receiveShadow = true;

      this.root.add(bodyMesh, capMesh);
      this.track(bodyGeo, capGeo, capMat);

      if (blk.isGoal) {
        const trophyGroup = new THREE.Group();
        trophyGroup.position.set(blk.x, blk.height + 0.72, blk.z);
        const crownModel = buildHatMesh3D('crown', 1.25);
        if (crownModel) {
          trophyGroup.add(crownModel);
        }
        const ringMat = new THREE.MeshStandardMaterial({
          color: 0xffd43b,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.55,
          roughness: 0.2,
          metalness: 0.5,
        });
        const ringGeo = new THREE.TorusGeometry(0.62, 0.055, 8, 24);
        ringGeo.rotateX(Math.PI / 2);
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = -0.05;
        trophyGroup.add(ring);
        this.root.add(trophyGroup);
        this.parkourTrophyMesh = trophyGroup;
        this.track(ringMat, ringGeo);
        trophyGroup.traverse((child) => {
          const m = child as THREE.Mesh;
          if (m.geometry && m.geometry !== ringGeo) this.track(m.geometry);
          if (m.material && m.material !== ringMat) {
            if (Array.isArray(m.material)) m.material.forEach((mm) => this.track(mm));
            else this.track(m.material);
          }
        });
      }
    }

    this.unsubLanguage = onLanguageChange(() => this.refreshStationSigns());
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!this.disposed) this.refreshStationSigns();
      });
    }

    scene.add(this.root);
  }

  private track(...items: Array<{ dispose: () => void }>): void {
    this.disposables.push(...items);
  }

  private drawStationSignCanvas(
    canvas: HTMLCanvasElement,
    label: string,
    accentHexCss: string
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#171A2B';
    roundRectPath(ctx, 10, 12, w - 20, h - 24, 24);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    roundRectPath(ctx, 16, 16, w - 32, h - 36, 20);
    ctx.fill();

    ctx.lineWidth = 6;
    ctx.strokeStyle = accentHexCss;
    roundRectPath(ctx, 16, 16, w - 32, h - 36, 20);
    ctx.stroke();

    const maxTextWidth = w - 68;
    let fontSize = 36;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    while (fontSize > 22) {
      ctx.font = `${fontSize}px 'Titan One', 'Fredoka', 'Arial Rounded MT Bold', system-ui, sans-serif`;
      if (ctx.measureText(label).width <= maxTextWidth) break;
      fontSize -= 2;
    }

    ctx.fillStyle = '#171A2B';
    ctx.fillText(label, w / 2, 47, maxTextWidth);
  }

  private createStationSign(getLabel: () => string, accentHexCss: string): THREE.Sprite {
    let mat: THREE.SpriteMaterial;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 440;
      canvas.height = 96;
      this.drawStationSignCanvas(canvas, getLabel(), accentHexCss);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.track(tex);
      this.signHandles.push({ canvas, texture: tex, accentHexCss, getLabel });
      mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
        toneMapped: false,
        fog: false,
      });
    } else {
      mat = new THREE.SpriteMaterial({ color: 0xffffff, transparent: true });
    }
    this.track(mat);
    const sp = new THREE.Sprite(mat);
    sp.scale.set(3.85, 0.88, 1);
    return sp;
  }

  public refreshStationSigns(): void {
    for (const handle of this.signHandles) {
      this.drawStationSignCanvas(handle.canvas, handle.getLabel(), handle.accentHexCss);
      handle.texture.needsUpdate = true;
    }
  }

  private drawGoalScoreCanvas(blueScore: number, redScore: number): void {
    const canvas = this.goalScoreCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#171A2B';
    roundRectPath(ctx, 10, 10, w - 20, h - 20, 24);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    roundRectPath(ctx, 16, 14, w - 32, h - 32, 20);
    ctx.fill();

    // Left blue badge
    ctx.fillStyle = '#00B4D8';
    roundRectPath(ctx, 26, 22, 92, h - 48, 14);
    ctx.fill();

    // Right coral badge
    ctx.fillStyle = '#FF4757';
    roundRectPath(ctx, w - 118, 22, 92, h - 48, 14);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = "36px 'Titan One', 'Fredoka', 'Arial Rounded MT Bold', system-ui, sans-serif";
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(String(blueScore), 72, h / 2 - 1);
    ctx.fillText(String(redScore), w - 72, h / 2 - 1);

    ctx.fillStyle = '#171A2B';
    ctx.fillText(':', w / 2, h / 2 - 3);
  }

  public setSoccerBallTransform(
    x: number,
    y: number,
    z: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number
  ): void {
    this.soccerBallMesh.position.set(x, y, z);
    this.soccerBallMesh.quaternion.set(qx, qy, qz, qw);
  }

  public setGoalScores(blueScore: number, redScore: number): void {
    if (this.lastGoalScores[0] === blueScore && this.lastGoalScores[1] === redScore) return;
    const scoredBlue = blueScore > this.lastGoalScores[0];
    this.lastGoalScores = [blueScore, redScore];
    this.drawGoalScoreCanvas(blueScore, redScore);
    if (this.goalScoreTexture) {
      this.goalScoreTexture.needsUpdate = true;
    }
    this.goalFlashTimer = 1.05;
    this.goalFlashRingMat.color.setHex(scoredBlue ? 0x00b4d8 : 0xff4757);
  }

  public triggerBouncePadPulse(): void {
    this.bouncePadPulse = 1.0;
  }

  public updateVisuals(nearSettings: boolean, nearWardrobe: boolean, elapsed: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.5);
    this.monitorScreenMat.emissiveIntensity = nearSettings ? 0.95 + pulse * 0.35 : 0.62 + pulse * 0.14;

    this.settingsRingMat.opacity = nearSettings ? 0.88 : 0.36;
    this.settingsRingMesh.scale.setScalar(nearSettings ? 1.04 + pulse * 0.06 : 1.0);

    this.wardrobeRingMat.opacity = nearWardrobe ? 0.9 : 0.36;
    this.wardrobeRingMesh.scale.setScalar(nearWardrobe ? 1.04 + pulse * 0.06 : 1.0);

    this.settingsSignSprite.position.y = 2.65 + Math.sin(elapsed * 2.6) * 0.08;
    this.wardrobeSignSprite.position.y = 3.05 + Math.sin(elapsed * 2.6 + 1.4) * 0.08;
    this.goalScoreSprite.position.y = 2.55 + Math.sin(elapsed * 2.2 + 0.7) * 0.05;
    if (this.parkourTrophyMesh) {
      this.parkourTrophyMesh.rotation.y = elapsed * 2.2;
      const summit = LOBBY_PARKOUR_BLOCKS[LOBBY_PARKOUR_BLOCKS.length - 1];
      this.parkourTrophyMesh.position.y = summit.height + 0.72 + Math.sin(elapsed * 3.1) * 0.14;
    }

    if (this.bouncePadPulse > 0) {
      this.bouncePadPulse = Math.max(0, this.bouncePadPulse - 0.05);
    }
    this.bouncePadCapMesh.position.y = 0.16 + this.bouncePadPulse * 0.24;
    this.bouncePadCapMesh.scale.set(
      1 + this.bouncePadPulse * 0.12,
      1,
      1 + this.bouncePadPulse * 0.12
    );
    this.bouncePadRingMat.opacity = 0.45 + pulse * 0.32 + this.bouncePadPulse * 0.22;

    if (this.goalFlashTimer > 0) {
      this.goalFlashTimer = Math.max(0, this.goalFlashTimer - 0.018);
      this.goalFlashRingMesh.visible = true;
      const prog = 1 - this.goalFlashTimer / 1.05;
      this.goalFlashRingMesh.scale.setScalar(0.8 + prog * 2.4);
      this.goalFlashRingMat.opacity = Math.max(0, (1 - prog) * 0.85);
    } else {
      this.goalFlashRingMesh.visible = false;
    }
  }

  /**
   * Resolves 3D softbody node collisions against the Lobby floor, perimeter walls, and station desks.
   */
  public resolveSoftbodyNode(wx: number, wy: number, wz: number, rad: number): SoftbodyNodeHit {
    let x = wx;
    let y = wy;
    let z = wz;
    let hit = false;
    let nx = 0;
    let ny = 0;
    let nz = 0;

    if (y < rad) {
      y = rad;
      hit = true;
      ny = 1;
    }

    const limX = LOBBY_HALF_X - 0.22 - rad;
    const limZ = LOBBY_HALF_Z - 0.22 - rad;
    if (x > limX) {
      x = limX;
      hit = true;
      nx = -1;
    } else if (x < -limX) {
      x = -limX;
      hit = true;
      nx = 1;
    }
    if (z > limZ) {
      z = limZ;
      hit = true;
      nz = -1;
    } else if (z < -limZ) {
      z = -limZ;
      hit = true;
      nz = 1;
    }

    // Helper for solid box push-out (supports standing cleanly on top of parkour blocks & pitch barriers!)
    const resolveBox = (cx: number, cz: number, hx: number, hz: number, topY: number) => {
      if (y >= topY + rad) return;
      const dx = x - cx;
      const dz = z - cz;
      const penX = hx + rad - Math.abs(dx);
      const penZ = hz + rad - Math.abs(dz);
      const penTop = topY + rad - y;
      if (penX > 0 && penZ > 0 && penTop > 0) {
        hit = true;
        if (penTop <= penX && penTop <= penZ && y >= topY - 0.35) {
          y = topY + rad;
          ny = 1;
        } else if (penX < penZ) {
          const sgn = dx >= 0 ? 1 : -1;
          x = cx + sgn * (hx + rad);
          nx = sgn;
        } else {
          const sgn = dz >= 0 ? 1 : -1;
          z = cz + sgn * (hz + rad);
          nz = sgn;
        }
      }
    };

    // Station desk/wardrobe AABB push-out
    for (const st of Object.values(LOBBY_STATIONS)) {
      resolveBox(st.x, st.z, st.boxHalfX, st.boxHalfZ, st.boxHeight);
    }

    // Two pitch divider walls
    const pitchHalfW = LOBBY_HALF_X - 0.24;
    resolveBox(0, LOBBY_PITCH_MIN_Z, pitchHalfW, LOBBY_PITCH_WALL_HALF_Z, LOBBY_PITCH_WALL_HEIGHT);
    resolveBox(0, LOBBY_PITCH_MAX_Z, pitchHalfW, LOBBY_PITCH_WALL_HALF_Z, LOBBY_PITCH_WALL_HEIGHT);

    // Parkour elevated blocks
    for (const blk of LOBBY_PARKOUR_BLOCKS) {
      resolveBox(blk.x, blk.z, blk.hx, blk.hz, blk.height);
    }

    return { x, y, z, hit, nx, ny, nz };
  }

  /**
   * Raycasts pointer click (NDC [-1..1]) against the 3D Settings PC & Wardrobe models.
   */
  public pickStationAtNdc(ndcX: number, ndcY: number, camera: THREE.Camera): LobbyStationId | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    for (const entry of this.clickableGroups) {
      const hits = this.raycaster.intersectObject(entry.group, true);
      if (hits.length > 0) {
        return entry.station;
      }
    }
    return null;
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubLanguage();
    this.signHandles.length = 0;
    this.scene.remove(this.root);
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}

export function getNearestLobbyStation(x: number, z: number): LobbyStationId | null {
  let best: LobbyStationId | null = null;
  let bestDist = Infinity;
  for (const id of ['settings', 'wardrobe'] as const) {
    const st = LOBBY_STATIONS[id];
    const d = Math.hypot(x - st.x, z - (st.z + 0.35));
    if (d <= st.interactRadius && d < bestDist) {
      bestDist = d;
      best = id;
    }
  }
  return best;
}

/**
 * Host-authoritative playable 3D Among Us-style Lobby simulation!
 * Players walk, jump, bump each other, and approach the Settings Computer or Wardrobe.
 */
export class LobbyWorld {
  public readonly env: LobbyEnvironment3D;
  private readonly world: RAPIER.World;
  private readonly players: Map<PlayerId, PlayerController> = new Map();
  private readonly botWander: Map<PlayerId, { angle: number; timer: number }> = new Map();
  private ballBody!: RAPIER.RigidBody;
  public goalScores: [number, number] = [0, 0];
  private goalResetTimer = 0;
  private lastBallKickerId: PlayerId | null = null;
  private summitAwardCooldowns: Map<PlayerId, number> = new Map();
  private ballKickCooldown = 0;
  private bounceCooldowns: Map<PlayerId, number> = new Map();
  private ballBounceCooldown = 0;
  private bouncePulseFlag = 0;
  private accumulator = 0;
  private elapsed = 0;
  private disposed = false;

  constructor(
    private readonly rapier: typeof RAPIER,
    private readonly scene: THREE.Scene,
    private readonly camera: ArenaCamera,
    private readonly audio: AudioManager,
    initialSlots: PlayerSlotConfig[],
    initialPlayerJumps = 2,
    private readonly onSecretHatEarned?: (playerId: PlayerId, hatId: SecretCosmeticHatId) => void
  ) {
    this.world = new rapier.World({ x: 0, y: -22, z: 0 });
    this.env = new LobbyEnvironment3D(scene);
    this.buildPhysicsColliders();
    this.syncSlots(initialSlots, initialPlayerJumps);

    this.camera.resetEffects();
    this.camera.setMode('gameplay', LOBBY_CAMERA_HALF_EXTENT);
  }

  private buildPhysicsColliders(): void {
    // Solid floor slab
    const floorBody = this.world.createRigidBody(this.rapier.RigidBodyDesc.fixed().setTranslation(0, -0.6, 0));
    this.world.createCollider(
      this.rapier.ColliderDesc.cuboid(LOBBY_HALF_X, 0.6, LOBBY_HALF_Z).setFriction(0).setRestitution(0),
      floorBody
    );

    // 4 perimeter safety walls so players can't fall off the Lobby deck
    const wallH = 2.6;
    const addWall = (hx: number, hz: number, x: number, z: number) => {
      const b = this.world.createRigidBody(this.rapier.RigidBodyDesc.fixed().setTranslation(x, wallH * 0.5, z));
      this.world.createCollider(this.rapier.ColliderDesc.cuboid(hx, wallH * 0.5, hz).setFriction(0), b);
    };
    addWall(LOBBY_HALF_X, 0.16, 0, -LOBBY_HALF_Z + 0.08);
    addWall(LOBBY_HALF_X, 0.16, 0, LOBBY_HALF_Z - 0.08);
    addWall(0.16, LOBBY_HALF_Z, -LOBBY_HALF_X + 0.08, 0);
    addWall(0.16, LOBBY_HALF_Z, LOBBY_HALF_X - 0.08, 0);

    // Station props colliders
    for (const st of Object.values(LOBBY_STATIONS)) {
      const b = this.world.createRigidBody(
        this.rapier.RigidBodyDesc.fixed().setTranslation(st.x, st.boxHeight * 0.5, st.z)
      );
      this.world.createCollider(
        this.rapier.ColliderDesc.cuboid(st.boxHalfX, st.boxHeight * 0.5, st.boxHalfZ).setFriction(0),
        b
      );
    }

    // Two Soccer Pitch Divider Walls (keep ball inside pitch; players can hop right over them!)
    const pitchHalfW = LOBBY_HALF_X - 0.24;
    for (const wallZ of [LOBBY_PITCH_MIN_Z, LOBBY_PITCH_MAX_Z]) {
      const b = this.world.createRigidBody(
        this.rapier.RigidBodyDesc.fixed().setTranslation(0, LOBBY_PITCH_WALL_HEIGHT * 0.5, wallZ)
      );
      this.world.createCollider(
        this.rapier.ColliderDesc.cuboid(pitchHalfW, LOBBY_PITCH_WALL_HEIGHT * 0.5, LOBBY_PITCH_WALL_HALF_Z)
          .setFriction(0)
          .setRestitution(0.75),
        b
      );
    }

    // Elevated Parkour Blocks in the bottom zone
    for (const blk of LOBBY_PARKOUR_BLOCKS) {
      const b = this.world.createRigidBody(
        this.rapier.RigidBodyDesc.fixed().setTranslation(blk.x, blk.height * 0.5, blk.z)
      );
      this.world.createCollider(
        this.rapier.ColliderDesc.cuboid(blk.hx, blk.height * 0.5, blk.hz).setFriction(0),
        b
      );
    }

    // Physical Lobby Soccer Ball
    this.ballBody = this.world.createRigidBody(
      this.rapier.RigidBodyDesc.dynamic()
        .setTranslation(LOBBY_BALL_SPAWN.x, LOBBY_BALL_SPAWN.y, LOBBY_BALL_SPAWN.z)
        .setLinearDamping(0.42)
        .setAngularDamping(0.38)
        .setCcdEnabled(true)
    );
    this.world.createCollider(
      this.rapier.ColliderDesc.ball(LOBBY_BALL_RADIUS)
        .setRestitution(0.76)
        .setFriction(0.35)
        .setDensity(0.55),
      this.ballBody
    );
  }

  public resetSoccerBall(): void {
    this.ballBody.setTranslation(
      { x: LOBBY_BALL_SPAWN.x, y: LOBBY_BALL_SPAWN.y + 0.55, z: LOBBY_BALL_SPAWN.z },
      true
    );
    this.ballBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  public getPlayer(id: PlayerId): PlayerController | undefined {
    return this.players.get(id);
  }

  /**
   * Synchronizes active player slots in-place without resetting existing players' positions!
   */
  public syncSlots(activeSlots: PlayerSlotConfig[], playerJumps = 2): void {
    if (this.disposed) return;
    const baseAirJumps = Math.max(0, Math.round(playerJumps) - 1);
    const activeIds = new Set(activeSlots.map((s) => s.id));

    // Remove players whose slot was turned off or kicked
    for (const [pid, pc] of this.players) {
      if (!activeIds.has(pid)) {
        this.world.removeRigidBody(pc.rigidBody);
        pc.dispose(this.scene);
        this.players.delete(pid);
        this.botWander.delete(pid);
        this.summitAwardCooldowns.delete(pid);
      }
    }

    // Add new active players or update existing players' color / input slot
    for (const slot of activeSlots) {
      const existing = this.players.get(slot.id);
      if (existing) {
        if (existing.inputSlot !== slot.input) {
          // Recreate cleanly preserving position if input mode switched (e.g. bot <-> human/remote)
          const pos = existing.getPosition();
          this.world.removeRigidBody(existing.rigidBody);
          existing.dispose(this.scene);
          const fresh = new PlayerController(
            slot.id,
            slot.name,
            slot.input,
            pos,
            this.rapier,
            this.world,
            this.scene,
            this.audio,
            slot.colorIndex,
            slot.hatId,
            slot.eyeId
          );
          this.players.set(slot.id, fresh);
        } else {
          existing.setColor(slot.colorIndex ?? slot.id);
          existing.setCosmeticHat(slot.hatId);
          existing.setEyeStyle(slot.eyeId);
        }
      } else {
        const sp = LOBBY_SPAWN_POINTS[slot.id % LOBBY_SPAWN_POINTS.length];
        const fresh = new PlayerController(
          slot.id,
          slot.name,
          slot.input,
          { ...sp },
          this.rapier,
          this.world,
          this.scene,
          this.audio,
          slot.colorIndex,
          slot.hatId,
          slot.eyeId
        );
        this.players.set(slot.id, fresh);
        this.botWander.set(slot.id, { angle: slot.id * 1.9 + 0.5, timer: 0.8 + slot.id * 0.4 });
      }
      const current = this.players.get(slot.id);
      if (current) {
        current.stats.maxAirJumps = baseAirJumps;
      }
    }
  }

  public getNearStation(playerId: PlayerId): LobbyStationId | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    const pos = p.getPosition();
    return getNearestLobbyStation(pos.x, pos.z);
  }

  public getPlayerPosition(playerId: PlayerId): { x: number; y: number; z: number } | null {
    const p = this.players.get(playerId);
    return p ? p.getPosition() : null;
  }

  public update(
    dt: number,
    inputProvider: InputProvider | null,
    frozenSlotIds: ReadonlySet<PlayerId> = new Set(),
    onLocalStationInteract?: (playerId: PlayerId, station: LobbyStationId) => void
  ): void {
    if (this.disposed) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsed += clampedDt;
    this.accumulator += clampedDt;

    let steps = 0;
    while (this.accumulator >= FIXED_PHYSICS_DT && steps < 4) {
      this.stepFixed(FIXED_PHYSICS_DT, inputProvider, frozenSlotIds, onLocalStationInteract);
      inputProvider?.endTick();
      this.accumulator -= FIXED_PHYSICS_DT;
      steps++;
    }

    // Highlight stations whenever ANY active player stands inside their glowing pad
    let nearSettings = false;
    let nearWardrobe = false;
    for (const p of this.players.values()) {
      const pos = p.getPosition();
      const st = getNearestLobbyStation(pos.x, pos.z);
      if (st === 'settings') nearSettings = true;
      if (st === 'wardrobe') nearWardrobe = true;
    }
    this.env.updateVisuals(nearSettings, nearWardrobe, this.elapsed);

    // Gentle centered camera framing the whole lobby + stations
    const pList = [...this.players.values()];
    if (pList.length > 0) {
      let fx = 0;
      let fz = 0;
      for (const p of pList) {
        const pos = p.getPosition();
        fx += pos.x;
        fz += pos.z;
      }
      this.camera.update(clampedDt, {
        x: (fx / pList.length) * 0.35,
        y: 0,
        z: (fz / pList.length) * 0.35 - 0.5,
      });
    } else {
      this.camera.update(clampedDt, { x: 0, y: 0, z: -0.5 });
    }
  }

  private stepFixed(
    dt: number,
    inputProvider: InputProvider | null,
    frozenSlotIds: ReadonlySet<PlayerId>,
    onLocalStationInteract?: (playerId: PlayerId, station: LobbyStationId) => void
  ): void {
    const worldResolver = (wx: number, wy: number, wz: number, rad: number) =>
      this.env.resolveSoftbodyNode(wx, wy, wz, rad);

    const allPlayers = [...this.players.values()];
    const snapshots = allPlayers.map((p) => {
      const pos = p.getPosition();
      return {
        id: p.id,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: p.getColliderRadius(),
        halfHeight: p.getColliderHalfHeight(),
      };
    });

    for (const p of allPlayers) {
      let frame: PlayerInputFrame = createEmptyInputFrame();
      if (!frozenSlotIds.has(p.id)) {
        if (p.isBot) {
          frame = this.computeIdleBotInput(p, dt);
        } else if (inputProvider) {
          frame = inputProvider.pollSlot(p.inputSlot, p.id);
          // Check E / Action interaction for local players standing near a station
          if (frame.actionPressed && p.inputSlot !== 'remote' && onLocalStationInteract) {
            const pos = p.getPosition();
            const station = getNearestLobbyStation(pos.x, pos.z);
            if (station) {
              onLocalStationInteract(p.id, station);
            }
          }
        }
      }

      const rivals = snapshots.filter((s) => s.id !== p.id);
      p.fixedUpdate(dt, frame, true, worldResolver, rivals);

      // Safety bounce back if anyone ever slips below deck
      const after = p.getPosition();
      if (after.y < -2.0) {
        p.setPosition(0, 1.4, 1.2);
        p.setVelocity(0, 0, 0);
      }
    }

    // Playful softbody bumping between friends in Lobby
    for (let i = 0; i < allPlayers.length; i++) {
      for (let j = i + 1; j < allPlayers.length; j++) {
        const a = allPlayers[i];
        const b = allPlayers[j];
        const pa = a.getPosition();
        const pb = b.getPosition();
        const dx = pb.x - pa.x;
        const dz = dzBetween(pb.z, pa.z);
        const dist = Math.hypot(dx, dz);
        const minDist = a.getColliderRadius() + b.getColliderRadius() + 0.04;
        if (dist < minDist && dist > 0.001 && Math.abs(pa.y - pb.y) < 0.9) {
          const nx = dx / dist;
          const nz = dz / dist;
          const push = (minDist - dist) * 5.2;
          a.applyBodyShove(-nx * push, -nz * push);
          b.applyBodyShove(nx * push, nz * push);
        }
      }
    }

    // Corner Bounce Pad launches players & the soccer ball!
    this.ballBounceCooldown = Math.max(0, this.ballBounceCooldown - dt);
    this.bouncePulseFlag = Math.max(0, this.bouncePulseFlag - dt);
    for (const p of allPlayers) {
      const cd = Math.max(0, (this.bounceCooldowns.get(p.id) ?? 0) - dt);
      this.bounceCooldowns.set(p.id, cd);
      if (cd <= 0) {
        const pos = p.getPosition();
        const distPad = Math.hypot(pos.x - LOBBY_BOUNCE_PAD.x, pos.z - LOBBY_BOUNCE_PAD.z);
        if (distPad < LOBBY_BOUNCE_PAD.radius && pos.y < 1.15) {
          const vel = p.getVelocity();
          // Launch cleanly up and slightly right/back toward the first narrow Parkour pillar!
          p.setVelocity(vel.x * 0.45 + 3.4, 14.0, vel.z * 0.45 - 2.6);
          p.mesh.triggerSquash(-0.3);
          this.bounceCooldowns.set(p.id, 0.55);
          this.bouncePulseFlag = 0.4;
          this.env.triggerBouncePadPulse();
          this.audio.playBounce();
        }
      }
    }

    // Parkour Summit check -> reaching the top golden pillar unlocks & equips Parkour Crown!
    const summitBlock = LOBBY_PARKOUR_BLOCKS[LOBBY_PARKOUR_BLOCKS.length - 1];
    if (summitBlock?.isGoal) {
      for (const p of allPlayers) {
        const scd = Math.max(0, (this.summitAwardCooldowns.get(p.id) ?? 0) - dt);
        this.summitAwardCooldowns.set(p.id, scd);
        if (scd > 0 || p.cosmeticHatId === 'parkour_crown') continue;
        const pos = p.getPosition();
        if (
          p.isGrounded &&
          pos.y >= summitBlock.height - 0.12 &&
          Math.abs(pos.x - summitBlock.x) <= summitBlock.hx + 0.22 &&
          Math.abs(pos.z - summitBlock.z) <= summitBlock.hz + 0.22
        ) {
          this.summitAwardCooldowns.set(p.id, 1.5);
          p.setCosmeticHat('parkour_crown');
          p.mesh.triggerSquash(-0.28);
          this.audio.playVictory();
          this.onSecretHatEarned?.(p.id, 'parkour_crown');
        }
      }
    }

    // Soccer ball kicks, bounce pad, & goal detection
    this.ballKickCooldown = Math.max(0, this.ballKickCooldown - dt);
    if (this.goalResetTimer > 0) {
      this.goalResetTimer -= dt;
      if (this.goalResetTimer <= 0) {
        this.resetSoccerBall();
      }
    } else {
      const bPos = this.ballBody.translation();
      const bVel = this.ballBody.linvel();

      // Player -> Soccer ball kick interaction
      for (const p of allPlayers) {
        const pPos = p.getPosition();
        const dx = bPos.x - pPos.x;
        const dy = bPos.y - (pPos.y - 0.1);
        const dz = bPos.z - pPos.z;
        const dist = Math.hypot(dx, dy, dz);
        const touchDist = p.getColliderRadius() + LOBBY_BALL_RADIUS + 0.14;
        if (dist < touchDist && dist > 0.001) {
          this.lastBallKickerId = p.id;
          const pVel = p.getVelocity();
          const pSpeed = Math.hypot(pVel.x, pVel.z);
          const nx = dx / dist;
          const nz = dz / dist;
          const kickPower = Math.max(5.2, Math.min(13.5, 4.8 + pSpeed * 1.15));
          this.ballBody.setLinvel(
            {
              x: nx * kickPower + pVel.x * 0.35,
              y: Math.max(bVel.y, 2.2 + Math.min(3.5, pSpeed * 0.25)),
              z: nz * kickPower + pVel.z * 0.35,
            },
            true
          );
          if (this.ballKickCooldown <= 0) {
            this.ballKickCooldown = 0.16;
            this.audio.playBump();
          }
        }
      }

      // Bounce pad -> Soccer ball launch
      if (
        this.ballBounceCooldown <= 0 &&
        Math.hypot(bPos.x - LOBBY_BOUNCE_PAD.x, bPos.z - LOBBY_BOUNCE_PAD.z) < LOBBY_BOUNCE_PAD.radius &&
        bPos.y < 1.1
      ) {
        this.ballBody.setLinvel({ x: bVel.x * 0.7 + 4.4, y: 12.2, z: bVel.z * 0.7 - 2.6 }, true);
        this.ballBounceCooldown = 0.5;
        this.bouncePulseFlag = 0.4;
        this.env.triggerBouncePadPulse();
        this.audio.playBounce();
      }

      // Goal detection (Left Blue goal -> Red scores, Right Coral goal -> Blue scores)
      const inGoalZ = Math.abs(bPos.z - LOBBY_GOAL_Z) < LOBBY_GOAL_HALF_Z - 0.12;
      const inGoalY = bPos.y < LOBBY_GOAL_HEIGHT + 0.1;
      if (inGoalZ && inGoalY) {
        let scored = false;
        if (bPos.x < -(LOBBY_HALF_X - 0.82)) {
          this.goalScores = [this.goalScores[0], this.goalScores[1] + 1];
          scored = true;
        } else if (bPos.x > LOBBY_HALF_X - 0.82) {
          this.goalScores = [this.goalScores[0] + 1, this.goalScores[1]];
          scored = true;
        }
        if (scored) {
          this.env.setGoalScores(this.goalScores[0], this.goalScores[1]);
          this.audio.playVictory();
          this.goalResetTimer = 0.75;
          // Unlock & equip the exclusive half-soccer-ball cap for the player who scored!
          if (this.lastBallKickerId !== null) {
            const scorer = this.players.get(this.lastBallKickerId);
            if (scorer) {
              scorer.setCosmeticHat('soccer_cap');
              scorer.mesh.triggerSquash(-0.26);
              this.onSecretHatEarned?.(scorer.id, 'soccer_cap');
            }
          }
          this.lastBallKickerId = null;
        }
      }

      // Keep soccer ball strictly inside the enclosed pitch (even on high lob kicks over the low barriers!)
      const minBallZ = LOBBY_PITCH_MIN_Z + LOBBY_PITCH_WALL_HALF_Z + LOBBY_BALL_RADIUS + 0.04;
      const maxBallZ = LOBBY_PITCH_MAX_Z - LOBBY_PITCH_WALL_HALF_Z - LOBBY_BALL_RADIUS - 0.04;
      if (bPos.z < minBallZ) {
        this.ballBody.setTranslation({ x: bPos.x, y: bPos.y, z: minBallZ }, true);
        this.ballBody.setLinvel({ x: bVel.x, y: bVel.y, z: Math.abs(bVel.z) * 0.78 + 1.2 }, true);
      } else if (bPos.z > maxBallZ) {
        this.ballBody.setTranslation({ x: bPos.x, y: bPos.y, z: maxBallZ }, true);
        this.ballBody.setLinvel({ x: bVel.x, y: bVel.y, z: -Math.abs(bVel.z) * 0.78 - 1.2 }, true);
      }

      // Safety clamp if ball ever escapes
      if (bPos.y < -1.5 || Math.abs(bPos.x) > LOBBY_HALF_X + 1.5 || Math.abs(bPos.z) > LOBBY_HALF_Z + 1.5) {
        this.resetSoccerBall();
      }
    }

    this.world.step();

    // Sync soccer ball 3D visual
    const bt = this.ballBody.translation();
    const br = this.ballBody.rotation();
    this.env.setSoccerBallTransform(bt.x, bt.y, bt.z, br.x, br.y, br.z, br.w);
  }

  private computeIdleBotInput(p: PlayerController, dt: number): PlayerInputFrame {
    const out = createEmptyInputFrame();
    const state = this.botWander.get(p.id) ?? { angle: 0.7, timer: 1.0 };
    state.timer -= dt;
    if (state.timer <= 0) {
      state.angle = Math.random() * Math.PI * 2;
      state.timer = 1.4 + Math.random() * 1.8;
      if (p.isGrounded && Math.random() < 0.35) {
        out.jumpPressed = true;
        out.jumpHeld = true;
      }
    }
    this.botWander.set(p.id, state);

    const pos = p.getPosition();
    let dx = Math.cos(state.angle) * 0.55;
    let dz = Math.sin(state.angle) * 0.55;
    if (Math.abs(pos.x) > LOBBY_HALF_X - 2.0) dx = -Math.sign(pos.x);
    if (pos.z < -LOBBY_HALF_Z + 1.2) dz += 0.9;
    if (pos.z > LOBBY_PITCH_MIN_Z - 1.2 && pos.z < LOBBY_PITCH_MIN_Z) dz -= 0.4;
    if (pos.z > LOBBY_HALF_Z - 1.8) dz = -1;
    const len = Math.hypot(dx, dz);
    if (len > 0.05) {
      out.moveX = (dx / len) * 0.65;
      out.moveZ = (dz / len) * 0.65;
    }
    return out;
  }

  public exportSnapshot(tick: number): LobbyWorldNetSnapshot {
    const players = [...this.players.values()].map((p) => {
      const pos = p.getPosition();
      const vel = p.getVelocity();
      return {
        id: p.id,
        x: Number(pos.x.toFixed(3)),
        y: Number(pos.y.toFixed(3)),
        z: Number(pos.z.toFixed(3)),
        vx: Number(vel.x.toFixed(2)),
        vy: Number(vel.y.toFixed(2)),
        vz: Number(vel.z.toFixed(2)),
        yaw: Number(p.getFacingYaw().toFixed(3)),
        grounded: p.isGrounded,
        colorIndex: p.colorIndex,
        hatId: p.cosmeticHatId,
        eyeId: p.eyeStyleId,
      };
    });
    const bt = this.ballBody.translation();
    const br = this.ballBody.rotation();
    return {
      tick,
      players,
      ball: {
        x: Number(bt.x.toFixed(3)),
        y: Number(bt.y.toFixed(3)),
        z: Number(bt.z.toFixed(3)),
        qx: Number(br.x.toFixed(3)),
        qy: Number(br.y.toFixed(3)),
        qz: Number(br.z.toFixed(3)),
        qw: Number(br.w.toFixed(3)),
      },
      goals: [this.goalScores[0], this.goalScores[1]],
      bouncePulse: this.bouncePulseFlag > 0.05 ? 1 : 0,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const p of this.players.values()) {
      p.dispose(this.scene);
    }
    this.players.clear();
    this.botWander.clear();
    this.env.dispose();
    this.world.free();
  }
}

function dzBetween(b: number, a: number): number {
  return b - a;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
