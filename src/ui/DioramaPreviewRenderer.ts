import * as THREE from 'three';
import { BaseArena, MapMetadata } from '../arena/BaseArena';

interface PreviewSlot {
  element: HTMLElement;
  destCanvas: HTMLCanvasElement;
  destCtx: CanvasRenderingContext2D | null;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  arena: BaseArena;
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

/**
 * Single shared offscreen WebGLRenderer drawing all 12 Arena Map live spinning 3D diorama
 * previews directly into each card's own in-DOM 2D `<canvas>` child.
 *
 * Scroll-performance architecture:
 * - Only 1 offscreen WebGL context (never added to `document.body`, zero fixed overlay lag).
 * - Zero `getBoundingClientRect()` calls inside `requestAnimationFrame` (uses `IntersectionObserver`
 *   + `ResizeObserver` so scrolling never triggers forced synchronous layout/reflow).
 * - Briefly pauses WebGL->2D blitting while actively scrolling (100ms debounce) so the browser
 *   compositor scrolls all already-painted in-DOM canvases at full 60/120 FPS with zero stutter.
 * - Staggered ~30 FPS render budget (max 3 maps per frame, hovered map prioritized) keeps CPU/GPU cool.
 */
export class DioramaPreviewRenderer {
  private renderer: THREE.WebGLRenderer | null = null;
  private offscreenCanvas: HTMLCanvasElement | null = null;
  private offscreenW = 0;
  private offscreenH = 0;
  private slots: PreviewSlot[] = [];
  private observer: IntersectionObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private scrollEl: HTMLElement | null = null;
  private scrollingUntil = 0;
  private roundRobinCursor = 0;
  private rafId: number | null = null;

  private onScrollActivity = (): void => {
    this.scrollingUntil = performance.now() + 100;
  };

  public mount(entries: Array<{ element: HTMLElement; meta: MapMetadata }>): void {
    this.unmount();
    if (typeof document === 'undefined' || entries.length === 0) return;

    // Clean up any legacy overlay canvas that could remain after HMR
    document.querySelectorAll('.codex-diorama-overlay-canvas').forEach((el) => el.remove());

    this.offscreenCanvas = document.createElement('canvas');
    this.offscreenCanvas.width = 400;
    this.offscreenCanvas.height = 180;
    this.offscreenW = 400;
    this.offscreenH = 180;

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.offscreenCanvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      this.renderer.setPixelRatio(1);
    } catch {
      this.unmount();
      return;
    }

    if (typeof IntersectionObserver !== 'undefined') {
      this.observer = new IntersectionObserver(
        (ioEntries) => {
          for (const ioe of ioEntries) {
            const slot = this.slots.find((s) => s.element === ioe.target);
            if (slot) {
              slot.visible = ioe.isIntersecting;
            }
          }
        },
        { rootMargin: '260px 0px', threshold: 0.01 }
      );
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((roEntries) => {
        for (const roe of roEntries) {
          const slot = this.slots.find((s) => s.element === roe.target);
          if (slot && roe.contentRect.width > 10 && roe.contentRect.height > 10) {
            slot.width = Math.round(roe.contentRect.width);
            slot.height = Math.round(roe.contentRect.height);
          }
        }
      });
    }

    this.scrollEl = entries[0].element.closest<HTMLElement>('.screen-scroll');
    this.scrollEl?.addEventListener('scroll', this.onScrollActivity, { passive: true });
    window.addEventListener('scroll', this.onScrollActivity, { passive: true });

    entries.forEach(({ element, meta }, idx) => {
      const destCanvas = document.createElement('canvas');
      destCanvas.className = 'diorama-slot-canvas';
      element.replaceChildren(destCanvas);
      const destCtx = destCanvas.getContext('2d');

      const initRect = element.getBoundingClientRect();
      const initW = initRect.width > 10 ? Math.round(initRect.width) : 360;
      const initH = initRect.height > 10 ? Math.round(initRect.height) : 175;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(40, initW / Math.max(1, initH), 0.5, 110);
      const arena = new BaseArena(meta, scene, null, null, 'none');

      const slot: PreviewSlot = {
        element,
        destCanvas,
        destCtx,
        scene,
        camera,
        arena,
        angle: idx * 0.65,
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

      element.addEventListener('mouseenter', slot.onEnter);
      element.addEventListener('mouseleave', slot.onLeave);
      this.observer?.observe(element);
      this.resizeObserver?.observe(element);
      this.slots.push(slot);
    });

    // Paint initial frame for every map immediately so scrolling reveals ready canvases with zero blank flashes
    const now = performance.now();
    for (const slot of this.slots) {
      this.renderSlot(slot, 0.016, now);
    }

    this.loop(now);
  }

  private ensureOffscreenSize(w: number, h: number): void {
    if (!this.renderer || !this.offscreenCanvas) return;
    if (this.offscreenW === w && this.offscreenH === h) return;
    this.offscreenW = w;
    this.offscreenH = h;
    this.renderer.setSize(w, h, false);
  }

  private renderSlot(slot: PreviewSlot, dt: number, now: number): void {
    if (!this.renderer || !this.offscreenCanvas || !slot.destCtx) return;
    if (slot.width < 10 || slot.height < 10) return;

    const spinSpeed = slot.hovered ? 1.55 : 0.45;
    slot.angle += dt * spinSpeed;
    slot.arena.update(dt);

    // Crisp 1.0x thumbnail resolution (max 440x200) keeps WebGL->2D blitting ultra-fast
    const targetW = Math.max(120, Math.min(440, slot.width));
    const targetH = Math.max(80, Math.min(200, slot.height));

    if (slot.destCanvas.width !== targetW || slot.destCanvas.height !== targetH) {
      slot.destCanvas.width = targetW;
      slot.destCanvas.height = targetH;
    }

    this.ensureOffscreenSize(targetW, targetH);

    const radius = 19.5;
    slot.camera.aspect = targetW / targetH;
    slot.camera.updateProjectionMatrix();
    slot.camera.position.set(
      Math.cos(slot.angle) * radius,
      14.2,
      Math.sin(slot.angle) * radius
    );
    slot.camera.lookAt(0, 0.35, 0);

    this.renderer.setViewport(0, 0, targetW, targetH);
    this.renderer.render(slot.scene, slot.camera);

    slot.destCtx.clearRect(0, 0, targetW, targetH);
    slot.destCtx.drawImage(
      this.offscreenCanvas,
      0,
      0,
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

    // While actively scrolling, skip WebGL->2D blits completely so the compositor scrolls at locked 60/120 FPS!
    if (now >= this.scrollingUntil) {
      let budget = 3;

      // Always prioritize any hovered slot first
      for (const slot of this.slots) {
        if (!slot.visible || !slot.hovered) continue;
        const slotDt = Math.min(0.08, Math.max(0.008, (now - slot.lastRenderTime) / 1000));
        if (slotDt >= 0.028) {
          this.renderSlot(slot, slotDt, now);
          budget--;
        }
      }

      // Round-robin remaining visible slots at smooth ~28 FPS per diorama
      const total = this.slots.length;
      for (let checked = 0; checked < total && budget > 0; checked++) {
        const idx = (this.roundRobinCursor + checked) % total;
        const slot = this.slots[idx];
        if (!slot.visible || slot.hovered) continue;
        const slotDt = Math.min(0.08, Math.max(0.008, (now - slot.lastRenderTime) / 1000));
        if (!slot.paintedOnce || slotDt >= 0.036) {
          this.renderSlot(slot, slotDt, now);
          budget--;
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
    this.scrollEl?.removeEventListener('scroll', this.onScrollActivity);
    this.scrollEl = null;
    window.removeEventListener('scroll', this.onScrollActivity);
    this.observer?.disconnect();
    this.observer = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    for (const slot of this.slots) {
      slot.element.removeEventListener('mouseenter', slot.onEnter);
      slot.element.removeEventListener('mouseleave', slot.onLeave);
      slot.destCanvas.remove();
      slot.arena.dispose();
    }
    this.slots = [];
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.offscreenCanvas = null;
    this.offscreenW = 0;
    this.offscreenH = 0;
  }
}
