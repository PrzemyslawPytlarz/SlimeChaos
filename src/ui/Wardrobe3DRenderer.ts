import * as THREE from 'three';
import { CosmeticHatId, EyeStyleId, sanitizeEyeStyleId } from '../core/cosmetics';
import { CharacterMesh } from '../player/CharacterMesh';
import { buildHatMesh3D, disposeObject3D } from '../player/HatMeshFactory';

export type WardrobePreviewEntry =
  | {
      kind: 'hat';
      key?: string;
      element: HTMLElement;
      hatId: CosmeticHatId;
    }
  | {
      kind: 'eye';
      key?: string;
      element: HTMLElement;
      eyeId: EyeStyleId;
      colorHex: number;
      colorCss?: string;
    }
  | {
      kind: 'slime';
      key?: string;
      element: HTMLElement;
      colorHex: number;
      colorCss?: string;
      hatId: CosmeticHatId;
      eyeId?: EyeStyleId;
      excited?: boolean;
      dimmed?: boolean;
      spin?: boolean;
    };

interface BaseSlot {
  key: string;
  element: HTMLElement;
  hoverTarget: Element;
  destCanvas: HTMLCanvasElement;
  destCtx: CanvasRenderingContext2D | null;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  angle: number;
  hovered: boolean;
  visible: boolean;
  paintedOnce: boolean;
  width: number;
  height: number;
  lastRenderTime: number;
  onEnter: () => void;
  onLeave: () => void;
}

interface HatSlot extends BaseSlot {
  kind: 'hat';
  hatId: CosmeticHatId;
  pivot: THREE.Group;
}

interface EyeSlot extends BaseSlot {
  kind: 'eye';
  eyeId: EyeStyleId;
  colorHex: number;
  mesh: CharacterMesh;
}

interface SlimeSlot extends BaseSlot {
  kind: 'slime';
  colorHex: number;
  hatId: CosmeticHatId;
  eyeId: EyeStyleId;
  excited: boolean;
  dimmed: boolean;
  spin: boolean;
  mesh: CharacterMesh;
  hopY: number;
  hopVy: number;
}

type PreviewSlot = HatSlot | EyeSlot | SlimeSlot;

/**
 * Single shared offscreen WebGL renderer that blits live 3D frames directly into each
 * slot's own in-DOM 2D `<canvas>` child.
 *
 * Smooth-scroll architecture (matching DioramaPreviewRenderer):
 * - Zero `getBoundingClientRect()` calls inside `requestAnimationFrame` (uses `IntersectionObserver`
 *   + `ResizeObserver` so scrolling never triggers synchronous layout/reflow).
 * - Pauses WebGL->2D blitting briefly during active scrolling (95ms debounce) so the browser
 *   compositor scrolls all already-painted in-DOM canvases at native 60/120 FPS with zero lag.
 * - Pre-paints every slot once on mount so fast scrolling never reveals blank tiles.
 * - Uses grow-only offscreen WebGL framebuffer + scissor/viewport so mixed slot sizes never
 *   reallocate GPU textures per frame.
 */
export class Wardrobe3DRenderer {
  private renderer: THREE.WebGLRenderer | null = null;
  private offscreenCanvas: HTMLCanvasElement | null = null;
  private offscreenW = 0;
  private offscreenH = 0;
  private slots: PreviewSlot[] = [];
  private slotsByKey: Map<string, PreviewSlot> = new Map();
  private observer: IntersectionObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private scrollTargets: Set<EventTarget> = new Set();
  private scrollingUntil = 0;
  private roundRobinCursor = 0;
  private rafId: number | null = null;

  private readonly onScrollActivity = (): void => {
    this.scrollingUntil = performance.now() + 95;
  };

  public mount(entries: WardrobePreviewEntry[]): void {
    if (typeof document === 'undefined' || entries.length === 0) {
      this.unmount();
      return;
    }

    if (!this.offscreenCanvas || !this.renderer) {
      this.offscreenCanvas = document.createElement('canvas');
      this.offscreenW = 256;
      this.offscreenH = 256;
      this.offscreenCanvas.width = this.offscreenW;
      this.offscreenCanvas.height = this.offscreenH;
      try {
        this.renderer = new THREE.WebGLRenderer({
          canvas: this.offscreenCanvas,
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
        });
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(this.offscreenW, this.offscreenH, false);
        this.renderer.setClearColor(0x000000, 0);
      } catch {
        this.unmount();
        return;
      }
    }

    this.ensureObservers();

    const nextSlots: PreviewSlot[] = [];
    const nextByKey = new Map<string, PreviewSlot>();
    const reusedKeys = new Set<string>();
    const newlyCreated: PreviewSlot[] = [];
    const dirtySlots: PreviewSlot[] = [];

    entries.forEach((entry, idx) => {
      const key =
        entry.key ??
        (entry.kind === 'hat'
          ? `hat:${entry.hatId}:${idx}`
          : entry.kind === 'eye'
            ? `eye:${entry.eyeId}:${idx}`
            : `slime:${idx}`);
      const existing = this.slotsByKey.get(key);

      if (existing && existing.kind === entry.kind) {
        reusedKeys.add(key);
        this.rebindSlotElement(existing, entry.element);

        if (existing.kind === 'slime' && entry.kind === 'slime') {
          let visualDirty = false;
          if (existing.colorHex !== entry.colorHex) {
            existing.colorHex = entry.colorHex;
            existing.mesh.setBaseColor(entry.colorHex);
            existing.mesh.triggerSquash(0.18);
            visualDirty = true;
          }
          if (existing.hatId !== entry.hatId) {
            existing.hatId = entry.hatId;
            existing.mesh.setCosmeticHat(entry.hatId);
            existing.mesh.triggerSquash(0.16);
            visualDirty = true;
          }
          const nextEye = sanitizeEyeStyleId(entry.eyeId);
          if (existing.eyeId !== nextEye) {
            existing.eyeId = nextEye;
            existing.mesh.setEyeStyle(nextEye);
            existing.mesh.triggerSquash(0.14);
            visualDirty = true;
          }
          const nextExcited = Boolean(entry.excited);
          if (nextExcited && !existing.excited && entry.spin === true) {
            existing.hopVy = 2.6;
            existing.mesh.triggerSquash(-0.24);
            existing.mesh.triggerImpact(0, 3.2, 0);
          }
          existing.excited = nextExcited;
          existing.dimmed = Boolean(entry.dimmed);
          existing.spin = entry.spin === true;
          if (!existing.spin) existing.angle = 0;
          existing.mesh.setOpacity(existing.dimmed ? 0.42 : 1.0);
          if (visualDirty) dirtySlots.push(existing);
        } else if (existing.kind === 'eye' && entry.kind === 'eye') {
          const nextEye = sanitizeEyeStyleId(entry.eyeId);
          let visualDirty = false;
          if (existing.eyeId !== nextEye) {
            existing.eyeId = nextEye;
            existing.mesh.setEyeStyle(nextEye);
            visualDirty = true;
          }
          if (existing.colorHex !== entry.colorHex) {
            existing.colorHex = entry.colorHex;
            existing.mesh.setBaseColor(entry.colorHex);
            visualDirty = true;
          }
          if (visualDirty) dirtySlots.push(existing);
        } else if (existing.kind === 'hat' && entry.kind === 'hat' && existing.hatId !== entry.hatId) {
          reusedKeys.delete(key);
        }

        if (reusedKeys.has(key)) {
          nextSlots.push(existing);
          nextByKey.set(key, existing);
          return;
        }
      }

      const created = this.createSlot(entry, key, idx);
      nextSlots.push(created);
      nextByKey.set(key, created);
      newlyCreated.push(created);
    });

    for (const old of this.slots) {
      if (!reusedKeys.has(old.key)) {
        this.disposeSlot(old);
      }
    }

    this.slots = nextSlots;
    this.slotsByKey = nextByKey;
    this.bindScrollListeners();

    // Immediately paint all newly created or visually changed slots once so scrolling never shows blank tiles
    const now = performance.now();
    for (const slot of newlyCreated) {
      this.renderSlot(slot, 0.016, now);
    }
    for (const slot of dirtySlots) {
      this.renderSlot(slot, 0.016, now);
    }

    if (this.rafId === null) {
      this.loop(now);
    }
  }

  /**
   * Triggers a gentle in-place softbody gulp squash on a mounted slime preview slot
   * (no jumping or spinning — slime stays firmly planted in place while absorbing points).
   */
  public triggerGulp(key: string): void {
    const slot = this.slotsByKey.get(key);
    if (!slot || slot.kind !== 'slime') return;
    slot.hopY = 0;
    slot.hopVy = 0;
    slot.mesh.triggerSquash(0.22);
  }

  private ensureObservers(): void {
    if (!this.observer && typeof IntersectionObserver !== 'undefined') {
      this.observer = new IntersectionObserver(
        (ioEntries) => {
          for (const ioe of ioEntries) {
            const slot = this.slots.find((s) => s.element === ioe.target);
            if (slot) {
              slot.visible = ioe.isIntersecting;
            }
          }
        },
        { rootMargin: '180px 0px', threshold: 0.01 }
      );
    }

    if (!this.resizeObserver && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((roEntries) => {
        for (const roe of roEntries) {
          const slot = this.slots.find((s) => s.element === roe.target);
          if (slot && roe.contentRect.width > 8 && roe.contentRect.height > 8) {
            const nextW = Math.min(512, Math.round(roe.contentRect.width));
            const nextH = Math.min(512, Math.round(roe.contentRect.height));
            if (Math.abs(nextW - slot.width) >= 2 || Math.abs(nextH - slot.height) >= 2) {
              slot.width = nextW;
              slot.height = nextH;
            }
          }
        }
      });
    }
  }

  private bindScrollListeners(): void {
    const desired = new Set<EventTarget>();
    if (typeof window !== 'undefined') desired.add(window);
    for (const slot of this.slots) {
      const clip = slot.element.closest<HTMLElement>('[data-wardrobe-scroll-clip]');
      if (clip) desired.add(clip);
      const screenScroll = slot.element.closest<HTMLElement>('.screen-scroll');
      if (screenScroll) desired.add(screenScroll);
      const ctrlScroll = slot.element.closest<HTMLElement>('.ctrl-scroll');
      if (ctrlScroll) desired.add(ctrlScroll);
    }
    for (const old of this.scrollTargets) {
      if (!desired.has(old)) {
        old.removeEventListener('scroll', this.onScrollActivity);
        this.scrollTargets.delete(old);
      }
    }
    for (const next of desired) {
      if (!this.scrollTargets.has(next)) {
        next.addEventListener('scroll', this.onScrollActivity, { passive: true });
        this.scrollTargets.add(next);
      }
    }
  }

  private clearScrollListeners(): void {
    for (const target of this.scrollTargets) {
      target.removeEventListener('scroll', this.onScrollActivity);
    }
    this.scrollTargets.clear();
  }

  private attachDestCanvas(element: HTMLElement, canvas: HTMLCanvasElement): void {
    // Ensure `.wardrobe-slot-canvas { position: absolute; inset: 0; }` is always strictly anchored
    // inside its own slot container and can never trigger flex/grid ResizeObserver loops.
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      if (window.getComputedStyle(element).position === 'static') {
        element.style.position = 'relative';
      }
    } else if (!element.style.position) {
      element.style.position = 'relative';
    }
    if (canvas.parentElement !== element) {
      element.replaceChildren(canvas);
    }
  }

  private createSlot(entry: WardrobePreviewEntry, key: string, idx: number): PreviewSlot {
    const scene = new THREE.Scene();
    const ambient = new THREE.AmbientLight(0xffffff, 1.0);
    const keyLight = new THREE.DirectionalLight(0xfff7e6, 1.35);
    keyLight.position.set(2.8, 4.5, 3.8);
    const rimLight = new THREE.DirectionalLight(0x90d5ff, 0.55);
    rimLight.position.set(-2.6, 1.6, -2.5);
    scene.add(ambient, keyLight, rimLight);

    const destCanvas = document.createElement('canvas');
    destCanvas.className = 'wardrobe-slot-canvas';
    const destCtx = destCanvas.getContext('2d');
    this.attachDestCanvas(entry.element, destCanvas);

    const initRect = entry.element.getBoundingClientRect();
    const initW = Math.min(512, initRect.width > 8 ? Math.round(initRect.width) : entry.kind === 'slime' ? 140 : 88);
    const initH = Math.min(512, initRect.height > 8 ? Math.round(initRect.height) : entry.kind === 'slime' ? 140 : 58);

    const hoverTarget = entry.element.closest('button') ?? entry.element;

    if (entry.kind === 'hat') {
      const camera = new THREE.PerspectiveCamera(34, initW / Math.max(1, initH), 0.1, 30);
      const pivot = new THREE.Group();
      scene.add(pivot);

      const hatMesh = buildHatMesh3D(entry.hatId, 1.0);
      if (hatMesh) {
        const box = new THREE.Box3().setFromObject(hatMesh);
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);
        const maxDim = Math.max(0.35, size.x, size.y, size.z);
        const normScale = 1.18 / maxDim;
        hatMesh.position.set(-center.x * normScale, -center.y * normScale, -center.z * normScale);
        hatMesh.scale.setScalar(normScale);
        pivot.add(hatMesh);
      }
      camera.position.set(0, 0.52, 2.12);
      camera.lookAt(0, 0.0, 0);

      const slot: HatSlot = {
        kind: 'hat',
        key,
        hatId: entry.hatId,
        element: entry.element,
        hoverTarget,
        destCanvas,
        destCtx,
        scene,
        camera,
        pivot,
        angle: idx * 0.45,
        hovered: false,
        visible: true,
        paintedOnce: false,
        width: initW,
        height: initH,
        lastRenderTime: 0,
        onEnter: () => {
          slot.hovered = true;
        },
        onLeave: () => {
          slot.hovered = false;
        },
      };
      hoverTarget.addEventListener('mouseenter', slot.onEnter);
      hoverTarget.addEventListener('mouseleave', slot.onLeave);
      this.observer?.observe(entry.element);
      this.resizeObserver?.observe(entry.element);
      return slot;
    }

    if (entry.kind === 'eye') {
      // Close-up front-facing 3D slime face showcasing the exact 3D eye style!
      const camera = new THREE.PerspectiveCamera(30, initW / Math.max(1, initH), 0.1, 30);
      camera.position.set(0, 0.19, 1.56);
      camera.lookAt(0, 0.09, 0.18);

      const css = entry.colorCss ?? `#${entry.colorHex.toString(16).padStart(6, '0')}`;
      const eyeId = sanitizeEyeStyleId(entry.eyeId);
      const mesh = new CharacterMesh('', entry.colorHex, css);
      mesh.setCosmeticHat('none');
      mesh.setEyeStyle(eyeId);
      mesh.addToScene(scene);

      const slot: EyeSlot = {
        kind: 'eye',
        key,
        eyeId,
        colorHex: entry.colorHex,
        element: entry.element,
        hoverTarget,
        destCanvas,
        destCtx,
        scene,
        camera,
        mesh,
        angle: 0,
        hovered: false,
        visible: true,
        paintedOnce: false,
        width: initW,
        height: initH,
        lastRenderTime: 0,
        onEnter: () => {
          slot.hovered = true;
        },
        onLeave: () => {
          slot.hovered = false;
        },
      };
      hoverTarget.addEventListener('mouseenter', slot.onEnter);
      hoverTarget.addEventListener('mouseleave', slot.onLeave);
      this.observer?.observe(entry.element);
      this.resizeObserver?.observe(entry.element);

      mesh.updateVisual(0.016, 0, 0, 0, 0, 0, true, -0.5);
      return slot;
    }

    // Real in-game 3D 14-node softbody CharacterMesh (stationary front-facing by default!)
    const camera = new THREE.PerspectiveCamera(34, initW / Math.max(1, initH), 0.1, 30);
    camera.position.set(0, 0.68, 2.65);
    camera.lookAt(0, 0.14, 0);

    const css = entry.colorCss ?? `#${entry.colorHex.toString(16).padStart(6, '0')}`;
    const eyeId = sanitizeEyeStyleId(entry.eyeId);
    const mesh = new CharacterMesh('', entry.colorHex, css);
    mesh.setCosmeticHat(entry.hatId);
    mesh.setEyeStyle(eyeId);
    mesh.setOpacity(entry.dimmed ? 0.42 : 1.0);
    mesh.addToScene(scene);

    const spin = entry.spin === true;
    const slot: SlimeSlot = {
      kind: 'slime',
      key,
      colorHex: entry.colorHex,
      hatId: entry.hatId,
      eyeId,
      excited: Boolean(entry.excited),
      dimmed: Boolean(entry.dimmed),
      spin,
      element: entry.element,
      hoverTarget,
      destCanvas,
      destCtx,
      scene,
      camera,
      mesh,
      angle: spin ? 0.22 + (idx % 5) * 0.12 : 0,
      hopY: 0,
      hopVy: spin && entry.excited ? 2.4 : 0,
      hovered: false,
      visible: true,
      paintedOnce: false,
      width: initW,
      height: initH,
      lastRenderTime: 0,
      onEnter: () => {
        slot.hovered = true;
      },
      onLeave: () => {
        slot.hovered = false;
      },
    };
    hoverTarget.addEventListener('mouseenter', slot.onEnter);
    hoverTarget.addEventListener('mouseleave', slot.onLeave);
    this.observer?.observe(entry.element);
    this.resizeObserver?.observe(entry.element);

    mesh.updateVisual(0.016, 0, 0, 0, slot.angle, 0, true, -0.5);
    return slot;
  }

  private rebindSlotElement(slot: PreviewSlot, newElement: HTMLElement): void {
    if (slot.element !== newElement) {
      this.observer?.unobserve(slot.element);
      this.resizeObserver?.unobserve(slot.element);
      slot.element = newElement;
      slot.visible = true;
      const rect = newElement.getBoundingClientRect();
      if (rect.width > 8 && rect.height > 8) {
        slot.width = Math.min(512, Math.round(rect.width));
        slot.height = Math.min(512, Math.round(rect.height));
      }
      this.observer?.observe(newElement);
      this.resizeObserver?.observe(newElement);
    }
    const nextHover = newElement.closest('button') ?? newElement;
    if (slot.hoverTarget !== nextHover) {
      slot.hoverTarget.removeEventListener('mouseenter', slot.onEnter);
      slot.hoverTarget.removeEventListener('mouseleave', slot.onLeave);
      slot.hoverTarget = nextHover;
      slot.hoverTarget.addEventListener('mouseenter', slot.onEnter);
      slot.hoverTarget.addEventListener('mouseleave', slot.onLeave);
    }
    this.attachDestCanvas(newElement, slot.destCanvas);
  }

  private disposeSlot(slot: PreviewSlot): void {
    this.observer?.unobserve(slot.element);
    this.resizeObserver?.unobserve(slot.element);
    slot.hoverTarget.removeEventListener('mouseenter', slot.onEnter);
    slot.hoverTarget.removeEventListener('mouseleave', slot.onLeave);
    slot.destCanvas.remove();
    if (slot.kind === 'slime' || slot.kind === 'eye') {
      slot.mesh.removeFromScene(slot.scene);
      slot.mesh.dispose();
    } else {
      disposeObject3D(slot.scene);
    }
  }

  private ensureOffscreenCapacity(minW: number, minH: number): void {
    if (!this.renderer || !this.offscreenCanvas) return;
    if (this.offscreenW >= minW && this.offscreenH >= minH) return;
    this.offscreenW = Math.max(this.offscreenW, minW);
    this.offscreenH = Math.max(this.offscreenH, minH);
    this.renderer.setSize(this.offscreenW, this.offscreenH, false);
  }

  private renderSlot(slot: PreviewSlot, dt: number, now: number): void {
    if (!this.renderer || !this.offscreenCanvas || !slot.destCtx) return;
    if (!slot.element.isConnected || slot.width < 8 || slot.height < 8) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const targetW = Math.max(32, Math.round(slot.width * dpr));
    const targetH = Math.max(32, Math.round(slot.height * dpr));

    if (slot.kind === 'hat') {
      const speed = slot.hovered ? 2.6 : 1.05;
      slot.angle += dt * speed;
      slot.pivot.rotation.y = slot.angle;
      slot.pivot.position.y = Math.sin(slot.angle * 1.4) * 0.05;

      if (slot.hatId === 'propeller') {
        const blades = slot.pivot.getObjectByName('propeller_blades');
        if (blades) blades.rotation.y += dt * 14;
      } else if (slot.hatId === 'halo') {
        const halo = slot.pivot.getObjectByName('halo_ring');
        if (halo) halo.rotation.z = Math.sin(now * 0.004) * 0.08;
      } else if (slot.hatId === 'sprout') {
        const sprout = slot.pivot.getObjectByName('sprout_top');
        if (sprout) sprout.rotation.z = Math.sin(now * 0.005) * 0.14;
      } else if (slot.hatId === 'antenna') {
        const ant = slot.pivot.getObjectByName('antenna_top');
        if (ant) ant.rotation.z = Math.sin(now * 0.006) * 0.12;
      } else if (slot.hatId === 'cake') {
        const flame = slot.pivot.getObjectByName('cake_flame');
        if (flame) {
          const flick = 0.88 + Math.sin(now * 0.022) * 0.18;
          flame.scale.set(0.95, flick, 0.95);
        }
      } else if (slot.hatId === 'ufo') {
        const ufo = slot.pivot.getObjectByName('ufo_top');
        if (ufo) ufo.rotation.y += dt * 2.2;
      }
    } else if (slot.kind === 'eye') {
      slot.mesh.updateVisual(dt, 0, 0, 0, 0, 0, true, -0.5, 0, 0, 0);
    } else {
      if (slot.spin) {
        const spinSpeed = slot.excited ? 1.85 : slot.hovered ? 1.55 : 0.45;
        slot.angle += dt * spinSpeed;
      } else {
        slot.angle = 0;
      }

      if (slot.hopY > 0 || slot.hopVy > 0) {
        slot.hopVy -= 15.5 * dt;
        slot.hopY += slot.hopVy * dt;
        if (slot.hopY <= 0) {
          slot.hopY = 0;
          if (slot.hopVy < -1.2) {
            slot.mesh.triggerSquash(0.22);
          }
          slot.hopVy = 0;
        }
      }

      const grounded = slot.hopY <= 0.01;
      const horizSpeed = slot.spin ? (slot.excited ? 1.8 : 0.35) : 0;
      slot.mesh.updateVisual(
        dt,
        0,
        slot.hopY,
        0,
        slot.angle,
        horizSpeed,
        grounded,
        -0.5,
        0,
        slot.hopVy,
        0
      );
    }

    this.ensureOffscreenCapacity(targetW, targetH);

    if (slot.destCanvas.width !== targetW || slot.destCanvas.height !== targetH) {
      slot.destCanvas.width = targetW;
      slot.destCanvas.height = targetH;
    }

    slot.camera.aspect = targetW / targetH;
    slot.camera.updateProjectionMatrix();

    this.renderer.setScissorTest(true);
    this.renderer.setScissor(0, 0, targetW, targetH);
    this.renderer.setViewport(0, 0, targetW, targetH);
    this.renderer.clear();
    this.renderer.render(slot.scene, slot.camera);

    const srcY = this.offscreenH - targetH;
    slot.destCtx.clearRect(0, 0, targetW, targetH);
    slot.destCtx.drawImage(
      this.offscreenCanvas,
      0,
      srcY,
      targetW,
      targetH,
      0,
      0,
      targetW,
      targetH
    );
    slot.paintedOnce = true;
    slot.lastRenderTime = now;
  }

  private loop = (now: number): void => {
    if (!this.renderer || !this.offscreenCanvas) return;

    // While actively scrolling, pause WebGL->2D blitting so the compositor scrolls all painted tiles at locked 60/120 FPS!
    if (now >= this.scrollingUntil) {
      let tileBudget = 6;

      // 1. Always render visible hero slime previews & hovered tiles smoothly
      for (const slot of this.slots) {
        if (!slot.visible) continue;
        if (slot.kind !== 'slime' && !slot.hovered) continue;
        const slotDt = Math.min(0.06, Math.max(0.008, (now - slot.lastRenderTime) / 1000));
        if (!slot.paintedOnce || slotDt >= 0.016) {
          this.renderSlot(slot, slotDt, now);
          if (slot.kind !== 'slime') tileBudget--;
        }
      }

      // 2. Round-robin remaining visible hat & eye thumbnails (~26 FPS, zero main-thread spikes)
      const total = this.slots.length;
      for (let checked = 0; checked < total && tileBudget > 0; checked++) {
        const idx = (this.roundRobinCursor + checked) % total;
        const slot = this.slots[idx];
        if (!slot.visible || slot.kind === 'slime' || slot.hovered) continue;
        const slotDt = Math.min(0.08, Math.max(0.008, (now - slot.lastRenderTime) / 1000));
        if (!slot.paintedOnce || slotDt >= 0.036) {
          this.renderSlot(slot, slotDt, now);
          tileBudget--;
          this.roundRobinCursor = (idx + 1) % total;
        }
      }
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  public unmount(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearScrollListeners();
    this.observer?.disconnect();
    this.observer = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    for (const slot of this.slots) {
      this.disposeSlot(slot);
    }
    this.slots = [];
    this.slotsByKey.clear();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.offscreenCanvas = null;
    this.offscreenW = 0;
    this.offscreenH = 0;
  }
}
