import * as THREE from 'three';
import { CosmeticHatId } from '../core/cosmetics';
import { NORMAL_CHARACTER_SCALE } from './PlayerStats';

export type ModeHatType = 'none' | 'crown' | 'bomb' | 'ball' | 'boss' | 'zombie';
export type HeldItemType = 'none' | 'ball' | 'bomb';
export type CharacterHatType = ModeHatType | CosmeticHatId;

export function isHeldModeItem(hat: CharacterHatType): hat is 'ball' | 'bomb' {
  return hat === 'ball' || hat === 'bomb';
}

/**
 * Shared procedural 3D held-item mesh factory for items carried at the slime's right side
 * (e.g. Dodgeball in Zbijak, Bomb in Hot Potato), keeping the player's cosmetic hat visible!
 */
export function buildHeldItemMesh3D(item: HeldItemType, scale = NORMAL_CHARACTER_SCALE): THREE.Group | null {
  if (item === 'none') return null;

  const group = new THREE.Group();
  const s = scale;
  const mat = (
    color: number,
    roughness = 0.35,
    metalness = 0.1,
    emissive = 0x000000,
    emissiveIntensity = 0
  ) => new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity });

  if (item === 'ball') {
    const ballMat = mat(0xff3b30, 0.3, 0.05, 0x550000, 0.25);
    const seamMat = mat(0xb81d18, 0.45, 0.05);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.4 * s, 16, 14), ballMat);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.39 * s, 0.032 * s, 8, 20), seamMat);
    seam.rotation.x = Math.PI / 2;
    group.add(ball, seam);
  } else if (item === 'bomb') {
    const bombMat = mat(0x1e222e, 0.35, 0.25);
    const capMat = mat(0x4b5563, 0.3, 0.45);
    const fuseMat = mat(0xd4a373, 0.75, 0.02);
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.41 * s, 16, 14), bombMat);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * s, 0.17 * s, 0.1 * s, 10), capMat);
    cap.position.y = 0.39 * s;
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * s, 0.04 * s, 0.22 * s, 8), fuseMat);
    fuse.position.set(0.04 * s, 0.51 * s, 0);
    fuse.rotation.z = -0.32;
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.15 * s, 10, 8), sparkMat);
    spark.position.set(0.08 * s, 0.63 * s, 0);
    spark.name = 'bomb_spark';
    group.add(sphere, cap, fuse, spark);
  }

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
    }
  });
  return group;
}

/**
 * Shared procedural 3D hat mesh factory used by both live 3D slimes (`CharacterMesh`)
 * and the Wardrobe 3D spinning preview tiles (`Wardrobe3DRenderer`).
 */
export function buildHatMesh3D(hat: CharacterHatType, scale = NORMAL_CHARACTER_SCALE): THREE.Group | null {
  if (hat === 'none') return null;

  const group = new THREE.Group();
  const s = scale;
  const mat = (
    color: number,
    roughness = 0.35,
    metalness = 0.1,
    emissive = 0x000000,
    emissiveIntensity = 0
  ) => new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity });

  if (hat === 'crown' || hat === 'parkour_crown') {
    const goldMat = mat(0xffd700, 0.25, 0.45, 0x7c5800, 0.3);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * s, 0.38 * s, 0.26 * s, 12), goldMat);
    band.position.y = 0.12 * s;
    group.add(band);
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12 * s, 0.28 * s, 6), goldMat);
      spike.position.set(Math.cos(angle) * 0.34 * s, 0.36 * s, Math.sin(angle) * 0.34 * s);
      group.add(spike);
    }
  } else if (hat === 'soccer_cap') {
    // Half of a black-and-white soccer ball worn directly over the slime's head!
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    const patchMat = mat(0x141726, 0.45, 0.08);
    const domeR = 0.56 * s;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(domeR, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
      whiteMat
    );
    dome.position.y = 0.02 * s;
    group.add(dome);

    // Dark lower cut rim of the half soccer ball
    const rim = new THREE.Mesh(new THREE.TorusGeometry(domeR * 0.995, 0.032 * s, 8, 28), patchMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.02 * s;
    group.add(rim);

    // Top central black pentagon patch
    const topPatch = new THREE.Mesh(
      new THREE.CylinderGeometry(0.185 * s, 0.195 * s, 0.032 * s, 5),
      patchMat
    );
    topPatch.position.y = domeR + 0.015 * s;
    group.add(topPatch);

    // 5 angled side black pentagon patches hugging the curved hemisphere
    const sideTheta = 0.96; // ~55 deg down from apex
    const sidePatchGeo = new THREE.CylinderGeometry(0.165 * s, 0.175 * s, 0.032 * s, 5);
    for (let i = 0; i < 5; i++) {
      const phi = (i / 5) * Math.PI * 2 + Math.PI / 5;
      const patch = new THREE.Mesh(sidePatchGeo, patchMat);
      const nx = Math.sin(sideTheta) * Math.cos(phi);
      const ny = Math.cos(sideTheta);
      const nz = Math.sin(sideTheta) * Math.sin(phi);
      patch.position.set(nx * domeR, 0.02 * s + ny * domeR, nz * domeR);
      patch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, ny, nz));
      group.add(patch);
    }
  } else if (hat === 'bomb') {
    const bombMat = mat(0x1e222e, 0.35, 0.2);
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.45 * s, 14, 12), bombMat);
    sphere.position.y = 0.34 * s;
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xff4d2e });
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.16 * s, 10, 8), sparkMat);
    spark.position.set(0, 0.86 * s, 0);
    spark.name = 'bomb_spark';
    group.add(sphere, spark);
  } else if (hat === 'ball') {
    const ballMat = mat(0xff3b30, 0.35, 0.05, 0x550000, 0.25);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.42 * s, 14, 12), ballMat);
    ball.position.y = 0.34 * s;
    group.add(ball);
  } else if (hat === 'boss') {
    const helmMat = mat(0xffc312, 0.3, 0.4);
    const hornMat = mat(0xffffff, 0.4, 0.05);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.48 * s, 0.56 * s, 0.3 * s, 12), helmMat);
    cap.position.y = 0.1 * s;
    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.14 * s, 0.55 * s, 8), hornMat);
    hornL.position.set(-0.52 * s, 0.34 * s, 0);
    hornL.rotation.z = 0.55;
    const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.14 * s, 0.55 * s, 8), hornMat);
    hornR.position.set(0.52 * s, 0.34 * s, 0);
    hornR.rotation.z = -0.55;
    group.add(cap, hornL, hornR);
  } else if (hat === 'zombie') {
    const auraMat = new THREE.MeshBasicMaterial({ color: 0x57ff38, transparent: true, opacity: 0.65 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5 * s, 0.08 * s, 8, 18), auraMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.28 * s;
    group.add(ring);
  } else if (hat === 'top_hat') {
    const blackMat = mat(0x1a1d2e, 0.3, 0.15);
    const ribbonMat = mat(0xe63946, 0.4, 0.05);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.7 * s, 0.7 * s, 0.07 * s, 18), blackMat);
    brim.position.y = 0.02 * s;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * s, 0.45 * s, 0.66 * s, 16), blackMat);
    crown.position.y = 0.36 * s;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.465 * s, 0.465 * s, 0.12 * s, 16), ribbonMat);
    band.position.y = 0.13 * s;
    group.add(brim, crown, band);
  } else if (hat === 'party_hat') {
    const coneMat = mat(0xff4757, 0.4, 0.05);
    const stripeMat = mat(0x00d2d3, 0.35, 0.05);
    const pomMat = mat(0xffd43b, 0.5, 0.05);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.5 * s, 0.88 * s, 14), coneMat);
    cone.position.y = 0.42 * s;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.41 * s, 0.06 * s, 8, 16), stripeMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.14 * s;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.14 * s, 10, 8), pomMat);
    pom.position.y = 0.88 * s;
    group.add(cone, band, pom);
  } else if (hat === 'wizard') {
    const wizMat = mat(0x4338ca, 0.45, 0.1, 0x1e1b4b, 0.2);
    const goldMat = mat(0xffd700, 0.25, 0.5, 0x7c5800, 0.25);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.78 * s, 0.84 * s, 0.07 * s, 18), wizMat);
    brim.position.y = 0.02 * s;
    const baseCone = new THREE.Mesh(new THREE.ConeGeometry(0.5 * s, 0.68 * s, 14), wizMat);
    baseCone.position.y = 0.35 * s;
    const tipCone = new THREE.Mesh(new THREE.ConeGeometry(0.24 * s, 0.46 * s, 12), wizMat);
    tipCone.position.set(0.1 * s, 0.78 * s, -0.08 * s);
    tipCone.rotation.z = -0.35;
    tipCone.rotation.x = -0.25;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.47 * s, 0.055 * s, 8, 16), goldMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.12 * s;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.11 * s, 0), goldMat);
    star.position.set(0, 0.36 * s, 0.36 * s);
    group.add(brim, baseCone, tipCone, band, star);
  } else if (hat === 'cowboy') {
    const tanMat = mat(0xc68642, 0.6, 0.05);
    const strapMat = mat(0x5c3317, 0.55, 0.05);
    const buckleMat = mat(0xffd700, 0.25, 0.6);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.78 * s, 0.8 * s, 0.07 * s, 18), tanMat);
    brim.scale.set(1.08, 1, 0.92);
    brim.position.y = 0.04 * s;
    const curlL = new THREE.Mesh(new THREE.BoxGeometry(0.18 * s, 0.12 * s, 0.72 * s), tanMat);
    curlL.position.set(-0.74 * s, 0.1 * s, 0);
    curlL.rotation.z = -0.45;
    const curlR = curlL.clone();
    curlR.position.x = 0.74 * s;
    curlR.rotation.z = 0.45;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.4 * s, 0.51 * s, 0.42 * s, 14), tanMat);
    crown.position.y = 0.26 * s;
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.48 * s, 0.51 * s, 0.1 * s, 14), strapMat);
    strap.position.y = 0.12 * s;
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 0.12 * s, 0.08 * s), buckleMat);
    buckle.position.set(0, 0.12 * s, 0.49 * s);
    group.add(brim, curlL, curlR, crown, strap, buckle);
  } else if (hat === 'chef') {
    const whiteMat = mat(0xf8fafc, 0.5, 0.02);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.48 * s, 0.47 * s, 0.34 * s, 16), whiteMat);
    base.position.y = 0.16 * s;
    group.add(base);
    const puffCenter = new THREE.Mesh(new THREE.SphereGeometry(0.38 * s, 12, 10), whiteMat);
    puffCenter.position.y = 0.48 * s;
    group.add(puffCenter);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.25 * s, 10, 8), whiteMat);
      puff.position.set(Math.cos(a) * 0.3 * s, 0.42 * s, Math.sin(a) * 0.3 * s);
      group.add(puff);
    }
  } else if (hat === 'cap') {
    const redMat = mat(0xef4444, 0.4, 0.05);
    const whiteMat = mat(0xffffff, 0.45, 0.02);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.56 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      redMat
    );
    dome.position.y = -0.02 * s;
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.48 * s, 0.52 * s, 0.06 * s, 14), redMat);
    visor.scale.set(0.95, 1, 0.85);
    visor.position.set(0, 0.02 * s, 0.46 * s);
    visor.rotation.x = 0.08;
    const patch = new THREE.Mesh(new THREE.CircleGeometry(0.16 * s, 12), whiteMat);
    patch.position.set(0, 0.24 * s, 0.52 * s);
    patch.rotation.x = -0.3;
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.08 * s, 8, 6), whiteMat);
    btn.position.y = 0.54 * s;
    group.add(dome, visor, patch, btn);
  } else if (hat === 'beanie') {
    const knitMat = mat(0x06b6d4, 0.65, 0.02);
    const cuffMat = mat(0x0e7490, 0.65, 0.02);
    const pomMat = mat(0xffd43b, 0.7, 0.02);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.56 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      knitMat
    );
    dome.position.y = 0.01 * s;
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.54 * s, 0.1 * s, 8, 18), cuffMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = 0.02 * s;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.16 * s, 10, 8), pomMat);
    pom.position.y = 0.61 * s;
    group.add(dome, cuff, pom);
  } else if (hat === 'viking') {
    const steelMat = mat(0x64748b, 0.3, 0.6);
    const rimMat = mat(0x94a3b8, 0.25, 0.65);
    const hornMat = mat(0xf8f1dc, 0.45, 0.05);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.56 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      steelMat
    );
    dome.position.y = 0.01 * s;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.55 * s, 0.07 * s, 8, 18), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.02 * s;
    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.13 * s, 0.56 * s, 10), hornMat);
    hornL.position.set(-0.59 * s, 0.28 * s, 0);
    hornL.rotation.z = 0.68;
    const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.13 * s, 0.56 * s, 10), hornMat);
    hornR.position.set(0.59 * s, 0.28 * s, 0);
    hornR.rotation.z = -0.68;
    group.add(dome, rim, hornL, hornR);
  } else if (hat === 'pirate') {
    const darkMat = mat(0x1e293b, 0.45, 0.1);
    const goldMat = mat(0xfbbf24, 0.25, 0.5);
    const whiteMat = mat(0xf8fafc, 0.4, 0.02);
    const frontFlap = new THREE.Mesh(new THREE.BoxGeometry(1.22 * s, 0.46 * s, 0.26 * s), darkMat);
    frontFlap.position.set(0, 0.22 * s, 0.12 * s);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * s, 0.52 * s, 0.34 * s, 12), darkMat);
    dome.position.y = 0.16 * s;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.26 * s, 0.07 * s, 0.3 * s), goldMat);
    trim.position.set(0, 0.45 * s, 0.12 * s);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.12 * s, 10, 8), whiteMat);
    skull.position.set(0, 0.24 * s, 0.26 * s);
    group.add(frontFlap, dome, trim, skull);
  } else if (hat === 'halo') {
    const haloMat = mat(0xffe066, 0.15, 0.3, 0xffb703, 0.65);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46 * s, 0.075 * s, 10, 24), haloMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.42 * s;
    ring.name = 'halo_ring';
    group.add(ring);
  } else if (hat === 'devil_horns') {
    const hornMat = mat(0xdc2626, 0.25, 0.15, 0x7f1d1d, 0.25);
    const hL = new THREE.Mesh(new THREE.ConeGeometry(0.13 * s, 0.52 * s, 10), hornMat);
    hL.position.set(-0.32 * s, 0.22 * s, 0.04 * s);
    hL.rotation.z = 0.38;
    hL.rotation.x = 0.15;
    const hR = new THREE.Mesh(new THREE.ConeGeometry(0.13 * s, 0.52 * s, 10), hornMat);
    hR.position.set(0.32 * s, 0.22 * s, 0.04 * s);
    hR.rotation.z = -0.38;
    hR.rotation.x = 0.15;
    group.add(hL, hR);
  } else if (hat === 'bunny_ears') {
    const whiteMat = mat(0xffffff, 0.45, 0.02);
    const pinkMat = mat(0xf472b6, 0.45, 0.02);
    for (const side of [-1, 1]) {
      const earGroup = new THREE.Group();
      const outer = new THREE.Mesh(new THREE.CapsuleGeometry(0.12 * s, 0.54 * s, 6, 10), whiteMat);
      const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.07 * s, 0.4 * s, 4, 8), pinkMat);
      inner.position.set(0, -0.02 * s, 0.07 * s);
      earGroup.add(outer, inner);
      earGroup.position.set(side * 0.24 * s, 0.44 * s, 0);
      earGroup.rotation.z = -side * 0.16;
      if (side === 1) earGroup.rotation.x = 0.18;
      group.add(earGroup);
    }
  } else if (hat === 'cat_ears') {
    const darkMat = mat(0x27272a, 0.45, 0.05);
    const pinkMat = mat(0xf472b6, 0.45, 0.02);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 0.42 * s, 4), darkMat);
      ear.position.set(side * 0.34 * s, 0.16 * s, 0.02 * s);
      ear.rotation.z = -side * 0.24;
      ear.rotation.y = Math.PI * 0.25;
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.11 * s, 0.26 * s, 4), pinkMat);
      inner.position.set(side * 0.34 * s, 0.14 * s, 0.09 * s);
      inner.rotation.z = -side * 0.24;
      inner.rotation.y = Math.PI * 0.25;
      group.add(ear, inner);
    }
  } else if (hat === 'propeller') {
    const capMat = mat(0x2563eb, 0.45, 0.05);
    const rimMat = mat(0xfacc15, 0.45, 0.05);
    const bladeMat = mat(0xff4757, 0.3, 0.1);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.55 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      capMat
    );
    dome.position.y = 0.0 * s;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.53 * s, 0.07 * s, 8, 18), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.02 * s;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * s, 0.05 * s, 0.22 * s, 8), rimMat);
    stem.position.y = 0.61 * s;
    const blades = new THREE.Group();
    blades.position.y = 0.71 * s;
    blades.name = 'propeller_blades';
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.76 * s, 0.04 * s, 0.14 * s), bladeMat);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 0.04 * s, 0.76 * s), rimMat);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.09 * s, 8, 6), mat(0xffffff, 0.3, 0.2));
    blades.add(b1, b2, hub);
    group.add(dome, rim, stem, blades);
  } else if (hat === 'frog_hat') {
    const greenMat = mat(0x22c55e, 0.45, 0.02);
    const whiteMat = mat(0xffffff, 0.3, 0.02);
    const pupilMat = mat(0x111827, 0.2, 0.1);
    const hood = new THREE.Mesh(
      new THREE.SphereGeometry(0.57 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.54),
      greenMat
    );
    hood.position.y = -0.02 * s;
    group.add(hood);
    for (const side of [-1, 1]) {
      const bump = new THREE.Mesh(new THREE.SphereGeometry(0.18 * s, 12, 10), greenMat);
      bump.position.set(side * 0.3 * s, 0.42 * s, 0.16 * s);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12 * s, 10, 8), whiteMat);
      eye.position.set(side * 0.3 * s, 0.44 * s, 0.28 * s);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.065 * s, 8, 6), pupilMat);
      pupil.position.set(side * 0.3 * s, 0.44 * s, 0.37 * s);
      group.add(bump, eye, pupil);
    }
  } else if (hat === 'sprout') {
    const stemMat = mat(0x16a34a, 0.45, 0.02);
    const leafMat = mat(0x4ade80, 0.35, 0.02, 0x15803d, 0.15);
    const sprout = new THREE.Group();
    sprout.name = 'sprout_top';
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * s, 0.075 * s, 0.44 * s, 8), stemMat);
    stem.position.y = 0.22 * s;
    const leafL = new THREE.Mesh(new THREE.SphereGeometry(0.2 * s, 10, 8), leafMat);
    leafL.scale.set(1.3, 0.38, 0.72);
    leafL.position.set(-0.24 * s, 0.44 * s, 0);
    leafL.rotation.z = 0.42;
    const leafR = new THREE.Mesh(new THREE.SphereGeometry(0.2 * s, 10, 8), leafMat);
    leafR.scale.set(1.3, 0.38, 0.72);
    leafR.position.set(0.24 * s, 0.44 * s, 0);
    leafR.rotation.z = -0.42;
    sprout.add(stem, leafL, leafR);
    group.add(sprout);
  } else if (hat === 'astronaut') {
    const whiteMat = mat(0xf1f5f9, 0.3, 0.15);
    const visorMat = mat(0xf59e0b, 0.12, 0.85, 0x78350f, 0.25);
    const cyanMat = mat(0x38bdf8, 0.2, 0.3, 0x0284c7, 0.45);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.58 * s, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6),
      whiteMat
    );
    dome.position.y = -0.04 * s;
    const visor = new THREE.Mesh(
      new THREE.SphereGeometry(
        0.5 * s,
        14,
        10,
        -Math.PI * 0.38,
        Math.PI * 0.76,
        Math.PI * 0.18,
        Math.PI * 0.36
      ),
      visorMat
    );
    visor.position.set(0, 0.02 * s, 0.15 * s);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * s, 0.03 * s, 0.32 * s, 6), whiteMat);
    ant.position.set(0.31 * s, 0.6 * s, -0.05 * s);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.08 * s, 8, 6), cyanMat);
    tip.position.set(0.31 * s, 0.78 * s, -0.05 * s);
    group.add(dome, visor, ant, tip);
  } else if (hat === 'sombrero') {
    const strawMat = mat(0xfacc15, 0.6, 0.02);
    const redMat = mat(0xef4444, 0.45, 0.05);
    const tealMat = mat(0x14b8a6, 0.45, 0.05);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.92 * s, 0.96 * s, 0.08 * s, 20), strawMat);
    brim.position.y = 0.04 * s;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.92 * s, 0.055 * s, 8, 22), redMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.05 * s;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * s, 0.5 * s, 0.46 * s, 14), strawMat);
    crown.position.y = 0.28 * s;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.46 * s, 0.055 * s, 8, 16), tealMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.14 * s;
    group.add(brim, rim, crown, band);
  } else if (hat === 'crown_mini') {
    const silverMat = mat(0xe2e8f0, 0.2, 0.7);
    const gemMat = mat(0xa855f7, 0.15, 0.2, 0x6b21a8, 0.4);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.43 * s, 0.41 * s, 0.17 * s, 14), silverMat);
    band.position.y = 0.08 * s;
    group.add(band);
    for (let i = 0; i < 3; i++) {
      const angle = (i - 1) * 0.65;
      const h = i === 1 ? 0.34 * s : 0.24 * s;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.09 * s, h, 6), silverMat);
      spire.position.set(Math.sin(angle) * 0.38 * s, 0.16 * s + h * 0.5, Math.cos(angle) * 0.38 * s);
      group.add(spire);
    }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.1 * s, 0), gemMat);
    gem.position.set(0, 0.26 * s, 0.41 * s);
    group.add(gem);
  } else if (hat === 'traffic_cone') {
    const orangeMat = mat(0xff6b00, 0.35, 0.05, 0x6b2800, 0.12);
    const whiteMat = mat(0xf8fafc, 0.25, 0.1, 0xffffff, 0.12);
    const baseMat = mat(0x1e293b, 0.55, 0.05);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.9 * s, 0.09 * s, 0.9 * s), baseMat);
    base.position.y = 0.04 * s;
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.1 * s, 0.43 * s, 0.9 * s, 16), orangeMat);
    cone.position.y = 0.51 * s;
    const stripeLow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.31 * s, 0.365 * s, 0.14 * s, 16),
      whiteMat
    );
    stripeLow.position.y = 0.34 * s;
    const stripeHigh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.205 * s, 0.26 * s, 0.14 * s, 16),
      whiteMat
    );
    stripeHigh.position.y = 0.62 * s;
    group.add(base, cone, stripeLow, stripeHigh);
  } else if (hat === 'mushroom') {
    const redMat = mat(0xe11d48, 0.4, 0.02, 0x4c0519, 0.1);
    const creamMat = mat(0xfef3c7, 0.55, 0.02);
    const spotMat = mat(0xffffff, 0.45, 0.02);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.76 * s, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      redMat
    );
    cap.scale.set(1, 0.72, 1);
    cap.position.y = 0.0 * s;
    const gills = new THREE.Mesh(new THREE.CylinderGeometry(0.72 * s, 0.52 * s, 0.08 * s, 18), creamMat);
    gills.position.y = 0.02 * s;
    group.add(cap, gills);
    const spotCoords: ReadonlyArray<[number, number, number, number]> = [
      [0, 0.52, 0.06, 0.15],
      [0.44, 0.34, 0.34, 0.13],
      [-0.46, 0.32, 0.3, 0.12],
      [0.48, 0.3, -0.34, 0.13],
      [-0.42, 0.36, -0.36, 0.14],
      [0.04, 0.28, 0.62, 0.11],
      [-0.06, 0.26, -0.62, 0.11],
    ];
    for (const [sx, sy, sz, sr] of spotCoords) {
      const spot = new THREE.Mesh(new THREE.SphereGeometry(sr * s, 10, 8), spotMat);
      spot.scale.set(1, 0.65, 1);
      spot.position.set(sx * s, sy * s, sz * s);
      group.add(spot);
    }
  } else if (hat === 'ducky') {
    const duck = new THREE.Group();
    duck.name = 'ducky_top';
    const yellowMat = mat(0xfacc15, 0.28, 0.05, 0x713f12, 0.08);
    const orangeMat = mat(0xf97316, 0.35, 0.05);
    const eyeMat = mat(0x111827, 0.15, 0.2);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.38 * s, 14, 12), yellowMat);
    body.scale.set(0.95, 0.74, 1.2);
    body.position.set(0, 0.24 * s, -0.04 * s);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25 * s, 14, 12), yellowMat);
    head.position.set(0, 0.52 * s, 0.22 * s);
    const bill = new THREE.Mesh(new THREE.ConeGeometry(0.11 * s, 0.22 * s, 10), orangeMat);
    bill.rotation.x = Math.PI / 2;
    bill.scale.set(1.2, 1, 0.55);
    bill.position.set(0, 0.49 * s, 0.5 * s);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.13 * s, 0.24 * s, 8), yellowMat);
    tail.rotation.x = -0.95;
    tail.position.set(0, 0.38 * s, -0.48 * s);
    duck.add(body, head, bill, tail);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.SphereGeometry(0.18 * s, 10, 8), yellowMat);
      wing.scale.set(0.45, 0.72, 1.2);
      wing.position.set(side * 0.36 * s, 0.26 * s, -0.06 * s);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.048 * s, 8, 6), eyeMat);
      eye.position.set(side * 0.14 * s, 0.58 * s, 0.41 * s);
      duck.add(wing, eye);
    }
    group.add(duck);
  } else if (hat === 'fried_egg') {
    const whiteMat = mat(0xffffff, 0.22, 0.02);
    const yolkMat = mat(0xffa502, 0.16, 0.05, 0xb45309, 0.18);
    const whiteDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.58 * s, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.44),
      whiteMat
    );
    whiteDome.scale.set(1.06, 0.64, 1.08);
    whiteDome.position.y = 0.02 * s;
    group.add(whiteDome);
    const lobeAngles = [0.2, 1.4, 2.5, 3.8, 5.1];
    for (let i = 0; i < lobeAngles.length; i++) {
      const a = lobeAngles[i];
      const r = (i % 2 === 0 ? 0.5 : 0.44) * s;
      const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.22 * s, 10, 8), whiteMat);
      lobe.scale.set(1.15, 0.34, 1.15);
      lobe.position.set(Math.cos(a) * r, 0.12 * s, Math.sin(a) * r);
      group.add(lobe);
    }
    const yolk = new THREE.Mesh(new THREE.SphereGeometry(0.25 * s, 14, 12), yolkMat);
    yolk.scale.set(1, 0.56, 1);
    yolk.position.set(0.04 * s, 0.39 * s, 0.04 * s);
    group.add(yolk);
  } else if (hat === 'sushi') {
    const riceMat = mat(0xf8fafc, 0.65, 0.02);
    const salmonMat = mat(0xff6b4a, 0.28, 0.05);
    const stripeMat = mat(0xffd6c9, 0.35, 0.02);
    const noriMat = mat(0x14261c, 0.55, 0.02);
    const rice = new THREE.Mesh(new THREE.CapsuleGeometry(0.24 * s, 0.46 * s, 8, 12), riceMat);
    rice.rotation.x = Math.PI / 2;
    rice.scale.set(1.15, 1, 0.78);
    rice.position.y = 0.2 * s;
    const salmon = new THREE.Mesh(new THREE.BoxGeometry(0.6 * s, 0.14 * s, 0.94 * s), salmonMat);
    salmon.position.y = 0.38 * s;
    const nori = new THREE.Mesh(new THREE.BoxGeometry(0.66 * s, 0.42 * s, 0.22 * s), noriMat);
    nori.position.y = 0.26 * s;
    group.add(rice, salmon, nori);
    for (const zOff of [-0.3, 0.3]) {
      const fatLine = new THREE.Mesh(new THREE.BoxGeometry(0.62 * s, 0.03 * s, 0.06 * s), stripeMat);
      fatLine.position.set(0, 0.44 * s, zOff * s);
      fatLine.rotation.y = 0.25;
      group.add(fatLine);
    }
  } else if (hat === 'plunger') {
    const tilt = new THREE.Group();
    tilt.rotation.z = -0.14;
    const rubberMat = mat(0xb91c1c, 0.35, 0.05);
    const woodMat = mat(0xc88a4b, 0.6, 0.02);
    const cup = new THREE.Mesh(
      new THREE.SphereGeometry(0.46 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      rubberMat
    );
    cup.position.y = -0.02 * s;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.45 * s, 0.065 * s, 8, 18), rubberMat);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = 0.01 * s;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.062 * s, 0.072 * s, 0.92 * s, 10), woodMat);
    handle.position.y = 0.86 * s;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.072 * s, 10, 8), woodMat);
    tip.position.y = 1.32 * s;
    tilt.add(cup, lip, handle, tip);
    group.add(tilt);
  } else if (hat === 'graduation') {
    const blackMat = mat(0x181b28, 0.45, 0.08);
    const goldMat = mat(0xfbbf24, 0.25, 0.55, 0x78350f, 0.2);
    const capBase = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * s, 0.5 * s, 0.26 * s, 16), blackMat);
    capBase.position.y = 0.14 * s;
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.04 * s, 0.07 * s, 1.04 * s), blackMat);
    board.rotation.y = Math.PI / 4;
    board.position.y = 0.31 * s;
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.075 * s, 10, 8), goldMat);
    btn.position.y = 0.37 * s;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.022 * s, 0.022 * s, 0.72 * s, 6), goldMat);
    cord.rotation.z = Math.PI / 2;
    cord.position.set(0.36 * s, 0.35 * s, 0);
    const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.022 * s, 0.022 * s, 0.34 * s, 6), goldMat);
    drop.position.set(0.72 * s, 0.18 * s, 0);
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.085 * s, 0.2 * s, 8), goldMat);
    tassel.position.set(0.72 * s, -0.02 * s, 0);
    group.add(capBase, board, btn, cord, drop, tassel);
  } else if (hat === 'knight') {
    const steelMat = mat(0x94a3b8, 0.22, 0.78);
    const darkSteelMat = mat(0x334155, 0.3, 0.65);
    const plumeMat = mat(0xe11d48, 0.45, 0.05, 0x4c0519, 0.15);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.57 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      steelMat
    );
    dome.position.y = 0.0 * s;
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.59 * s, 0.57 * s, 0.2 * s, 16, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
      steelMat
    );
    visor.position.y = 0.12 * s;
    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.56 * s, 0.055 * s, 0.08 * s), darkSteelMat);
    slit.position.set(0, 0.12 * s, 0.56 * s);
    group.add(dome, visor, slit);
    for (let i = 0; i < 6; i++) {
      const tNorm = i / 5;
      const ang = -0.35 + tNorm * 1.65;
      const puff = new THREE.Mesh(new THREE.SphereGeometry((0.16 - tNorm * 0.03) * s, 10, 8), plumeMat);
      puff.scale.set(0.65, 1.1, 1.35);
      puff.position.set(0, Math.cos(ang) * 0.72 * s + 0.08 * s, -Math.sin(ang) * 0.68 * s + 0.1 * s);
      group.add(puff);
    }
  } else if (hat === 'samurai') {
    const lacquerMat = mat(0x111827, 0.24, 0.35);
    const redMat = mat(0xb91c1c, 0.35, 0.2);
    const goldMat = mat(0xfbbf24, 0.2, 0.75, 0x78350f, 0.2);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.57 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.54),
      lacquerMat
    );
    dome.position.y = 0.02 * s;
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.57 * s, 0.76 * s, 0.22 * s, 18, 1, false, Math.PI * 0.42, Math.PI * 1.16),
      redMat
    );
    skirt.position.y = 0.0 * s;
    const sunDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * s, 0.14 * s, 0.06 * s, 12), goldMat);
    sunDisc.rotation.x = Math.PI / 2;
    sunDisc.position.set(0, 0.32 * s, 0.54 * s);
    group.add(dome, skirt, sunDisc);
    for (const side of [-1, 1]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 0.68 * s, 0.05 * s), goldMat);
      blade.position.set(side * 0.34 * s, 0.58 * s, 0.5 * s);
      blade.rotation.z = -side * 0.62;
      group.add(blade);
    }
  } else if (hat === 'antenna') {
    const antGroup = new THREE.Group();
    antGroup.name = 'antenna_top';
    const stalkMat = mat(0x65a30d, 0.4, 0.05);
    const orbMat = mat(0xbef264, 0.18, 0.15, 0x84cc16, 0.6);
    for (const side of [-1, 1]) {
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.036 * s, 0.052 * s, 0.56 * s, 8), stalkMat);
      stalk.position.set(side * 0.26 * s, 0.28 * s, 0.04 * s);
      stalk.rotation.z = -side * 0.28;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.135 * s, 12, 10), orbMat);
      orb.position.set(side * 0.35 * s, 0.58 * s, 0.04 * s);
      antGroup.add(stalk, orb);
    }
    group.add(antGroup);
  } else if (hat === 'unicorn') {
    const hornMat = mat(0xfde047, 0.2, 0.45, 0xf59e0b, 0.25);
    const ringMat = mat(0xf472b6, 0.25, 0.3);
    const whiteMat = mat(0xffffff, 0.4, 0.02);
    const pinkMat = mat(0xf472b6, 0.4, 0.02);
    const cyanMat = mat(0x38bdf8, 0.35, 0.05);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14 * s, 0.86 * s, 12), hornMat);
    horn.position.set(0, 0.42 * s, 0.22 * s);
    horn.rotation.x = 0.24;
    group.add(horn);
    for (let i = 0; i < 3; i++) {
      const r = (0.12 - i * 0.028) * s;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025 * s, 6, 12), ringMat);
      ring.rotation.x = Math.PI / 2 + 0.24;
      ring.position.set(0, (0.2 + i * 0.18) * s, (0.16 + i * 0.045) * s);
      group.add(ring);
    }
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.15 * s, 0.36 * s, 4), whiteMat);
      ear.position.set(side * 0.36 * s, 0.18 * s, 0.02 * s);
      ear.rotation.z = -side * 0.3;
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.085 * s, 0.22 * s, 4), pinkMat);
      inner.position.set(side * 0.36 * s, 0.16 * s, 0.08 * s);
      inner.rotation.z = -side * 0.3;
      group.add(ear, inner);
    }
    const flowers: ReadonlyArray<[number, number, THREE.Material]> = [
      [-0.22, 0.3, pinkMat],
      [0.22, 0.3, cyanMat],
      [0, 0.36, hornMat],
    ];
    for (const [fx, fz, fMat] of flowers) {
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.095 * s, 8, 6), fMat);
      fl.position.set(fx * s, 0.12 * s, fz * s);
      group.add(fl);
    }
  } else if (hat === 'shark_fin') {
    const finMat = mat(0x475569, 0.32, 0.15);
    const trimMat = mat(0xe2e8f0, 0.4, 0.05);
    const finShape = new THREE.Shape();
    finShape.moveTo(-0.36 * s, 0);
    finShape.quadraticCurveTo(-0.08 * s, 0.68 * s, 0.42 * s, 0.84 * s);
    finShape.quadraticCurveTo(0.16 * s, 0.42 * s, 0.26 * s, 0);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.12 * s,
      bevelEnabled: true,
      bevelThickness: 0.03 * s,
      bevelSize: 0.025 * s,
      bevelSegments: 2,
    });
    finGeo.translate(0, 0, -0.06 * s);
    finGeo.rotateY(Math.PI / 2);
    const fin = new THREE.Mesh(finGeo, finMat);
    fin.position.set(0, -0.02 * s, 0.04 * s);
    const baseBand = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * s, 0.32 * s, 0.08 * s, 12), trimMat);
    baseBand.scale.set(0.55, 1, 1.35);
    baseBand.position.y = 0.02 * s;
    group.add(fin, baseBand);
  } else if (hat === 'cake') {
    const spongeMat = mat(0xfde68a, 0.55, 0.02);
    const icingMat = mat(0xf472b6, 0.35, 0.02);
    const candleMat = mat(0x38bdf8, 0.35, 0.05);
    const flameMat = mat(0xffd43b, 0.1, 0.05, 0xff9f1c, 0.85);
    const cakeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.46 * s, 0.48 * s, 0.34 * s, 18), spongeMat);
    cakeBody.position.y = 0.18 * s;
    const icing = new THREE.Mesh(new THREE.CylinderGeometry(0.48 * s, 0.49 * s, 0.13 * s, 18), icingMat);
    icing.position.y = 0.34 * s;
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * s, 0.055 * s, 0.3 * s, 10), candleMat);
    candle.position.y = 0.54 * s;
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.075 * s, 0.18 * s, 8), flameMat);
    flame.position.y = 0.77 * s;
    flame.name = 'cake_flame';
    group.add(cakeBody, icing, candle, flame);
    const sprinkleColors = [0x38bdf8, 0xfacc15, 0x4ade80, 0xffffff, 0xa855f7, 0xfb7185];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const sp = new THREE.Mesh(
        new THREE.SphereGeometry(0.065 * s, 8, 6),
        mat(sprinkleColors[i], 0.3, 0.05)
      );
      sp.position.set(Math.cos(a) * 0.34 * s, 0.42 * s, Math.sin(a) * 0.34 * s);
      group.add(sp);
    }
  } else if (hat === 'headphones') {
    const bandMat = mat(0x181b28, 0.35, 0.25);
    const padMat = mat(0x334155, 0.55, 0.05);
    const ledMat = mat(0x22d3ee, 0.15, 0.2, 0x06b6d4, 0.85);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.6 * s, 0.075 * s, 10, 24, Math.PI), bandMat);
    arch.position.y = -0.1 * s;
    group.add(arch);
    for (const side of [-1, 1]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * s, 0.22 * s, 0.16 * s, 14), bandMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side * 0.6 * s, -0.1 * s, 0);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * s, 0.2 * s, 0.07 * s, 14), padMat);
      pad.rotation.z = Math.PI / 2;
      pad.position.set(side * 0.52 * s, -0.1 * s, 0);
      const led = new THREE.Mesh(new THREE.TorusGeometry(0.15 * s, 0.03 * s, 8, 16), ledMat);
      led.rotation.y = Math.PI / 2;
      led.position.set(side * 0.69 * s, -0.1 * s, 0);
      group.add(cup, pad, led);
    }
  } else if (hat === 'cactus') {
    const potMat = mat(0xc25934, 0.65, 0.02);
    const soilMat = mat(0x3f2a1d, 0.85, 0.0);
    const greenMat = mat(0x16a34a, 0.45, 0.02);
    const flowerMat = mat(0xec4899, 0.3, 0.05, 0x9d174d, 0.2);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.38 * s, 0.28 * s, 0.26 * s, 14), potMat);
    pot.position.y = 0.13 * s;
    const potRim = new THREE.Mesh(new THREE.TorusGeometry(0.38 * s, 0.05 * s, 8, 16), potMat);
    potRim.rotation.x = Math.PI / 2;
    potRim.position.y = 0.24 * s;
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.34 * s, 0.34 * s, 0.04 * s, 12), soilMat);
    soil.position.y = 0.24 * s;
    const trunk = new THREE.Mesh(new THREE.CapsuleGeometry(0.145 * s, 0.36 * s, 6, 10), greenMat);
    trunk.position.y = 0.46 * s;
    const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.08 * s, 0.18 * s, 6, 8), greenMat);
    armL.position.set(-0.22 * s, 0.48 * s, 0);
    armL.rotation.z = 0.45;
    const armR = new THREE.Mesh(new THREE.CapsuleGeometry(0.08 * s, 0.16 * s, 6, 8), greenMat);
    armR.position.set(0.22 * s, 0.42 * s, 0);
    armR.rotation.z = -0.45;
    const blossom = new THREE.Mesh(new THREE.SphereGeometry(0.12 * s, 10, 8), flowerMat);
    blossom.scale.set(1.2, 0.72, 1.2);
    blossom.position.y = 0.77 * s;
    group.add(pot, potRim, soil, trunk, armL, armR, blossom);
  } else if (hat === 'ufo') {
    const ufo = new THREE.Group();
    ufo.name = 'ufo_top';
    ufo.position.y = 0.42 * s;
    const metalMat = mat(0xcbd5e1, 0.2, 0.8);
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 0.55,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.84,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
    });
    const saucerTop = new THREE.Mesh(new THREE.CylinderGeometry(0.32 * s, 0.66 * s, 0.14 * s, 20), metalMat);
    saucerTop.position.y = 0.06 * s;
    const saucerBot = new THREE.Mesh(new THREE.CylinderGeometry(0.66 * s, 0.28 * s, 0.1 * s, 20), metalMat);
    saucerBot.position.y = -0.06 * s;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.28 * s, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      glassMat
    );
    dome.position.y = 0.11 * s;
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.34 * s, 0.42 * s, 14, 1, true), beamMat);
    beam.position.y = -0.26 * s;
    ufo.add(saucerTop, saucerBot, dome, beam);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bulbMat = mat(i % 2 === 0 ? 0x38bdf8 : 0xf472b6, 0.15, 0.1, i % 2 === 0 ? 0x0284c7 : 0xdb2777, 0.85);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.065 * s, 8, 6), bulbMat);
      bulb.position.set(Math.cos(a) * 0.56 * s, 0.0 * s, Math.sin(a) * 0.56 * s);
      ufo.add(bulb);
    }
    group.add(ufo);
  }

  return group;
}

/**
 * Vertical offset (in player-scale units) relative to the slime's top crown node so hats sit
 * snugly worn on the slime's rounded dome instead of floating above the apex.
 */
export function getHatAnchorOffsetY(hat: CharacterHatType): number {
  switch (hat) {
    case 'cap':
    case 'beanie':
    case 'viking':
    case 'propeller':
    case 'frog_hat':
    case 'astronaut':
    case 'knight':
    case 'samurai':
      return -0.125;
    case 'fried_egg':
      return -0.12;
    case 'mushroom':
      return -0.115;
    case 'plunger':
      return -0.11;
    case 'cat_ears':
    case 'devil_horns':
    case 'bunny_ears':
    case 'graduation':
    case 'antenna':
    case 'unicorn':
      return -0.105;
    case 'shark_fin':
    case 'headphones':
      return -0.1;
    case 'top_hat':
    case 'party_hat':
    case 'wizard':
    case 'cowboy':
    case 'chef':
    case 'pirate':
    case 'sombrero':
    case 'crown_mini':
    case 'traffic_cone':
    case 'cake':
    case 'cactus':
      return -0.095;
    case 'ducky':
    case 'sushi':
      return -0.09;
    case 'sprout':
      return -0.08;
    case 'boss':
      return -0.075;
    case 'crown':
      return -0.035;
    case 'parkour_crown':
      return -0.055;
    case 'soccer_cap':
      return -0.145;
    case 'halo':
    case 'ufo':
      return -0.03;
    case 'bomb':
    case 'ball':
    case 'zombie':
      return -0.015;
    default:
      return 0;
  }
}

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
}
