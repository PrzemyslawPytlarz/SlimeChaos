import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { localizeColorName } from '../core/gameTextI18n';
import { AudioManager } from '../core/AudioManager';
import { ArenaRuntimeView, GridTileInfo } from '../core/RoundContext';
import {
  ArenaThemePalette,
  getSlimeColor,
  GridModeType,
  MAX_PLAYERS,
  PlayerId,
  Vec3Like,
} from '../core/types';
import type { ArenaNetSnapshot } from '../net/NetProtocol';
import type { PlayerController } from '../player/PlayerController';
import {
  BouncePad,
  MovingPlatform,
  PinballBumper,
  PushableCrate,
  StaticBoxBounds,
} from './ArenaProps';

export interface MapMetadata {
  id: string;
  name: string;
  description: string;
  features: string[];
  accentColor: string;
  theme: ArenaThemePalette;
  build: (arena: BaseArena) => void;
}

interface TileRuntime {
  info: GridTileInfo;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  rigidBody: RAPIER.RigidBody | null;
  collider: RAPIER.Collider | null;
  baseY: number;
}

const COLOR_DROP_PALETTE = [
  { name: 'RED', hex: 0xff4757 },
  { name: 'BLUE', hex: 0x1e90ff },
  { name: 'GOLD', hex: 0xffc312 },
  { name: 'GREEN', hex: 0x2ed573 },
  { name: 'PURPLE', hex: 0xa55eea },
  { name: 'ORANGE', hex: 0xff7f50 },
] as const;

export const COLOR_DROP_COLORS = COLOR_DROP_PALETTE;
const SCRATCH_QUAT = new THREE.Quaternion();

export class BaseArena implements ArenaRuntimeView {
  public readonly id: string;
  public readonly arenaScale: number;
  public readonly halfExtent: number; // 7.5m * arenaScale (15x15m up to ~28.5x28.5m for 12-16 players)
  public readonly floorY = 0;
  public readonly elevatedPoints: Vec3Like[] = [];
  public readonly spawnPoints: Vec3Like[] = [];
  public readonly gridType: GridModeType;
  public readonly theme: ArenaThemePalette;

  public readonly root: THREE.Group = new THREE.Group();
  public readonly staticBounds: StaticBoxBounds[] = [];
  public readonly crates: PushableCrate[] = [];
  public readonly movingPlatforms: MovingPlatform[] = [];
  public readonly bouncePads: BouncePad[] = [];
  public readonly bumpers: PinballBumper[] = [];

  private readonly rapier: typeof RAPIER | null;
  private readonly world: RAPIER.World | null;
  private readonly scene: THREE.Scene;

  private tiles: TileRuntime[] = [];
  private gridSize = 0;
  private gridSpan = 15;
  private billboardPanelMat: THREE.MeshStandardMaterial | null = null;
  private billboardLabelSprite: THREE.Sprite | null = null;
  private billboardCanvas: HTMLCanvasElement | null = null;
  private billboardTex: THREE.CanvasTexture | null = null;
  private lavaMesh: THREE.Mesh | null = null;
  private lavaY = -2;
  private lavaActive = false;
  private safeColorIndex = 0;
  private safeColorHex = 0xff4757;
  private safeColorName = 'RED';
  private netGridRevision = 0;
  private ambientLight: THREE.HemisphereLight | null = null;
  private sunLight: THREE.DirectionalLight | null = null;

  constructor(
    meta: MapMetadata,
    scene: THREE.Scene,
    rapier: typeof RAPIER | null,
    world: RAPIER.World | null,
    gridType: GridModeType = 'none',
    arenaScale = 1.0
  ) {
    this.id = meta.id;
    this.arenaScale = Math.max(1.0, arenaScale);
    this.halfExtent = 7.5 * this.arenaScale;
    this.theme = meta.theme;
    this.scene = scene;
    this.rapier = rapier;
    this.world = world;
    this.gridType = gridType;

    this.setupLightingAndBackdrop();
    this.scene.add(this.root);

    if (gridType !== 'none') {
      this.buildThemedGridDeck(gridType);
    } else {
      meta.build(this);
      if (this.arenaScale !== 1.0) {
        for (const sp of this.spawnPoints) {
          sp.x *= this.arenaScale;
          sp.z *= this.arenaScale;
        }
      }
    }

    if (this.spawnPoints.length < 4) {
      this.setDefaultSpawnPoints();
    }
    this.expandSpawnPointsToMaxPlayers();
  }

  private setupLightingAndBackdrop(): void {
    this.scene.background = new THREE.Color(this.theme.skyTop);
    this.scene.fog = new THREE.Fog(
      this.theme.fogColor,
      26 * this.arenaScale,
      68 * this.arenaScale
    );

    this.ambientLight = new THREE.HemisphereLight(this.theme.ambientHex, this.theme.skyBottom, 1.05);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight(this.theme.sunHex, 1.35);
    this.sunLight.position.set(11 * this.arenaScale, 20 * this.arenaScale, 10 * this.arenaScale);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 56 * this.arenaScale;
    const d = 14 * this.arenaScale;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Subtle rim fill light from opposite angle for diorama readability
    const rim = new THREE.DirectionalLight(this.theme.platformAccent, 0.45);
    rim.position.set(-10 * this.arenaScale, 9 * this.arenaScale, -11 * this.arenaScale);
    this.root.add(rim);
  }

  private setDefaultSpawnPoints(): void {
    this.spawnPoints.length = 0;
    const d = 4.2 * this.arenaScale;
    this.spawnPoints.push(
      { x: -d, y: 1.4, z: -d },
      { x: d, y: 1.4, z: -d },
      { x: -d, y: 1.4, z: d },
      { x: d, y: 1.4, z: d }
    );
  }

  /**
   * Ensures at least MAX_PLAYERS (16) well-spaced solid-floor spawn points exist on every map!
   */
  private expandSpawnPointsToMaxPlayers(): void {
    if (this.spawnPoints.length >= MAX_PLAYERS) return;
    const rings = [
      { count: 12, radius: this.halfExtent * 0.64 },
      { count: 8, radius: this.halfExtent * 0.36 },
      { count: 16, radius: this.halfExtent * 0.78 },
    ];
    for (const ring of rings) {
      for (let i = 0; i < ring.count && this.spawnPoints.length < MAX_PLAYERS; i++) {
        const ang = (i / ring.count) * Math.PI * 2 + 0.22;
        const cx = Math.cos(ang) * ring.radius;
        const cz = Math.sin(ang) * ring.radius;
        const groundY = this.getSafeGroundHeightAt(cx, cz);
        if (groundY < -20) continue;
        const tooClose = this.spawnPoints.some(
          (sp) => Math.hypot(sp.x - cx, sp.z - cz) < 1.45
        );
        if (tooClose) continue;
        this.spawnPoints.push({ x: cx, y: groundY + 1.35, z: cz });
      }
    }
    let cursor = 0;
    while (this.spawnPoints.length < MAX_PLAYERS && this.spawnPoints.length > 0) {
      const base = this.spawnPoints[cursor % this.spawnPoints.length];
      const ang = (cursor * 2.39996) % (Math.PI * 2);
      const cx = base.x + Math.cos(ang) * 1.1;
      const cz = base.z + Math.sin(ang) * 1.1;
      const gy = this.getSafeGroundHeightAt(cx, cz);
      this.spawnPoints.push({
        x: gy > -20 ? cx : base.x,
        y: (gy > -20 ? gy : base.y - 1.35) + 1.35,
        z: gy > -20 ? cz : base.z,
      });
      cursor++;
    }
  }

  /**
   * Zero Z-Fighting box builder: top trim cap sits cleanly above a trimmed base block,
   * never overlapping coplanar faces.
   */
  public addTrimmedBox(
    x: number,
    topY: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    baseColor?: number,
    trimColor?: number,
    trimHeight = 0.16,
    addPhysics = true
  ): void {
    const s = this.arenaScale;
    const sx = x * s;
    const sz = z * s;
    const sw = width * s;
    const sd = depth * s;

    const clampedTrimH = Math.min(trimHeight, height * 0.45);
    const bodyH = Math.max(0.05, height - clampedTrimH);
    const bCol = baseColor ?? this.theme.platformMain;
    const tCol = trimColor ?? this.theme.platformTrim;

    const baseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(sw, bodyH, sd),
      new THREE.MeshStandardMaterial({ color: bCol, roughness: 0.62, metalness: 0.05 })
    );
    baseMesh.position.set(sx, topY - clampedTrimH - bodyH * 0.5, sz);
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    this.root.add(baseMesh);

    const trimMesh = new THREE.Mesh(
      new THREE.BoxGeometry(sw, clampedTrimH, sd),
      new THREE.MeshStandardMaterial({ color: tCol, roughness: 0.4, metalness: 0.08 })
    );
    trimMesh.position.set(sx, topY - clampedTrimH * 0.5, sz);
    trimMesh.castShadow = true;
    trimMesh.receiveShadow = true;
    this.root.add(trimMesh);

    if (addPhysics) {
      this.staticBounds.push({
        minX: sx - sw * 0.5,
        maxX: sx + sw * 0.5,
        minY: topY - height,
        maxY: topY,
        minZ: sz - sd * 0.5,
        maxZ: sz + sd * 0.5,
      });

      if (topY >= 0.65) {
        this.elevatedPoints.push({ x: sx, y: topY, z: sz });
      }

      if (this.rapier && this.world) {
        const bodyDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(
          sx,
          topY - height * 0.5,
          sz
        );
        const body = this.world.createRigidBody(bodyDesc);
        const colDesc = this.rapier.ColliderDesc.cuboid(sw * 0.5, height * 0.5, sd * 0.5).setFriction(0.6);
        this.world.createCollider(colDesc, body);
      }
    }
  }

  /**
   * Decorative non-colliding pillar / spire / visual prop.
   */
  public addDecorMesh(mesh: THREE.Object3D): void {
    if (this.arenaScale !== 1.0) {
      mesh.position.x *= this.arenaScale;
      mesh.position.z *= this.arenaScale;
    }
    this.root.add(mesh);
  }

  public addCrate(x: number, floorTopY: number, z: number, size = 0.96, colorMain?: number, colorFrame?: number): void {
    const sx = x * this.arenaScale;
    const sz = z * this.arenaScale;
    const crate = new PushableCrate(
      sx,
      floorTopY + size * 0.5 + 0.02,
      sz,
      size,
      colorMain ?? this.theme.platformAccent,
      colorFrame ?? this.theme.platformMain,
      this.rapier,
      this.world
    );
    this.crates.push(crate);
    this.root.add(crate.group);
    this.elevatedPoints.push({ x: sx, y: floorTopY + size, z: sz });
  }

  public addMovingPlatform(opts: {
    start: Vec3Like;
    end: Vec3Like;
    width: number;
    height?: number;
    depth: number;
    speed: number;
    phase?: number;
    baseColor?: number;
    trimColor?: number;
  }): void {
    const s = this.arenaScale;
    const mp = new MovingPlatform({
      start: { x: opts.start.x * s, y: opts.start.y, z: opts.start.z * s },
      end: { x: opts.end.x * s, y: opts.end.y, z: opts.end.z * s },
      width: opts.width * s,
      height: opts.height ?? 0.45,
      depth: opts.depth * s,
      speed: opts.speed,
      phase: opts.phase ?? 0,
      baseColor: opts.baseColor ?? this.theme.platformMain,
      trimColor: opts.trimColor ?? this.theme.platformAccent,
      rapier: this.rapier,
      world: this.world,
    });
    this.movingPlatforms.push(mp);
    this.root.add(mp.group);
  }

  public addBouncePad(x: number, floorTopY: number, z: number, colorHex?: number, launchSpeed = 13.8): void {
    const pad = new BouncePad(x * this.arenaScale, floorTopY, z * this.arenaScale, colorHex ?? 0x2ed573, launchSpeed);
    this.bouncePads.push(pad);
    this.root.add(pad.group);
  }

  public addBumper(x: number, floorTopY: number, z: number, colorHex?: number): void {
    const bumper = new PinballBumper(
      x * this.arenaScale,
      floorTopY,
      z * this.arenaScale,
      colorHex ?? this.theme.platformAccent,
      this.rapier,
      this.world
    );
    this.bumpers.push(bumper);
    this.root.add(bumper.group);
  }

  /**
   * Builds a clean, z-fighting-free themed tile grid (7x7 Crumble, 6x6 Color Drop, 8x8 Paint War)
   * inheriting the selected map's sky, lighting, and decorative border frame.
   */
  private buildThemedGridDeck(gridType: Exclude<GridModeType, 'none'>): void {
    const N = gridType === 'crumble7' ? 7 : gridType === 'colorDrop6' ? 6 : 8;
    this.gridSize = N;
    this.gridSpan = 14.4 * this.arenaScale;
    const gap = 0.08 * this.arenaScale;
    const tileStep = this.gridSpan / N;
    const tileVisualSize = tileStep - gap;
    const tileHeight = 0.56;

    // Decorative floating outer corner beacons matching map theme (no collision interference)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.35, 0.5, 1.4, 8),
          new THREE.MeshStandardMaterial({ color: this.theme.platformAccent, roughness: 0.4 })
        );
        pillar.position.set(sx * 8.15 * this.arenaScale, -0.3, sz * 8.15 * this.arenaScale);
        this.root.add(pillar);
      }
    }

    let idx = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const x = -this.gridSpan * 0.5 + (c + 0.5) * tileStep;
        const z = -this.gridSpan * 0.5 + (r + 0.5) * tileStep;

        let colorIndex = (r * 3 + c * 2 + ((r + c) % 2)) % COLOR_DROP_PALETTE.length;
        let tileColorHex: number;
        if (gridType === 'colorDrop6') {
          colorIndex = (r * N + c) % COLOR_DROP_PALETTE.length;
          tileColorHex = COLOR_DROP_PALETTE[colorIndex].hex;
        } else if (gridType === 'paint8') {
          tileColorHex = (r + c) % 2 === 0 ? 0xe9eef8 : 0xd8e0f0;
        } else {
          tileColorHex = (r + c) % 2 === 0 ? this.theme.platformTrim : this.theme.platformMain;
        }

        const mat = new THREE.MeshStandardMaterial({
          color: tileColorHex,
          roughness: 0.42,
          metalness: 0.06,
        });
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(tileVisualSize, tileHeight, tileVisualSize),
          mat
        );
        const baseY = -tileHeight * 0.5;
        mesh.position.set(x, baseY, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.root.add(mesh);

        let rigidBody: RAPIER.RigidBody | null = null;
        let collider: RAPIER.Collider | null = null;
        if (this.rapier && this.world) {
          const bodyDesc = this.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(
            x,
            baseY,
            z
          );
          rigidBody = this.world.createRigidBody(bodyDesc);
          const colDesc = this.rapier.ColliderDesc.cuboid(
            tileStep * 0.49,
            tileHeight * 0.5,
            tileStep * 0.49
          ).setFriction(0.6);
          collider = this.world.createCollider(colDesc, rigidBody);
        }

        const info: GridTileInfo = {
          index: idx++,
          row: r,
          col: c,
          x,
          z,
          size: tileStep,
          colorIndex,
          ownerId: null,
          state: 'solid',
          timer: 0,
        };
        this.tiles.push({ info, mesh, material: mat, rigidBody, collider, baseY });
      }
    }

    // Shuffle color indices cleanly for Color Drop so every color is evenly spread
    if (gridType === 'colorDrop6') {
      const indices = this.tiles.map((_, i) => i % COLOR_DROP_PALETTE.length);
      for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indices[i], indices[j]] = [indices[j], indices[i]];
      }
      this.tiles.forEach((t, i) => {
        t.info.colorIndex = indices[i];
        t.material.color.setHex(COLOR_DROP_PALETTE[indices[i]].hex);
      });
      this.buildColorDropBillboard();
    }

    this.setDefaultSpawnPoints();
  }

  private buildColorDropBillboard(): void {
    const boardGroup = new THREE.Group();
    boardGroup.position.set(0, 3.2, -9.2 * this.arenaScale);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e2336, roughness: 0.4 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.1, 0.42), frameMat);
    frame.castShadow = true;
    boardGroup.add(frame);

    // Legs
    for (const sx of [-2.4, 2.4]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 3.4, 10), frameMat);
      leg.position.set(sx, -2.7, 0);
      boardGroup.add(leg);
    }

    // Front color screen cleanly in front of frame (+0.24m) -> zero z-fighting
    this.billboardPanelMat = new THREE.MeshStandardMaterial({
      color: 0xffc312,
      emissive: 0xffc312,
      emissiveIntensity: 0.35,
      roughness: 0.2,
    });
    const screen = new THREE.Mesh(new THREE.BoxGeometry(6.1, 2.4, 0.08), this.billboardPanelMat);
    screen.position.set(0, 0, 0.25);
    boardGroup.add(screen);

    // Bold readable 3D label sprite
    if (typeof document !== 'undefined') {
      this.billboardCanvas = document.createElement('canvas');
      this.billboardCanvas.width = 512;
      this.billboardCanvas.height = 192;
      this.billboardTex = new THREE.CanvasTexture(this.billboardCanvas);
      const spMat = new THREE.SpriteMaterial({ map: this.billboardTex, transparent: true });
      this.billboardLabelSprite = new THREE.Sprite(spMat);
      this.billboardLabelSprite.position.set(0, 0, 0.55);
      this.billboardLabelSprite.scale.set(5.4, 2.0, 1);
      boardGroup.add(this.billboardLabelSprite);
    }

    this.root.add(boardGroup);
  }

  public setColorDropSafeColor(colorIndex: number, colorHex: number, colorName: string): void {
    this.safeColorIndex = colorIndex;
    this.safeColorHex = colorHex;
    this.safeColorName = colorName;
    this.netGridRevision++;
    if (this.billboardPanelMat) {
      this.billboardPanelMat.color.setHex(colorHex);
      this.billboardPanelMat.emissive.setHex(colorHex);
    }
    if (this.billboardCanvas && this.billboardTex) {
      const ctx = this.billboardCanvas.getContext('2d');
      if (ctx) {
        const displayLabel = localizeColorName(colorName);
        ctx.clearRect(0, 0, 512, 192);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        let fontSize = 104;
        while (fontSize > 48) {
          ctx.font = `${fontSize}px 'Titan One', 'Fredoka', 'Arial Rounded MT Bold', system-ui, sans-serif`;
          if (ctx.measureText(displayLabel).width <= 452) break;
          fontSize -= 6;
        }
        ctx.lineWidth = 14;
        ctx.strokeStyle = '#111524';
        ctx.strokeText(displayLabel, 256, 102, 460);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(displayLabel, 256, 102, 460);
        this.billboardTex.needsUpdate = true;
      }
    }
  }

  public dropNonMatchingColorTiles(safeColorIndex: number): void {
    this.netGridRevision++;
    for (const t of this.tiles) {
      if (t.info.colorIndex !== safeColorIndex) {
        t.info.state = 'fallen';
        t.info.timer = 0;
        t.mesh.position.y = -18;
        t.mesh.visible = false;
        if (t.rigidBody) {
          t.rigidBody.setNextKinematicTranslation({ x: t.info.x, y: -30, z: t.info.z });
        }
      }
    }
  }

  public restoreAllColorTiles(): void {
    this.netGridRevision++;
    for (const t of this.tiles) {
      t.info.state = 'solid';
      t.info.timer = 0;
      t.mesh.visible = true;
      t.mesh.position.set(t.info.x, t.baseY, t.info.z);
      if (t.rigidBody) {
        t.rigidBody.setNextKinematicTranslation({ x: t.info.x, y: t.baseY, z: t.info.z });
      }
    }
  }

  public getGridTiles(): GridTileInfo[] {
    return this.tiles.map((t) => t.info);
  }

  public getTileAt(x: number, z: number): GridTileInfo | null {
    if (this.gridSize <= 0) return null;
    const step = this.gridSpan / this.gridSize;
    const col = Math.floor((x + this.gridSpan * 0.5) / step);
    const row = Math.floor((z + this.gridSpan * 0.5) / step);
    if (col < 0 || col >= this.gridSize || row < 0 || row >= this.gridSize) return null;
    const idx = row * this.gridSize + col;
    return this.tiles[idx]?.info ?? null;
  }

  public crumbleTile(tileIndex: number): void {
    const t = this.tiles[tileIndex];
    if (!t || t.info.state !== 'solid') return;
    t.info.state = 'cracking';
    t.info.timer = 0.90;
    t.material.color.setHex(0xff6b35);
    t.material.emissive.setHex(0x8a2300);
    this.netGridRevision++;
  }

  public paintTile(tileIndex: number, playerId: PlayerId, colorHex: number): void {
    const t = this.tiles[tileIndex];
    if (!t) return;
    if (t.info.ownerId !== playerId) {
      this.netGridRevision++;
    }
    t.info.ownerId = playerId;
    t.material.color.setHex(colorHex);
  }

  public getNetGridRevision(): number {
    return this.netGridRevision;
  }

  public setLavaHeight(y: number, active: boolean): void {
    if (!this.lavaMesh) {
      const span = 36 * this.arenaScale;
      const geo = new THREE.PlaneGeometry(span, span);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xff4500,
        emissive: 0xff2a00,
        emissiveIntensity: 0.85,
        roughness: 0.3,
        transparent: true,
        opacity: 0.9,
      });
      this.lavaMesh = new THREE.Mesh(geo, mat);
      this.root.add(this.lavaMesh);
    }
    this.lavaY = y;
    this.lavaActive = active;
    this.lavaMesh.visible = active;
    this.lavaMesh.position.y = y;
  }

  public exportNetSnapshot(includeGrid = true): ArenaNetSnapshot {
    const q3 = (v: number) => Math.round(v * 1000) * 0.001;
    const snap: ArenaNetSnapshot = {
      crates: this.crates.map((c) => {
        const p = c.group.position;
        const q = c.group.quaternion;
        return [q3(p.x), q3(p.y), q3(p.z), q3(q.x), q3(q.y), q3(q.z), q3(q.w)];
      }),
      movingPlatforms: this.movingPlatforms.map((mp) => [
        q3(mp.currentPos.x),
        q3(mp.currentPos.y),
        q3(mp.currentPos.z),
      ]),
      lava: [q3(this.lavaY), this.lavaActive],
    };

    if (includeGrid) {
      if (this.gridType === 'crumble7') {
        snap.crumbleStates = this.tiles.map((t) =>
          t.info.state === 'fallen' ? 2 : t.info.state === 'cracking' ? 1 : 0
        );
      } else if (this.gridType === 'colorDrop6') {
        snap.colorDrop = {
          fallenMask: this.tiles.map((t) => (t.info.state === 'fallen' ? 1 : 0)),
          safeColorIndex: this.safeColorIndex,
          safeColorHex: this.safeColorHex,
          safeColorName: this.safeColorName,
        };
      } else if (this.gridType === 'paint8') {
        snap.paintOwners = this.tiles.map((t) => (t.info.ownerId === null ? -1 : t.info.ownerId));
      }
    }

    return snap;
  }

  public applyNetSnapshot(
    snap: ArenaNetSnapshot,
    lerpAlpha = 0.4,
    playerColorHexMap?: Map<PlayerId, number>
  ): void {
    for (let i = 0; i < this.crates.length && i < snap.crates.length; i++) {
      const c = this.crates[i];
      const [x, y, z, qx, qy, qz, qw] = snap.crates[i];
      c.group.position.x += (x - c.group.position.x) * lerpAlpha;
      c.group.position.y += (y - c.group.position.y) * lerpAlpha;
      c.group.position.z += (z - c.group.position.z) * lerpAlpha;
      SCRATCH_QUAT.set(qx, qy, qz, qw);
      c.group.quaternion.slerp(SCRATCH_QUAT, lerpAlpha);
    }

    for (let i = 0; i < this.movingPlatforms.length && i < snap.movingPlatforms.length; i++) {
      const mp = this.movingPlatforms[i];
      const [x, y, z] = snap.movingPlatforms[i];
      mp.currentPos.x += (x - mp.currentPos.x) * lerpAlpha;
      mp.currentPos.y += (y - mp.currentPos.y) * lerpAlpha;
      mp.currentPos.z += (z - mp.currentPos.z) * lerpAlpha;
      mp.group.position.copy(mp.currentPos);
    }

    if (snap.lava[1] || this.lavaActive) {
      this.setLavaHeight(snap.lava[0], snap.lava[1]);
    }

    if (snap.crumbleStates && this.gridType === 'crumble7') {
      for (let i = 0; i < this.tiles.length && i < snap.crumbleStates.length; i++) {
        const t = this.tiles[i];
        const st = snap.crumbleStates[i];
        if (st === 2) {
          t.info.state = 'fallen';
          t.mesh.visible = false;
          t.mesh.position.y = -20;
        } else if (st === 1) {
          t.info.state = 'cracking';
          t.mesh.visible = true;
          t.mesh.position.y = t.baseY - 0.04;
          t.material.color.setHex(0xff6b35);
          t.material.emissive.setHex(0x8a2300);
        } else {
          t.info.state = 'solid';
          t.mesh.visible = true;
          t.mesh.position.y = t.baseY;
        }
      }
    }

    if (snap.colorDrop && this.gridType === 'colorDrop6') {
      if (
        snap.colorDrop.safeColorIndex !== this.safeColorIndex ||
        snap.colorDrop.safeColorName !== this.safeColorName
      ) {
        this.setColorDropSafeColor(
          snap.colorDrop.safeColorIndex,
          snap.colorDrop.safeColorHex,
          snap.colorDrop.safeColorName
        );
      }
      for (let i = 0; i < this.tiles.length && i < snap.colorDrop.fallenMask.length; i++) {
        const t = this.tiles[i];
        const fallen = snap.colorDrop.fallenMask[i] === 1;
        t.info.state = fallen ? 'fallen' : 'solid';
        t.mesh.visible = !fallen;
        t.mesh.position.y = fallen ? -18 : t.baseY;
      }
    }

    if (snap.paintOwners && this.gridType === 'paint8') {
      for (let i = 0; i < this.tiles.length && i < snap.paintOwners.length; i++) {
        const t = this.tiles[i];
        const owner = snap.paintOwners[i];
        if (owner >= 0 && owner < MAX_PLAYERS) {
          if (t.info.ownerId !== owner) {
            const hex = playerColorHexMap?.get(owner) ?? getSlimeColor(owner, owner).hex;
            this.paintTile(i, owner as PlayerId, hex);
          }
        }
      }
    }
  }

  public getSafeGroundHeightAt(x: number, z: number): number {
    let bestY = -999;
    for (const b of this.staticBounds) {
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
        if (b.maxY > bestY) bestY = b.maxY;
      }
    }
    for (const mp of this.movingPlatforms) {
      if (mp.containsXZ(x, z)) {
        const ty = mp.getTopY();
        if (ty > bestY) bestY = ty;
      }
    }
    if (this.tiles.length > 0) {
      const tile = this.getTileAt(x, z);
      if (tile && tile.state !== 'fallen') {
        bestY = Math.max(bestY, 0);
      }
    }
    return bestY;
  }

  public isOverSolidFloor(x: number, z: number): boolean {
    return this.getSafeGroundHeightAt(x, z) > -50;
  }

  /**
   * Returns true if a sphere (e.g. a One-Shot laser bolt) intersects any solid 3D arena
   * obstacle: static blocks/walls/pillars/platforms, moving platforms, pushable crates, or bumpers.
   */
  public hitsObstacle(x: number, y: number, z: number, radius: number): boolean {
    const rSq = radius * radius;
    const hitBox = (
      minX: number,
      maxX: number,
      minY: number,
      maxY: number,
      minZ: number,
      maxZ: number
    ): boolean => {
      const cx = Math.max(minX, Math.min(maxX, x));
      const cy = Math.max(minY, Math.min(maxY, y));
      const cz = Math.max(minZ, Math.min(maxZ, z));
      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      return dx * dx + dy * dy + dz * dz < rSq;
    };

    for (const b of this.staticBounds) {
      if (hitBox(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ)) {
        return true;
      }
    }

    for (const mp of this.movingPlatforms) {
      const px = mp.group.position.x;
      const py = mp.group.position.y;
      const pz = mp.group.position.z;
      if (
        hitBox(
          px - mp.width * 0.5,
          px + mp.width * 0.5,
          py - mp.height * 0.5,
          py + mp.height * 0.5,
          pz - mp.depth * 0.5,
          pz + mp.depth * 0.5
        )
      ) {
        return true;
      }
    }

    for (const crate of this.crates) {
      const cp = crate.getPosition();
      const half = crate.size * 0.5;
      if (hitBox(cp.x - half, cp.x + half, cp.y - half, cp.y + half, cp.z - half, cp.z + half)) {
        return true;
      }
    }

    for (const bumper of this.bumpers) {
      if (y > bumper.y + 1.15 + radius || y < bumper.y - 0.1 - radius) continue;
      const dx = x - bumper.x;
      const dz = z - bumper.z;
      const minR = bumper.radius * 0.92 + radius;
      if (dx * dx + dz * dz < minR * minR) {
        return true;
      }
    }

    return false;
  }

  /**
   * Resolves horizontal (XZ) collision for a projectile (e.g. a bouncing Dodgeball) against all
   * solid 3D arena obstacles whose vertical span overlaps the projectile height, returning the
   * pushed-out position and outward bounce normal.
   */
  public resolveObstacleCollision(
    wx: number,
    wy: number,
    wz: number,
    radius: number
  ): { hit: boolean; x: number; z: number; nx: number; nz: number } {
    let x = wx;
    let z = wz;
    let hit = false;
    let nx = 0;
    let nz = 0;
    const vMargin = Math.min(radius * 0.45, 0.2);

    const resolveBoxXZ = (
      minX: number,
      maxX: number,
      minY: number,
      maxY: number,
      minZ: number,
      maxZ: number
    ) => {
      if (wy + vMargin <= minY || wy - vMargin >= maxY) return;
      const cx = Math.max(minX, Math.min(maxX, x));
      const cz = Math.max(minZ, Math.min(maxZ, z));
      const dx = x - cx;
      const dz = z - cz;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        hit = true;
        if (distSq > 0.000001) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          const pnx = dx / dist;
          const pnz = dz / dist;
          x += pnx * push;
          z += pnz * push;
          nx += pnx;
          nz += pnz;
        } else {
          const penLeft = x - minX;
          const penRight = maxX - x;
          const penBack = z - minZ;
          const penFront = maxZ - z;
          const m = Math.min(penLeft, penRight, penBack, penFront);
          if (m === penLeft) {
            x = minX - radius;
            nx -= 1;
          } else if (m === penRight) {
            x = maxX + radius;
            nx += 1;
          } else if (m === penBack) {
            z = minZ - radius;
            nz -= 1;
          } else {
            z = maxZ + radius;
            nz += 1;
          }
        }
      }
    };

    for (const b of this.staticBounds) {
      resolveBoxXZ(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ);
    }

    for (const mp of this.movingPlatforms) {
      const px = mp.group.position.x;
      const py = mp.group.position.y;
      const pz = mp.group.position.z;
      resolveBoxXZ(
        px - mp.width * 0.5,
        px + mp.width * 0.5,
        py - mp.height * 0.5,
        py + mp.height * 0.5,
        pz - mp.depth * 0.5,
        pz + mp.depth * 0.5
      );
    }

    for (const crate of this.crates) {
      const cp = crate.getPosition();
      const half = crate.size * 0.5;
      resolveBoxXZ(cp.x - half, cp.x + half, cp.y - half, cp.y + half, cp.z - half, cp.z + half);
    }

    for (const bumper of this.bumpers) {
      if (wy + vMargin <= bumper.y - 0.1 || wy - vMargin >= bumper.y + 1.15) continue;
      const dx = x - bumper.x;
      const dz = z - bumper.z;
      const minR = bumper.radius * 0.92 + radius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minR * minR) {
        hit = true;
        if (dSq > 0.000001) {
          const d = Math.sqrt(dSq);
          const push = minR - d;
          const pnx = dx / d;
          const pnz = dz / d;
          x += pnx * push;
          z += pnz * push;
          nx += pnx;
          nz += pnz;
        } else {
          x += minR;
          nx += 1;
        }
      }
    }

    if (hit) {
      const nLen = Math.hypot(nx, nz);
      if (nLen > 0.0001) {
        nx /= nLen;
        nz /= nLen;
      }
    }

    return { hit, x, z, nx, nz };
  }

  /**
   * Full 3D collision resolution for a soft-body surface node against ALL arena geometry:
   * static boxes (floors, walls, steps, pedestals), pushable crates, moving platforms,
   * pinball bumpers, and solid grid tiles!
   */
  public resolveSoftbodyNode(
    wx: number,
    wy: number,
    wz: number,
    rad: number
  ): { x: number; y: number; z: number; hit: boolean; nx: number; ny: number; nz: number } {
    let x = wx;
    let y = wy;
    let z = wz;
    let hit = false;
    let nx = 0;
    let ny = 0;
    let nz = 0;

    const resolveBox = (
      minX: number,
      maxX: number,
      minY: number,
      maxY: number,
      minZ: number,
      maxZ: number
    ) => {
      const cx = Math.max(minX, Math.min(maxX, x));
      const cy = Math.max(minY, Math.min(maxY, y));
      const cz = Math.max(minZ, Math.min(maxZ, z));
      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < rad * rad) {
        hit = true;
        if (distSq > 0.000001) {
          const dist = Math.sqrt(distSq);
          const push = rad - dist;
          const pnx = dx / dist;
          const pny = dy / dist;
          const pnz = dz / dist;
          x += pnx * push;
          y += pny * push;
          z += pnz * push;
          nx += pnx;
          ny += pny;
          nz += pnz;
        } else {
          // Node center is inside the box -> push out along minimum penetration axis
          const penLeft = x - minX;
          const penRight = maxX - x;
          const penDown = y - minY;
          const penUp = maxY - y;
          const penBack = z - minZ;
          const penFront = maxZ - z;
          const m = Math.min(penLeft, penRight, penDown, penUp, penBack, penFront);
          if (m === penUp) {
            y = maxY + rad;
            ny += 1;
          } else if (m === penLeft) {
            x = minX - rad;
            nx -= 1;
          } else if (m === penRight) {
            x = maxX + rad;
            nx += 1;
          } else if (m === penBack) {
            z = minZ - rad;
            nz -= 1;
          } else if (m === penFront) {
            z = maxZ + rad;
            nz += 1;
          } else {
            y = minY - rad;
            ny -= 1;
          }
        }
      }
    };

    // 1. Static arena platforms, pedestals, towers, walls & steps
    for (const b of this.staticBounds) {
      resolveBox(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ);
    }

    // 2. Grid tiles (Crumble Chaos 7x7, Color Drop 6x6, Paint War 8x8)
    if (this.tiles.length > 0) {
      const tile = this.getTileAt(x, z);
      if (tile && tile.state !== 'fallen') {
        const half = tile.size * 0.5;
        resolveBox(tile.x - half, tile.x + half, -0.56, 0, tile.z - half, tile.z + half);
      }
    }

    // 3. Moving platforms (elevators, shuttles, conveyors, ice floes, waffle sliders)
    for (const mp of this.movingPlatforms) {
      const px = mp.group.position.x;
      const py = mp.group.position.y;
      const pz = mp.group.position.z;
      resolveBox(
        px - mp.width * 0.5,
        px + mp.width * 0.5,
        py - mp.height * 0.5,
        py + mp.height * 0.5,
        pz - mp.depth * 0.5,
        pz + mp.depth * 0.5
      );
    }

    // 4. Pushable crates (slime physically squishes flat against crates!)
    for (const crate of this.crates) {
      const cp = crate.getPosition();
      const half = crate.size * 0.5;
      resolveBox(cp.x - half, cp.x + half, cp.y - half, cp.y + half, cp.z - half, cp.z + half);
    }

    // 5. Pinball bumpers (cylindrical 3D collision -> slime indents around bumper!)
    for (const bumper of this.bumpers) {
      if (y > bumper.y + 1.15 || y < bumper.y - 0.1) continue;
      const dx = x - bumper.x;
      const dz = z - bumper.z;
      const minR = bumper.radius * 0.92 + rad;
      const dSq = dx * dx + dz * dz;
      if (dSq < minR * minR && dSq > 0.00001) {
        const d = Math.sqrt(dSq);
        const push = minR - d;
        const pnx = dx / d;
        const pnz = dz / d;
        x += pnx * push;
        z += pnz * push;
        nx += pnx;
        nz += pnz;
        hit = true;
      }
    }

    if (hit) {
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 0.0001) {
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;
      }
    }

    return { x, y, z, hit, nx, ny, nz };
  }

  public update(dt: number, players?: PlayerController[], audio?: AudioManager): void {
    for (const mp of this.movingPlatforms) {
      mp.update(dt, players);
    }
    for (const crate of this.crates) {
      crate.syncVisual();
    }
    for (const pad of this.bouncePads) {
      pad.update(dt, players, audio);
    }
    for (const bumper of this.bumpers) {
      bumper.update(dt, players, audio);
    }

    // Update cracking/falling Crumble Chaos tiles
    for (const t of this.tiles) {
      if (t.info.state === 'cracking') {
        t.info.timer -= dt;
        const shake = Math.sin(t.info.timer * 55) * 0.06;
        t.mesh.position.set(t.info.x + shake, t.baseY, t.info.z);
        if (t.info.timer <= 0) {
          t.info.state = 'fallen';
          t.info.timer = 0;
          t.mesh.visible = false;
          this.netGridRevision++;
          if (t.rigidBody) {
            t.rigidBody.setNextKinematicTranslation({ x: t.info.x, y: -30, z: t.info.z });
          }
        }
      }
    }
  }

  public dispose(): void {
    this.scene.remove(this.root);
    if (this.ambientLight) this.scene.remove(this.ambientLight);
    if (this.sunLight) this.scene.remove(this.sunLight);
    this.billboardTex?.dispose();
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
