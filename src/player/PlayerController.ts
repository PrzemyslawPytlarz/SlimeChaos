import type RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import { AudioManager } from '../core/AudioManager';
import {
  CosmeticHatId,
  EyeStyleId,
  sanitizeCosmeticHatId,
  sanitizeEyeStyleId,
} from '../core/cosmetics';
import { PlayerRuntimeView } from '../core/RoundContext';
import { getSlimeColor, InputSlotType, PlayerId, Vec3Like } from '../core/types';
import type { PlayerNetSnapshot } from '../net/NetProtocol';
import { BotBrain } from './BotBrain';
import {
  CharacterMesh,
  ModeHatType,
  RivalColliderSnapshot,
  SoftbodyWorldResolver,
} from './CharacterMesh';
import { PlayerInputFrame } from './InputProvider';
import {
  BASE_COLLIDER_HALF_HEIGHT,
  BASE_COLLIDER_RADIUS,
  BASE_GRAVITY,
  COYOTE_TIME,
  createBasePlayerStats,
  JUMP_BUFFER_TIME,
  MAX_EXTERNAL_VELOCITY,
  PlayerStats,
} from './PlayerStats';

export class PlayerController implements PlayerRuntimeView {
  public readonly id: PlayerId;
  public readonly name: string;
  public readonly inputSlot: InputSlotType;
  public readonly isBot: boolean;
  public colorIndex: number;
  public colorCss: string;
  public colorHex: number;
  public cosmeticHatId: CosmeticHatId = 'none';
  public eyeStyleId: EyeStyleId = 'classic';
  public teamId: number | null = null;
  public teamColorHex: number | null = null;
  public readonly mesh: CharacterMesh;
  public readonly botBrain: BotBrain;

  public stats: PlayerStats = createBasePlayerStats();
  public alive = true;
  public respawnTimer = 0;
  public score = 0;
  public health = 100;
  public maxHealth = 100;
  public role = 'player';
  public actionCooldown = 0;
  public mineCooldown = 0;
  public shieldTimer = 0;
  public bubbleShieldActive = false;
  public movementLocked = false;
  public standingStillTime = 0;
  public scaleMultiplier = 1.0;
  public isGrounded = false;
  public holdingItem: string | null = null;

  public readonly rigidBody: RAPIER.RigidBody;
  public collider: RAPIER.Collider;

  private readonly rapier: typeof RAPIER;
  private readonly world: RAPIER.World;
  private readonly audio: AudioManager;

  // Separated velocities for crisp non-slippery control & strictly bounded external forces
  private ownVx = 0;
  private ownVz = 0;
  private knockVx = 0;
  private knockVz = 0;
  private externalVx = 0;
  private externalVz = 0;
  private externalTargetVx = 0;
  private externalTargetVz = 0;
  private platformCarryVx = 0;
  private platformCarryVz = 0;

  private facingYaw = 0;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private airJumpsUsed = 0;
  private wasGrounded = false;
  private lockedPos: Vec3Like = { x: 0, y: 1.5, z: 0 };
  private lastShadowY: number | null = 0;
  private lastMoveDirX = 0;
  private lastMoveDirZ = 1;

  constructor(
    id: PlayerId,
    name: string,
    inputSlot: InputSlotType,
    spawnPos: Vec3Like,
    rapier: typeof RAPIER,
    world: RAPIER.World,
    scene: THREE.Scene,
    audio: AudioManager,
    colorIndex?: number,
    hatId?: CosmeticHatId,
    eyeId?: EyeStyleId
  ) {
    this.id = id;
    this.name = name;
    this.inputSlot = inputSlot;
    this.isBot = inputSlot === 'bot';
    const col = getSlimeColor(colorIndex, id);
    this.colorIndex = col.index;
    this.colorCss = col.css;
    this.colorHex = col.hex;
    this.cosmeticHatId = sanitizeCosmeticHatId(hatId);
    this.eyeStyleId = sanitizeEyeStyleId(eyeId);
    this.rapier = rapier;
    this.world = world;
    this.audio = audio;

    this.botBrain = new BotBrain(id + 1);
    this.mesh = new CharacterMesh(name, this.colorHex, this.colorCss);
    this.mesh.setCosmeticHat(this.cosmeticHatId);
    this.mesh.setEyeStyle(this.eyeStyleId);
    this.mesh.addToScene(scene);

    const bodyDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setLinearDamping(0.0)
      .setGravityScale(0.0) // We apply controlled custom gravity for crisp jump arcs & Moon/Zero-G cards
      .lockRotations();

    this.rigidBody = world.createRigidBody(bodyDesc);
    this.collider = this.createSizedCollider(1.0);
    this.lockedPos = { ...spawnPos };
  }

  private createSizedCollider(scaleMult: number): RAPIER.Collider {
    const colDesc = this.rapier.ColliderDesc.capsule(
      BASE_COLLIDER_HALF_HEIGHT * scaleMult,
      BASE_COLLIDER_RADIUS * scaleMult
    )
      .setFriction(0.0)
      .setRestitution(0.0)
      .setDensity(1.0);
    return this.world.createCollider(colDesc, this.rigidBody);
  }

  public getColliderRadius(): number {
    return BASE_COLLIDER_RADIUS * this.scaleMultiplier;
  }

  public getColliderHalfHeight(): number {
    return BASE_COLLIDER_HALF_HEIGHT * this.scaleMultiplier;
  }

  public setScaleMultiplier(scale: number): void {
    const clamped = Math.max(0.42, Math.min(2.3, scale));
    if (Math.abs(clamped - this.scaleMultiplier) < 0.01) return;
    this.scaleMultiplier = clamped;
    this.world.removeCollider(this.collider, true);
    this.collider = this.createSizedCollider(clamped);
    this.mesh.setScaleMultiplier(clamped);
  }

  public applyStats(stats: PlayerStats): void {
    this.stats = stats;
    this.setScaleMultiplier(stats.scaleMultiplier);
    if (stats.startBubbleShield) {
      this.bubbleShieldActive = true;
    }
  }

  public setMovementLocked(locked: boolean, anchorPos?: Vec3Like): void {
    this.movementLocked = locked;
    if (locked) {
      const p = anchorPos ?? this.getPosition();
      this.lockedPos = { ...p };
      this.ownVx = 0;
      this.ownVz = 0;
      this.knockVx = 0;
      this.knockVz = 0;
      this.externalVx = 0;
      this.externalVz = 0;
      this.externalTargetVx = 0;
      this.externalTargetVz = 0;
      this.rigidBody.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
      this.rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  public getPosition(): Vec3Like {
    const t = this.rigidBody.translation();
    return { x: t.x, y: t.y, z: t.z };
  }

  public getVelocity(): Vec3Like {
    const v = this.rigidBody.linvel();
    return { x: v.x, y: v.y, z: v.z };
  }

  public getFacingYaw(): number {
    return this.facingYaw;
  }

  public getSpeedHorizontal(): number {
    const v = this.rigidBody.linvel();
    return Math.hypot(v.x, v.z);
  }

  public getExternalVelocityMagnitude(): number {
    return Math.hypot(this.externalVx, this.externalVz);
  }

  public setPosition(x: number, y: number, z: number): void {
    this.rigidBody.setTranslation({ x, y, z }, true);
    if (this.movementLocked) {
      this.lockedPos = { x, y, z };
    }
  }

  public setVelocity(x: number, y: number, z: number): void {
    this.ownVx = x;
    this.ownVz = z;
    this.rigidBody.setLinvel({ x, y, z }, true);
  }

  public setPlatformCarry(vx: number, vz: number): void {
    this.platformCarryVx = vx;
    this.platformCarryVz = vz;
  }

  public addExternalVelocityTarget(vx: number, vz: number): void {
    if (this.movementLocked || !this.alive) return;
    this.externalTargetVx += vx;
    this.externalTargetVz += vz;
  }

  public addKnockback(vx: number, vy: number, vz: number, bypassShield = false): void {
    if (this.movementLocked || !this.alive) return;

    if (!bypassShield && (this.shieldTimer > 0 || this.bubbleShieldActive)) {
      if (this.bubbleShieldActive && this.shieldTimer <= 0) {
        this.bubbleShieldActive = false;
        this.audio.playShield();
        this.mesh.triggerSquash(0.24);
      }
      return;
    }

    const mult = this.stats.knockbackTakenMultiplier * (this.stats.glassCannon ? 1.55 : 1.0);
    this.knockVx += vx * mult;
    this.knockVz += vz * mult;

    const curVel = this.rigidBody.linvel();
    this.rigidBody.setLinvel(
      {
        x: curVel.x + vx * mult,
        y: Math.max(curVel.y, vy * Math.min(1.6, mult)),
        z: curVel.z + vz * mult,
      },
      true
    );
    this.mesh.triggerSquash(0.26);
    this.mesh.triggerImpact(vx * mult, vy, vz * mult);
  }

  /**
   * Gentle universal bump (non-Sumo) — intentionally does NOT pop Bubble Shield
   * and applies zero stun.
   */
  public applyGentleBump(vx: number, vy: number, vz: number): void {
    if (this.movementLocked || !this.alive) return;
    this.knockVx += vx;
    this.knockVz += vz;
    const curVel = this.rigidBody.linvel();
    this.rigidBody.setLinvel(
      {
        x: curVel.x + vx,
        y: Math.max(curVel.y, vy),
        z: curVel.z + vz,
      },
      true
    );
    this.mesh.triggerSquash(0.14);
    this.mesh.triggerImpact(vx, vy, vz);
  }

  /**
   * Smooth body pushing displacement (walking directly into another player).
   */
  public applyBodyShove(vx: number, vz: number): void {
    if (this.movementLocked || !this.alive) return;
    this.knockVx += vx;
    this.knockVz += vz;
  }

  public triggerSquash(amount = 0.25): void {
    this.mesh.triggerSquash(amount);
  }

  public setHatType(hat: ModeHatType): void {
    this.mesh.setHatType(hat);
  }

  public setCosmeticHat(hatId: CosmeticHatId | undefined): void {
    const clean = sanitizeCosmeticHatId(hatId);
    this.cosmeticHatId = clean;
    this.mesh.setCosmeticHat(clean);
  }

  public setEyeStyle(eyeId: EyeStyleId | undefined): void {
    const clean = sanitizeEyeStyleId(eyeId);
    this.eyeStyleId = clean;
    this.mesh.setEyeStyle(clean);
  }

  public setTeam(teamId: number | null, colorHex: number | null): void {
    this.teamId = teamId;
    this.teamColorHex = colorHex;
    this.mesh.setTeamColor(colorHex);
  }

  public setOpacity(alpha: number): void {
    this.mesh.setOpacity(alpha);
  }

  public setColor(colorIndex: number): void {
    const col = getSlimeColor(colorIndex, this.id);
    this.colorIndex = col.index;
    this.colorCss = col.css;
    this.colorHex = col.hex;
    this.mesh.setBaseColor(col.hex);
  }

  public setBodyTint(hex: number | null): void {
    this.mesh.setBodyTint(hex);
  }

  public setOverheadTag(text: string | null): void {
    this.mesh.setOverheadTag(text);
  }

  public getOverheadTag(): string | null {
    return this.mesh.getOverheadTag();
  }

  public getMaxAirJumps(): number {
    return this.stats.maxAirJumps;
  }

  public exportNetSnapshot(actionCooldownRatio: number): PlayerNetSnapshot {
    const pos = this.getPosition();
    const vel = this.getVelocity();
    return {
      id: this.id,
      x: Number(pos.x.toFixed(3)),
      y: Number(pos.y.toFixed(3)),
      z: Number(pos.z.toFixed(3)),
      vx: Number(vel.x.toFixed(2)),
      vy: Number(vel.y.toFixed(2)),
      vz: Number(vel.z.toFixed(2)),
      yaw: Number(this.facingYaw.toFixed(3)),
      alive: this.alive,
      grounded: this.isGrounded,
      scale: Number(this.scaleMultiplier.toFixed(3)),
      hat: this.mesh.getHatType(),
      held: this.mesh.getHeldItemType(),
      tint: this.mesh.getBodyTint(),
      teamColor: this.teamColorHex,
      opacity: Number(this.mesh.getOpacity().toFixed(2)),
      bubble: this.mesh.isBubbleVisible(),
      bubbleColor: this.mesh.getBubbleColorHex(),
      tag: this.mesh.getOverheadTag(),
      score: Number(this.score.toFixed(2)),
      health: Number(this.health.toFixed(2)),
      role: this.role,
      actionCooldownRatio: Number(actionCooldownRatio.toFixed(2)),
    };
  }

  public markEliminated(): void {
    this.alive = false;
    this.mesh.setVisible(false);
    // Park rigid body safely out of play so dead players never collide
    this.rigidBody.setTranslation({ x: 0, y: -100 - this.id * 5, z: 0 }, true);
    this.rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ownVx = 0;
    this.ownVz = 0;
    this.knockVx = 0;
    this.knockVz = 0;
    this.externalVx = 0;
    this.externalVz = 0;
    this.externalTargetVx = 0;
    this.externalTargetVz = 0;
  }

  public respawnAt(pos: Vec3Like): void {
    this.alive = true;
    this.respawnTimer = 0;
    this.ownVx = 0;
    this.ownVz = 0;
    this.knockVx = 0;
    this.knockVz = 0;
    this.externalVx = 0;
    this.externalVz = 0;
    this.externalTargetVx = 0;
    this.externalTargetVz = 0;
    this.standingStillTime = 0;
    this.rigidBody.setTranslation({ x: pos.x, y: pos.y, z: pos.z }, true);
    this.rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.mesh.setVisible(true);
    this.mesh.triggerSquash(-0.25);
  }

  /**
   * Fixed 60 Hz physics step for this player.
   * Returns true if a jump was executed on this step (used by Jump Shockwave card).
   */
  public fixedUpdate(
    dt: number,
    input: PlayerInputFrame,
    allowInput: boolean,
    worldResolver?: SoftbodyWorldResolver,
    rivalColliders?: readonly RivalColliderSnapshot[]
  ): { jumped: boolean } {
    let jumped = false;

    if (!this.alive) {
      this.externalTargetVx = 0;
      this.externalTargetVz = 0;
      return { jumped: false };
    }

    // Cooldowns & timers
    this.actionCooldown = Math.max(0, this.actionCooldown - dt);
    this.mineCooldown = Math.max(0, this.mineCooldown - dt);
    this.shieldTimer = Math.max(0, this.shieldTimer - dt);

    if (this.movementLocked) {
      this.rigidBody.setTranslation(
        { x: this.lockedPos.x, y: this.lockedPos.y, z: this.lockedPos.z },
        true
      );
      this.rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.externalTargetVx = 0;
      this.externalTargetVz = 0;
      this.standingStillTime = 0;
      this.mesh.setBubbleVisible(false);
      this.mesh.updateVisual(dt, this.lockedPos.x, this.lockedPos.y, this.lockedPos.z, this.facingYaw, 0, true, this.lockedPos.y - 0.6);
      return { jumped: false };
    }

    // 1. Grounded check + contact shadow raycast (excluding our own collider)
    // Require an upward-facing surface normal (normal.y > 0.65) and positive TOI so scraping
    // vertical cliff/slab walls NEVER falsely resets isGrounded or airJumpsUsed!
    const pos = this.rigidBody.translation();
    const bottomOffset = (BASE_COLLIDER_HALF_HEIGHT + BASE_COLLIDER_RADIUS) * this.scaleMultiplier;
    const ray = new this.rapier.Ray({ x: pos.x, y: pos.y, z: pos.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRayAndGetNormal(
      ray,
      18.0,
      true,
      undefined,
      undefined,
      this.collider,
      this.rigidBody
    );

    const curVel = this.rigidBody.linvel();
    const hitFloorNormal = hit !== null && hit.timeOfImpact > 0.002 && hit.normal.y > 0.65;
    if (hit !== null && hit.normal.y > 0.5 && hit.timeOfImpact > 0.002) {
      const hitY = pos.y - hit.timeOfImpact;
      this.lastShadowY = hitY;
      this.isGrounded = hitFloorNormal && hit.timeOfImpact <= bottomOffset + 0.14 && curVel.y <= 1.2;
    } else {
      this.lastShadowY = null;
      this.isGrounded = false;
    }

    if (this.isGrounded && !this.wasGrounded && curVel.y < -1.5) {
      this.mesh.triggerSquash(0.24);
      this.audio.playLand();
      if (this.stats.superTrampoline) {
        // Super Trampoline auto-bounce on hard landing
        this.rigidBody.setLinvel({ x: curVel.x, y: this.stats.jumpVelocity * 0.92, z: curVel.z }, true);
        this.isGrounded = false;
        this.audio.playBounce();
      }
    }
    this.wasGrounded = this.isGrounded;

    if (this.isGrounded) {
      this.coyoteTimer = COYOTE_TIME;
      this.airJumpsUsed = 0;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    // 2. Process movement input (deliberate, non-slippery unless Ice Rink)
    let inX = allowInput ? input.moveX : 0;
    let inZ = allowInput ? input.moveZ : 0;
    if (this.stats.invertedControls) {
      inX = -inX;
      inZ = -inZ;
    }

    const inputMag = Math.hypot(inX, inZ);
    if (inputMag > 0.08) {
      const nx = inX / Math.max(1, inputMag);
      const nz = inZ / Math.max(1, inputMag);
      this.lastMoveDirX = nx;
      this.lastMoveDirZ = nz;
      const targetYaw = Math.atan2(nx, nz);
      this.facingYaw = lerpAngle(this.facingYaw, targetYaw, Math.min(1, dt * 16));
    } else if (this.stats.noBrakes && allowInput) {
      // No Brakes forces continuous motion in last facing direction
      inX = this.lastMoveDirX;
      inZ = this.lastMoveDirZ;
    }

    const targetOwnVx = inX * this.stats.walkSpeed;
    const targetOwnVz = inZ * this.stats.walkSpeed;

    if (this.stats.iceSlippery) {
      const iceAccel = inputMag > 0.08 || this.stats.noBrakes ? 8.5 : 1.7;
      this.ownVx = moveToward(this.ownVx, targetOwnVx, iceAccel * dt);
      this.ownVz = moveToward(this.ownVz, targetOwnVz, iceAccel * dt);
    } else {
      const accel = this.isGrounded ? this.stats.accelGround : this.stats.accelAir;
      const decel = this.isGrounded ? this.stats.decelGround : this.stats.accelAir * 0.65;
      const reversingX = targetOwnVx !== 0 && Math.sign(targetOwnVx) !== Math.sign(this.ownVx);
      const reversingZ = targetOwnVz !== 0 && Math.sign(targetOwnVz) !== Math.sign(this.ownVz);
      const rateX = targetOwnVx === 0 ? decel : accel * (reversingX ? this.stats.turnaroundBoost : 1);
      const rateZ = targetOwnVz === 0 ? decel : accel * (reversingZ ? this.stats.turnaroundBoost : 1);
      this.ownVx = moveToward(this.ownVx, targetOwnVx, rateX * dt);
      this.ownVz = moveToward(this.ownVz, targetOwnVz, rateZ * dt);
    }

    // 3. Smoothly interpolate & strictly cap external velocity <= MAX_EXTERNAL_VELOCITY (2.0 m/s)
    const extMag = Math.hypot(this.externalTargetVx, this.externalTargetVz);
    let clampedExtX = this.externalTargetVx;
    let clampedExtZ = this.externalTargetVz;
    if (extMag > MAX_EXTERNAL_VELOCITY) {
      clampedExtX = (clampedExtX / extMag) * MAX_EXTERNAL_VELOCITY;
      clampedExtZ = (clampedExtZ / extMag) * MAX_EXTERNAL_VELOCITY;
    }
    const extBlend = Math.min(1, dt * 7.5);
    this.externalVx += (clampedExtX - this.externalVx) * extBlend;
    this.externalVz += (clampedExtZ - this.externalVz) * extBlend;
    const curExtMag = Math.hypot(this.externalVx, this.externalVz);
    if (curExtMag > MAX_EXTERNAL_VELOCITY) {
      this.externalVx = (this.externalVx / curExtMag) * MAX_EXTERNAL_VELOCITY;
      this.externalVz = (this.externalVz / curExtMag) * MAX_EXTERNAL_VELOCITY;
    }
    // Reset per-tick external force accumulator for next step
    this.externalTargetVx = 0;
    this.externalTargetVz = 0;

    // 4. Decay knockback smoothly (low airborne decay so Sumo launches carry far!)
    const knockDecay = this.stats.iceSlippery ? 2.4 : this.isGrounded ? 6.8 : 2.3;
    this.knockVx *= Math.max(0, 1 - knockDecay * dt);
    this.knockVz *= Math.max(0, 1 - knockDecay * dt);
    if (Math.abs(this.knockVx) < 0.03) this.knockVx = 0;
    if (Math.abs(this.knockVz) < 0.03) this.knockVz = 0;

    // 5. Jump with coyote time & jump buffering
    if (allowInput && input.jumpPressed) {
      this.jumpBufferTimer = JUMP_BUFFER_TIME;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    let nextVy = curVel.y - BASE_GRAVITY * this.stats.gravityScale * dt;
    // Clamp fall speed gently for Zero-G Float
    if (this.stats.gravityScale < 0.25) {
      nextVy = Math.max(-2.6, nextVy);
    } else {
      nextVy = Math.max(-24, nextVy);
    }

    if (allowInput && this.stats.canJump && this.jumpBufferTimer > 0) {
      if (this.coyoteTimer > 0) {
        nextVy = this.stats.jumpVelocity;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.isGrounded = false;
        jumped = true;
        this.mesh.triggerSquash(-0.28);
        this.audio.playJump();
      } else if (this.airJumpsUsed < this.stats.maxAirJumps) {
        // Double Jump / Air Recovery: crisp upward lift + partial knockback cancel + instant steer snap
        nextVy = this.stats.jumpVelocity * (this.stats.maxAirJumps > 5 ? 0.8 : 0.92);
        this.knockVx *= 0.45;
        this.knockVz *= 0.45;
        if (inputMag > 0.08) {
          this.ownVx = inX * this.stats.walkSpeed * 1.15;
          this.ownVz = inZ * this.stats.walkSpeed * 1.15;
        }
        this.airJumpsUsed++;
        this.jumpBufferTimer = 0;
        jumped = true;
        this.mesh.triggerSquash(-0.3);
        this.audio.playJump();
      }
    }

    // 6. Smooth step-up & ledge mantle: if pushing into a low step/ramp OR hanging by the eyes
    // on a platform lip (up to ~70% of body height), smoothly climb up onto the walkable surface!
    let finalVx = this.ownVx + this.externalVx + this.knockVx + this.platformCarryVx;
    let finalVz = this.ownVz + this.externalVz + this.knockVz + this.platformCarryVz;

    if (allowInput && inputMag > 0.15 && curVel.y > -7.5) {
      const dirX = inX / inputMag;
      const dirZ = inZ / inputMag;
      const pushToward = finalVx * dirX + finalVz * dirZ;
      if (pushToward > 0.2) {
        const radius = BASE_COLLIDER_RADIUS * this.scaleMultiplier;
        const feetY = pos.y - bottomOffset;
        const headY = pos.y + bottomOffset;
        const maxFwdDist = radius + 0.24 * this.scaleMultiplier;

        const fwdOriginMid = { x: pos.x, y: pos.y - bottomOffset * 0.35, z: pos.z };
        const fwdOriginLow = { x: pos.x, y: feetY + 0.08 * this.scaleMultiplier, z: pos.z };
        const fwdDir = { x: dirX, y: 0, z: dirZ };

        let wallHit = this.world.castRayAndGetNormal(
          new this.rapier.Ray(fwdOriginMid, fwdDir),
          maxFwdDist,
          true,
          undefined,
          undefined,
          this.collider,
          this.rigidBody
        );
        if (!wallHit || wallHit.timeOfImpact <= 0.001 || wallHit.normal.y >= 0.65) {
          wallHit = this.world.castRayAndGetNormal(
            new this.rapier.Ray(fwdOriginLow, fwdDir),
            maxFwdDist,
            true,
            undefined,
            undefined,
            this.collider,
            this.rigidBody
          );
        }

        if (wallHit && wallHit.timeOfImpact > 0.001 && wallHit.normal.y < 0.65) {
          const probeDist = wallHit.timeOfImpact + 0.16 * this.scaleMultiplier;
          const probeStartY = headY + 0.24 * this.scaleMultiplier;
          const downMaxDist = probeStartY - feetY + 0.05 * this.scaleMultiplier;
          const topHit = this.world.castRayAndGetNormal(
            new this.rapier.Ray(
              { x: pos.x + dirX * probeDist, y: probeStartY, z: pos.z + dirZ * probeDist },
              { x: 0, y: -1, z: 0 }
            ),
            downMaxDist,
            true,
            undefined,
            undefined,
            this.collider,
            this.rigidBody
          );

          if (
            topHit &&
            topHit.timeOfImpact > 0.04 * this.scaleMultiplier &&
            topHit.normal.y > 0.72
          ) {
            const ledgeTopY = probeStartY - topHit.timeOfImpact;
            const stepHeight = ledgeTopY - feetY;
            const maxClimbHeight = 0.72 * this.scaleMultiplier;
            if (stepHeight >= 0.02 * this.scaleMultiplier && stepHeight <= maxClimbHeight) {
              const gravFactor = Math.sqrt(Math.max(0.35, this.stats.gravityScale));
              const climbVy = Math.max(4.6, Math.min(7.4, 3.8 + stepHeight * 5.2)) * gravFactor;
              if (nextVy < climbVy) {
                nextVy = climbVy;
              }
              // Keep gentle forward momentum onto the ledge so the curved belly clears the lip cleanly
              const minForward = this.stats.walkSpeed * 0.85;
              if (pushToward < minForward) {
                const boost = minForward - pushToward;
                finalVx += dirX * boost;
                finalVz += dirZ * boost;
              }
              if (stepHeight <= 0.28 * this.scaleMultiplier) {
                const liftY = Math.min(stepHeight, 3.6 * dt);
                this.rigidBody.setTranslation({ x: pos.x, y: pos.y + liftY, z: pos.z }, true);
              }
            }
          }
        }
      }
    }

    // Apply combined linear velocity to Rapier body (zero dash ever!)
    this.rigidBody.setLinvel({ x: finalVx, y: nextVy, z: finalVz }, true);

    // Clear per-step platform carry (re-applied by MovingPlatform collision pass)
    this.platformCarryVx = 0;
    this.platformCarryVz = 0;

    // 7. Standing-still tracking (used by Move or Die & Camo Freeze / Stealth Sprint)
    const horizSpeed = Math.hypot(this.ownVx, this.ownVz);
    if (horizSpeed < 0.35 && allowInput) {
      this.standingStillTime += dt;
    } else {
      this.standingStillTime = 0;
    }

    // Stealth visuals:
    // - Stealth Sprint: body, eyes, hat & held item vanish completely, but ground shadow remains visible (0.02)!
    // - Camo Freeze: must stand still briefly (0.65s) to fade & vanish completely including ground shadow (0.0)!
    if (this.stats.stealthSprint) {
      this.setOpacity(horizSpeed > 1.4 ? 0.02 : 1.0);
    } else if (this.stats.camoFreeze) {
      if (this.standingStillTime >= 0.65) {
        this.setOpacity(0.0);
      } else if (this.standingStillTime > 0.35) {
        const t = (this.standingStillTime - 0.35) / 0.3;
        this.setOpacity(1.0 - t * 0.75);
      } else {
        this.setOpacity(1.0);
      }
    } else {
      this.setOpacity(1.0);
    }

    // Bubble / active shield visual
    const showBubble = this.shieldTimer > 0 || this.bubbleShieldActive;
    this.mesh.setBubbleVisible(showBubble, this.shieldTimer > 0 ? 0xffd700 : 0x38e8ff);

    // 8. Sync true 3D softbody mesh against ALL arena & rival hitboxes!
    this.mesh.updateVisual(
      dt,
      pos.x,
      pos.y,
      pos.z,
      this.facingYaw,
      horizSpeed,
      this.isGrounded,
      this.lastShadowY,
      finalVx,
      nextVy,
      finalVz,
      worldResolver,
      rivalColliders,
      this.externalVx,
      this.externalVz
    );

    return { jumped };
  }

  public dispose(scene: THREE.Scene): void {
    this.mesh.removeFromScene(scene);
    this.mesh.dispose();
  }
}

function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
