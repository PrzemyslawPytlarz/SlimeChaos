import * as THREE from 'three';
import { CosmeticHatId, EyeStyleId, sanitizeEyeStyleId } from '../core/cosmetics';
import { localizeInRoundText } from '../core/gameTextI18n';
import { getLanguage } from '../core/i18n';
import {
  buildHatMesh3D,
  buildHeldItemMesh3D,
  CharacterHatType,
  disposeObject3D,
  getHatAnchorOffsetY,
  HeldItemType,
  isHeldModeItem,
  ModeHatType,
} from './HatMeshFactory';
import { NORMAL_CHARACTER_SCALE } from './PlayerStats';

export type { CharacterHatType, HeldItemType, ModeHatType };

const BASE_FOOT_Y = -0.5;

export interface SoftbodyNodeHit {
  x: number;
  y: number;
  z: number;
  hit: boolean;
  nx: number;
  ny: number;
  nz: number;
}

export type SoftbodyWorldResolver = (
  wx: number,
  wy: number,
  wz: number,
  rad: number
) => SoftbodyNodeHit;

export interface RivalColliderSnapshot {
  x: number;
  y: number;
  z: number;
  radius: number;
  halfHeight: number;
}

interface SoftNode3D {
  // Rest position in local character coordinates (facing +Z, foot at BASE_FOOT_Y)
  restX: number;
  restY: number;
  restZ: number;
  // Live physics position & velocity in WORLD space!
  wx: number;
  wy: number;
  wz: number;
  vx: number;
  vy: number;
  vz: number;
  isBottom: boolean;
  isTop: boolean;
  ringAngle: number;
}

interface SpringLink {
  a: number;
  b: number;
  restLen: number;
  stiffness: number;
}

/**
 * True 3D Volumetric Pressure-Preserving Softbody Slime:
 * - 14 physical 3D mass-spring nodes (6 lower ring + 6 upper ring + crown + belly)
 *   interconnected by structural + shear + cross-bracing springs and internal 3D
 *   volume-conservation pressure!
 * - EVERY single node physically collides in 3D against ALL arena walls, floors,
 *   steps, pushable crates, pinball bumpers, moving platforms, AND rival player hitboxes!
 *   -> Squishes flat against crates/walls/rivals, bulges outward naturally to preserve
 *      volume, droops over ledges under gravity, stretches on jump, pancakes & wobbles on land!
 * - High-res IcosahedronGeometry(1, 3) smoothly skinned via precomputed 4-nearest RBF
 *   weights + synchronized dark cartoon outline + glossy translucent jelly material +
 *   blinking eyes riding live on the front softbody surface!
 */
export class CharacterMesh {
  public readonly root: THREE.Group;
  private readonly softbodyMesh: THREE.Mesh;
  private readonly outlineMesh: THREE.Mesh;
  private readonly skinGeometry: THREE.BufferGeometry;
  private readonly outlineGeometry: THREE.BufferGeometry;
  private readonly softbodyMaterial: THREE.MeshPhysicalMaterial;
  private readonly outlineMaterial: THREE.MeshBasicMaterial;

  private readonly coreMesh: THREE.Mesh;
  private readonly coreMaterial: THREE.MeshStandardMaterial;

  // Precomputed smooth skinning tables (each vertex blends its 4 nearest 3D softbody nodes!)
  private readonly vertCount: number;
  private readonly vertRestLocal: Float32Array;
  private readonly bindIndices: Uint8Array;
  private readonly bindWeights: Float32Array;

  // 14 physical 3D softbody nodes & spring network
  private readonly nodes: SoftNode3D[] = [];
  private readonly springs: SpringLink[] = [];
  private readonly restVolumeMetric: number;

  private readonly faceGroup: THREE.Group;
  private eyeStyle: EyeStyleId = 'classic';
  private eyeBlinkTargets: THREE.Group[] = [];
  private pupilTargets: Array<{ obj: THREE.Object3D; baseX: number; baseY: number; baseZ: number }> = [];
  private dizzySpinTargets: THREE.Object3D[] = [];
  private visorScannerMesh: THREE.Object3D | null = null;
  private readonly hatAnchor: THREE.Group;
  private readonly handAnchor: THREE.Group;

  private readonly bubbleMesh: THREE.Mesh;
  private readonly contactShadow: THREE.Mesh;
  private readonly teamRingGroup: THREE.Group;
  private readonly teamRingMat: THREE.MeshBasicMaterial;
  private readonly teamRingOuterMat: THREE.MeshBasicMaterial;
  private teamColorHex: number | null = null;

  private readonly nametagSprite: THREE.Sprite;
  private readonly nametagCanvas: HTMLCanvasElement | null;
  private readonly nametagTexture: THREE.CanvasTexture | null;

  private baseColorHex: number;
  private currentTintHex: number | null = null;
  private currentBubbleColorHex = 0x38e8ff;
  private currentTag: string | null = null;
  private lastTagRenderKey = '';
  private currentHat: CharacterHatType = 'none';
  private cosmeticHat: CosmeticHatId = 'none';
  private modeHat: ModeHatType = 'none';
  private hatObject: THREE.Object3D | null = null;
  private currentHeldItem: HeldItemType = 'none';
  private heldObject: THREE.Object3D | null = null;
  private currentScale = 1.0;
  private baseOpacityMultiplier = 1.0;
  private entityVisible = true;

  private initializedWorld = false;
  private lastWorldX = 0;
  private lastWorldZ = 0;
  private crawlPhase = Math.random() * Math.PI * 2;
  private idlePhase = Math.random() * Math.PI * 2;
  private blinkTimer = 1.8 + Math.random() * 2.5;
  private blinkDuration = 0;
  private surpriseTimer = 0;

  constructor(_name: string, colorHex: number, _colorCss: string) {
    this.baseColorHex = colorHex;
    this.root = new THREE.Group();

    const s = NORMAL_CHARACTER_SCALE;
    // Exact 1:1 match to Rapier3D slime collider (y in [-0.50, +0.46], belly radius ~0.46m vs collider 0.43m)
    const bodyHeight = 1.6 * s; // 0.96m tall
    const centerY = BASE_FOOT_Y + bodyHeight * 0.48;

    // 1. Build 14 physical 3D softbody nodes matched tightly to the Rapier collider:
    //    - 0..5: 6 lower belly/skirt nodes
    //    - 6..11: 6 upper shoulder nodes
    //    - 12: top crown node
    //    - 13: bottom center belly node
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const r = 0.74 * s; // 0.444m radius (tight 1:1 cushion around 0.43m hitbox)
      this.nodes.push({
        restX: Math.sin(ang) * r,
        restY: BASE_FOOT_Y + 0.24 * s,
        restZ: Math.cos(ang) * r,
        wx: 0,
        wy: 0,
        wz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        isBottom: true,
        isTop: false,
        ringAngle: ang,
      });
    }
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const r = 0.64 * s; // 0.384m upper dome radius
      this.nodes.push({
        restX: Math.sin(ang) * r,
        restY: BASE_FOOT_Y + 1.04 * s,
        restZ: Math.cos(ang) * r,
        wx: 0,
        wy: 0,
        wz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        isBottom: false,
        isTop: false,
        ringAngle: ang,
      });
    }
    // 12: Crown
    this.nodes.push({
      restX: 0,
      restY: BASE_FOOT_Y + bodyHeight,
      restZ: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      isBottom: false,
      isTop: true,
      ringAngle: 0,
    });
    // 13: Bottom center
    this.nodes.push({
      restX: 0,
      restY: BASE_FOOT_Y + 0.1 * s,
      restZ: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      isBottom: true,
      isTop: false,
      ringAngle: 0,
    });

    // Build structural + shear + cross-bracing 3D softbody spring network
    const addSpring = (a: number, b: number, stiffness: number) => {
      const na = this.nodes[a];
      const nb = this.nodes[b];
      const restLen = Math.hypot(nb.restX - na.restX, nb.restY - na.restY, nb.restZ - na.restZ);
      this.springs.push({ a, b, restLen, stiffness });
    };

    for (let i = 0; i < 6; i++) {
      const next = (i + 1) % 6;
      const opp = (i + 3) % 6;
      // Lower ring & upper ring perimeter springs
      addSpring(i, next, 78);
      addSpring(6 + i, 6 + next, 78);
      // Shear struts connecting lower ring to upper ring
      addSpring(i, 6 + i, 72);
      addSpring(next, 6 + i, 72);
      // Connect to crown (12) and bottom belly (13)
      addSpring(6 + i, 12, 82);
      addSpring(i, 13, 82);
      // Internal cross-bracing springs (keep jelly plump & prevent inversion!)
      if (i < 3) {
        addSpring(i, opp, 46);
        addSpring(6 + i, 6 + opp, 46);
      }
    }
    // Vertical spine spring between belly (13) and crown (12)
    addSpring(13, 12, 55);

    // Precompute rest volume metric (average radial distance from center) for true 3D volume conservation!
    let restRadSum = 0;
    for (const n of this.nodes) {
      restRadSum += Math.hypot(n.restX, n.restY - centerY, n.restZ);
    }
    this.restVolumeMetric = restRadSum / this.nodes.length;

    // 2. Build smooth high-res 3D volumetric softbody skin (IcosahedronGeometry(1, 3) -> zero pole pinching!)
    const rawGeo = new THREE.IcosahedronGeometry(1.0, 3);
    const posAttr = rawGeo.attributes.position as THREE.BufferAttribute;
    this.vertCount = posAttr.count;
    this.vertRestLocal = new Float32Array(this.vertCount * 3);
    this.bindIndices = new Uint8Array(this.vertCount * 4);
    this.bindWeights = new Float32Array(this.vertCount * 4);

    for (let v = 0; v < this.vertCount; v++) {
      const ux = posAttr.getX(v);
      const uy = posAttr.getY(v);
      const uz = posAttr.getZ(v);

      // Plump softbody jelly mound matched 1:1 to collider radius (0.45m belly vs 0.43m core)
      const h = (uy + 1) * 0.5;
      const bottomFlare = 0.1 * Math.exp(-Math.pow((h - 0.16) / 0.19, 2));
      const rad = (0.76 * (1 - 0.22 * Math.pow(h, 1.55)) + bottomFlare) * s;
      const rx = ux * rad;
      const rz = uz * rad;
      const ry = BASE_FOOT_Y + Math.pow(h, 0.84) * bodyHeight;

      this.vertRestLocal[v * 3] = rx;
      this.vertRestLocal[v * 3 + 1] = ry;
      this.vertRestLocal[v * 3 + 2] = rz;
      posAttr.setXYZ(v, rx, ry, rz);

      // Bind vertex smoothly to its 4 nearest 3D softbody nodes via smooth RBF inverse-distance weights!
      const dists = this.nodes.map((n, idx) => ({
        idx,
        d2:
          (rx - n.restX) * (rx - n.restX) +
          (ry - n.restY) * (ry - n.restY) +
          (rz - n.restZ) * (rz - n.restZ),
      }));
      dists.sort((a, b) => a.d2 - b.d2);

      let wSum = 0;
      const sigma2 = 0.24 * s * s;
      for (let k = 0; k < 4; k++) {
        const w = Math.exp(-dists[k].d2 / sigma2) + 0.001;
        this.bindIndices[v * 4 + k] = dists[k].idx;
        this.bindWeights[v * 4 + k] = w;
        wSum += w;
      }
      for (let k = 0; k < 4; k++) {
        this.bindWeights[v * 4 + k] /= wSum;
      }
    }
    rawGeo.computeVertexNormals();
    this.skinGeometry = rawGeo;
    this.outlineGeometry = rawGeo.clone();

    // Glossy translucent soft-body jelly material (real 3D lighting + shadows!)
    this.softbodyMaterial = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.16,
      roughness: 0.11,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.87,
    });
    this.softbodyMesh = new THREE.Mesh(this.skinGeometry, this.softbodyMaterial);
    this.softbodyMesh.castShadow = true;
    this.softbodyMesh.receiveShadow = true;
    this.softbodyMesh.frustumCulled = false;

    // Synchronized crisp cartoon outline deforming with every single 3D hitbox squish!
    this.outlineMaterial = new THREE.MeshBasicMaterial({
      color: 0x151828,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.92,
    });
    this.outlineMesh = new THREE.Mesh(this.outlineGeometry, this.outlineMaterial);
    this.outlineMesh.frustumCulled = false;

    // Dense inner soft jelly core floating naturally inside the translucent 3D body
    const coreColor = new THREE.Color(colorHex).multiplyScalar(0.56);
    this.coreMaterial = new THREE.MeshStandardMaterial({
      color: coreColor,
      emissive: colorHex,
      emissiveIntensity: 0.24,
      roughness: 0.3,
      transparent: true,
      opacity: 0.85,
    });
    const coreGeo = new THREE.SphereGeometry(0.36 * s, 14, 12);
    coreGeo.scale(1.12, 0.9, 1.12);
    this.coreMesh = new THREE.Mesh(coreGeo, this.coreMaterial);

    // 3. Expressive 3D Eyes riding live on the front 3D softbody surface!
    this.faceGroup = new THREE.Group();
    this.root.add(this.faceGroup);
    this.rebuildFaceEyes();

    // Hat anchor cleanly on top of the live Crown Node (node 12)
    this.hatAnchor = new THREE.Group();
    this.root.add(this.hatAnchor);

    // Right-hand held item anchor (Dodgeball, Hot Potato bomb, etc.) beside the slime's right flank
    this.handAnchor = new THREE.Group();
    this.root.add(this.handAnchor);

    // Translucent Bubble Shield sphere
    const bubbleGeo = new THREE.SphereGeometry(1.1 * s, 20, 16);
    const bubbleMat = new THREE.MeshStandardMaterial({
      color: 0x38e8ff,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.34,
      roughness: 0.1,
      depthWrite: false,
    });
    this.bubbleMesh = new THREE.Mesh(bubbleGeo, bubbleMat);
    this.bubbleMesh.position.y = BASE_FOOT_Y + 0.8 * s;
    this.bubbleMesh.visible = false;
    this.root.add(this.bubbleMesh);

    // Ground contact shadow disc matched to slime footprint
    const shadowGeo = new THREE.CircleGeometry(0.86 * s, 26);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0c0e18,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.renderOrder = 2;

    // Prominent ground team ring (visible only in Team rounds, with dark outer rim for bright maps!)
    this.teamRingGroup = new THREE.Group();
    const teamOuterGeo = new THREE.RingGeometry(0.92 * s, 1.38 * s, 32);
    teamOuterGeo.rotateX(-Math.PI / 2);
    this.teamRingOuterMat = new THREE.MeshBasicMaterial({
      color: 0x111524,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const teamOuter = new THREE.Mesh(teamOuterGeo, this.teamRingOuterMat);
    const teamInnerGeo = new THREE.RingGeometry(0.98 * s, 1.3 * s, 32);
    teamInnerGeo.rotateX(-Math.PI / 2);
    this.teamRingMat = new THREE.MeshBasicMaterial({
      color: 0x00b4d8,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const teamInner = new THREE.Mesh(teamInnerGeo, this.teamRingMat);
    teamInner.position.y = 0.004;
    this.teamRingGroup.add(teamOuter, teamInner);
    this.teamRingGroup.renderOrder = 3;
    this.teamRingGroup.visible = false;

    // Overhead status/timer sprite (shown ONLY when a mode sets an active status tag - no player nicknames!)
    if (typeof document !== 'undefined') {
      this.nametagCanvas = document.createElement('canvas');
      this.nametagCanvas.width = 384;
      this.nametagCanvas.height = 112;
      this.nametagTexture = new THREE.CanvasTexture(this.nametagCanvas);
      this.nametagTexture.minFilter = THREE.LinearFilter;
    } else {
      this.nametagCanvas = null;
      this.nametagTexture = null;
    }

    const spriteMat = new THREE.SpriteMaterial({
      map: this.nametagTexture,
      transparent: true,
      depthTest: false,
    });
    this.nametagSprite = new THREE.Sprite(spriteMat);
    this.nametagSprite.scale.set(2.95, 0.86, 1);
    this.nametagSprite.position.set(0, 1.18 * s + 0.52, 0);
    this.nametagSprite.renderOrder = 10;
    this.nametagSprite.visible = false;
    this.root.add(this.nametagSprite);

    this.redrawNametag();
  }

  public addToScene(scene: THREE.Scene): void {
    scene.add(this.root);
    scene.add(this.softbodyMesh);
    scene.add(this.outlineMesh);
    scene.add(this.coreMesh);
    scene.add(this.contactShadow);
    scene.add(this.teamRingGroup);
  }

  public removeFromScene(scene: THREE.Scene): void {
    scene.remove(this.root);
    scene.remove(this.softbodyMesh);
    scene.remove(this.outlineMesh);
    scene.remove(this.coreMesh);
    scene.remove(this.contactShadow);
    scene.remove(this.teamRingGroup);
  }

  public setVisible(visible: boolean): void {
    this.entityVisible = visible;
    this.syncRenderVisibility();
    if (!visible) {
      this.initializedWorld = false;
    }
  }

  private syncRenderVisibility(): void {
    const showBody = this.entityVisible && this.baseOpacityMultiplier > 0.05;
    const showShadow = this.entityVisible && this.baseOpacityMultiplier > 0.005;
    this.root.visible = showBody;
    this.softbodyMesh.visible = showBody;
    this.outlineMesh.visible = showBody;
    this.coreMesh.visible = showBody;
    this.faceGroup.visible = showBody;
    this.hatAnchor.visible = showBody;
    this.handAnchor.visible = showBody;
    if (!showShadow) {
      this.contactShadow.visible = false;
    }
    if (!showBody || this.teamColorHex === null) {
      this.teamRingGroup.visible = false;
    }
  }

  /**
   * Enables a bold, unmistakable 3D team outline + pulsing ground team ring while keeping
   * the player's own slime color, hat, and eyes intact.
   */
  public setTeamColor(colorHex: number | null): void {
    if (this.teamColorHex === colorHex) return;
    this.teamColorHex = colorHex;
    if (colorHex === null) {
      this.outlineMaterial.color.setHex(0x151828);
      this.teamRingGroup.visible = false;
    } else {
      this.outlineMaterial.color.setHex(colorHex);
      this.teamRingMat.color.setHex(colorHex);
    }
  }

  public getTeamColorHex(): number | null {
    return this.teamColorHex;
  }

  public setScaleMultiplier(mult: number): void {
    this.currentScale = mult;
    this.faceGroup.scale.setScalar(mult);
    this.hatAnchor.scale.setScalar(mult);
    this.handAnchor.scale.setScalar(mult);
    this.bubbleMesh.scale.setScalar(mult);
    this.nametagSprite.position.y = 1.18 * NORMAL_CHARACTER_SCALE * mult + 0.54;
  }

  public setBaseColor(hex: number): void {
    this.baseColorHex = hex;
    if (this.currentTintHex === null) {
      this.softbodyMaterial.color.setHex(hex);
      this.softbodyMaterial.emissive.setHex(hex);
      this.coreMaterial.color.setHex(hex).multiplyScalar(0.56);
      this.coreMaterial.emissive.setHex(hex);
    }
  }

  public setBodyTint(hex: number | null): void {
    this.currentTintHex = hex;
    const col = hex ?? this.baseColorHex;
    this.softbodyMaterial.color.setHex(col);
    this.softbodyMaterial.emissive.setHex(col);
    this.coreMaterial.color.setHex(col).multiplyScalar(0.56);
    this.coreMaterial.emissive.setHex(col);
  }

  public getBodyTint(): number | null {
    return this.currentTintHex;
  }

  public getOpacity(): number {
    return this.baseOpacityMultiplier;
  }

  public isBodyHidden(): boolean {
    return (
      !this.root.visible &&
      !this.softbodyMesh.visible &&
      !this.outlineMesh.visible &&
      !this.coreMesh.visible &&
      !this.faceGroup.visible &&
      !this.hatAnchor.visible &&
      !this.handAnchor.visible
    );
  }

  public isShadowVisible(): boolean {
    return this.contactShadow.visible;
  }

  public isFullyHidden(): boolean {
    return this.isBodyHidden() && !this.contactShadow.visible;
  }

  public getHatType(): CharacterHatType {
    return this.currentHat;
  }

  public getHeldItemType(): HeldItemType {
    return this.currentHeldItem;
  }

  public getOverheadTag(): string | null {
    return this.currentTag;
  }

  public isBubbleVisible(): boolean {
    return this.bubbleMesh.visible;
  }

  public getBubbleColorHex(): number {
    return this.currentBubbleColorHex;
  }

  public setOpacity(alpha: number): void {
    this.baseOpacityMultiplier = Math.max(0, Math.min(1, alpha));
    this.softbodyMaterial.opacity = 0.87 * this.baseOpacityMultiplier;
    this.outlineMaterial.opacity = 0.92 * this.baseOpacityMultiplier;
    this.coreMaterial.opacity = 0.85 * this.baseOpacityMultiplier;
    this.nametagSprite.material.opacity =
      this.baseOpacityMultiplier > 0.25 ? 1 : this.baseOpacityMultiplier * 2;
    this.syncRenderVisibility();
  }

  public setBubbleVisible(visible: boolean, colorHex = 0x38e8ff): void {
    this.bubbleMesh.visible = visible;
    if (visible) {
      this.currentBubbleColorHex = colorHex;
      const mat = this.bubbleMesh.material as THREE.MeshStandardMaterial;
      mat.color.setHex(colorHex);
      mat.emissive.setHex(colorHex);
    }
  }

  /**
   * Natural vertical soft-body squash/stretch impulse (jump stretch & landing pancake wobble!).
   */
  public triggerSquash(amount = 0.28): void {
    const clamped = Math.max(-0.48, Math.min(0.52, amount));
    // Crown accelerates downward on landing (or upward on jump)
    this.nodes[12].vy -= clamped * 9.5;
    for (let i = 6; i < 12; i++) {
      this.nodes[i].vy -= clamped * 5.2;
      const dx = this.nodes[i].wx - this.lastWorldX;
      const dz = this.nodes[i].wz - this.lastWorldZ;
      const d = Math.hypot(dx, dz) || 1;
      // Volume-preserving radial outward splash on squash!
      this.nodes[i].vx += (dx / d) * clamped * 5.8;
      this.nodes[i].vz += (dz / d) * clamped * 5.8;
    }
    for (let i = 0; i < 6; i++) {
      const dx = this.nodes[i].wx - this.lastWorldX;
      const dz = this.nodes[i].wz - this.lastWorldZ;
      const d = Math.hypot(dx, dz) || 1;
      this.nodes[i].vx += (dx / d) * clamped * 6.4;
      this.nodes[i].vz += (dz / d) * clamped * 6.4;
    }
    if (Math.abs(clamped) > 0.22) {
      this.surpriseTimer = 0.28;
    }
  }

  /**
   * Directional 3D softbody collision impulse (Sumo slam, bumper hit, shockwave):
   * indents the hit side & whips the opposite side naturally through the spring mesh!
   */
  public triggerImpact(impVx: number, impVy: number, impVz: number): void {
    const mag = Math.hypot(impVx, impVz);
    if (mag < 0.05 && Math.abs(impVy) < 0.05) return;
    const nx = mag > 0.01 ? impVx / mag : 0;
    const nz = mag > 0.01 ? impVz / mag : 0;
    const strength = Math.min(10, mag * 0.85);

    for (const n of this.nodes) {
      const rx = n.wx - this.lastWorldX;
      const rz = n.wz - this.lastWorldZ;
      const dot = rx * nx + rz * nz;
      // Nodes on the struck back side compress inward strongly; far side whips forward!
      const sideFactor = dot < 0 ? 1.35 : 0.65;
      n.vx += nx * strength * sideFactor;
      n.vz += nz * strength * sideFactor;
      n.vy += Math.min(4.5, Math.max(-3.5, impVy * 0.55));
    }
    this.surpriseTimer = 0.38;
  }

  public setOverheadTag(text: string | null): void {
    const key = `${text ?? ''}:${getLanguage()}`;
    if (this.currentTag === text && this.lastTagRenderKey === key) return;
    this.currentTag = text;
    this.lastTagRenderKey = key;
    this.redrawNametag();
  }

  private redrawNametag(): void {
    const rawTag = this.currentTag?.trim() ?? '';
    this.nametagSprite.visible = rawTag.length > 0;
    if (!rawTag) return;
    if (!this.nametagCanvas || !this.nametagTexture) return;
    const ctx = this.nametagCanvas.getContext('2d');
    if (!ctx) return;

    const localized = localizeInRoundText(rawTag);
    const tag = localized.text;
    const w = this.nametagCanvas.width;
    const h = this.nametagCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const isUrgent = rawTag.includes('BOMB') || rawTag.includes('STORM');
    const pillX = 12;
    const pillY = 12;
    const pillW = w - 24;
    const pillH = h - 24;
    const r = 28;

    ctx.fillStyle = isUrgent ? 'rgba(220, 38, 56, 0.94)' : 'rgba(18, 22, 38, 0.92)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, r);
    ctx.fill();

    ctx.lineWidth = 6;
    ctx.strokeStyle = isUrgent
      ? '#FFD43B'
      : (localized.accentColor ?? `#${this.baseColorHex.toString(16).padStart(6, '0')}`);
    ctx.stroke();

    const fontSize = tag.length > 12 ? 34 : tag.length > 9 ? 40 : 48;
    ctx.font = `${fontSize}px 'Titan One', 'Fredoka', 'Arial Rounded MT Bold', system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#111524';
    ctx.strokeText(tag, w / 2, h / 2 + 2, pillW - 24);
    ctx.fillStyle = isUrgent ? '#FFFFFF' : (localized.textColor ?? '#FFD43B');
    ctx.fillText(tag, w / 2, h / 2 + 2, pillW - 24);

    this.nametagTexture.needsUpdate = true;
  }

  public setCosmeticHat(hat: CosmeticHatId): void {
    if (this.cosmeticHat === hat) return;
    this.cosmeticHat = hat;
    this.rebuildActiveHat();
  }

  public getCosmeticHat(): CosmeticHatId {
    return this.cosmeticHat;
  }

  public setEyeStyle(style: EyeStyleId): void {
    const clean = sanitizeEyeStyleId(style);
    if (this.eyeStyle === clean) return;
    this.eyeStyle = clean;
    this.rebuildFaceEyes();
  }

  public getEyeStyle(): EyeStyleId {
    return this.eyeStyle;
  }

  private rebuildFaceEyes(): void {
    while (this.faceGroup.children.length > 0) {
      const child = this.faceGroup.children[0];
      this.faceGroup.remove(child);
      disposeObject3D(child);
    }
    this.eyeBlinkTargets = [];
    this.pupilTargets = [];
    this.dizzySpinTargets = [];
    this.visorScannerMesh = null;

    const s = NORMAL_CHARACTER_SCALE;
    const style = this.eyeStyle;
    const darkMat = new THREE.MeshBasicMaterial({ color: 0x141726 });
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x11131e });

    const makeStandardEye = (
      sideX: number,
      opts?: {
        radiusScale?: number;
        scleraColor?: number;
        pupilScaleX?: number;
        pupilScaleY?: number;
        pupilColor?: number;
        starPupil?: boolean;
        sleepyLid?: boolean;
        angryBrow?: boolean;
        dizzySpiral?: boolean;
        posX?: number;
        posY?: number;
      }
    ): THREE.Group => {
      const rs = opts?.radiusScale ?? 1.0;
      const g = new THREE.Group();
      g.position.set(opts?.posX ?? sideX * 0.28 * s, opts?.posY ?? 0.08 * s, 0.05 * s);

      const rimGeo = new THREE.SphereGeometry(0.24 * s * rs, 14, 12);
      rimGeo.scale(1.02, 1.1, 0.58);
      const rim = new THREE.Mesh(rimGeo, darkMat.clone());
      rim.position.z = -0.02 * s * rs;
      g.add(rim);

      const scleraGeo = new THREE.SphereGeometry(0.205 * s * rs, 14, 12);
      scleraGeo.scale(1.02, 1.1, 0.62);
      const sclera = new THREE.Mesh(
        scleraGeo,
        opts?.scleraColor !== undefined
          ? new THREE.MeshBasicMaterial({ color: opts.scleraColor })
          : whiteMat.clone()
      );
      sclera.position.z = 0.015 * s * rs;
      g.add(sclera);

      if (opts?.dizzySpiral) {
        const spinGroup = new THREE.Group();
        spinGroup.position.set(0, 0, 0.135 * s * rs);
        const outerRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.125 * s * rs, 0.022 * s * rs, 8, 20, Math.PI * 1.6),
          darkMat.clone()
        );
        const innerRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.062 * s * rs, 0.02 * s * rs, 8, 16, Math.PI * 1.55),
          new THREE.MeshBasicMaterial({ color: 0xec4899 })
        );
        innerRing.rotation.z = Math.PI * 0.85;
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(0.028 * s * rs, 8, 8),
          darkMat.clone()
        );
        spinGroup.add(outerRing, innerRing, dot);
        g.add(spinGroup);
        this.dizzySpinTargets.push(spinGroup);
      } else if (opts?.starPupil) {
        const starGroup = new THREE.Group();
        starGroup.position.set(0, 0, 0.118 * s * rs);
        const starMat = new THREE.MeshBasicMaterial({ color: 0xffd43b });
        const starOutlineMat = darkMat.clone();
        const barV = new THREE.Mesh(new THREE.BoxGeometry(0.075 * s * rs, 0.24 * s * rs, 0.05 * s), starMat);
        const barH = new THREE.Mesh(new THREE.BoxGeometry(0.24 * s * rs, 0.075 * s * rs, 0.05 * s), starMat);
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.088 * s * rs, 0), starMat);
        const backCore = new THREE.Mesh(new THREE.SphereGeometry(0.118 * s * rs, 12, 10), starOutlineMat);
        backCore.scale.set(1, 1, 0.5);
        backCore.position.z = -0.02 * s;
        const sparkle = new THREE.Mesh(new THREE.SphereGeometry(0.036 * s * rs, 8, 8), whiteMat.clone());
        sparkle.position.set(0.05 * s * rs, 0.055 * s * rs, 0.04 * s);
        starGroup.add(backCore, barV, barH, core, sparkle);
        g.add(starGroup);
        this.pupilTargets.push({ obj: starGroup, baseX: 0, baseY: 0, baseZ: 0.118 * s * rs });
      } else {
        const pupilGeo = new THREE.SphereGeometry(0.108 * s * rs, 12, 10);
        pupilGeo.scale(opts?.pupilScaleX ?? 1.0, opts?.pupilScaleY ?? 1.08, 0.65);
        const pupil = new THREE.Mesh(
          pupilGeo,
          opts?.pupilColor !== undefined
            ? new THREE.MeshBasicMaterial({ color: opts.pupilColor })
            : pupilMat.clone()
        );
        const baseZ = 0.095 * s * rs;
        pupil.position.set(0, 0, baseZ);
        const glint = new THREE.Mesh(new THREE.SphereGeometry(0.042 * s * rs, 8, 8), whiteMat.clone());
        glint.position.set(0.042 * s * rs, 0.052 * s * rs, 0.052 * s * rs);
        pupil.add(glint);
        g.add(pupil);
        this.pupilTargets.push({ obj: pupil, baseX: 0, baseY: 0, baseZ });
      }

      if (opts?.sleepyLid) {
        const lidGeo = new THREE.BoxGeometry(0.46 * s * rs, 0.19 * s * rs, 0.22 * s * rs);
        const lid = new THREE.Mesh(lidGeo, new THREE.MeshBasicMaterial({ color: 0x1e2238 }));
        lid.position.set(0, 0.125 * s * rs, 0.06 * s * rs);
        lid.rotation.z = sideX * 0.08;
        g.add(lid);
      }

      if (opts?.angryBrow) {
        const browGeo = new THREE.BoxGeometry(0.46 * s * rs, 0.105 * s * rs, 0.14 * s * rs);
        const brow = new THREE.Mesh(browGeo, darkMat.clone());
        brow.position.set(-sideX * 0.03 * s * rs, 0.195 * s * rs, 0.11 * s * rs);
        brow.rotation.z = sideX * 0.38;
        g.add(brow);
      }

      this.eyeBlinkTargets.push(g);
      return g;
    };

    if (style === 'classic') {
      this.faceGroup.add(makeStandardEye(-1), makeStandardEye(1));
    } else if (style === 'angry') {
      this.faceGroup.add(
        makeStandardEye(-1, { angryBrow: true, pupilScaleX: 0.85, pupilScaleY: 0.85 }),
        makeStandardEye(1, { angryBrow: true, pupilScaleX: 0.85, pupilScaleY: 0.85 })
      );
    } else if (style === 'sleepy') {
      // Cozy half-closed sleepy eyes: smooth lower half-circles with droopy upper eyelids & relaxed pupils
      const r = 0.215 * s;
      const halfShape = new THREE.Shape();
      halfShape.moveTo(-r, 0);
      halfShape.lineTo(r, 0);
      halfShape.absarc(0, 0, r, 0, Math.PI, true);
      halfShape.closePath();

      const scleraGeo = new THREE.ExtrudeGeometry(halfShape, {
        depth: 0.045 * s,
        bevelEnabled: true,
        bevelThickness: 0.016 * s,
        bevelSize: 0.012 * s,
        bevelSegments: 2,
        curveSegments: 18,
      });

      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        g.position.set(side * 0.28 * s, 0.11 * s, 0.075 * s);
        g.rotation.z = -side * 0.09; // Gently drooped outward for a relaxed sleepy look

        const rim = new THREE.Mesh(scleraGeo.clone(), darkMat.clone());
        rim.scale.set(1.16, 1.18, 0.72);
        rim.position.set(0, 0.012 * s, -0.02 * s);

        const white = new THREE.Mesh(scleraGeo.clone(), whiteMat.clone());
        white.position.set(0, 0, 0.004 * s);

        // Smooth curved heavy upper eyelid line
        const lidBar = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.036 * s, 0.43 * s, 6, 10),
          darkMat.clone()
        );
        lidBar.rotation.z = Math.PI / 2;
        lidBar.position.set(0, 0.014 * s, 0.062 * s);

        // Low relaxed pupil peeking from under the droopy eyelid
        const pupil = new THREE.Mesh(
          new THREE.SphereGeometry(0.088 * s, 12, 10),
          pupilMat.clone()
        );
        pupil.scale.set(1.0, 0.88, 0.55);
        const pBaseY = -0.078 * s;
        const pBaseZ = 0.056 * s;
        pupil.position.set(0, pBaseY, pBaseZ);
        const glint = new THREE.Mesh(new THREE.SphereGeometry(0.03 * s, 8, 8), whiteMat.clone());
        glint.position.set(0.032 * s, 0.026 * s, 0.042 * s);
        pupil.add(glint);

        // Soft droopy brow floating slightly above
        const brow = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.024 * s, 0.24 * s, 4, 8),
          darkMat.clone()
        );
        brow.rotation.z = Math.PI / 2 - side * 0.16;
        brow.position.set(side * 0.03 * s, 0.115 * s, 0.045 * s);

        g.add(rim, white, lidBar, pupil, brow);
        this.faceGroup.add(g);
        this.eyeBlinkTargets.push(g);
        this.pupilTargets.push({ obj: pupil, baseX: 0, baseY: pBaseY, baseZ: pBaseZ });
      }
      scleraGeo.dispose();
    } else if (style === 'starry') {
      this.faceGroup.add(
        makeStandardEye(-1, { radiusScale: 1.1, starPupil: true }),
        makeStandardEye(1, { radiusScale: 1.1, starPupil: true })
      );
    } else if (style === 'cyclops') {
      this.faceGroup.add(
        makeStandardEye(0, { radiusScale: 1.55, posX: 0, posY: 0.1 * s })
      );
    } else if (style === 'cat') {
      this.faceGroup.add(
        makeStandardEye(-1, { scleraColor: 0xfef08a, pupilScaleX: 0.36, pupilScaleY: 1.38 }),
        makeStandardEye(1, { scleraColor: 0xfef08a, pupilScaleX: 0.36, pupilScaleY: 1.38 })
      );
    } else if (style === 'dizzy') {
      this.faceGroup.add(
        makeStandardEye(-1, { dizzySpiral: true }),
        makeStandardEye(1, { dizzySpiral: true })
      );
    } else if (style === 'sunglasses') {
      // Rounded Wayfarer-style 3D sunglasses with curved fit, contained glints, & side temples
      const shades = new THREE.Group();
      shades.position.set(0, 0.1 * s, 0.095 * s);

      const frameMat = new THREE.MeshStandardMaterial({
        color: 0x111524,
        roughness: 0.24,
        metalness: 0.18,
      });
      const lensMat = new THREE.MeshStandardMaterial({
        color: 0x182238,
        emissive: 0x0f172a,
        emissiveIntensity: 0.2,
        roughness: 0.1,
        metalness: 0.72,
      });
      const glintMat = new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.78,
      });

      const makeWayfarerShape = (w: number, h: number, rTop: number, rBot: number): THREE.Shape => {
        const hw = w * 0.5;
        const hh = h * 0.5;
        const bhw = hw * 0.84;
        const sh = new THREE.Shape();
        sh.moveTo(-hw + rTop, hh);
        sh.lineTo(hw - rTop, hh);
        sh.quadraticCurveTo(hw, hh, hw, hh - rTop);
        sh.lineTo(bhw, -hh + rBot);
        sh.quadraticCurveTo(bhw, -hh, bhw - rBot, -hh);
        sh.lineTo(-bhw + rBot, -hh);
        sh.quadraticCurveTo(-bhw, -hh, -bhw, -hh + rBot);
        sh.lineTo(-hw, hh - rTop);
        sh.quadraticCurveTo(-hw, hh, -hw + rTop, hh);
        return sh;
      };

      const frameShape = makeWayfarerShape(0.45 * s, 0.33 * s, 0.065 * s, 0.115 * s);
      const lensShape = makeWayfarerShape(0.36 * s, 0.245 * s, 0.045 * s, 0.088 * s);
      const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
        depth: 0.068 * s,
        bevelEnabled: true,
        bevelThickness: 0.016 * s,
        bevelSize: 0.012 * s,
        bevelSegments: 2,
      });
      frameGeo.center();
      const lensGeo = new THREE.ShapeGeometry(lensShape, 12);

      for (const side of [-1, 1]) {
        const eyePiece = new THREE.Group();
        eyePiece.position.set(side * 0.285 * s, 0, -0.015 * s);
        eyePiece.rotation.y = side * 0.17; // Gently hugs the slime's curved face

        const frame = new THREE.Mesh(frameGeo.clone(), frameMat);
        const lens = new THREE.Mesh(lensGeo.clone(), lensMat);
        lens.position.z = 0.052 * s;

        // Crisp diagonal glints strictly inside the lens bounds
        const glint1 = new THREE.Mesh(new THREE.PlaneGeometry(0.052 * s, 0.165 * s), glintMat);
        glint1.position.set(-0.065 * s, 0.01 * s, 0.056 * s);
        glint1.rotation.z = -0.34;
        const glint2 = new THREE.Mesh(new THREE.PlaneGeometry(0.024 * s, 0.145 * s), glintMat);
        glint2.position.set(0.0 * s, -0.005 * s, 0.056 * s);
        glint2.rotation.z = -0.34;

        // Side temple arm curving back along the slime's flank
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05 * s, 0.065 * s, 0.42 * s), frameMat);
        arm.position.set(side * 0.22 * s, 0.085 * s, -0.19 * s);
        arm.rotation.y = -side * 0.18;

        eyePiece.add(frame, lens, glint1, glint2, arm);
        shades.add(eyePiece);
      }

      // Smooth arched bridge & brow bar between the two lenses
      const bridge = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.036 * s, 0.14 * s, 4, 8),
        frameMat
      );
      bridge.rotation.z = Math.PI / 2;
      bridge.position.set(0, 0.075 * s, 0.025 * s);
      shades.add(bridge);

      frameGeo.dispose();
      lensGeo.dispose();
      this.faceGroup.add(shades);
    } else if (style === 'visor') {
      // Sleek curved wrap-around Cyber Visor hugging the slime's rounded front!
      const visor = new THREE.Group();
      const curveRadius = 0.56 * s;
      // Place cylinder center inside the slime so the front arc sits cleanly at local z = +0.12 * s
      visor.position.set(0, 0.1 * s, -(curveRadius - 0.125 * s));

      const arcSpan = 1.68; // ~96 degrees wrap across the front face
      const thetaStart = -arcSpan * 0.5;

      const shellMat = new THREE.MeshStandardMaterial({
        color: 0x111827,
        roughness: 0.28,
        metalness: 0.55,
        side: THREE.DoubleSide,
      });
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0x0891b2,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.72,
        roughness: 0.12,
        metalness: 0.35,
        side: THREE.DoubleSide,
      });
      const trimMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });

      // Dark curved housing behind the glowing cyan glass
      const housing = new THREE.Mesh(
        new THREE.CylinderGeometry(curveRadius, curveRadius * 0.98, 0.33 * s, 28, 1, true, thetaStart - 0.08, arcSpan + 0.16),
        shellMat
      );

      // Smooth glowing cyan curved visor lens
      const glass = new THREE.Mesh(
        new THREE.CylinderGeometry(curveRadius + 0.015 * s, curveRadius + 0.006 * s, 0.22 * s, 28, 1, true, thetaStart, arcSpan),
        glassMat
      );

      // Crisp curved top & bottom dark rims
      for (const yOff of [-0.15 * s, 0.15 * s]) {
        const rimArc = new THREE.Mesh(
          new THREE.TorusGeometry(curveRadius + 0.008 * s, 0.032 * s, 8, 28, arcSpan + 0.16),
          shellMat
        );
        rimArc.rotation.x = Math.PI / 2;
        // Align Torus arc (starts at +X toward +Y, which after rotX(+PI/2) is +Z) centered on +Z:
        rimArc.rotation.z = Math.PI / 2 - (arcSpan + 0.16) * 0.5;
        rimArc.position.y = yOff;
        visor.add(rimArc);
      }

      // Side ear-pods anchoring both ends of the visor
      for (const side of [-1, 1]) {
        const endAng = side * (arcSpan * 0.5 + 0.08);
        const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.085 * s, 0.085 * s, 0.26 * s, 12), shellMat);
        pod.position.set(Math.sin(endAng) * curveRadius, 0, Math.cos(endAng) * curveRadius);
        const podDot = new THREE.Mesh(new THREE.SphereGeometry(0.035 * s, 8, 8), trimMat);
        podDot.position.set(Math.sin(endAng) * (curveRadius + 0.04 * s), 0, Math.cos(endAng) * (curveRadius + 0.04 * s));
        visor.add(pod, podDot);
      }

      // Thin neon horizontal scanline across the glass
      const hudLine = new THREE.Mesh(
        new THREE.TorusGeometry(curveRadius + 0.024 * s, 0.011 * s, 6, 28, arcSpan - 0.12),
        trimMat
      );
      hudLine.rotation.x = Math.PI / 2;
      hudLine.rotation.z = Math.PI / 2 - (arcSpan - 0.12) * 0.5;

      // Sleek moving scanner pip gliding smoothly along the curved visor arc!
      const scannerPivot = new THREE.Group();
      const scannerCore = new THREE.Mesh(
        new THREE.BoxGeometry(0.11 * s, 0.14 * s, 0.025 * s),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
      );
      scannerCore.position.set(0, 0, curveRadius + 0.026 * s);
      const scannerGlow = new THREE.Mesh(
        new THREE.BoxGeometry(0.19 * s, 0.055 * s, 0.02 * s),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      scannerGlow.position.set(0, 0, curveRadius + 0.023 * s);
      scannerPivot.add(scannerGlow, scannerCore);
      this.visorScannerMesh = scannerPivot;

      visor.add(housing, glass, hudLine, scannerPivot);
      this.faceGroup.add(visor);
    } else if (style === 'happy') {
      const blushMat = new THREE.MeshBasicMaterial({ color: 0xfb7185 });
      for (const side of [-1, 1]) {
        const arc = new THREE.Mesh(
          new THREE.TorusGeometry(0.155 * s, 0.048 * s, 10, 18, Math.PI),
          darkMat.clone()
        );
        arc.position.set(side * 0.28 * s, 0.04 * s, 0.09 * s);
        const blush = new THREE.Mesh(new THREE.SphereGeometry(0.085 * s, 10, 8), blushMat);
        blush.scale.set(1.3, 0.7, 0.45);
        blush.position.set(side * 0.41 * s, -0.09 * s, 0.05 * s);
        this.faceGroup.add(arc, blush);
      }
    } else if (style === 'hearts') {
      const hs = 0.22 * s;
      const heartShape = new THREE.Shape();
      heartShape.moveTo(0, -0.92 * hs);
      heartShape.bezierCurveTo(-0.24 * hs, -0.58 * hs, -1.1 * hs, -0.16 * hs, -1.04 * hs, 0.42 * hs);
      heartShape.bezierCurveTo(-0.98 * hs, 0.98 * hs, -0.24 * hs, 1.06 * hs, 0, 0.54 * hs);
      heartShape.bezierCurveTo(0.24 * hs, 1.06 * hs, 0.98 * hs, 0.98 * hs, 1.04 * hs, 0.42 * hs);
      heartShape.bezierCurveTo(1.1 * hs, -0.16 * hs, 0.24 * hs, -0.58 * hs, 0, -0.92 * hs);

      const heartGeo = new THREE.ExtrudeGeometry(heartShape, {
        depth: 0.065 * s,
        bevelEnabled: true,
        bevelThickness: 0.022 * s,
        bevelSize: 0.018 * s,
        bevelSegments: 3,
        curveSegments: 16,
      });
      heartGeo.center();

      const heartMat = new THREE.MeshBasicMaterial({ color: 0xff2e63 });
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        g.position.set(side * 0.29 * s, 0.08 * s, 0.1 * s);
        const outline = new THREE.Mesh(heartGeo.clone(), darkMat.clone());
        outline.scale.set(1.16, 1.16, 0.72);
        outline.position.z = -0.024 * s;
        const heart = new THREE.Mesh(heartGeo.clone(), heartMat.clone());
        const glint = new THREE.Mesh(new THREE.SphereGeometry(0.036 * s, 8, 8), whiteMat.clone());
        glint.position.set(-0.085 * s, 0.075 * s, 0.055 * s);
        g.add(outline, heart, glint);
        this.faceGroup.add(g);
        this.eyeBlinkTargets.push(g);
      }
      heartGeo.dispose();
      heartMat.dispose();
    } else if (style === 'pixel') {
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        g.position.set(side * 0.28 * s, 0.08 * s, 0.06 * s);
        const rim = new THREE.Mesh(new THREE.BoxGeometry(0.42 * s, 0.46 * s, 0.14 * s), darkMat.clone());
        const white = new THREE.Mesh(new THREE.BoxGeometry(0.34 * s, 0.38 * s, 0.12 * s), whiteMat.clone());
        white.position.z = 0.025 * s;
        const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.18 * s, 0.22 * s, 0.1 * s), pupilMat.clone());
        pupil.position.set(0, 0, 0.065 * s);
        const glint = new THREE.Mesh(new THREE.BoxGeometry(0.07 * s, 0.07 * s, 0.04 * s), whiteMat.clone());
        glint.position.set(0.045 * s, 0.055 * s, 0.045 * s);
        pupil.add(glint);
        g.add(rim, white, pupil);
        this.faceGroup.add(g);
        this.eyeBlinkTargets.push(g);
        this.pupilTargets.push({ obj: pupil, baseX: 0, baseY: 0, baseZ: 0.065 * s });
      }
    } else if (style === 'monocle') {
      this.faceGroup.add(makeStandardEye(-1), makeStandardEye(1));
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        metalness: 0.72,
        roughness: 0.22,
      });
      const monocle = new THREE.Group();
      monocle.position.set(0.28 * s, 0.08 * s, 0.175 * s);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.255 * s, 0.036 * s, 10, 24), goldMat);
      const glass = new THREE.Mesh(
        new THREE.CircleGeometry(0.23 * s, 20),
        new THREE.MeshBasicMaterial({
          color: 0xbae6fd,
          transparent: true,
          opacity: 0.36,
          side: THREE.DoubleSide,
        })
      );
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.016 * s, 0.016 * s, 0.34 * s, 6), goldMat);
      chain.position.set(0.24 * s, -0.22 * s, -0.04 * s);
      chain.rotation.z = 0.22;
      monocle.add(ring, glass, chain);
      this.faceGroup.add(monocle);
    } else if (style === 'pirate_patch') {
      this.faceGroup.add(makeStandardEye(1));
      const patchGroup = new THREE.Group();
      patchGroup.position.set(0, 0.08 * s, 0.07 * s);

      const strapAngle = -0.18;
      const strap = new THREE.Mesh(new THREE.BoxGeometry(1.18 * s, 0.072 * s, 0.065 * s), darkMat.clone());
      strap.position.set(0, 0.17 * s, 0.035 * s);
      strap.rotation.z = strapAngle;

      // Classic half-circle (D-shape) eyepatch hanging straight down from the diagonal strap
      const pr = 0.265 * s;
      const patchShape = new THREE.Shape();
      patchShape.moveTo(-pr, 0);
      patchShape.lineTo(pr, 0);
      patchShape.absarc(0, 0, pr, 0, Math.PI, true);
      patchShape.closePath();

      const patchGeo = new THREE.ExtrudeGeometry(patchShape, {
        depth: 0.075 * s,
        bevelEnabled: true,
        bevelThickness: 0.02 * s,
        bevelSize: 0.014 * s,
        bevelSegments: 2,
        curveSegments: 18,
      });
      const patchMat = new THREE.MeshStandardMaterial({
        color: 0x161926,
        roughness: 0.65,
      });
      const patch = new THREE.Mesh(patchGeo, patchMat);
      // Place top flat edge flush along the strap right over the left eye
      const eyeX = -0.28 * s;
      const strapYAtEye = 0.17 * s + eyeX * Math.tan(strapAngle);
      patch.position.set(eyeX, strapYAtEye + 0.015 * s, 0.01 * s);
      patch.rotation.z = strapAngle;

      patchGroup.add(strap, patch);
      this.faceGroup.add(patchGroup);
    } else if (style === 'x_eyes') {
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        g.position.set(side * 0.28 * s, 0.08 * s, 0.11 * s);
        const barA = new THREE.Mesh(new THREE.BoxGeometry(0.38 * s, 0.1 * s, 0.09 * s), darkMat.clone());
        barA.rotation.z = Math.PI / 4;
        const barB = new THREE.Mesh(new THREE.BoxGeometry(0.38 * s, 0.1 * s, 0.09 * s), darkMat.clone());
        barB.rotation.z = -Math.PI / 4;
        g.add(barA, barB);
        this.faceGroup.add(g);
      }
    } else if (style === 'alien') {
      const sheenMat = new THREE.MeshBasicMaterial({ color: 0xa7f3d0 });
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        g.position.set(side * 0.3 * s, 0.08 * s, 0.07 * s);
        g.rotation.z = -side * 0.42;
        const almond = new THREE.Mesh(new THREE.SphereGeometry(0.26 * s, 14, 12), darkMat.clone());
        almond.scale.set(1.22, 0.72, 0.52);
        const glint1 = new THREE.Mesh(new THREE.SphereGeometry(0.055 * s, 8, 8), sheenMat.clone());
        glint1.scale.set(1.3, 0.7, 0.6);
        glint1.position.set(-side * 0.06 * s, 0.055 * s, 0.11 * s);
        const glint2 = new THREE.Mesh(new THREE.SphereGeometry(0.028 * s, 8, 8), whiteMat.clone());
        glint2.position.set(side * 0.08 * s, -0.02 * s, 0.115 * s);
        g.add(almond, glint1, glint2);
        this.faceGroup.add(g);
        this.eyeBlinkTargets.push(g);
      }
      sheenMat.dispose();
    } else if (style === 'anime') {
      const irisMat = new THREE.MeshBasicMaterial({ color: 0x6366f1 });
      const lowerGlowMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd });
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        g.position.set(side * 0.28 * s, 0.09 * s, 0.05 * s);
        const rim = new THREE.Mesh(new THREE.SphereGeometry(0.275 * s, 14, 12), darkMat.clone());
        rim.scale.set(1.02, 1.18, 0.56);
        rim.position.z = -0.02 * s;
        const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.24 * s, 14, 12), whiteMat.clone());
        sclera.scale.set(1.02, 1.18, 0.6);
        sclera.position.z = 0.015 * s;
        const irisGroup = new THREE.Group();
        irisGroup.position.set(0, -0.01 * s, 0.1 * s);
        const iris = new THREE.Mesh(new THREE.SphereGeometry(0.165 * s, 14, 12), irisMat.clone());
        iris.scale.set(0.95, 1.14, 0.58);
        const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.09 * s, 10, 8), pupilMat.clone());
        pupil.scale.set(0.95, 1.1, 0.65);
        pupil.position.z = 0.055 * s;
        const lower = new THREE.Mesh(new THREE.SphereGeometry(0.065 * s, 8, 8), lowerGlowMat.clone());
        lower.scale.set(1.3, 0.65, 0.5);
        lower.position.set(0, -0.09 * s, 0.068 * s);
        const bigGlint = new THREE.Mesh(new THREE.SphereGeometry(0.062 * s, 8, 8), whiteMat.clone());
        bigGlint.position.set(0.058 * s, 0.075 * s, 0.095 * s);
        const smallGlint = new THREE.Mesh(new THREE.SphereGeometry(0.032 * s, 8, 8), whiteMat.clone());
        smallGlint.position.set(-0.065 * s, -0.03 * s, 0.095 * s);
        irisGroup.add(iris, pupil, lower, bigGlint, smallGlint);
        g.add(rim, sclera, irisGroup);
        this.faceGroup.add(g);
        this.eyeBlinkTargets.push(g);
        this.pupilTargets.push({ obj: irisGroup, baseX: 0, baseY: -0.01 * s, baseZ: 0.1 * s });
      }
      irisMat.dispose();
      lowerGlowMat.dispose();
    } else if (style === 'derpy') {
      const leftEye = makeStandardEye(-1, { radiusScale: 1.24, posX: -0.29 * s, posY: 0.11 * s });
      const rightEye = makeStandardEye(1, { radiusScale: 0.78, posX: 0.3 * s, posY: 0.03 * s });
      // Offset pupils in silly opposite directions!
      if (this.pupilTargets.length >= 2) {
        this.pupilTargets[0].baseX = -0.065 * s;
        this.pupilTargets[0].baseY = 0.045 * s;
        this.pupilTargets[1].baseX = 0.055 * s;
        this.pupilTargets[1].baseY = -0.035 * s;
      }
      this.faceGroup.add(leftEye, rightEye);
    } else if (style === 'goggles') {
      const gogGroup = new THREE.Group();
      gogGroup.position.set(0, 0.09 * s, 0.08 * s);
      const brassMat = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        metalness: 0.65,
        roughness: 0.3,
      });
      const lensMat = new THREE.MeshStandardMaterial({
        color: 0xfde047,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.42,
        roughness: 0.16,
      });
      const strap = new THREE.Mesh(new THREE.BoxGeometry(1.16 * s, 0.14 * s, 0.1 * s), darkMat.clone());
      strap.position.z = -0.04 * s;
      gogGroup.add(strap);
      for (const side of [-1, 1]) {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.25 * s, 0.25 * s, 0.16 * s, 18), brassMat);
        cup.rotation.x = Math.PI / 2;
        cup.position.set(side * 0.28 * s, 0, 0.02 * s);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.245 * s, 0.045 * s, 10, 22), brassMat);
        rim.position.set(side * 0.28 * s, 0, 0.095 * s);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.21 * s, 18), lensMat);
        lens.position.set(side * 0.28 * s, 0, 0.098 * s);
        const glint = new THREE.Mesh(new THREE.SphereGeometry(0.048 * s, 8, 8), whiteMat.clone());
        glint.position.set(side * 0.28 * s + 0.07 * s, 0.07 * s, 0.115 * s);
        gogGroup.add(cup, rim, lens, glint);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.16 * s, 0.08 * s, 0.1 * s), darkMat.clone());
      bridge.position.set(0, 0.02 * s, 0.05 * s);
      gogGroup.add(bridge);
      this.faceGroup.add(gogGroup);
    } else if (style === 'robot') {
      const screen = new THREE.Group();
      screen.position.set(0, 0.08 * s, 0.07 * s);
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.98 * s, 0.42 * s, 0.14 * s), darkMat.clone());
      screen.add(bezel);
      const ledMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
      for (const side of [-1, 1]) {
        const ledGroup = new THREE.Group();
        ledGroup.position.set(side * 0.24 * s, 0, 0.08 * s);
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.22 * s, 0.17 * s, 0.03 * s), ledMat.clone());
        const dot = new THREE.Mesh(new THREE.BoxGeometry(0.06 * s, 0.06 * s, 0.02 * s), whiteMat.clone());
        dot.position.set(0.04 * s, 0.03 * s, 0.02 * s);
        ledGroup.add(led, dot);
        screen.add(ledGroup);
        this.eyeBlinkTargets.push(ledGroup);
      }
      ledMat.dispose();
      this.faceGroup.add(screen);
    } else if (style === 'wink') {
      this.faceGroup.add(makeStandardEye(-1));
      const winkGroup = new THREE.Group();
      winkGroup.position.set(0.28 * s, 0.08 * s, 0.11 * s);
      // Cute inward-pointing '<' wink facing the open left eye (O <)
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.28 * s, 0.075 * s, 0.08 * s), darkMat.clone());
      topBar.position.set(0, 0.056 * s, 0);
      topBar.rotation.z = 0.42;
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(0.28 * s, 0.075 * s, 0.08 * s), darkMat.clone());
      botBar.position.set(0, -0.056 * s, 0);
      botBar.rotation.z = -0.42;
      winkGroup.add(topBar, botBar);
      this.faceGroup.add(winkGroup);
    } else if (style === 'three_eyes') {
      this.faceGroup.add(
        makeStandardEye(-1, { radiusScale: 0.86, posX: -0.29 * s, posY: 0.0 * s }),
        makeStandardEye(1, { radiusScale: 0.86, posX: 0.29 * s, posY: 0.0 * s }),
        makeStandardEye(0, { radiusScale: 0.82, posX: 0, posY: 0.34 * s })
      );
    }

    darkMat.dispose();
    whiteMat.dispose();
    pupilMat.dispose();
  }

  /**
   * Sets a mode-specific gameplay indicator:
   * - Held items ('ball', 'bomb') are carried at the slime's right side (keeping the player's cosmetic hat!).
   * - Headgear ('crown', 'boss', 'zombie') sits on top of the head, temporarily overriding the cosmetic hat.
   * - Passing 'none' clears both held item and mode headgear, restoring the player's cosmetic hat.
   */
  public setHatType(hat: ModeHatType): void {
    if (isHeldModeItem(hat)) {
      this.applyHeldItemMesh(hat);
      if (this.modeHat !== 'none') {
        this.modeHat = 'none';
        this.rebuildActiveHat();
      }
      return;
    }
    this.applyHeldItemMesh('none');
    if (this.modeHat === hat) return;
    this.modeHat = hat;
    this.rebuildActiveHat();
  }

  /**
   * Directly sets the rendered head hat from an authoritative network snapshot.
   */
  public setSnapshotHat(hat: CharacterHatType): void {
    if (isHeldModeItem(hat)) {
      // Backwards-compatible fallback if an older snapshot encodes a held item in `hat`
      this.setSnapshotHeldItem(hat);
      if (this.currentHat !== 'none') {
        this.modeHat = 'none';
        this.cosmeticHat = 'none';
        this.applyHatMesh('none');
      }
      return;
    }
    if (this.currentHat === hat) return;
    this.modeHat = 'none';
    this.cosmeticHat = 'none';
    this.applyHatMesh(hat);
  }

  /**
   * Directly sets the right-hand held item from an authoritative network snapshot.
   */
  public setSnapshotHeldItem(item: HeldItemType): void {
    this.applyHeldItemMesh(item);
  }

  private applyHeldItemMesh(item: HeldItemType): void {
    if (this.currentHeldItem === item) return;
    this.currentHeldItem = item;
    if (this.heldObject) {
      this.handAnchor.remove(this.heldObject);
      disposeObject3D(this.heldObject);
      this.heldObject = null;
    }
    const group = buildHeldItemMesh3D(item, NORMAL_CHARACTER_SCALE);
    if (!group) return;
    this.heldObject = group;
    this.handAnchor.add(group);
  }

  private rebuildActiveHat(): void {
    const effective: CharacterHatType = this.modeHat !== 'none' ? this.modeHat : this.cosmeticHat;
    if (this.currentHat === effective) return;
    this.applyHatMesh(effective);
  }

  private applyHatMesh(hat: CharacterHatType): void {
    this.currentHat = hat;
    if (this.heldObject && this.currentHeldItem === 'bomb') {
      const spark = this.heldObject.getObjectByName('bomb_spark');
      if (spark) {
        spark.scale.setScalar(0.8 + Math.sin(performance.now() * 0.025) * 0.45);
      }
    }

    if (this.hatObject) {
      this.hatAnchor.remove(this.hatObject);
      disposeObject3D(this.hatObject);
      this.hatObject = null;
    }
    const group = buildHatMesh3D(hat, NORMAL_CHARACTER_SCALE);
    if (!group) return;
    this.hatObject = group;
    this.hatAnchor.add(group);
  }

  public updateVisual(
    dt: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    horizontalSpeed: number,
    grounded: boolean,
    shadowY: number | null,
    vx = 0,
    vy = 0,
    vz = 0,
    worldResolver?: SoftbodyWorldResolver,
    rivalColliders?: readonly RivalColliderSnapshot[],
    extVx = 0,
    extVz = 0
  ): void {
    const safeDt = Math.max(0.001, Math.min(0.04, dt));
    const s = NORMAL_CHARACTER_SCALE;
    const sc = this.currentScale;

    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    const localToWorld = (lx: number, ly: number, lz: number) => ({
      x: x + (lx * cosY + lz * sinY) * sc,
      y: y + ly * sc,
      z: z + (-lx * sinY + lz * cosY) * sc,
    });

    // Reset all 14 3D nodes cleanly on spawn / teleport (Body Swap, Portal Edges, Respawn)
    if (!this.initializedWorld || Math.hypot(x - this.lastWorldX, z - this.lastWorldZ) > 2.5) {
      this.initializedWorld = true;
      this.lastWorldX = x;
      this.lastWorldZ = z;
      for (const n of this.nodes) {
        const wp = localToWorld(n.restX, n.restY, n.restZ);
        n.wx = wp.x;
        n.wy = wp.y;
        n.wz = wp.z;
        n.vx = 0;
        n.vy = 0;
        n.vz = 0;
      }
    }
    this.lastWorldX = x;
    this.lastWorldZ = z;

    this.idlePhase += safeDt * 2.8;
    const moveBlend = grounded && horizontalSpeed > 0.2 ? Math.min(1, horizontalSpeed / 2.6) : 0;
    if (moveBlend > 0.02) {
      this.crawlPhase += safeDt * (4.4 + horizontalSpeed * 3.4);
    }

    // 1. Substep our 14-Node 3D Softbody (2 substeps = ultra-stable, buttery natural jelly!)
    const subSteps = 2;
    const subDt = safeDt / subSteps;
    const nCount = this.nodes.length;
    const fx = new Float32Array(nCount);
    const fy = new Float32Array(nCount);
    const fz = new Float32Array(nCount);

    const nodeColRadius = 0.085 * sc;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);

    for (let step = 0; step < subSteps; step++) {
      fx.fill(0);
      fy.fill(0);
      fz.fill(0);

      // (a) Shape-matching elastic core forces + natural gentle breathing & creeping stride!
      for (let i = 0; i < nCount; i++) {
        const n = this.nodes[i];
        let lx = n.restX;
        let ly = n.restY;
        let lz = n.restZ;

        // Subtle organic crawling foot reach on bottom ring while moving
        if (n.isBottom && i < 6 && moveBlend > 0.02) {
          const wave = Math.sin(this.crawlPhase - Math.cos(n.ringAngle) * 2.2);
          lz += wave * 0.13 * s * moveBlend;
          ly += Math.max(0, wave) * 0.07 * s * moveBlend;
        }
        // Subtle idle living breath
        const breath = Math.sin(this.idlePhase) * 0.025;
        ly += (n.isTop ? breath : -breath * 0.3) * s;

        const target = localToWorld(lx, ly, lz);
        // Softer shape matching on outer walls & crown so real 3D collisions visibly flatten & squish!
        const shapeK = n.isTop ? 92 : n.isBottom ? 115 : 102;
        fx[i] += (target.x - n.wx) * shapeK + extVx * 3.2;
        fy[i] += (target.y - n.wy) * shapeK - 5.2; // Gentle physical gravity droop on hanging nodes!
        fz[i] += (target.z - n.wz) * shapeK + extVz * 3.2;
      }

      // (b) Structural, shear & cross-bracing 3D softbody springs!
      for (const sp of this.springs) {
        const na = this.nodes[sp.a];
        const nb = this.nodes[sp.b];
        const dx = nb.wx - na.wx;
        const dy = nb.wy - na.wy;
        const dz = nb.wz - na.wz;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 0.0001) continue;
        const desired = sp.restLen * sc;
        const forceMag = (dist - desired) * sp.stiffness;
        const ux = (dx / dist) * forceMag;
        const uy = (dy / dist) * forceMag;
        const uz = (dz / dist) * forceMag;

        fx[sp.a] += ux;
        fy[sp.a] += uy;
        fz[sp.a] += uz;
        fx[sp.b] -= ux;
        fy[sp.b] -= uy;
        fz[sp.b] -= uz;
      }

      // (c) True 3D Internal Jelly Pressure (Volume Conservation!):
      // When any side gets compressed by a crate, floor, wall, or rival slime,
      // internal pressure pushes all other nodes outward so total 3D volume stays natural!
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const n of this.nodes) {
        cx += n.wx;
        cy += n.wy;
        cz += n.wz;
      }
      cx /= nCount;
      cy /= nCount;
      cz /= nCount;

      let curRadSum = 0;
      for (const n of this.nodes) {
        curRadSum += Math.hypot(n.wx - cx, n.wy - cy, n.wz - cz);
      }
      const curAvgRad = curRadSum / nCount;
      const targetAvgRad = this.restVolumeMetric * sc;
      const pressureError = targetAvgRad - curAvgRad; // Positive when squished -> push outward!
      if (Math.abs(pressureError) > 0.002) {
        const pressureForce = clamp(pressureError * 210, -24, 34);
        for (let i = 0; i < nCount; i++) {
          const n = this.nodes[i];
          const dx = n.wx - cx;
          const dy = n.wy - cy;
          const dz = n.wz - cz;
          const d = Math.hypot(dx, dy, dz);
          if (d > 0.001) {
            fx[i] += (dx / d) * pressureForce;
            fy[i] += (dy / d) * pressureForce;
            fz[i] += (dz / d) * pressureForce;
          }
        }
      }

      // (d) Integrate velocities & resolve TRUE 3D COLLISIONS against ALL arena & rival hitboxes!
      const damping = 9.2;
      for (let i = 0; i < nCount; i++) {
        const n = this.nodes[i];
        n.vx = (n.vx + fx[i] * subDt) * Math.max(0, 1 - damping * subDt);
        n.vy = (n.vy + fy[i] * subDt) * Math.max(0, 1 - damping * subDt);
        n.vz = (n.vz + fz[i] * subDt) * Math.max(0, 1 - damping * subDt);

        n.wx += n.vx * subDt;
        n.wy += n.vy * subDt;
        n.wz += n.vz * subDt;

        // 1. REAL 3D ARENA COLLISION (walls, floors, steps, crates, bumpers, moving platforms!)
        if (worldResolver) {
          const res = worldResolver(n.wx, n.wy, n.wz, nodeColRadius);
          if (res.hit) {
            n.wx = res.x;
            n.wy = res.y;
            n.wz = res.z;
            // Cancel inward velocity & add natural tactile surface grip on contact!
            const vn = n.vx * res.nx + n.vy * res.ny + n.vz * res.nz;
            if (vn < 0) {
              n.vx -= res.nx * vn * 1.15;
              n.vy -= res.ny * vn * 1.15;
              n.vz -= res.nz * vn * 1.15;
            }
            // Ground/wall friction makes contacting jelly stick naturally as it slides!
            n.vx *= 0.88;
            n.vz *= 0.88;
          }
        }

        // 2. REAL 3D RIVAL HITBOX COLLISION (skin-to-skin contact with zero air gap!)
        if (rivalColliders) {
          for (const rc of rivalColliders) {
            const segY = clamp(n.wy, rc.y - rc.halfHeight, rc.y + rc.halfHeight);
            const dx = n.wx - rc.x;
            const dy = n.wy - segY;
            const dz = n.wz - rc.z;
            const minR = rc.radius * 0.94;
            const dSq = dx * dx + dy * dy + dz * dz;
            if (dSq < minR * minR && dSq > 0.00001) {
              const d = Math.sqrt(dSq);
              const push = minR - d;
              const pnx = dx / d;
              const pny = dy / d;
              const pnz = dz / d;
              n.wx += pnx * push;
              n.wy += pny * push;
              n.wz += pnz * push;
              const vn = n.vx * pnx + n.vy * pny + n.vz * pnz;
              if (vn < 0) {
                n.vx -= pnx * vn * 1.25;
                n.vy -= pny * vn * 1.25;
                n.vz -= pnz * vn * 1.25;
              }
            }
          }
        }

        // Safety tether so no node can ever tunnel across the map
        const restW = localToWorld(n.restX, n.restY, n.restZ);
        const maxDrift = 0.62 * sc;
        const ddx = n.wx - restW.x;
        const ddy = n.wy - restW.y;
        const ddz = n.wz - restW.z;
        const dLen = Math.hypot(ddx, ddy, ddz);
        if (dLen > maxDrift) {
          n.wx = restW.x + (ddx / dLen) * maxDrift;
          n.wy = restW.y + (ddy / dLen) * maxDrift;
          n.wz = restW.z + (ddz / dLen) * maxDrift;
        }
      }
    }

    // 2. Skin all high-res 3D softbody vertices smoothly from the 14 live 3D node displacements!
    const nodeDx = new Float32Array(nCount);
    const nodeDy = new Float32Array(nCount);
    const nodeDz = new Float32Array(nCount);
    let avgNodeX = 0;
    let avgNodeY = 0;
    let avgNodeZ = 0;

    for (let i = 0; i < nCount; i++) {
      const n = this.nodes[i];
      const restW = localToWorld(n.restX, n.restY, n.restZ);
      nodeDx[i] = n.wx - restW.x;
      nodeDy[i] = n.wy - restW.y;
      nodeDz[i] = n.wz - restW.z;
      avgNodeX += n.wx;
      avgNodeY += n.wy;
      avgNodeZ += n.wz;
    }
    avgNodeX /= nCount;
    avgNodeY /= nCount;
    avgNodeZ /= nCount;

    const posAttr = this.skinGeometry.attributes.position as THREE.BufferAttribute;
    const outAttr = this.outlineGeometry.attributes.position as THREE.BufferAttribute;
    const restV = this.vertRestLocal;
    const bIdx = this.bindIndices;
    const bW = this.bindWeights;

    for (let v = 0; v < this.vertCount; v++) {
      const v3 = v * 3;
      const lx = restV[v3];
      const ly = restV[v3 + 1];
      const lz = restV[v3 + 2];

      // Rest vertex position in world space
      const rwX = x + (lx * cosY + lz * sinY) * sc;
      const rwY = y + ly * sc;
      const rwZ = z + (-lx * sinY + lz * cosY) * sc;

      // Blend 3D physical displacements from the 4 nearest softbody nodes
      const b4 = v * 4;
      const i0 = bIdx[b4];
      const i1 = bIdx[b4 + 1];
      const i2 = bIdx[b4 + 2];
      const i3 = bIdx[b4 + 3];
      const w0 = bW[b4];
      const w1 = bW[b4 + 1];
      const w2 = bW[b4 + 2];
      const w3 = bW[b4 + 3];

      const dx = nodeDx[i0] * w0 + nodeDx[i1] * w1 + nodeDx[i2] * w2 + nodeDx[i3] * w3;
      const dy = nodeDy[i0] * w0 + nodeDy[i1] * w1 + nodeDy[i2] * w2 + nodeDy[i3] * w3;
      const dz = nodeDz[i0] * w0 + nodeDz[i1] * w1 + nodeDz[i2] * w2 + nodeDz[i3] * w3;

      // Store vertex position directly in WORLD space (softbodyMesh stays at origin!)
      posAttr.setXYZ(v, rwX + dx, rwY + dy, rwZ + dz);
    }

    posAttr.needsUpdate = true;
    this.skinGeometry.computeVertexNormals();

    // Synchronized crisp cartoon outline (2.6x thicker & glowing team color during Team rounds!)
    const normAttr = this.skinGeometry.attributes.normal as THREE.BufferAttribute;
    const outlineThick = (this.teamColorHex !== null ? 0.145 : 0.055) * s * sc;
    for (let v = 0; v < this.vertCount; v++) {
      const px = posAttr.getX(v);
      const py = posAttr.getY(v);
      const pz = posAttr.getZ(v);
      const nx = normAttr.getX(v);
      const ny = normAttr.getY(v);
      const nz = normAttr.getZ(v);
      outAttr.setXYZ(v, px + nx * outlineThick, py + ny * outlineThick, pz + nz * outlineThick);
    }
    outAttr.needsUpdate = true;

    // 3. Inner jelly core follows the real 3D softbody center-of-mass!
    this.coreMesh.position.set(avgNodeX, avgNodeY - 0.04 * sc, avgNodeZ);
    const crownNode = this.nodes[12];
    const bellyNode = this.nodes[13];
    const liveH = Math.max(0.35 * sc, crownNode.wy - bellyNode.wy);
    const restH = (crownNode.restY - bellyNode.restY) * sc;
    const syRatio = clamp(liveH / Math.max(0.01, restH), 0.52, 1.55);
    const sxzRatio = 1 / Math.sqrt(syRatio);
    this.coreMesh.scale.set(sc * sxzRatio, sc * syRatio, sc * sxzRatio);

    // 4. Anchor expressive eyes directly onto the LIVE FRONT SURFACE of the softbody!
    // Front lower node (0) + front-left/right upper nodes (6, 11) give exact front squish!
    this.root.position.set(x, y, z);
    const frontMidX = (this.nodes[0].wx * 0.4 + this.nodes[6].wx * 0.3 + this.nodes[11].wx * 0.3);
    const frontMidY = (this.nodes[0].wy * 0.25 + this.nodes[6].wy * 0.375 + this.nodes[11].wy * 0.375);
    const frontMidZ = (this.nodes[0].wz * 0.4 + this.nodes[6].wz * 0.3 + this.nodes[11].wz * 0.3);

    this.faceGroup.position.set(
      frontMidX - x + fwdX * 0.06 * sc,
      frontMidY - y + 0.05 * sc,
      frontMidZ - z + fwdZ * 0.06 * sc
    );
    this.faceGroup.rotation.y = yaw;
    // Tilt face naturally with live crown-over-belly lean!
    const leanX = (crownNode.wx - bellyNode.wx) * Math.cos(-yaw) - (crownNode.wz - bellyNode.wz) * Math.sin(-yaw);
    const leanZ = (crownNode.wx - bellyNode.wx) * Math.sin(-yaw) + (crownNode.wz - bellyNode.wz) * Math.cos(-yaw);
    this.faceGroup.rotation.x = clamp(leanZ * 0.9, -0.4, 0.4);
    this.faceGroup.rotation.z = clamp(-leanX * 0.9, -0.4, 0.4);

    // Hat rides snugly on the upper dome near Crown Node (12) and tilts adorably with the jelly lean!
    const hatOffsetY = getHatAnchorOffsetY(this.currentHat);
    this.hatAnchor.position.set(
      crownNode.wx - x,
      crownNode.wy - y + hatOffsetY * sc,
      crownNode.wz - z
    );
    this.hatAnchor.rotation.y = yaw;
    this.hatAnchor.rotation.x = clamp(leanZ * 0.65, -0.32, 0.32);
    this.hatAnchor.rotation.z = clamp(-leanX * 0.65, -0.32, 0.32);

    // Held item rides at the character's right side (local -X, slightly forward +Z) like a right hand!
    const rightX = -cosY;
    const rightZ = sinY;
    const handSide = 1.05 * s * sc;
    const handFwd = (0.38 + Math.cos(this.crawlPhase) * 0.09 * moveBlend) * s * sc;
    const handBobY =
      (0.04 + Math.sin(this.idlePhase * 1.4) * 0.04 + Math.sin(this.crawlPhase) * 0.08 * moveBlend) *
      s *
      sc;
    this.handAnchor.position.set(
      avgNodeX - x + rightX * handSide + fwdX * handFwd,
      avgNodeY - y + handBobY,
      avgNodeZ - z + rightZ * handSide + fwdZ * handFwd
    );
    this.handAnchor.rotation.y = yaw;
    this.handAnchor.rotation.x = clamp(leanZ * 0.5, -0.28, 0.28);
    this.handAnchor.rotation.z = clamp(-leanX * 0.5, -0.28, 0.28);

    // Periodic cute blinking + wide-eyed impact surprise!
    this.surpriseTimer = Math.max(0, this.surpriseTimer - safeDt);
    this.blinkTimer -= safeDt;
    if (this.blinkTimer <= 0) {
      this.blinkDuration = 0.13;
      this.blinkTimer = 2.2 + Math.random() * 2.8;
    }
    let eyeScaleY = 1.0;
    if (this.blinkDuration > 0) {
      this.blinkDuration = Math.max(0, this.blinkDuration - safeDt);
      eyeScaleY = 0.14;
    } else if (this.surpriseTimer > 0 || !grounded) {
      eyeScaleY = 1.22;
    }
    for (const target of this.eyeBlinkTargets) {
      target.scale.set(1, eyeScaleY, 1);
    }

    const cosNeg = Math.cos(-yaw);
    const sinNeg = Math.sin(-yaw);
    const localVelX = vx * cosNeg - vz * sinNeg;
    const lookX = clamp(localVelX * 0.015, -0.045, 0.045) * s;
    const lookY = clamp(vy * 0.008, -0.04, 0.05) * s;
    for (const p of this.pupilTargets) {
      p.obj.position.set(p.baseX + lookX, p.baseY + lookY, p.baseZ);
    }
    for (const spin of this.dizzySpinTargets) {
      spin.rotation.z -= safeDt * 4.2;
    }
    if (this.visorScannerMesh) {
      this.visorScannerMesh.rotation.y = Math.sin(this.idlePhase * 2.2) * 0.58;
    }

    if (this.heldObject && this.currentHeldItem === 'bomb') {
      const spark = this.heldObject.getObjectByName('bomb_spark');
      if (spark) {
        spark.scale.setScalar(0.8 + Math.sin(performance.now() * 0.025) * 0.45);
      }
    }

    if (this.hatObject) {
      if (this.currentHat === 'crown' || this.currentHat === 'zombie') {
        this.hatObject.rotation.y += safeDt * 2.2;
      } else if (this.currentHat === 'bomb') {
        const spark = this.hatObject.getObjectByName('bomb_spark');
        if (spark) {
          spark.scale.setScalar(0.8 + Math.sin(performance.now() * 0.025) * 0.45);
        }
      } else if (this.currentHat === 'propeller') {
        const blades = this.hatObject.getObjectByName('propeller_blades');
        if (blades) {
          blades.rotation.y += safeDt * (9 + horizontalSpeed * 4.5 + (grounded ? 0 : 10));
        }
      } else if (this.currentHat === 'halo') {
        const halo = this.hatObject.getObjectByName('halo_ring');
        if (halo) {
          halo.position.y = (0.42 + Math.sin(this.idlePhase * 1.6) * 0.05) * s;
        }
      } else if (this.currentHat === 'sprout') {
        const sprout = this.hatObject.getObjectByName('sprout_top');
        if (sprout) {
          sprout.rotation.z = Math.sin(this.idlePhase * 1.8) * 0.14;
        }
      } else if (this.currentHat === 'ufo') {
        const ufo = this.hatObject.getObjectByName('ufo_top');
        if (ufo) {
          ufo.rotation.y += safeDt * 1.8;
          ufo.position.y = (0.42 + Math.sin(this.idlePhase * 1.7) * 0.045) * s;
        }
      } else if (this.currentHat === 'antenna') {
        const ant = this.hatObject.getObjectByName('antenna_top');
        if (ant) {
          ant.rotation.z = Math.sin(this.idlePhase * 2.2) * 0.12;
        }
      } else if (this.currentHat === 'cake') {
        const flame = this.hatObject.getObjectByName('cake_flame');
        if (flame) {
          const flick = 0.88 + Math.sin(this.idlePhase * 7.5) * 0.18;
          flame.scale.set(0.95, flick, 0.95);
        }
      } else if (this.currentHat === 'ducky') {
        const duck = this.hatObject.getObjectByName('ducky_top');
        if (duck) {
          duck.rotation.z = Math.sin(this.idlePhase * 1.6) * 0.07;
        }
      }
    }

    // 5. Dynamic contact shadow matching the live softbody footprint!
    if (shadowY !== null && this.entityVisible && this.baseOpacityMultiplier > 0.005) {
      this.contactShadow.visible = true;
      const heightAbove = Math.max(0, y - shadowY - 0.5 * sc);
      const shrink = Math.max(0.32, 1 - heightAbove * 0.16);
      this.contactShadow.position.set(bellyNode.wx, shadowY + 0.022, bellyNode.wz);
      this.contactShadow.scale.setScalar(shrink * sc * sxzRatio);
      (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
        0.08,
        0.36 - heightAbove * 0.06
      );
    } else {
      this.contactShadow.visible = false;
    }

    // 6. Prominent ground team ring following the slime cleanly on any surface
    if (
      this.teamColorHex !== null &&
      shadowY !== null &&
      this.entityVisible &&
      this.baseOpacityMultiplier > 0.05
    ) {
      const pulse = 1.0 + Math.sin(this.idlePhase * 4.2) * 0.055;
      this.teamRingGroup.visible = true;
      this.teamRingGroup.position.set(bellyNode.wx, shadowY + 0.032, bellyNode.wz);
      this.teamRingGroup.scale.setScalar(sc * sxzRatio * pulse);
      this.teamRingMat.opacity = 0.94 * this.baseOpacityMultiplier;
      this.teamRingOuterMat.opacity = 0.78 * this.baseOpacityMultiplier;
    } else {
      this.teamRingGroup.visible = false;
    }
  }

  public dispose(): void {
    this.skinGeometry.dispose();
    this.outlineGeometry.dispose();
    this.softbodyMaterial.dispose();
    this.outlineMaterial.dispose();
    this.coreMesh.geometry.dispose();
    this.coreMaterial.dispose();
    this.faceGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.hatAnchor.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.handAnchor.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.bubbleMesh.geometry.dispose();
    (this.bubbleMesh.material as THREE.Material).dispose();
    this.contactShadow.geometry.dispose();
    (this.contactShadow.material as THREE.Material).dispose();
    this.teamRingGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    this.teamRingMat.dispose();
    this.teamRingOuterMat.dispose();
    this.nametagTexture?.dispose();
    this.nametagSprite.material.dispose();
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
