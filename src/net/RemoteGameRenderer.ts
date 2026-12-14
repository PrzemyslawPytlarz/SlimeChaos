import * as THREE from 'three';
import { ArenaCamera } from '../arena/ArenaCamera';
import { BaseArena } from '../arena/BaseArena';
import {
  CosmeticHatId,
  EyeStyleId,
  sanitizeCosmeticHatId,
  sanitizeEyeStyleId,
} from '../core/cosmetics';
import { AudioManager } from '../core/AudioManager';
import { ContentRegistry } from '../core/ContentRegistry';
import { getArenaScaleForPlayerCount } from '../core/MatchSettings';
import type { RoundHudOverlayState } from '../core/RoundContext';
import { getSlimeColor, PlayerId, PlayerSlotConfig } from '../core/types';
import { ArenaEntities } from '../match/ArenaEntities';
import {
  getNearestLobbyStation,
  LOBBY_CAMERA_HALF_EXTENT,
  LobbyEnvironment3D,
  LobbyStationId,
} from '../match/LobbyWorld';
import { CharacterMesh } from '../player/CharacterMesh';
import { BASE_COLLIDER_HALF_HEIGHT, BASE_COLLIDER_RADIUS } from '../player/PlayerStats';
import {
  HostToClientMessage,
  LobbyPlayerNetSnapshot,
  LobbyWorldNetSnapshot,
  ModeVisualsNetSnapshot,
  NetGameEvent,
  PlayerNetSnapshot,
  WorldNetSnapshot,
} from './NetProtocol';

interface RemotePlayerVisual {
  id: PlayerId;
  mesh: CharacterMesh;
  curX: number;
  curY: number;
  curZ: number;
  curYaw: number;
  target: PlayerNetSnapshot | null;
  initialized: boolean;
}

interface RemoteLobbyVisual {
  id: PlayerId;
  mesh: CharacterMesh;
  curX: number;
  curY: number;
  curZ: number;
  curYaw: number;
  colorIndex: number;
  hatId: CosmeticHatId;
  eyeId: EyeStyleId;
  target: LobbyPlayerNetSnapshot | null;
  initialized: boolean;
}

/**
 * Local 60 FPS Three.js renderer for remote /game/:CODE PCs.
 * Mirrors the Host's 30 Hz compact world snapshots with smooth interpolation,
 * live 14-node 3D softbody physics, all 20 modes' visuals, 16-piece shatter VFX,
 * and procedural Web Audio SFX with zero Rapier3D physics overhead.
 */
export class RemoteGameRenderer {
  public latestSnapshot: WorldNetSnapshot | null = null;
  public latestHud: RoundHudOverlayState | null = null;
  public currentModeId = 'sumo_knockout';
  public currentMapId = 'floating_courtyard';
  public activeCardIds: string[] = [];
  public roundIndex = 0;
  public totalPlannedRounds = 0;
  public isSuddenDeath = false;

  private arena: BaseArena | null = null;
  private entities: ArenaEntities | null = null;
  private lobbyEnv: LobbyEnvironment3D | null = null;
  private lobbyPlayers: Map<PlayerId, RemoteLobbyVisual> = new Map();
  private lobbyElapsed = 0;
  private lastLobbyTick = -1;
  private lobbySnapshotAgeSec = 0;
  private snapshotAgeSec = 0;
  private estimatedPingMs = 0;
  private localSlotId: PlayerId | null = null;
  private localMoveX = 0;
  private localMoveZ = 0;
  private discoSpeed = 0;
  private players: Map<PlayerId, RemotePlayerVisual> = new Map();
  private playerColorHexMap: Map<PlayerId, number> = new Map();
  private modePropGroup: THREE.Group | null = null;

  // Mode-specific 3D mirror handles
  private ringMesh: THREE.Mesh | null = null;
  private beamMesh: THREE.Mesh | null = null;
  private beamImpactRing: THREE.Mesh | null = null;
  private beamChargeDisc: THREE.Mesh | null = null;
  private discoGroup: THREE.Group | null = null;
  private eyeGroup: THREE.Group | null = null;
  private eyeIrisMat: THREE.MeshStandardMaterial | null = null;
  private eyeRingMat: THREE.MeshBasicMaterial | null = null;
  private hillGroup: THREE.Group | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: ArenaCamera,
    private readonly registry: ContentRegistry,
    private readonly audio: AudioManager
  ) {}

  public mountBackdrop(mapId: string): void {
    this.teardownRound();
    const mapMeta = this.registry.getMap(mapId) ?? this.registry.maps[0];
    this.arena = new BaseArena(mapMeta, this.scene, null, null, 'none');
    this.camera.setMode('menu_orbit', this.arena.halfExtent);
  }

  public mountLobby(): void {
    if (this.lobbyEnv) return;
    this.teardownRound();
    this.lobbyEnv = new LobbyEnvironment3D(this.scene);
    this.lobbyElapsed = 0;
    this.lastLobbyTick = -1;
    this.camera.resetEffects();
    this.camera.setMode('gameplay', LOBBY_CAMERA_HALF_EXTENT);
  }

  public isLobbyMounted(): boolean {
    return this.lobbyEnv !== null;
  }

  public setEstimatedPing(pingMs: number): void {
    this.estimatedPingMs = Number.isFinite(pingMs) ? Math.max(0, Math.min(400, pingMs)) : 0;
  }

  public setLocalControlHint(slotId: PlayerId | null, moveX: number, moveZ: number): void {
    this.localSlotId = slotId;
    this.localMoveX = Number.isFinite(moveX) ? moveX : 0;
    this.localMoveZ = Number.isFinite(moveZ) ? moveZ : 0;
  }

  public getRemotePlayerPosition(slotId: PlayerId): { x: number; y: number; z: number } | null {
    const rp = this.players.get(slotId);
    if (!rp) return null;
    return { x: rp.curX, y: rp.curY, z: rp.curZ };
  }

  public applyLobbySnapshot(snap: LobbyWorldNetSnapshot): void {
    if (!this.lobbyEnv) this.mountLobby();
    if (snap.tick < this.lastLobbyTick && this.lastLobbyTick - snap.tick < 500) {
      return;
    }
    this.lastLobbyTick = snap.tick;
    this.lobbySnapshotAgeSec = 0;
    if (this.lobbyEnv) {
      if (snap.ball) {
        this.lobbyEnv.setSoccerBallTransform(
          snap.ball.x,
          snap.ball.y,
          snap.ball.z,
          snap.ball.qx,
          snap.ball.qy,
          snap.ball.qz,
          snap.ball.qw
        );
      }
      if (snap.goals) {
        this.lobbyEnv.setGoalScores(snap.goals[0], snap.goals[1]);
      }
      if (snap.bouncePulse && snap.bouncePulse > 0) {
        this.lobbyEnv.triggerBouncePadPulse();
      }
    }
    const activeIds = new Set(snap.players.map((p) => p.id));

    for (const [id, lp] of this.lobbyPlayers) {
      if (!activeIds.has(id)) {
        lp.mesh.removeFromScene(this.scene);
        lp.mesh.dispose();
        this.lobbyPlayers.delete(id);
      }
    }

    for (const ps of snap.players) {
      let lp = this.lobbyPlayers.get(ps.id);
      if (!lp) {
        const col = getSlimeColor(ps.colorIndex, ps.id);
        const hatId = sanitizeCosmeticHatId(ps.hatId);
        const eyeId = sanitizeEyeStyleId(ps.eyeId);
        const mesh = new CharacterMesh(`P${ps.id + 1}`, col.hex, col.css);
        mesh.setCosmeticHat(hatId);
        mesh.setEyeStyle(eyeId);
        mesh.addToScene(this.scene);
        lp = {
          id: ps.id,
          mesh,
          curX: ps.x,
          curY: ps.y,
          curZ: ps.z,
          curYaw: ps.yaw,
          colorIndex: ps.colorIndex,
          hatId,
          eyeId,
          target: ps,
          initialized: true,
        };
        this.lobbyPlayers.set(ps.id, lp);
      } else {
        lp.target = ps;
        if (lp.colorIndex !== ps.colorIndex) {
          lp.colorIndex = ps.colorIndex;
          lp.mesh.setBaseColor(getSlimeColor(ps.colorIndex, ps.id).hex);
        }
        const nextHat = sanitizeCosmeticHatId(ps.hatId);
        if (lp.hatId !== nextHat) {
          lp.hatId = nextHat;
          lp.mesh.setCosmeticHat(nextHat);
        }
        const nextEye = sanitizeEyeStyleId(ps.eyeId);
        if (lp.eyeId !== nextEye) {
          lp.eyeId = nextEye;
          lp.mesh.setEyeStyle(nextEye);
        }
      }
    }
  }

  public getNearLobbyStationForSlot(slotId: PlayerId): LobbyStationId | null {
    const lp = this.lobbyPlayers.get(slotId);
    if (!lp) return null;
    return getNearestLobbyStation(lp.curX, lp.curZ);
  }

  public pickLobbyStationAtNdc(ndcX: number, ndcY: number): LobbyStationId | null {
    if (!this.lobbyEnv) return null;
    return this.lobbyEnv.pickStationAtNdc(ndcX, ndcY, this.camera.camera);
  }

  public startRound(msg: Extract<HostToClientMessage, { type: 'H2C_ROUND_START' }>): void {
    this.teardownRound();
    this.currentModeId = msg.modeId;
    this.currentMapId = msg.mapId;
    this.activeCardIds = [...msg.activeCardIds];
    this.roundIndex = msg.roundIndex;
    this.totalPlannedRounds = msg.totalPlannedRounds;
    this.isSuddenDeath = msg.isSuddenDeath;

    const modeMeta = this.registry.getMode(msg.modeId) ?? this.registry.modes[0];
    const mapMeta = this.registry.getMap(msg.mapId) ?? this.registry.maps[0];
    const arenaScale = msg.arenaScale ?? getArenaScaleForPlayerCount(msg.playerSlots.length);

    this.arena = new BaseArena(mapMeta, this.scene, null, null, modeMeta.gridType, arenaScale);
    this.entities = new ArenaEntities(this.scene);
    this.playerColorHexMap.clear();

    msg.playerSlots.forEach((slot: PlayerSlotConfig, idx: number) => {
      const col = getSlimeColor(slot.colorIndex, slot.id);
      this.playerColorHexMap.set(slot.id, col.hex);
      const sp = this.arena!.spawnPoints[idx % this.arena!.spawnPoints.length] ?? {
        x: 0,
        y: 1.5,
        z: 0,
      };
      const mesh = new CharacterMesh(slot.name, col.hex, col.css);
      mesh.setCosmeticHat(sanitizeCosmeticHatId(slot.hatId));
      mesh.setEyeStyle(sanitizeEyeStyleId(slot.eyeId));
      mesh.addToScene(this.scene);
      this.players.set(slot.id, {
        id: slot.id,
        mesh,
        curX: sp.x,
        curY: sp.y + 0.25,
        curZ: sp.z,
        curYaw: 0,
        target: null,
        initialized: false,
      });
    });

    this.buildModeVisuals(msg.modeId);
    this.camera.resetEffects();
    this.camera.setMode('gameplay', this.arena.halfExtent);
  }

  public applySnapshot(snap: WorldNetSnapshot): void {
    if (this.latestSnapshot && snap.tick < this.latestSnapshot.tick) {
      return; // Ignore out-of-order stale UDP packets
    }
    if (snap.hud) {
      this.latestHud = snap.hud;
    }
    this.latestSnapshot = snap.hud || !this.latestHud ? snap : { ...snap, hud: this.latestHud };
    this.snapshotAgeSec = 0;
    if (typeof snap.modeVisuals.discoSpeed === 'number') {
      this.discoSpeed = snap.modeVisuals.discoSpeed;
    }

    for (const ps of snap.players) {
      const rp = this.players.get(ps.id);
      if (!rp) continue;
      rp.target = ps;
      if (!rp.initialized) {
        rp.curX = ps.x;
        rp.curY = ps.y;
        rp.curZ = ps.z;
        rp.curYaw = ps.yaw;
        rp.initialized = true;
      }
      rp.mesh.setVisible(ps.alive);
      rp.mesh.setScaleMultiplier(ps.scale);
      rp.mesh.setSnapshotHat(ps.hat);
      rp.mesh.setSnapshotHeldItem(ps.held ?? 'none');
      rp.mesh.setBodyTint(ps.tint);
      rp.mesh.setTeamColor(ps.teamColor ?? null);
      if (typeof ps.teamColor === 'number') {
        this.playerColorHexMap.set(ps.id, ps.teamColor);
      }
      rp.mesh.setOpacity(ps.opacity);
      rp.mesh.setBubbleVisible(ps.bubble, ps.bubbleColor);
      rp.mesh.setOverheadTag(ps.tag);
    }

    if (this.arena) {
      this.arena.applyNetSnapshot(snap.arena, 0.45, this.playerColorHexMap);
    }
    if (this.entities) {
      this.entities.applyRemoteSnapshot(snap.entities, snap.elapsed);
    }
    this.updateModeVisuals(snap.modeVisuals, snap.elapsed);
  }

  public applyEvents(events: NetGameEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'shatter':
          this.entities?.spawnShatterGibs(ev.x, ev.y, ev.z, ev.colorHex, ev.scale);
          break;
        case 'shockwave':
          this.entities?.spawnShockwave(ev.x, ev.y, ev.z, ev.maxRadius, ev.colorHex);
          break;
        case 'squash':
          this.players.get(ev.playerId)?.mesh.triggerSquash(ev.amount);
          break;
        case 'impact':
          this.players.get(ev.playerId)?.mesh.triggerImpact(ev.vx, ev.vy, ev.vz);
          break;
        case 'cameraTrauma':
          this.camera.addTrauma(ev.amount);
          break;
        case 'cameraRoll':
          this.camera.setRollWobble(ev.amount);
          break;
        case 'sfx':
          this.playRemoteSfx(ev.sound);
          break;
      }
    }
  }

  private playRemoteSfx(sound: Extract<NetGameEvent, { type: 'sfx' }>['sound']): void {
    switch (sound) {
      case 'jump':
        this.audio.playJump();
        break;
      case 'land':
        this.audio.playLand();
        break;
      case 'bump':
        this.audio.playBump();
        break;
      case 'sumoHit':
        this.audio.playSumoHit();
        break;
      case 'shatter':
        this.audio.playShatter();
        break;
      case 'laser':
        this.audio.playLaser();
        break;
      case 'explosion':
        this.audio.playExplosion();
        break;
      case 'coin':
        this.audio.playCoin();
        break;
      case 'crown':
        this.audio.playCoin();
        break;
      case 'bounce':
        this.audio.playBounce();
        break;
      case 'shield':
        this.audio.playShield();
        break;
      case 'blink':
        this.audio.playBlink();
        break;
      case 'warning':
        this.audio.playWarning();
        break;
      case 'tick':
        this.audio.playTick(false);
        break;
      case 'tickUrgent':
        this.audio.playTick(true);
        break;
      case 'victory':
        this.audio.playVictory();
        break;
      case 'uiClick':
        this.audio.playUiClick();
        break;
      case 'cardReveal':
        this.audio.playCardReveal();
        break;
    }
  }

  public update(dt: number): void {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));

    if (this.lobbyEnv) {
      this.lobbyElapsed += clampedDt;
      this.lobbySnapshotAgeSec = Math.min(0.085, this.lobbySnapshotAgeSec + clampedDt);
      const lobbyLead = Math.min(
        0.095,
        this.lobbySnapshotAgeSec + Math.min(0.03, this.estimatedPingMs * 0.00035)
      );
      const otherAlpha = 1 - Math.exp(-34 * clampedDt);
      const localAlpha = 1 - Math.exp(-42 * clampedDt);
      const localInputMag = Math.hypot(this.localMoveX, this.localMoveZ);
      const rivalsList: Array<{
        id: PlayerId;
        x: number;
        y: number;
        z: number;
        radius: number;
        halfHeight: number;
      }> = [];

      let nearSettings = false;
      let nearWardrobe = false;
      let fx = 0;
      let fz = 0;
      let count = 0;

      for (const lp of this.lobbyPlayers.values()) {
        const t = lp.target;
        if (!t) continue;
        const isLocal = lp.id === this.localSlotId;
        const alpha = isLocal ? localAlpha : otherAlpha;
        let predX = t.x + t.vx * lobbyLead;
        let predZ = t.z + t.vz * lobbyLead;
        const predY = t.grounded ? t.y : Math.max(0, t.y + t.vy * lobbyLead);
        if (isLocal && localInputMag > 0.1) {
          const nudge = Math.min(0.28, 0.05 + this.estimatedPingMs * 0.002);
          predX += (this.localMoveX / Math.max(1, localInputMag)) * nudge;
          predZ += (this.localMoveZ / Math.max(1, localInputMag)) * nudge;
        }
        const jumpDist = Math.hypot(predX - lp.curX, predY - lp.curY, predZ - lp.curZ);
        if (jumpDist > 3.0) {
          lp.curX = t.x;
          lp.curY = t.y;
          lp.curZ = t.z;
        } else {
          lp.curX += (predX - lp.curX) * alpha;
          lp.curY += (predY - lp.curY) * alpha;
          lp.curZ += (predZ - lp.curZ) * alpha;
        }
        const desiredYaw =
          isLocal && localInputMag > 0.12 ? Math.atan2(this.localMoveX, this.localMoveZ) : t.yaw;
        let dyaw = desiredYaw - lp.curYaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        lp.curYaw += dyaw * (isLocal ? Math.min(1, clampedDt * 30) : alpha);

        rivalsList.push({
          id: lp.id,
          x: lp.curX,
          y: lp.curY,
          z: lp.curZ,
          radius: BASE_COLLIDER_RADIUS,
          halfHeight: BASE_COLLIDER_HALF_HEIGHT,
        });
        const st = getNearestLobbyStation(lp.curX, lp.curZ);
        if (st === 'settings') nearSettings = true;
        if (st === 'wardrobe') nearWardrobe = true;
        fx += lp.curX;
        fz += lp.curZ;
        count++;
      }

      const worldResolver = (wx: number, wy: number, wz: number, rad: number) =>
        this.lobbyEnv!.resolveSoftbodyNode(wx, wy, wz, rad);

      for (const lp of this.lobbyPlayers.values()) {
        const t = lp.target;
        if (!t) continue;
        const horizSpeed = Math.hypot(t.vx, t.vz);
        const rivals = rivalsList.filter((r) => r.id !== lp.id);
        lp.mesh.updateVisual(
          clampedDt,
          lp.curX,
          lp.curY,
          lp.curZ,
          lp.curYaw,
          horizSpeed,
          t.grounded,
          0,
          t.vx,
          t.vy,
          t.vz,
          worldResolver,
          rivals
        );
      }

      this.lobbyEnv.updateVisuals(nearSettings, nearWardrobe, this.lobbyElapsed);
      this.camera.update(
        clampedDt,
        count > 0 ? { x: (fx / count) * 0.35, y: 0, z: (fz / count) * 0.35 - 0.5 } : { x: 0, y: 0, z: -0.5 }
      );
      return;
    }

    if (!this.entities) {
      // Menu / Lobby backdrop orbit
      if (this.arena) {
        this.arena.update(clampedDt);
      }
      this.camera.update(clampedDt);
      return;
    }

    this.snapshotAgeSec = Math.min(0.085, this.snapshotAgeSec + clampedDt);
    const leadTime = Math.min(
      0.095,
      this.snapshotAgeSec + Math.min(0.035, this.estimatedPingMs * 0.0004)
    );
    const otherAlpha = 1 - Math.exp(-34 * clampedDt);
    const localAlpha = 1 - Math.exp(-44 * clampedDt);
    const localInputMag = Math.hypot(this.localMoveX, this.localMoveZ);
    const rivalSnapshots: Array<{
      id: PlayerId;
      x: number;
      y: number;
      z: number;
      radius: number;
      halfHeight: number;
    }> = [];

    for (const rp of this.players.values()) {
      const t = rp.target;
      if (!t || !t.alive) continue;
      const isLocal = rp.id === this.localSlotId && t.role !== 'pilot';
      const alpha = isLocal ? localAlpha : otherAlpha;
      let predX = t.x + t.vx * leadTime;
      let predZ = t.z + t.vz * leadTime;
      const predY = t.grounded ? t.y : t.y + t.vy * leadTime;
      if (isLocal && localInputMag > 0.1) {
        const nudge = Math.min(0.32, 0.06 + this.estimatedPingMs * 0.0022);
        predX += (this.localMoveX / Math.max(1, localInputMag)) * nudge;
        predZ += (this.localMoveZ / Math.max(1, localInputMag)) * nudge;
      }

      // Snap cleanly on teleports (Blink / Portal Edges / Respawn)
      const jumpDist = Math.hypot(predX - rp.curX, predY - rp.curY, predZ - rp.curZ);
      if (jumpDist > 3.5) {
        rp.curX = t.x;
        rp.curY = t.y;
        rp.curZ = t.z;
      } else {
        rp.curX += (predX - rp.curX) * alpha;
        rp.curY += (predY - rp.curY) * alpha;
        rp.curZ += (predZ - rp.curZ) * alpha;
      }
      const desiredYaw =
        isLocal && localInputMag > 0.12 ? Math.atan2(this.localMoveX, this.localMoveZ) : t.yaw;
      let dyaw = desiredYaw - rp.curYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      rp.curYaw += dyaw * (isLocal ? Math.min(1, clampedDt * 32) : alpha);

      rivalSnapshots.push({
        id: rp.id,
        x: rp.curX,
        y: rp.curY,
        z: rp.curZ,
        radius: BASE_COLLIDER_RADIUS * t.scale,
        halfHeight: BASE_COLLIDER_HALF_HEIGHT * t.scale,
      });
    }

    const worldResolver = this.arena
      ? (wx: number, wy: number, wz: number, rad: number) =>
          this.arena!.resolveSoftbodyNode(wx, wy, wz, rad)
      : undefined;

    let focusX = 0;
    let focusZ = 0;
    let aliveCount = 0;

    for (const rp of this.players.values()) {
      const t = rp.target;
      if (!t || !t.alive) continue;
      const groundY = this.arena ? this.arena.getSafeGroundHeightAt(rp.curX, rp.curZ) : 0;
      const shadowY = groundY > -50 ? groundY : rp.curY - 1.5;
      const horizSpeed = Math.hypot(t.vx, t.vz);
      const rivals = rivalSnapshots.filter((s) => s.id !== rp.id);
      rp.mesh.updateVisual(
        clampedDt,
        rp.curX,
        rp.curY,
        rp.curZ,
        rp.curYaw,
        horizSpeed,
        t.grounded,
        shadowY,
        t.vx,
        t.vy,
        t.vz,
        worldResolver,
        rivals
      );
      if (t.role !== 'pilot') {
        focusX += rp.curX;
        focusZ += rp.curZ;
        aliveCount++;
      }
    }

    if (this.discoGroup && this.discoSpeed !== 0) {
      this.discoGroup.rotation.y += this.discoSpeed * clampedDt;
    }

    if (this.entities && this.arena) {
      this.entities.updateVisualOnlyVfx(clampedDt, (x, z) =>
        this.arena!.getSafeGroundHeightAt(x, z)
      );
    }

    if (aliveCount > 0) {
      this.camera.update(clampedDt, { x: focusX / aliveCount, y: 0, z: focusZ / aliveCount });
    } else {
      this.camera.update(clampedDt);
    }
  }

  private buildModeVisuals(modeId: string): void {
    this.clearModeVisuals();
    this.modePropGroup = new THREE.Group();

    if (modeId === 'king_of_the_ring') {
      const geo = new THREE.RingGeometry(0.92, 1.0, 48);
      geo.rotateX(-Math.PI / 2);
      this.ringMesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: 0x00f5d4,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
        })
      );
      this.ringMesh.position.y = 0.08;
      this.ringMesh.scale.setScalar(8.5);
      this.modePropGroup.add(this.ringMesh);
    } else if (modeId === 'laser_commander') {
      const perch = new THREE.Mesh(
        new THREE.CylinderGeometry(1.3, 1.0, 0.5, 16),
        new THREE.MeshStandardMaterial({ color: 0x2b2d42, roughness: 0.4 })
      );
      perch.position.set(0, 5.5, -7.8);
      this.beamMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.48, 12, 16),
        new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.18 })
      );
      this.beamMesh.position.set(0, 5.8, 0);
      const ringGeo = new THREE.RingGeometry(1.16, 1.36, 32);
      ringGeo.rotateX(-Math.PI / 2);
      this.beamImpactRing = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: 0xffbe0b, side: THREE.DoubleSide })
      );
      this.beamImpactRing.position.set(0, 0.09, 0);
      const discGeo = new THREE.CircleGeometry(1.18, 32);
      discGeo.rotateX(-Math.PI / 2);
      this.beamChargeDisc = new THREE.Mesh(
        discGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffd43b,
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
        })
      );
      this.beamChargeDisc.position.set(0, 0.075, 0);
      this.modePropGroup.add(perch, this.beamMesh, this.beamImpactRing, this.beamChargeDisc);
    } else if (modeId === 'laser_disco') {
      const beamLen = (this.arena?.halfExtent ?? 7.5) * 2.26;
      const beamHeights = [0.55, 1.32, 2.08, 2.85];
      this.discoGroup = new THREE.Group();
      const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.78, 3.25, 16),
        new THREE.MeshStandardMaterial({
          color: 0x22263a,
          emissive: 0xff2e93,
          emissiveIntensity: 0.42,
        })
      );
      hub.position.y = 1.62;
      this.discoGroup.add(hub);

      const beamMatPrimary = new THREE.MeshBasicMaterial({ color: 0xff1e7a });
      const beamMatAccent = new THREE.MeshBasicMaterial({ color: 0xff5cf4 });
      const curtainMat = new THREE.MeshBasicMaterial({
        color: 0xff1e7a,
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const curtainH = beamHeights[beamHeights.length - 1] - beamHeights[0];
      const curtainMidY = (beamHeights[beamHeights.length - 1] + beamHeights[0]) * 0.5;
      const c1 = new THREE.Mesh(new THREE.PlaneGeometry(beamLen, curtainH), curtainMat);
      c1.position.y = curtainMidY;
      const c2 = new THREE.Mesh(new THREE.PlaneGeometry(beamLen, curtainH), curtainMat);
      c2.rotation.y = Math.PI / 2;
      c2.position.y = curtainMidY;
      this.discoGroup.add(c1, c2);

      beamHeights.forEach((by, idx) => {
        const mat = idx % 2 === 0 ? beamMatPrimary : beamMatAccent;
        const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, beamLen, 10), mat);
        b1.rotation.z = Math.PI / 2;
        b1.position.y = by;
        const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, beamLen, 10), mat);
        b2.rotation.x = Math.PI / 2;
        b2.position.y = by;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.08, 8, 18), mat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = by;
        this.discoGroup!.add(b1, b2, ring);
      });
      this.modePropGroup.add(this.discoGroup);
    } else if (modeId === 'red_light_green_light') {
      this.eyeGroup = new THREE.Group();
      this.eyeGroup.position.set(0, 4.4, -8.8);
      const sclera = new THREE.Mesh(
        new THREE.SphereGeometry(1.65, 22, 18),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 })
      );
      this.eyeIrisMat = new THREE.MeshStandardMaterial({
        color: 0x2ed573,
        emissive: 0x2ed573,
        emissiveIntensity: 0.65,
      });
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.85, 16, 14), this.eyeIrisMat);
      iris.position.set(0, 0, 1.15);
      const pupil = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0x111524 })
      );
      pupil.position.set(0, 0, 1.72);
      this.eyeRingMat = new THREE.MeshBasicMaterial({ color: 0x2ed573 });
      const halo = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.16, 10, 32), this.eyeRingMat);
      this.eyeGroup.add(sclera, iris, pupil, halo);
      this.modePropGroup.add(this.eyeGroup);
    } else if (modeId === 'hill_king') {
      this.hillGroup = new THREE.Group();
      const ringGeo = new THREE.RingGeometry(2.15, 2.55, 36);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0x00f5d4,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
        })
      );
      ring.position.y = 0.08;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(2.35, 2.35, 2.2, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x00f5d4,
          transparent: true,
          opacity: 0.2,
          side: THREE.DoubleSide,
        })
      );
      beam.position.y = 1.1;
      this.hillGroup.add(ring, beam);
      this.modePropGroup.add(this.hillGroup);
    }

    this.scene.add(this.modePropGroup);
  }

  private updateModeVisuals(mv: ModeVisualsNetSnapshot, elapsed: number): void {
    if (this.ringMesh && typeof mv.ringRadius === 'number') {
      this.ringMesh.scale.setScalar(Math.max(0.5, mv.ringRadius));
    }
    if (this.beamMesh && this.beamImpactRing && typeof mv.beamX === 'number' && typeof mv.beamZ === 'number') {
      const state = mv.beamState ?? (mv.beamOvercharged ? 'fire' : 'aim');
      const prog = Math.max(0, Math.min(1, mv.beamProgress ?? 0));
      const beamMat = this.beamMesh.material as THREE.MeshBasicMaterial;
      const ringMat = this.beamImpactRing.material as THREE.MeshBasicMaterial;
      const discMat = this.beamChargeDisc
        ? (this.beamChargeDisc.material as THREE.MeshBasicMaterial)
        : null;

      this.beamMesh.position.set(mv.beamX, 5.8, mv.beamZ);
      this.beamImpactRing.position.set(mv.beamX, 0.09, mv.beamZ);
      this.beamChargeDisc?.position.set(mv.beamX, 0.075, mv.beamZ);

      if (state === 'aim') {
        this.beamMesh.scale.set(0.16, 1, 0.16);
        beamMat.color.setHex(0xffd43b);
        beamMat.opacity = 0.18 + prog * 0.14;
        ringMat.color.setHex(prog > 0.75 ? 0xff8c1a : 0xffbe0b);
        this.beamImpactRing.scale.setScalar(1);
        if (this.beamChargeDisc && discMat) {
          discMat.color.setHex(prog > 0.75 ? 0xff8c1a : 0xffd43b);
          discMat.opacity = 0.22 + prog * 0.24;
          this.beamChargeDisc.scale.setScalar(0.1 + prog * 0.84);
        }
      } else if (state === 'charge') {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 42);
        this.beamMesh.scale.set(0.32 + prog * 0.28, 1, 0.32 + prog * 0.28);
        beamMat.color.setHex(pulse > 0.5 ? 0xff5400 : 0xffd43b);
        beamMat.opacity = 0.45 + prog * 0.3;
        ringMat.color.setHex(pulse > 0.5 ? 0xff2e63 : 0xffd43b);
        this.beamImpactRing.scale.setScalar(1 + pulse * 0.05);
        if (this.beamChargeDisc && discMat) {
          discMat.color.setHex(0xff5400);
          discMat.opacity = 0.52 + pulse * 0.24;
          this.beamChargeDisc.scale.setScalar(0.94 + prog * 0.06);
        }
      } else {
        const blastScale = 1.32 / 0.48;
        this.beamMesh.scale.set(blastScale, 1, blastScale);
        beamMat.color.setHex(0xff2e63);
        beamMat.opacity = 0.92;
        ringMat.color.setHex(0xff2e63);
        this.beamImpactRing.scale.setScalar(1.06);
        if (this.beamChargeDisc && discMat) {
          discMat.color.setHex(0xff2e63);
          discMat.opacity = 0.82;
          this.beamChargeDisc.scale.setScalar(1.0);
        }
      }
    }
    if (this.discoGroup && typeof mv.discoAngle === 'number') {
      this.discoGroup.rotation.y = mv.discoAngle;
    }
    if (this.eyeGroup) {
      this.eyeGroup.position.y = 4.4 + Math.sin(elapsed * 2.6) * 0.22;
      if (mv.lightState && this.eyeIrisMat && this.eyeRingMat) {
        const hex =
          mv.lightState === 'red' ? 0xff2e55 : mv.lightState === 'yellow' ? 0xffc312 : 0x2ed573;
        this.eyeIrisMat.color.setHex(hex);
        this.eyeIrisMat.emissive.setHex(hex);
        this.eyeRingMat.color.setHex(hex);
      }
    }
    if (this.hillGroup && typeof mv.hillX === 'number' && typeof mv.hillZ === 'number') {
      this.hillGroup.position.set(mv.hillX, 0, mv.hillZ);
    }
  }

  private clearModeVisuals(): void {
    if (this.modePropGroup) {
      this.scene.remove(this.modePropGroup);
      this.modePropGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
      this.modePropGroup = null;
    }
    this.ringMesh = null;
    this.beamMesh = null;
    this.beamImpactRing = null;
    this.beamChargeDisc = null;
    this.discoGroup = null;
    this.eyeGroup = null;
    this.eyeIrisMat = null;
    this.eyeRingMat = null;
    this.hillGroup = null;
  }

  public teardownRound(): void {
    this.latestSnapshot = null;
    this.latestHud = null;
    this.snapshotAgeSec = 0;
    this.lobbySnapshotAgeSec = 0;
    this.discoSpeed = 0;
    this.clearModeVisuals();
    for (const lp of this.lobbyPlayers.values()) {
      lp.mesh.removeFromScene(this.scene);
      lp.mesh.dispose();
    }
    this.lobbyPlayers.clear();
    if (this.lobbyEnv) {
      this.lobbyEnv.dispose();
      this.lobbyEnv = null;
    }
    for (const rp of this.players.values()) {
      rp.mesh.removeFromScene(this.scene);
      rp.mesh.dispose();
    }
    this.players.clear();
    if (this.entities) {
      this.entities.dispose();
      this.entities = null;
    }
    if (this.arena) {
      this.arena.dispose();
      this.arena = null;
    }
  }
}
