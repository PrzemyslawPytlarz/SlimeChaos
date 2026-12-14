const MUTE_STORAGE_KEY = 'chaos_cards_party_muted_v1';
const VOLUME_STORAGE_KEY = 'chaos_cards_party_volume_v1';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private volume = 1;
  private listeners: Set<(muted: boolean) => void> = new Set();
  private volumeListeners: Set<(volume: number) => void> = new Set();

  constructor() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        this.muted = window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
        const rawVol = window.localStorage.getItem(VOLUME_STORAGE_KEY);
        if (rawVol !== null) {
          const parsed = Number(rawVol);
          if (Number.isFinite(parsed)) {
            this.volume = Math.max(0, Math.min(1, parsed));
          }
        }
      }
    } catch {
      this.muted = false;
      this.volume = 1;
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 1));
    this.volume = clamped;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(VOLUME_STORAGE_KEY, clamped.toFixed(2));
      }
    } catch {
      // ignore
    }
    for (const l of this.volumeListeners) l(this.volume);
  }

  public onVolumeChange(fn: (volume: number) => void): () => void {
    this.volumeListeners.add(fn);
    return () => this.volumeListeners.delete(fn);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
      }
    } catch {
      // ignore
    }
    for (const l of this.listeners) l(this.muted);
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.playUiClick();
    }
    return this.muted;
  }

  public onMuteChange(fn: (muted: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public unlock(): void {
    if (this.muted) return;
    this.ensureContext();
  }

  /**
   * Returns the live unlocked AudioContext (used by MusicManager to share one context cleanly).
   */
  public getAudioContext(): AudioContext | null {
    if (this.muted || !this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private tone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak = 0.14,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || this.volume <= 0.001) return;
    const scaledPeak = Math.max(0.0002, gainPeak * this.volume);
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(scaledPeak, now + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noise(duration: number, gainPeak = 0.12, filterFreq = 1200, delay = 0): void {
    const ctx = this.ensureContext();
    if (!ctx || this.volume <= 0.001) return;
    const scaledPeak = Math.max(0.0002, gainPeak * this.volume);
    const sampleRate = ctx.sampleRate;
    const frameCount = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;

    const gain = ctx.createGain();
    const now = ctx.currentTime + delay;
    gain.gain.setValueAtTime(scaledPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(now);
    source.stop(now + duration + 0.02);
  }

  public playUiClick(): void {
    this.tone('triangle', 520, 740, 0.055, 0.1);
  }

  public playJump(): void {
    this.tone('sine', 240, 560, 0.11, 0.13);
  }

  public playLand(): void {
    this.tone('triangle', 140, 70, 0.06, 0.08);
  }

  public playBump(): void {
    this.tone('triangle', 220, 110, 0.08, 0.11);
  }

  public playSumoHit(): void {
    this.tone('sawtooth', 190, 55, 0.16, 0.2);
    this.noise(0.11, 0.16, 900);
  }

  public playShatter(): void {
    this.noise(0.24, 0.22, 2400);
    this.tone('sawtooth', 320, 65, 0.22, 0.18);
    this.tone('square', 680, 180, 0.12, 0.09, 0.03);
  }

  public playLaser(): void {
    this.tone('sawtooth', 980, 220, 0.14, 0.14);
  }

  public playThrow(): void {
    this.tone('triangle', 340, 680, 0.09, 0.12);
  }

  public playExplosion(): void {
    this.noise(0.35, 0.26, 750);
    this.tone('sawtooth', 140, 32, 0.34, 0.22);
  }

  public playTick(urgent = false): void {
    this.tone('square', urgent ? 960 : 660, urgent ? 880 : 620, 0.045, urgent ? 0.11 : 0.07);
  }

  public playCoin(): void {
    this.tone('sine', 880, 1180, 0.07, 0.12);
    this.tone('sine', 1320, 1560, 0.1, 0.11, 0.055);
  }

  public playShield(): void {
    this.tone('sine', 400, 780, 0.16, 0.13);
    this.tone('triangle', 600, 920, 0.16, 0.08, 0.04);
  }

  public playStomp(): void {
    this.tone('sine', 210, 48, 0.2, 0.22);
    this.noise(0.14, 0.15, 650);
  }

  public playSplash(): void {
    this.noise(0.14, 0.14, 1800);
    this.tone('sine', 300, 520, 0.1, 0.1);
  }

  public playBlink(): void {
    this.tone('sine', 720, 1480, 0.09, 0.12);
  }

  public playPortal(): void {
    this.tone('sine', 360, 880, 0.13, 0.11);
    this.tone('triangle', 880, 480, 0.12, 0.08, 0.05);
  }

  public playBounce(): void {
    this.tone('sine', 260, 760, 0.15, 0.15);
  }

  public playBumper(): void {
    this.tone('square', 460, 820, 0.08, 0.12);
  }

  public playWarning(): void {
    this.tone('sawtooth', 440, 360, 0.12, 0.1);
  }

  public playCountdown(go: boolean): void {
    if (go) {
      this.tone('triangle', 523.25, 783.99, 0.14, 0.16);
      this.tone('triangle', 783.99, 1046.5, 0.22, 0.16, 0.08);
    } else {
      this.tone('triangle', 440, 440, 0.11, 0.13);
    }
  }

  public playLotteryTick(): void {
    this.tone('triangle', 580, 720, 0.04, 0.09);
  }

  public playCardReveal(): void {
    this.tone('triangle', 440, 659.25, 0.12, 0.14);
    this.tone('triangle', 659.25, 880, 0.16, 0.14, 0.08);
  }

  public playCardLock(): void {
    this.tone('triangle', 523.25, 659.25, 0.1, 0.14);
    this.tone('triangle', 659.25, 783.99, 0.1, 0.14, 0.07);
    this.tone('triangle', 783.99, 1046.5, 0.24, 0.16, 0.14);
  }

  public playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.tone('triangle', n, n, idx === 3 ? 0.35 : 0.13, 0.15, idx * 0.09);
    });
  }
}
