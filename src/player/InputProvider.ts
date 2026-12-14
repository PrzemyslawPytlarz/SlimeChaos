import { inputBindings, InputBindingsStore } from '../core/InputBindings';
import { InputSlotType, PlayerId } from '../core/types';

export interface PlayerInputFrame {
  moveX: number; // -1..1
  moveZ: number; // -1..1
  jumpHeld: boolean;
  jumpPressed: boolean;
  actionHeld: boolean;
  actionPressed: boolean;
}

export interface UiNavPulse {
  dx: number; // -1, 0, 1
  dz: number; // -1, 0, 1
  confirm: boolean;
  cancel: boolean;
}

export function createEmptyInputFrame(): PlayerInputFrame {
  return {
    moveX: 0,
    moveZ: 0,
    jumpHeld: false,
    jumpPressed: false,
    actionHeld: false,
    actionPressed: false,
  };
}

export class InputProvider {
  private keysDown: Set<string> = new Set();
  private keysPressedSinceTick: Set<string> = new Set();
  private prevGamepadButtons: Map<number, boolean[]> = new Map();
  private navRepeatTimers: Map<string, number> = new Map();
  private remoteInputs: Map<PlayerId, PlayerInputFrame> = new Map();
  private remoteJumpSeqs: Map<PlayerId, number> = new Map();
  private remoteActionSeqs: Map<PlayerId, number> = new Map();
  private globalKeyHandlers: Set<(code: string, e: KeyboardEvent) => void> = new Set();
  private keyCaptureHandler: ((code: string, e: KeyboardEvent) => void) | null = null;
  private gameplaySuspended = false;
  private attached = false;
  private readonly bindingsStore: InputBindingsStore;

  constructor(bindingsStore: InputBindingsStore = inputBindings) {
    this.bindingsStore = bindingsStore;
  }

  public setGameplaySuspended(suspended: boolean): void {
    this.gameplaySuspended = suspended;
    if (suspended) {
      this.keysPressedSinceTick.clear();
    }
  }

  public isGameplaySuspended(): boolean {
    return this.gameplaySuspended;
  }

  public setKeyCaptureHandler(handler: ((code: string, e: KeyboardEvent) => void) | null): void {
    this.keyCaptureHandler = handler;
  }

  private readonly onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);
  private readonly onKeyUpBound = (e: KeyboardEvent) => this.handleKeyUp(e);
  private readonly onBlurBound = () => {
    this.keysDown.clear();
    this.keysPressedSinceTick.clear();
  };

  public attach(): void {
    if (this.attached || typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    this.attached = true;
  }

  public detach(): void {
    if (!this.attached || typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    this.attached = false;
  }

  public onGlobalKeyDown(handler: (code: string, e: KeyboardEvent) => void): () => void {
    this.globalKeyHandlers.add(handler);
    return () => this.globalKeyHandlers.delete(handler);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.keyCaptureHandler) {
      e.preventDefault();
      e.stopPropagation();
      this.keyCaptureHandler(e.code, e);
      return;
    }

    // Do not hijack typing inside lobby text inputs
    const tag = (e.target as HTMLElement | null)?.tagName;
    const isTextInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if (e.code === 'F1') {
      e.preventDefault();
    }

    if (!isTextInput) {
      const boundCodes = this.bindingsStore.getAllBoundKeyboardCodes();
      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Slash' ||
        boundCodes.has(e.code)
      ) {
        e.preventDefault();
      }
      if (!this.keysDown.has(e.code)) {
        this.keysPressedSinceTick.add(e.code);
      }
      this.keysDown.add(e.code);
    }

    if (!isTextInput || e.code === 'F1' || e.code === 'Escape') {
      for (const h of this.globalKeyHandlers) {
        h(e.code, e);
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  public isKeyDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  public consumeKeyPressed(code: string): boolean {
    if (this.keysPressedSinceTick.has(code)) {
      this.keysPressedSinceTick.delete(code);
      return true;
    }
    return false;
  }

  public setRemoteInput(
    playerId: PlayerId,
    incoming: PlayerInputFrame,
    seqs?: { jumpSeq?: number; actionSeq?: number }
  ): void {
    const existing = this.remoteInputs.get(playerId);
    const len = Math.hypot(incoming.moveX, incoming.moveZ);
    const moveX = len > 1 ? incoming.moveX / len : incoming.moveX;
    const moveZ = len > 1 ? incoming.moveZ / len : incoming.moveZ;

    let seqJumpTriggered = false;
    if (typeof seqs?.jumpSeq === 'number' && Number.isFinite(seqs.jumpSeq)) {
      const prevJumpSeq = this.remoteJumpSeqs.get(playerId) ?? 0;
      if (seqs.jumpSeq > prevJumpSeq) {
        this.remoteJumpSeqs.set(playerId, seqs.jumpSeq);
        seqJumpTriggered = true;
      } else if (seqs.jumpSeq < prevJumpSeq) {
        // Client reconnected with reset counter
        this.remoteJumpSeqs.set(playerId, seqs.jumpSeq);
      }
    }

    let seqActionTriggered = false;
    if (typeof seqs?.actionSeq === 'number' && Number.isFinite(seqs.actionSeq)) {
      const prevActionSeq = this.remoteActionSeqs.get(playerId) ?? 0;
      if (seqs.actionSeq > prevActionSeq) {
        this.remoteActionSeqs.set(playerId, seqs.actionSeq);
        seqActionTriggered = true;
      } else if (seqs.actionSeq < prevActionSeq) {
        this.remoteActionSeqs.set(playerId, seqs.actionSeq);
      }
    }

    this.remoteInputs.set(playerId, {
      moveX: Number.isFinite(moveX) ? moveX : 0,
      moveZ: Number.isFinite(moveZ) ? moveZ : 0,
      jumpHeld: Boolean(incoming.jumpHeld),
      // Latch edge-triggered presses until consumed by fixed physics tick (and recover via UDP seq counters!)
      jumpPressed: Boolean(incoming.jumpPressed || seqJumpTriggered || existing?.jumpPressed),
      actionHeld: Boolean(incoming.actionHeld),
      actionPressed: Boolean(incoming.actionPressed || seqActionTriggered || existing?.actionPressed),
    });
  }

  public clearRemoteInput(playerId: PlayerId): void {
    this.remoteInputs.delete(playerId);
    this.remoteJumpSeqs.delete(playerId);
    this.remoteActionSeqs.delete(playerId);
  }

  public clearAllRemoteInputs(): void {
    this.remoteInputs.clear();
    this.remoteJumpSeqs.clear();
    this.remoteActionSeqs.clear();
  }

  /**
   * Call once after all consumers have read their frame input.
   */
  public endTick(): void {
    this.keysPressedSinceTick.clear();
    for (const frame of this.remoteInputs.values()) {
      frame.jumpPressed = false;
      frame.actionPressed = false;
    }
    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (!pad) continue;
        this.prevGamepadButtons.set(
          i,
          pad.buttons.map((b) => b.pressed)
        );
      }
    }
  }

  public getConnectedGamepadCount(): number {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return 0;
    const pads = navigator.getGamepads();
    let count = 0;
    for (const p of pads) {
      if (p && p.connected) count++;
    }
    return count;
  }

  public pollSlot(slot: InputSlotType, playerId?: PlayerId): PlayerInputFrame {
    if (slot === 'remote') {
      const f = playerId !== undefined ? this.remoteInputs.get(playerId) : undefined;
      return f ? { ...f } : createEmptyInputFrame();
    }
    if (this.gameplaySuspended) {
      return createEmptyInputFrame();
    }
    if (slot === 'keyboard_p1') {
      return this.pollKeyboardP1();
    }
    if (slot === 'keyboard_p2') {
      return this.pollKeyboardP2();
    }
    if (slot.startsWith('gamepad_')) {
      const idx = Number(slot.split('_')[1] ?? 0);
      return this.pollGamepad(idx);
    }
    return createEmptyInputFrame();
  }

  /**
   * Combined single-device local input (Keyboard P1 + P2 + Gamepad 0)
   * used on remote /game and desktop /controller clients.
   */
  public pollPrimaryLocal(): PlayerInputFrame {
    if (this.gameplaySuspended) {
      return createEmptyInputFrame();
    }
    const k1 = this.pollKeyboardP1();
    const k2 = this.pollKeyboardP2();
    const gp = this.pollGamepad(0);
    let moveX = k1.moveX + k2.moveX + gp.moveX;
    let moveZ = k1.moveZ + k2.moveZ + gp.moveZ;
    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }
    return {
      moveX,
      moveZ,
      jumpHeld: k1.jumpHeld || k2.jumpHeld || gp.jumpHeld,
      jumpPressed: k1.jumpPressed || k2.jumpPressed || gp.jumpPressed,
      actionHeld: k1.actionHeld || k2.actionHeld || gp.actionHeld,
      actionPressed: k1.actionPressed || k2.actionPressed || gp.actionPressed,
    };
  }

  private pollKeyboardP1(): PlayerInputFrame {
    const kb = this.bindingsStore.getLiveRef().keyboardP1;
    let moveX = 0;
    let moveZ = 0;
    if (this.keysDown.has(kb.left)) moveX -= 1;
    if (this.keysDown.has(kb.right)) moveX += 1;
    if (this.keysDown.has(kb.up)) moveZ -= 1;
    if (this.keysDown.has(kb.down)) moveZ += 1;
    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }

    const jumpHeld = this.keysDown.has(kb.jump);
    const jumpPressed = this.keysPressedSinceTick.has(kb.jump);
    const actionHeld = this.keysDown.has(kb.action);
    const actionPressed = this.keysPressedSinceTick.has(kb.action);

    return { moveX, moveZ, jumpHeld, jumpPressed, actionHeld, actionPressed };
  }

  private pollKeyboardP2(): PlayerInputFrame {
    const kb = this.bindingsStore.getLiveRef().keyboardP2;
    let moveX = 0;
    let moveZ = 0;
    if (this.keysDown.has(kb.left)) moveX -= 1;
    if (this.keysDown.has(kb.right)) moveX += 1;
    if (this.keysDown.has(kb.up)) moveZ -= 1;
    if (this.keysDown.has(kb.down)) moveZ += 1;
    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }

    const jumpHeld = this.keysDown.has(kb.jump);
    const jumpPressed = this.keysPressedSinceTick.has(kb.jump);
    const actionHeld = this.keysDown.has(kb.action);
    const actionPressed = this.keysPressedSinceTick.has(kb.action);

    return { moveX, moveZ, jumpHeld, jumpPressed, actionHeld, actionPressed };
  }

  private pollGamepad(index: number): PlayerInputFrame {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) {
      return createEmptyInputFrame();
    }
    const pads = navigator.getGamepads();
    const pad = pads[index];
    if (!pad || !pad.connected) return createEmptyInputFrame();

    const gp = this.bindingsStore.getLiveRef().gamepad;
    const prev = this.prevGamepadButtons.get(index) ?? [];
    const deadzone = 0.22;

    const axisXIdx = gp.stick === 'right' ? 2 : 0;
    const axisYIdx = gp.stick === 'right' ? 3 : 1;
    let moveX = Math.abs(pad.axes[axisXIdx] ?? 0) > deadzone ? pad.axes[axisXIdx] : 0;
    let moveZ = Math.abs(pad.axes[axisYIdx] ?? 0) > deadzone ? pad.axes[axisYIdx] : 0;

    // D-Pad override
    if (pad.buttons[14]?.pressed) moveX = -1;
    if (pad.buttons[15]?.pressed) moveX = 1;
    if (pad.buttons[12]?.pressed) moveZ = -1;
    if (pad.buttons[13]?.pressed) moveZ = 1;

    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }

    const jumpBtn = gp.jump;
    const actionBtn = gp.action;
    const jumpHeld = Boolean(pad.buttons[jumpBtn]?.pressed);
    const jumpPressed = jumpHeld && !prev[jumpBtn];

    const actionHeld = Boolean(pad.buttons[actionBtn]?.pressed);
    const actionPressed = actionHeld && !prev[actionBtn];

    return { moveX, moveZ, jumpHeld, jumpPressed, actionHeld, actionPressed };
  }

  /**
   * Checks whether any connected gamepad just pressed its bound Pause button this frame.
   */
  public isGamepadPauseNewlyPressed(): boolean {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return false;
    const pauseIdx = this.bindingsStore.getLiveRef().gamepad.pause;
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad || !pad.connected) continue;
      const prev = this.prevGamepadButtons.get(i) ?? [];
      if (Boolean(pad.buttons[pauseIdx]?.pressed) && !prev[pauseIdx]) {
        return true;
      }
    }
    return false;
  }

  /**
   * Returns the first newly-pressed button index across connected gamepads (for rebinding).
   */
  public getNewlyPressedGamepadButton(): number | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad || !pad.connected) continue;
      const prev = this.prevGamepadButtons.get(i) ?? [];
      for (let b = 0; b < pad.buttons.length; b++) {
        if (Boolean(pad.buttons[b]?.pressed) && !prev[b]) {
          return b;
        }
      }
    }
    return null;
  }

  /**
   * Produces throttled directional pulses for UI navigation (Mode Vote & Chaos Draft).
   */
  public pollUiNav(slot: InputSlotType, dt: number): UiNavPulse {
    const frame = this.pollSlot(slot);
    const key = `nav_${slot}`;
    let timer = (this.navRepeatTimers.get(key) ?? 0) - dt;
    let dx = 0;
    let dz = 0;

    const rawDx = frame.moveX > 0.45 ? 1 : frame.moveX < -0.45 ? -1 : 0;
    const rawDz = frame.moveZ > 0.45 ? 1 : frame.moveZ < -0.45 ? -1 : 0;

    if (rawDx === 0 && rawDz === 0) {
      timer = 0;
    } else if (timer <= 0) {
      dx = rawDx;
      dz = rawDz;
      timer = 0.19;
    }
    this.navRepeatTimers.set(key, timer);

    return {
      dx,
      dz,
      confirm: frame.jumpPressed || frame.actionPressed,
      cancel: false,
    };
  }
}
