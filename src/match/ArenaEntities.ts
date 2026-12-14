import * as THREE from 'three';
import {
  ArenaEntitiesView,
  HazardSnapshot,
  PickupSnapshot,
  RoundContext,
} from '../core/RoundContext';
import { PlayerId } from '../core/types';
import type { EntitiesNetSnapshot } from '../net/NetProtocol';

interface ProjectileEntity {
  id: number;
  mesh: THREE.Mesh;
  ownerId: PlayerId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  colorHex: number;
  lethal: boolean;
  damage: number;
  life: number;
  age: number;
  bouncesLeft: number;
  obstacleMode: 'bounce' | 'destroy';
  kind: 'laser' | 'blast' | 'dodgeball';
}

interface MineEntity {
  id: number;
  group: THREE.Group;
  ledMat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  ownerId: PlayerId | null;
  armTimer: number;
  age: number;
}

interface PickupEntity {
  id: number;
  type: 'coin' | 'dodgeball' | 'crown' | 'crate';
  mesh: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  baseY: number;
  age: number;
}

interface SkyHazardEntity {
  id: number;
  kind: 'meteor' | 'anvil' | 'lightning';
  group: THREE.Group;
  fallingMesh: THREE.Object3D;
  ringMesh: THREE.Mesh;
  x: number;
  z: number;
  timer: number;
  duration: number;
  radius: number;
  struck: boolean;
  fadeTimer: number;
}

interface FallingBlockEntity {
  id: number;
  group: THREE.Group;
  blockMesh: THREE.Mesh;
  shadowMesh: THREE.Mesh;
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  colorHex: number;
  timer: number;
  duration: number;
  landed: boolean;
}

interface ShockwaveEntity {
  mesh: THREE.Mesh;
  maxRadius: number;
  age: number;
  duration: number;
}

interface GibPiece {
  mesh: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  age: number;
  life: number;
  baseScale: number;
}

export class ArenaEntities implements ArenaEntitiesView {
  public readonly root: THREE.Group = new THREE.Group();

  private projectiles: ProjectileEntity[] = [];
  private mines: MineEntity[] = [];
  private pickups: PickupEntity[] = [];
  private skyHazards: SkyHazardEntity[] = [];
  private fallingBlocks: FallingBlockEntity[] = [];
  private shockwaves: ShockwaveEntity[] = [];
  private gibs: GibPiece[] = [];
  private nextPickupId = 1;
  private nextNetEntityId = 1;
  private remoteMirrors: Map<string, THREE.Object3D> = new Map();
  private remoteProjectileVel: Map<string, { vx: number; vz: number }> = new Map();

  private blackHoleGroup: THREE.Group | null = null;
  private blackHoleActive = false;
  private blackHolePos = { x: 0, z: 0 };

  private portalGroup: THREE.Group | null = null;

  constructor(private readonly scene: THREE.Scene) {
    this.scene.add(this.root);
  }

  public getActiveEntityCount(): number {
    return (
      this.projectiles.length +
      this.mines.length +
      this.pickups.length +
      this.skyHazards.length +
      this.fallingBlocks.length +
      this.shockwaves.length +
      this.gibs.length
    );
  }

  public getGibCount(): number {
    return this.gibs.length;
  }

  public spawnProjectile(opts: {
    ownerId: PlayerId;
    x: number;
    y: number;
    z: number;
    vx: number;
    vz: number;
    colorHex: number;
    radius: number;
    lethal: boolean;
    damage?: number;
    life: number;
    bounces?: number;
    obstacleMode?: 'bounce' | 'destroy';
    kind: 'laser' | 'blast' | 'dodgeball';
  }): void {
    const geo =
      opts.kind === 'laser'
        ? new THREE.CapsuleGeometry(opts.radius * 0.7, 0.75, 6, 10)
        : new THREE.SphereGeometry(opts.radius, 14, 12);
    if (opts.kind === 'laser') {
      geo.rotateX(Math.PI / 2);
    }
    const mat = new THREE.MeshStandardMaterial({
      color: opts.colorHex,
      emissive: opts.colorHex,
      emissiveIntensity: opts.kind === 'dodgeball' ? 0.25 : 0.75,
      roughness: 0.25,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(opts.x, opts.y, opts.z);
    if (opts.kind === 'laser') {
      mesh.rotation.y = Math.atan2(opts.vx, opts.vz);
    }
    mesh.castShadow = true;
    this.root.add(mesh);

    this.projectiles.push({
      id: this.nextNetEntityId++,
      mesh,
      ownerId: opts.ownerId,
      x: opts.x,
      y: opts.y,
      z: opts.z,
      vx: opts.vx,
      vz: opts.vz,
      radius: opts.radius,
      colorHex: opts.colorHex,
      lethal: opts.lethal,
      damage: opts.damage ?? 0,
      life: opts.life,
      age: 0,
      bouncesLeft: opts.bounces ?? 0,
      obstacleMode:
        opts.obstacleMode ?? (opts.kind === 'dodgeball' || (opts.bounces ?? 0) > 0 ? 'bounce' : 'destroy'),
      kind: opts.kind,
    });
  }

  public spawnMine(x: number, y: number, z: number, ownerId: PlayerId | null, armDelay = 0.8): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.52, 0.16, 16),
      new THREE.MeshStandardMaterial({ color: 0x252a3c, roughness: 0.45, metalness: 0.3 })
    );
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffc312 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), ledMat);
    led.position.y = 0.14;
    const ringGeo = new THREE.RingGeometry(0.95, 1.15, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff4757,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
      })
    );
    ring.position.y = 0.03;

    group.add(disc, led, ring);
    this.root.add(group);
    this.mines.push({
      id: this.nextNetEntityId++,
      group,
      ledMat,
      x,
      y,
      z,
      ownerId,
      armTimer: armDelay,
      age: 0,
    });
  }

  public spawnShockwave(x: number, y: number, z: number, radius: number, colorHex: number): void {
    const geo = new THREE.RingGeometry(0.72, 1.0, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, Math.max(0.08, y), z);
    mesh.scale.setScalar(0.3);
    this.root.add(mesh);
    this.shockwaves.push({ mesh, maxRadius: radius, age: 0, duration: 0.36 });
  }

  public spawnMeteor(targetX: number, targetZ: number, fallDelay = 1.3): void {
    const group = new THREE.Group();
    const radius = 1.85;
    const ringGeo = new THREE.RingGeometry(radius - 0.25, radius, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff3b30,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
      })
    );
    ringMesh.position.set(targetX, 0.09, targetZ);

    const meteor = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.85, 0),
      new THREE.MeshStandardMaterial({
        color: 0xff5400,
        emissive: 0xff2a00,
        emissiveIntensity: 0.8,
        roughness: 0.4,
      })
    );
    meteor.position.set(targetX, 18, targetZ);
    meteor.castShadow = true;
    group.add(ringMesh, meteor);
    this.root.add(group);

    this.skyHazards.push({
      id: this.nextNetEntityId++,
      kind: 'meteor',
      group,
      fallingMesh: meteor,
      ringMesh,
      x: targetX,
      z: targetZ,
      timer: fallDelay,
      duration: fallDelay,
      radius,
      struck: false,
      fadeTimer: 0.25,
    });
  }

  public spawnAnvil(targetX: number, targetZ: number, fallDelay = 1.2): void {
    const group = new THREE.Group();
    const radius = 1.35;
    const ringGeo = new THREE.CircleGeometry(radius, 22);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x111524,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
      })
    );
    ringMesh.position.set(targetX, 0.08, targetZ);

    const anvilGroup = new THREE.Group();
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x343a40, metalness: 0.6, roughness: 0.35 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.35, 0.8), ironMat);
    const waist = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.55), ironMat);
    waist.position.y = 0.4;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.42, 0.85), ironMat);
    top.position.y = 0.83;
    anvilGroup.add(base, waist, top);
    anvilGroup.position.set(targetX, 17, targetZ);

    group.add(ringMesh, anvilGroup);
    this.root.add(group);

    this.skyHazards.push({
      id: this.nextNetEntityId++,
      kind: 'anvil',
      group,
      fallingMesh: anvilGroup,
      ringMesh,
      x: targetX,
      z: targetZ,
      timer: fallDelay,
      duration: fallDelay,
      radius,
      struck: false,
      fadeTimer: 0.4,
    });
  }

  public spawnLightning(targetX: number, targetZ: number, strikeDelay = 1.1): void {
    const group = new THREE.Group();
    const radius = 1.75;
    const ringGeo = new THREE.RingGeometry(radius - 0.28, radius, 26);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x00f5d4,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      })
    );
    ringMesh.position.set(targetX, 0.09, targetZ);

    const bolt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.55, 16, 8),
      new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.95 })
    );
    bolt.position.set(targetX, 8, targetZ);
    bolt.visible = false;

    group.add(ringMesh, bolt);
    this.root.add(group);

    this.skyHazards.push({
      id: this.nextNetEntityId++,
      kind: 'lightning',
      group,
      fallingMesh: bolt,
      ringMesh,
      x: targetX,
      z: targetZ,
      timer: strikeDelay,
      duration: strikeDelay,
      radius,
      struck: false,
      fadeTimer: 0.28,
    });
  }

  public spawnCoin(x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): void {
    const geo = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 18);
    geo.rotateZ(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffd700,
      emissive: 0xb8860b,
      emissiveIntensity: 0.35,
      metalness: 0.5,
      roughness: 0.22,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    this.root.add(mesh);
    this.pickups.push({
      id: this.nextPickupId++,
      type: 'coin',
      mesh,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      baseY: Math.max(0.65, y),
      age: 0,
    });
  }

  public spawnMysteryCrate(x: number, y: number, z: number): void {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xa55eea,
      emissive: 0x7331b5,
      emissiveIntensity: 0.5,
      roughness: 0.3,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.88, 0.88), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    this.root.add(mesh);
    this.pickups.push({
      id: this.nextPickupId++,
      type: 'crate',
      mesh,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      baseY: y,
      age: 0,
    });
  }

  public spawnDodgeballPickup(x: number, y: number, z: number): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.44, 16, 14),
      new THREE.MeshStandardMaterial({
        color: 0xff3b30,
        emissive: 0x660000,
        roughness: 0.32,
      })
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    this.root.add(mesh);
    this.pickups.push({
      id: this.nextPickupId++,
      type: 'dodgeball',
      mesh,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      baseY: Math.max(0.6, y),
      age: 0,
    });
  }

  public spawnCrownPickup(x: number, y: number, z: number): void {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffd700,
      emissive: 0x996515,
      emissiveIntensity: 0.45,
      metalness: 0.55,
      roughness: 0.2,
    });
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.45, 0.3, 12), mat);
    group.add(ring);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.36, 6), mat);
      spike.position.set(Math.cos(a) * 0.4, 0.28, Math.sin(a) * 0.4);
      group.add(spike);
    }
    group.position.set(x, y, z);
    this.root.add(group);
    this.pickups.push({
      id: this.nextPickupId++,
      type: 'crown',
      mesh: group,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      baseY: y,
      age: 0,
    });
  }

  public spawnFallingBlock(
    x: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    colorHex: number
  ): void {
    const group = new THREE.Group();
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(x, 0.07, z);

    const block = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.38 })
    );
    block.castShadow = true;
    block.receiveShadow = true;
    block.position.set(x, 16, z);

    group.add(shadow, block);
    this.root.add(group);
    this.fallingBlocks.push({
      id: this.nextNetEntityId++,
      group,
      blockMesh: block,
      shadowMesh: shadow,
      x,
      z,
      w: width,
      h: height,
      d: depth,
      colorHex,
      timer: 1.85,
      duration: 1.85,
      landed: false,
    });
  }

  /**
   * Shatters an eliminated player into EXACTLY 16 tumbling 3D gib pieces:
   * - 10 colored body cubes
   * - 3 white headband pieces
   * - 1 dark visor block
   * - 2 googly eyeballs (white sclera + dark pupil)
   */
  public spawnShatterGibs(x: number, y: number, z: number, colorHex: number, scale = 1.0): void {
    const spawnOne = (mesh: THREE.Object3D, speedBoost = 1.0) => {
      const ang = Math.random() * Math.PI * 2;
      const spd = (2.8 + Math.random() * 4.2) * speedBoost;
      mesh.position.set(x, y + 0.25, z);
      this.root.add(mesh);
      this.gibs.push({
        mesh,
        x,
        y: y + 0.25,
        z,
        vx: Math.cos(ang) * spd,
        vy: 3.6 + Math.random() * 4.5,
        vz: Math.sin(ang) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        rz: (Math.random() - 0.5) * 14,
        age: 0,
        life: 1.7 + Math.random() * 0.55,
        baseScale: scale,
      });
    };

    // 14 glossy bouncy slime blobs/droplets (Bopl-Battle splatter!)
    for (let i = 0; i < 14; i++) {
      const r = (i < 4 ? 0.19 + Math.random() * 0.06 : 0.1 + Math.random() * 0.07) * scale;
      const droplet = new THREE.Mesh(
        new THREE.SphereGeometry(r, 10, 8),
        new THREE.MeshPhysicalMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.18,
          roughness: 0.1,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.88,
        })
      );
      droplet.scale.set(1.16, 0.82, 1.16);
      droplet.castShadow = true;
      spawnOne(droplet, i < 4 ? 0.92 : 1.15);
    }

    // 2 expressive cartoon eyeballs
    for (let i = 0; i < 2; i++) {
      const eyeGroup = new THREE.Group();
      const sclera = new THREE.Mesh(
        new THREE.SphereGeometry(0.13 * scale, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      const pupil = new THREE.Mesh(
        new THREE.SphereGeometry(0.065 * scale, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0x111118 })
      );
      pupil.position.z = 0.095 * scale;
      eyeGroup.add(sclera, pupil);
      spawnOne(eyeGroup, 1.25);
    }
  }

  public setBlackHole(active: boolean, x = 0, z = 0): void {
    this.blackHoleActive = active;
    this.blackHolePos = { x, z };
    if (active && !this.blackHoleGroup) {
      this.blackHoleGroup = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.85, 18, 14),
        new THREE.MeshBasicMaterial({ color: 0x090612 })
      );
      core.position.y = 0.7;
      const ringGeo = new THREE.RingGeometry(1.1, 2.3, 32);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0xa55eea,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
        })
      );
      ring.position.y = 0.12;
      this.blackHoleGroup.add(core, ring);
      this.root.add(this.blackHoleGroup);
    }
    if (this.blackHoleGroup) {
      this.blackHoleGroup.visible = active;
      this.blackHoleGroup.position.set(x, 0, z);
    }
  }

  public setPortalEdgesVisible(visible: boolean, halfExtent: number): void {
    if (visible && !this.portalGroup) {
      this.portalGroup = new THREE.Group();
      const span = halfExtent * 2;
      const bandH = 1.4;
      const cyanMat = new THREE.MeshBasicMaterial({
        color: 0x00f5d4,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
      });
      const coralMat = new THREE.MeshBasicMaterial({
        color: 0xff4757,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
      });

      const north = new THREE.Mesh(new THREE.PlaneGeometry(span, bandH), coralMat);
      north.position.set(0, 0.75, -halfExtent);
      const south = new THREE.Mesh(new THREE.PlaneGeometry(span, bandH), coralMat);
      south.position.set(0, 0.75, halfExtent);

      const west = new THREE.Mesh(new THREE.PlaneGeometry(span, bandH), cyanMat);
      west.rotation.y = Math.PI / 2;
      west.position.set(-halfExtent, 0.75, 0);
      const east = new THREE.Mesh(new THREE.PlaneGeometry(span, bandH), cyanMat);
      east.rotation.y = Math.PI / 2;
      east.position.set(halfExtent, 0.75, 0);

      this.portalGroup.add(north, south, west, east);
      this.root.add(this.portalGroup);
    }
    if (this.portalGroup) {
      this.portalGroup.visible = visible;
    }
  }

  public getHazardSnapshots(): HazardSnapshot[] {
    const out: HazardSnapshot[] = [];
    for (const m of this.mines) {
      out.push({ type: 'mine', x: m.x, y: m.y, z: m.z, radius: 1.3 });
    }
    for (const h of this.skyHazards) {
      if (!h.struck) {
        out.push({ type: h.kind, x: h.x, y: 0.2, z: h.z, radius: h.radius });
      }
    }
    for (const p of this.projectiles) {
      out.push({ type: 'projectile', x: p.x, y: p.y, z: p.z, radius: p.radius + 0.5 });
    }
    if (this.blackHoleActive) {
      out.push({ type: 'blackhole', x: this.blackHolePos.x, y: 0.4, z: this.blackHolePos.z, radius: 2.0 });
    }
    return out;
  }

  public getPickupSnapshots(): PickupSnapshot[] {
    return this.pickups.map((p) => ({
      id: p.id,
      type: p.type,
      x: p.x,
      y: p.y,
      z: p.z,
    }));
  }

  public consumeNearestPickup(
    type: 'coin' | 'dodgeball' | 'crown' | 'crate',
    x: number,
    y: number,
    z: number,
    radius: number
  ): boolean {
    let bestIdx = -1;
    let bestDist = radius;
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.type !== type) continue;
      if (p.age < 0.25 && type === 'coin' && Math.abs(p.vy) > 0.5) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d <= bestDist && Math.abs(p.y - y) < 2.2) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      const [removed] = this.pickups.splice(bestIdx, 1);
      this.removeObject(removed.mesh);
      return true;
    }
    return false;
  }

  public countPickups(type: 'coin' | 'dodgeball' | 'crown' | 'crate'): number {
    let count = 0;
    for (const p of this.pickups) {
      if (p.type === type) count++;
    }
    return count;
  }

  public fixedUpdate(ctx: RoundContext, dt: number): void {
    // 1. Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.age += dt;
      pr.life -= dt;
      const prevX = pr.x;
      const prevZ = pr.z;
      const limit = ctx.arena.halfExtent + 0.4;
      let hit = false;

      if (pr.obstacleMode === 'bounce') {
        // Substepped movement + bounce resolution against all solid 3D arena obstacles & landed falling blocks
        const obsRad = pr.radius * 0.92;
        const vMargin = Math.min(obsRad * 0.45, 0.2);
        const steps = 3;
        const subDt = dt / steps;
        let bouncedObstacle = false;

        for (let s = 0; s < steps; s++) {
          pr.x += pr.vx * subDt;
          pr.z += pr.vz * subDt;

          // Edge bouncing for bouncing projectiles
          if (pr.bouncesLeft > 0) {
            if (Math.abs(pr.x) > limit) {
              pr.vx = -pr.vx;
              pr.x = Math.sign(pr.x) * limit;
              pr.bouncesLeft--;
              ctx.audio.playBump();
            }
            if (Math.abs(pr.z) > limit) {
              pr.vz = -pr.vz;
              pr.z = Math.sign(pr.z) * limit;
              pr.bouncesLeft--;
              ctx.audio.playBump();
            }
          }

          // Arena static walls/pedestals/platforms, moving platforms, crates, and bumpers
          const res = ctx.arena.resolveObstacleCollision(pr.x, pr.y, pr.z, obsRad);
          let nx = res.hit ? res.nx : 0;
          let nz = res.hit ? res.nz : 0;
          let hitObs = res.hit;
          if (res.hit) {
            pr.x = res.x;
            pr.z = res.z;
          }

          // Landed falling blocks
          for (const fb of this.fallingBlocks) {
            if (!fb.landed) continue;
            if (pr.y + vMargin <= 0 || pr.y - vMargin >= fb.h) continue;
            const minX = fb.x - fb.w * 0.5;
            const maxX = fb.x + fb.w * 0.5;
            const minZ = fb.z - fb.d * 0.5;
            const maxZ = fb.z + fb.d * 0.5;
            const cx = Math.max(minX, Math.min(maxX, pr.x));
            const cz = Math.max(minZ, Math.min(maxZ, pr.z));
            const dx = pr.x - cx;
            const dz = pr.z - cz;
            const dSq = dx * dx + dz * dz;
            if (dSq < obsRad * obsRad) {
              hitObs = true;
              if (dSq > 0.000001) {
                const d = Math.sqrt(dSq);
                const push = obsRad - d;
                const pnx = dx / d;
                const pnz = dz / d;
                pr.x += pnx * push;
                pr.z += pnz * push;
                nx += pnx;
                nz += pnz;
              } else {
                const penL = pr.x - minX;
                const penR = maxX - pr.x;
                const penB = pr.z - minZ;
                const penF = maxZ - pr.z;
                const m = Math.min(penL, penR, penB, penF);
                if (m === penL) {
                  pr.x = minX - obsRad;
                  nx -= 1;
                } else if (m === penR) {
                  pr.x = maxX + obsRad;
                  nx += 1;
                } else if (m === penB) {
                  pr.z = minZ - obsRad;
                  nz -= 1;
                } else {
                  pr.z = maxZ + obsRad;
                  nz += 1;
                }
              }
            }
          }

          if (hitObs) {
            const nLen = Math.hypot(nx, nz);
            if (nLen > 0.0001) {
              nx /= nLen;
              nz /= nLen;
              const dot = pr.vx * nx + pr.vz * nz;
              if (dot < 0) {
                pr.vx = (pr.vx - 2 * dot * nx) * 0.94;
                pr.vz = (pr.vz - 2 * dot * nz) * 0.94;
                if (pr.kind === 'laser') {
                  pr.mesh.rotation.y = Math.atan2(pr.vx, pr.vz);
                }
                if (!bouncedObstacle) {
                  bouncedObstacle = true;
                  this.spawnShockwave(pr.x, Math.max(0.18, pr.y), pr.z, 0.7, pr.colorHex);
                  ctx.audio.playBump();
                }
              }
            }
          }
        }
      } else {
        // Every non-bouncing projectile (laser, boss-raid blast, etc.) collides & shatters against obstacles
        pr.x += pr.vx * dt;
        pr.z += pr.vz * dt;

        const obsRad = pr.radius * 0.72;
        const steps = 2;
        for (let s = 1; s <= steps; s++) {
          const frac = s / steps;
          const sx = prevX + (pr.x - prevX) * frac;
          const sz = prevZ + (pr.z - prevZ) * frac;
          let blocked = ctx.arena.hitsObstacle(sx, pr.y, sz, obsRad);
          if (!blocked) {
            for (const fb of this.fallingBlocks) {
              if (!fb.landed) continue;
              if (
                Math.abs(sx - fb.x) < fb.w * 0.5 + obsRad &&
                Math.abs(sz - fb.z) < fb.d * 0.5 + obsRad &&
                pr.y >= -obsRad &&
                pr.y <= fb.h + obsRad
              ) {
                blocked = true;
                break;
              }
            }
          }
          if (blocked) {
            pr.x = sx;
            pr.z = sz;
            this.spawnShockwave(sx, Math.max(0.15, pr.y), sz, 0.85, pr.colorHex);
            ctx.audio.playBump();
            hit = true;
            break;
          }
        }
      }

      pr.mesh.position.set(pr.x, pr.y, pr.z);

      if (!hit) {
        for (const p of ctx.getAlivePlayers()) {
          if (p.id === pr.ownerId && pr.age < 0.25) continue;
          if (p.id !== pr.ownerId && ctx.areTeammates(pr.ownerId, p.id)) continue;
          if (p.movementLocked) continue;
          const pos = p.getPosition();
          const dist = Math.hypot(pos.x - pr.x, pos.z - pr.z);
          if (dist <= pr.radius + 0.45 * p.scaleMultiplier && Math.abs(pos.y - pr.y) < 0.95 * p.scaleMultiplier) {
            if (pr.kind === 'blast') {
              // Boss Raid hunter blast damages boss only
              if (p.role === 'boss') {
                p.health = Math.max(0, p.health - pr.damage);
                p.triggerSquash(0.24);
                const owner = ctx.getPlayer(pr.ownerId);
                if (owner) owner.score += pr.damage;
                ctx.audio.playBump();
                hit = true;
                break;
              }
            } else if (pr.lethal) {
              if (p.shieldTimer > 0 || p.bubbleShieldActive) {
                if (p.bubbleShieldActive && p.shieldTimer <= 0) {
                  p.bubbleShieldActive = false;
                }
                ctx.audio.playShield();
                hit = true;
                break;
              }
              ctx.eliminatePlayer(p.id, pr.ownerId, pr.kind === 'dodgeball' ? 'Dodgeball Hit' : 'Laser Shot');
              hit = true;
              break;
            }
          }
        }
      }

      if (hit || pr.life <= 0 || Math.abs(pr.x) > limit + 5 || Math.abs(pr.z) > limit + 5) {
        if (pr.kind === 'dodgeball' && !hit && Math.abs(pr.x) <= limit && Math.abs(pr.z) <= limit) {
          const groundY = ctx.arena.getSafeGroundHeightAt(pr.x, pr.z);
          if (groundY > -20) {
            this.spawnDodgeballPickup(pr.x, Math.max(0.65, groundY + 0.65), pr.z);
          }
        }
        this.removeObject(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // 2. Proximity Mines
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.age += dt;
      m.armTimer = Math.max(0, m.armTimer - dt);
      const armed = m.armTimer <= 0;
      const blink = Math.sin(m.age * (armed ? 16 : 6)) > 0;
      m.ledMat.color.setHex(armed ? (blink ? 0xff2e55 : 0x550000) : 0xffc312);

      if (armed) {
        let triggered = false;
        for (const p of ctx.getAlivePlayers()) {
          if (p.movementLocked) continue;
          if (m.ownerId !== null && ctx.areTeammates(m.ownerId, p.id)) continue;
          const pos = p.getPosition();
          if (Math.hypot(pos.x - m.x, pos.z - m.z) < 1.2 && Math.abs(pos.y - m.y) < 1.5) {
            triggered = true;
            break;
          }
        }
        if (triggered) {
          ctx.broadcastExplosion(m.x, m.y, m.z, 3.0, 11.0, true, m.ownerId);
          this.removeObject(m.group);
          this.mines.splice(i, 1);
        }
      }
    }

    // 3. Pickups
    for (const pk of this.pickups) {
      pk.age += dt;
      if (Math.abs(pk.vx) > 0.05 || Math.abs(pk.vz) > 0.05 || pk.y > pk.baseY + 0.05 || pk.vy > 0) {
        pk.vy -= 18 * dt;
        pk.x += pk.vx * dt;
        pk.y += pk.vy * dt;
        pk.z += pk.vz * dt;
        pk.vx *= Math.max(0, 1 - 3.5 * dt);
        pk.vz *= Math.max(0, 1 - 3.5 * dt);
        const gy = Math.max(0, ctx.arena.getSafeGroundHeightAt(pk.x, pk.z)) + 0.65;
        if (pk.y < gy) {
          pk.y = gy;
          pk.vy = 0;
          pk.baseY = gy;
        }
      }
      const bob = Math.sin(pk.age * 3.8 + pk.id) * 0.14;
      pk.mesh.position.set(pk.x, pk.baseY + bob, pk.z);
      pk.mesh.rotation.y += dt * 2.4;
    }

    // 4. Sky Hazards (Meteors, Anvils, Lightning)
    for (let i = this.skyHazards.length - 1; i >= 0; i--) {
      const h = this.skyHazards[i];
      if (!h.struck) {
        h.timer -= dt;
        const progress = 1 - Math.max(0, h.timer / Math.max(0.01, h.duration));
        const groundY = Math.max(0, ctx.arena.getSafeGroundHeightAt(h.x, h.z));
        h.ringMesh.position.y = groundY + 0.09;
        if (h.kind === 'meteor' || h.kind === 'anvil') {
          h.fallingMesh.position.y = groundY + 0.5 + 17.5 * (1 - progress * progress);
          if (h.kind === 'meteor') {
            h.fallingMesh.rotation.x += dt * 5;
            h.fallingMesh.rotation.z += dt * 4;
          }
        }
        h.ringMesh.scale.setScalar(0.65 + progress * 0.35);

        if (h.timer <= 0) {
          h.struck = true;
          if (h.kind === 'lightning') {
            h.fallingMesh.visible = true;
          }
          const color = h.kind === 'lightning' ? 0x00f5d4 : h.kind === 'anvil' ? 0xadb5bd : 0xff5400;
          this.spawnShockwave(
            h.x,
            groundY + 0.12,
            h.z,
            h.kind === 'meteor' ? h.radius : h.radius * 1.3,
            color
          );
          ctx.audio.playExplosion();
          ctx.addCameraTrauma(0.42);

          for (const p of ctx.getAlivePlayers()) {
            if (p.movementLocked) continue;
            const pos = p.getPosition();
            const dist = Math.hypot(pos.x - h.x, pos.z - h.z);
            const lethalRad = h.kind === 'meteor' ? h.radius + 0.25 * p.scaleMultiplier : h.radius;
            if (dist <= lethalRad) {
              if (p.shieldTimer > 0 || p.bubbleShieldActive) {
                if (p.bubbleShieldActive && p.shieldTimer <= 0) p.bubbleShieldActive = false;
                ctx.audio.playShield();
              } else {
                ctx.eliminatePlayer(
                  p.id,
                  null,
                  h.kind === 'meteor' ? 'Meteor Strike' : h.kind === 'anvil' ? 'Falling Anvil' : 'Lightning Bolt'
                );
              }
            } else if (h.kind !== 'meteor' && dist <= h.radius * 1.9 && dist > 0.01) {
              p.addKnockback(((pos.x - h.x) / dist) * 7.5, 3.6, ((pos.z - h.z) / dist) * 7.5);
            }
          }
        }
      } else {
        h.fadeTimer -= dt;
        if (h.fadeTimer <= 0) {
          this.removeObject(h.group);
          this.skyHazards.splice(i, 1);
        }
      }
    }

    // 5. Falling Blocks (become real climbable Rapier obstacles!)
    for (const fb of this.fallingBlocks) {
      if (fb.landed) continue;
      fb.timer -= dt;
      const progress = 1 - Math.max(0, fb.timer / fb.duration);
      const targetY = fb.h * 0.5;
      fb.blockMesh.position.y = targetY + (1 - progress * progress) * 16;

      if (fb.timer <= 0) {
        fb.landed = true;
        fb.blockMesh.position.y = targetY;
        fb.shadowMesh.visible = false;
        ctx.audio.playStomp();
        ctx.addCameraTrauma(0.32);

        // Crush anyone directly under the falling block
        for (const p of ctx.getAlivePlayers()) {
          if (p.movementLocked) continue;
          const pos = p.getPosition();
          if (
            Math.abs(pos.x - fb.x) <= fb.w * 0.48 &&
            Math.abs(pos.z - fb.z) <= fb.d * 0.48 &&
            pos.y < fb.h + 0.5
          ) {
            ctx.eliminatePlayer(p.id, null, 'Crushed by Falling Block');
          }
        }

        // Convert into a solid climbable Rapier collider
        const bodyDesc = ctx.rapier.RigidBodyDesc.fixed().setTranslation(fb.x, targetY, fb.z);
        const body = ctx.world.createRigidBody(bodyDesc);
        const colDesc = ctx.rapier.ColliderDesc.cuboid(fb.w * 0.5, fb.h * 0.5, fb.d * 0.5).setFriction(0.6);
        ctx.world.createCollider(colDesc, body);
      }
    }

    // 6. Shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      const t = Math.min(1, sw.age / sw.duration);
      sw.mesh.scale.setScalar(0.35 + t * sw.maxRadius);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      if (t >= 1) {
        this.removeObject(sw.mesh);
        this.shockwaves.splice(i, 1);
      }
    }

    // 7. 16-piece Tumbling 3D Gibs
    for (let i = this.gibs.length - 1; i >= 0; i--) {
      const g = this.gibs[i];
      g.age += dt;
      g.vy -= 21 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.z += g.vz * dt;

      // Bounce off arena floor cleanly
      const gy = ctx.arena.getSafeGroundHeightAt(g.x, g.z);
      if (gy > -20 && g.y < gy + 0.14 && g.vy < 0) {
        g.y = gy + 0.14;
        g.vy = -g.vy * 0.48;
        g.vx *= 0.72;
        g.vz *= 0.72;
      }

      g.mesh.position.set(g.x, g.y, g.z);
      g.mesh.rotation.x += g.rx * dt;
      g.mesh.rotation.y += g.ry * dt;
      g.mesh.rotation.z += g.rz * dt;

      const remain = Math.max(0, 1 - g.age / g.life);
      if (remain < 0.3) {
        g.mesh.scale.setScalar((remain / 0.3) * g.baseScale);
      }

      if (g.age >= g.life) {
        this.removeObject(g.mesh);
        this.gibs.splice(i, 1);
      }
    }

    // 8. Black Hole spin animation
    if (this.blackHoleGroup && this.blackHoleActive) {
      this.blackHoleGroup.rotation.y += dt * 3.4;
    }
  }

  public exportNetSnapshot(): EntitiesNetSnapshot {
    const q2 = (v: number) => Math.round(v * 100) * 0.01;
    return {
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        kind: p.kind,
        x: q2(p.x),
        y: q2(p.y),
        z: q2(p.z),
        vx: q2(p.vx),
        vz: q2(p.vz),
        radius: q2(p.radius),
        colorHex: p.colorHex,
      })),
      mines: this.mines.map((m) => ({
        id: m.id,
        x: q2(m.x),
        y: q2(m.y),
        z: q2(m.z),
        armed: m.armTimer <= 0,
      })),
      pickups: this.pickups.map((pk) => ({
        id: pk.id,
        type: pk.type,
        x: q2(pk.x),
        y: q2(pk.y),
        z: q2(pk.z),
      })),
      skyHazards: this.skyHazards.map((h) => ({
        id: h.id,
        kind: h.kind,
        x: q2(h.x),
        z: q2(h.z),
        timer: q2(h.timer),
        duration: q2(h.duration),
        radius: q2(h.radius),
        struck: h.struck,
      })),
      fallingBlocks: this.fallingBlocks.map((fb) => ({
        id: fb.id,
        x: q2(fb.x),
        z: q2(fb.z),
        w: q2(fb.w),
        h: q2(fb.h),
        d: q2(fb.d),
        timer: q2(fb.timer),
        duration: q2(fb.duration),
        landed: fb.landed,
        colorHex: fb.colorHex,
      })),
      blackHole: {
        active: this.blackHoleActive,
        x: q2(this.blackHolePos.x),
        z: q2(this.blackHolePos.z),
      },
      portalEdges: Boolean(this.portalGroup),
    };
  }

  /**
   * Mirrors host entity snapshots into local Three.js meshes on remote /game PCs.
   */
  public applyRemoteSnapshot(snap: EntitiesNetSnapshot, elapsed: number): void {
    const seen = new Set<string>();

    // Projectiles
    for (const p of snap.projectiles) {
      const key = `proj_${p.id}`;
      seen.add(key);
      let obj = this.remoteMirrors.get(key);
      if (!obj) {
        const geo =
          p.kind === 'laser'
            ? new THREE.CylinderGeometry(p.radius * 0.55, p.radius * 0.55, 1.35, 10)
            : new THREE.SphereGeometry(p.radius, 12, 10);
        if (p.kind === 'laser') geo.rotateX(Math.PI / 2);
        obj = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({
            color: p.colorHex,
            emissive: p.colorHex,
            emissiveIntensity: p.kind === 'dodgeball' ? 0.25 : 0.7,
            roughness: 0.25,
          })
        );
        this.root.add(obj);
        this.remoteMirrors.set(key, obj);
      }
      obj.position.set(p.x, p.y, p.z);
      if (typeof p.vx === 'number' && typeof p.vz === 'number') {
        this.remoteProjectileVel.set(key, { vx: p.vx, vz: p.vz });
        if (p.kind === 'laser' && Math.hypot(p.vx, p.vz) > 0.1) {
          obj.rotation.y = Math.atan2(p.vx, p.vz);
        }
      }
    }

    // Mines
    for (const m of snap.mines) {
      const key = `mine_${m.id}`;
      seen.add(key);
      let obj = this.remoteMirrors.get(key);
      if (!obj) {
        const g = new THREE.Group();
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(0.45, 0.52, 0.16, 16),
          new THREE.MeshStandardMaterial({ color: 0x252a3c, roughness: 0.45, metalness: 0.3 })
        );
        const led = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 10, 8),
          new THREE.MeshBasicMaterial({ color: m.armed ? 0xff1e42 : 0xffc312 })
        );
        led.position.y = 0.14;
        led.name = 'led';
        g.add(disc, led);
        obj = g;
        this.root.add(obj);
        this.remoteMirrors.set(key, obj);
      }
      obj.position.set(m.x, m.y, m.z);
      const led = obj.getObjectByName('led') as THREE.Mesh | undefined;
      if (led) {
        (led.material as THREE.MeshBasicMaterial).color.setHex(
          m.armed ? (Math.sin(elapsed * 14) > 0 ? 0xff1e42 : 0x550011) : 0xffc312
        );
      }
    }

    // Pickups
    for (const pk of snap.pickups) {
      const key = `pick_${pk.id}`;
      seen.add(key);
      let obj = this.remoteMirrors.get(key);
      if (!obj) {
        if (pk.type === 'coin') {
          const geo = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 18);
          geo.rotateZ(Math.PI / 2);
          obj = new THREE.Mesh(
            geo,
            new THREE.MeshStandardMaterial({
              color: 0xffd700,
              emissive: 0xb8860b,
              emissiveIntensity: 0.35,
              metalness: 0.5,
              roughness: 0.22,
            })
          );
        } else if (pk.type === 'dodgeball') {
          obj = new THREE.Mesh(
            new THREE.SphereGeometry(0.44, 16, 14),
            new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0x660000, roughness: 0.32 })
          );
        } else if (pk.type === 'crate') {
          obj = new THREE.Mesh(
            new THREE.BoxGeometry(0.88, 0.88, 0.88),
            new THREE.MeshStandardMaterial({
              color: 0xa55eea,
              emissive: 0x7331b5,
              emissiveIntensity: 0.5,
              roughness: 0.3,
            })
          );
        } else {
          const g = new THREE.Group();
          const mat = new THREE.MeshStandardMaterial({
            color: 0xffd700,
            emissive: 0x996515,
            emissiveIntensity: 0.45,
          });
          g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.45, 0.3, 12), mat));
          obj = g;
        }
        this.root.add(obj);
        this.remoteMirrors.set(key, obj);
      }
      obj.position.set(pk.x, pk.y, pk.z);
      obj.rotation.y = elapsed * 2.8;
    }

    // Sky Hazards (Meteor / Anvil / Lightning)
    for (const h of snap.skyHazards) {
      const key = `haz_${h.id}`;
      seen.add(key);
      let obj = this.remoteMirrors.get(key) as THREE.Group | undefined;
      if (!obj) {
        const g = new THREE.Group();
        const ringGeo =
          h.kind === 'anvil'
            ? new THREE.CircleGeometry(h.radius, 22)
            : new THREE.RingGeometry(Math.max(0.2, h.radius - 0.26), h.radius, 26);
        ringGeo.rotateX(-Math.PI / 2);
        const ringColor =
          h.kind === 'meteor' ? 0xff3b30 : h.kind === 'lightning' ? 0x00f5d4 : 0x111524;
        const ring = new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({
            color: ringColor,
            transparent: true,
            opacity: 0.72,
            side: THREE.DoubleSide,
          })
        );
        ring.position.y = 0.09;
        let body: THREE.Object3D;
        if (h.kind === 'meteor') {
          body = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.85, 0),
            new THREE.MeshStandardMaterial({
              color: 0xff5400,
              emissive: 0xff2a00,
              emissiveIntensity: 0.8,
            })
          );
        } else if (h.kind === 'anvil') {
          body = new THREE.Mesh(
            new THREE.BoxGeometry(1.3, 0.9, 0.8),
            new THREE.MeshStandardMaterial({ color: 0x343a40, metalness: 0.6, roughness: 0.35 })
          );
        } else {
          body = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.55, 16, 8),
            new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.95 })
          );
        }
        body.name = 'body';
        g.add(ring, body);
        g.position.set(h.x, 0, h.z);
        obj = g;
        this.root.add(obj);
        this.remoteMirrors.set(key, obj);
      }
      const body = obj.getObjectByName('body');
      if (body) {
        const progress = Math.max(0, Math.min(1, 1 - h.timer / Math.max(0.05, h.duration)));
        if (h.kind === 'lightning') {
          body.visible = h.struck;
          body.position.y = 8;
        } else {
          body.position.y = h.struck ? 0.5 : 18 * (1 - progress * progress);
        }
      }
    }

    // Falling Blocks
    for (const fb of snap.fallingBlocks) {
      const key = `blk_${fb.id}`;
      seen.add(key);
      let obj = this.remoteMirrors.get(key) as THREE.Group | undefined;
      if (!obj) {
        const g = new THREE.Group();
        const shadow = new THREE.Mesh(
          new THREE.PlaneGeometry(fb.w, fb.d),
          new THREE.MeshBasicMaterial({
            color: fb.colorHex,
            transparent: true,
            opacity: 0.42,
            side: THREE.DoubleSide,
          })
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.07;
        shadow.name = 'shadow';
        const block = new THREE.Mesh(
          new THREE.BoxGeometry(fb.w, fb.h, fb.d),
          new THREE.MeshStandardMaterial({ color: fb.colorHex, roughness: 0.38 })
        );
        block.name = 'block';
        block.castShadow = true;
        block.receiveShadow = true;
        g.add(shadow, block);
        g.position.set(fb.x, 0, fb.z);
        obj = g;
        this.root.add(obj);
        this.remoteMirrors.set(key, obj);
      }
      const block = obj.getObjectByName('block');
      const shadow = obj.getObjectByName('shadow');
      if (block) {
        if (fb.landed) {
          block.position.y = fb.h * 0.5;
          if (shadow) shadow.visible = false;
        } else {
          const prog = Math.max(0, Math.min(1, 1 - fb.timer / Math.max(0.05, fb.duration)));
          block.position.y = fb.h * 0.5 + 15.5 * (1 - prog * prog);
        }
      }
    }

    // Remove stale mirrored meshes
    for (const [key, obj] of this.remoteMirrors) {
      if (!seen.has(key)) {
        this.removeObject(obj);
        this.remoteMirrors.delete(key);
        this.remoteProjectileVel.delete(key);
      }
    }

    // Black Hole & Portal Edges
    this.setBlackHole(snap.blackHole.active, snap.blackHole.x, snap.blackHole.z);
    this.setPortalEdgesVisible(snap.portalEdges, 7.5);
  }

  /**
   * Animates local-only 60 FPS VFX (shockwaves, 16-piece gib shatter, black hole spin) on remote clients.
   */
  public updateVisualOnlyVfx(dt: number, getGroundHeight: (x: number, z: number) => number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      const t = Math.min(1, sw.age / sw.duration);
      sw.mesh.scale.setScalar(0.35 + t * sw.maxRadius);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      if (t >= 1) {
        this.removeObject(sw.mesh);
        this.shockwaves.splice(i, 1);
      }
    }

    for (let i = this.gibs.length - 1; i >= 0; i--) {
      const g = this.gibs[i];
      g.age += dt;
      g.vy -= 21 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.z += g.vz * dt;

      const gy = getGroundHeight(g.x, g.z);
      if (gy > -20 && g.y < gy + 0.14 && g.vy < 0) {
        g.y = gy + 0.14;
        g.vy = -g.vy * 0.48;
        g.vx *= 0.72;
        g.vz *= 0.72;
      }

      g.mesh.position.set(g.x, g.y, g.z);
      g.mesh.rotation.x += g.rx * dt;
      g.mesh.rotation.y += g.ry * dt;
      g.mesh.rotation.z += g.rz * dt;

      const remain = Math.max(0, 1 - g.age / g.life);
      if (remain < 0.3) {
        g.mesh.scale.setScalar((remain / 0.3) * g.baseScale);
      }
      if (g.age >= g.life) {
        this.removeObject(g.mesh);
        this.gibs.splice(i, 1);
      }
    }

    // Smoothly extrapolate mirrored projectiles between snapshots at full 60/120 FPS
    for (const [key, vel] of this.remoteProjectileVel) {
      const obj = this.remoteMirrors.get(key);
      if (obj) {
        obj.position.x += vel.vx * dt;
        obj.position.z += vel.vz * dt;
      }
    }

    if (this.blackHoleGroup && this.blackHoleActive) {
      this.blackHoleGroup.rotation.y += dt * 3.4;
    }
  }

  private removeObject(obj: THREE.Object3D): void {
    this.root.remove(obj);
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    });
  }

  public clear(): void {
    for (const p of this.projectiles) this.removeObject(p.mesh);
    for (const m of this.mines) this.removeObject(m.group);
    for (const pk of this.pickups) this.removeObject(pk.mesh);
    for (const h of this.skyHazards) this.removeObject(h.group);
    for (const fb of this.fallingBlocks) this.removeObject(fb.group);
    for (const sw of this.shockwaves) this.removeObject(sw.mesh);
    for (const g of this.gibs) this.removeObject(g.mesh);
    for (const obj of this.remoteMirrors.values()) this.removeObject(obj);
    this.remoteMirrors.clear();
    this.remoteProjectileVel.clear();
    if (this.blackHoleGroup) {
      this.removeObject(this.blackHoleGroup);
      this.blackHoleGroup = null;
    }
    if (this.portalGroup) {
      this.removeObject(this.portalGroup);
      this.portalGroup = null;
    }
    this.projectiles = [];
    this.mines = [];
    this.pickups = [];
    this.skyHazards = [];
    this.fallingBlocks = [];
    this.shockwaves = [];
    this.gibs = [];
    this.blackHoleActive = false;
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.root);
  }
}
