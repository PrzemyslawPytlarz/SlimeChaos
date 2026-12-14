import { AudioManager } from './AudioManager';

export type MusicMood = 'none' | 'lobby' | 'draft' | 'round';

const MUSIC_VOLUME_STORAGE_KEY = 'slime_chaos_music_volume_v1';

// MIDI note -> Hz
function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// 16-step catchy toy-arcade loops (null = rest)
const LOBBY_MELODY: ReadonlyArray<number | null> = [
  72, null, 76, null, 79, null, 76, 74,
  72, null, 74, 76, 79, null, 84, null,
  81, null, 79, null, 76, null, 74, null,
  72, 74, 76, null, 79, null, null, null,
];
const LOBBY_BASS: ReadonlyArray<number | null> = [
  48, null, null, null, 55, null, null, null,
  45, null, null, null, 52, null, null, null,
  41, null, null, null, 48, null, null, null,
  43, null, null, null, 47, null, 50, null,
];

const DRAFT_MELODY: ReadonlyArray<number | null> = [
  69, null, 72, null, 76, null, 74, null,
  72, null, 76, 79, 81, null, 76, null,
  74, null, 77, null, 81, null, 79, null,
  76, null, 74, 72, 71, null, 76, null,
];
const DRAFT_BASS: ReadonlyArray<number | null> = [
  45, null, 45, null, 52, null, 45, null,
  48, null, 48, null, 55, null, 48, null,
  50, null, 50, null, 57, null, 50, null,
  47, null, 47, null, 52, null, 55, null,
];

const ROUND_MELODY: ReadonlyArray<number | null> = [
  76, 76, null, 79, 81, null, 79, 76,
  74, null, 76, 79, 84, null, 81, null,
  79, 79, null, 81, 83, null, 81, 79,
  76, 79, 81, 84, 86, null, 84, null,
];
const ROUND_BASS: ReadonlyArray<number | null> = [
  48, null, 48, 55, 48, null, 52, 55,
  50, null, 50, 57, 50, null, 53, 57,
  43, null, 43, 50, 43, null, 47, 50,
  45, null, 48, 52, 55, null, 52, 48,
];

/**
 * Lightweight 100% procedural Web Audio arcade music synthesizer.
 * Shares AudioManager's AudioContext and mute state with its own independent volume slider.
 */
export class MusicManager {
  private volume = 0.45;
  private mood: MusicMood = 'none';
  private urgent = false;
  private stepIndex = 0;
  private nextNoteTime = 0;
  private timerId: number | null = null;
  private masterGain: GainNode | null = null;
  private volumeListeners: Set<(vol: number) => void> = new Set();

  constructor(private readonly audio: AudioManager) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(MUSIC_VOLUME_STORAGE_KEY);
        if (raw !== null) {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            this.volume = Math.max(0, Math.min(1, parsed));
          }
        }
      }
    } catch {
      this.volume = 0.45;
    }

    this.audio.onMuteChange(() => {
      this.syncMasterGain();
    });
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.45));
    this.volume = clamped;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(MUSIC_VOLUME_STORAGE_KEY, clamped.toFixed(2));
      }
    } catch {
      // ignore storage issues
    }
    this.syncMasterGain();
    for (const fn of this.volumeListeners) fn(this.volume);
  }

  public onVolumeChange(fn: (vol: number) => void): () => void {
    this.volumeListeners.add(fn);
    return () => this.volumeListeners.delete(fn);
  }

  public getMood(): MusicMood {
    return this.mood;
  }

  public setMood(mood: MusicMood, urgent = false): void {
    const moodChanged = this.mood !== mood;
    this.mood = mood;
    this.urgent = mood === 'round' && urgent;
    if (moodChanged) {
      this.stepIndex = 0;
    }
    if (mood === 'none') {
      this.stopScheduler();
    } else {
      this.ensureScheduler();
    }
  }

  public startIfUnlocked(): void {
    if (this.mood !== 'none') {
      this.ensureScheduler();
    }
  }

  private syncMasterGain(): void {
    if (!this.masterGain) return;
    const ctx = this.audio.getAudioContext();
    if (!ctx) return;
    const target = this.audio.isMuted() ? 0.0001 : Math.max(0.0001, this.volume * 0.24);
    this.masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
  }

  private ensureMasterGain(ctx: AudioContext): GainNode {
    if (!this.masterGain || this.masterGain.context !== ctx) {
      this.masterGain = ctx.createGain();
      const target = this.audio.isMuted() ? 0.0001 : Math.max(0.0001, this.volume * 0.24);
      this.masterGain.gain.setValueAtTime(target, ctx.currentTime);
      this.masterGain.connect(ctx.destination);
    }
    return this.masterGain;
  }

  private ensureScheduler(): void {
    if (typeof window === 'undefined') return;
    if (this.timerId !== null) return;
    this.timerId = window.setInterval(() => this.tick(), 65);
  }

  private stopScheduler(): void {
    if (this.timerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private tick(): void {
    if (this.mood === 'none' || this.audio.isMuted() || this.volume <= 0.001) {
      this.nextNoteTime = 0;
      return;
    }
    if (typeof document !== 'undefined' && document.hidden) {
      this.nextNoteTime = 0;
      return;
    }
    const ctx = this.audio.getAudioContext();
    if (!ctx || ctx.state !== 'running') {
      this.nextNoteTime = 0;
      return;
    }

    const master = this.ensureMasterGain(ctx);
    this.syncMasterGain();

    if (this.nextNoteTime < ctx.currentTime - 0.05 || this.nextNoteTime === 0) {
      this.nextNoteTime = ctx.currentTime + 0.04;
    }

    const bpm =
      this.mood === 'lobby'
        ? 108
        : this.mood === 'draft'
          ? 122
          : this.urgent
            ? 152
            : 134;
    const stepDur = 60 / bpm / 2; // eighth-note steps
    const lookAhead = 0.16;

    while (this.nextNoteTime < ctx.currentTime + lookAhead) {
      this.scheduleStep(ctx, master, this.stepIndex, this.nextNoteTime, stepDur);
      this.stepIndex = (this.stepIndex + 1) % 32;
      this.nextNoteTime += stepDur;
    }
  }

  private scheduleStep(
    ctx: AudioContext,
    master: GainNode,
    step: number,
    time: number,
    stepDur: number
  ): void {
    const pitchShift = this.mood === 'round' && this.urgent ? 1 : 0;
    const melodyArr =
      this.mood === 'lobby' ? LOBBY_MELODY : this.mood === 'draft' ? DRAFT_MELODY : ROUND_MELODY;
    const bassArr =
      this.mood === 'lobby' ? LOBBY_BASS : this.mood === 'draft' ? DRAFT_BASS : ROUND_BASS;

    const leadMidi = melodyArr[step];
    if (leadMidi !== null) {
      this.playSynthNote(
        ctx,
        master,
        midiToHz(leadMidi + pitchShift),
        time,
        stepDur * (this.mood === 'lobby' ? 0.85 : 0.72),
        this.mood === 'round' ? 'square' : 'triangle',
        this.mood === 'round' ? 0.22 : 0.34,
        this.mood === 'round' ? 1900 : 2400
      );
    }

    const bassMidi = bassArr[step];
    if (bassMidi !== null) {
      this.playSynthNote(
        ctx,
        master,
        midiToHz(bassMidi + pitchShift),
        time,
        stepDur * 1.4,
        'sine',
        0.48,
        520
      );
    }

    // Light crisp arcade percussion (kick on beats, soft hi-hat offbeats)
    if (step % 4 === 0) {
      this.playKick(ctx, master, time, this.mood === 'round' ? 0.44 : 0.22);
    }
    if (this.mood === 'round' && step % 4 === 2) {
      this.playHat(ctx, master, time, 0.18, 0.055);
    } else if (step % 2 === 1) {
      this.playHat(ctx, master, time, this.mood === 'lobby' ? 0.06 : 0.1, 0.03);
    }
  }

  private playSynthNote(
    ctx: AudioContext,
    master: GainNode,
    freq: number,
    time: number,
    dur: number,
    type: OscillatorType,
    peak: number,
    cutoffHz: number
  ): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playKick(ctx: AudioContext, master: GainNode, time: number, peak: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);
    gain.gain.setValueAtTime(peak, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);
    osc.connect(gain);
    gain.connect(master);
    osc.start(time);
    osc.stop(time + 0.14);
  }

  private playHat(
    ctx: AudioContext,
    master: GainNode,
    time: number,
    peak: number,
    dur: number
  ): void {
    const len = Math.max(128, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6500, time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(master);
    src.start(time);
  }

  public dispose(): void {
    this.stopScheduler();
    this.masterGain?.disconnect();
    this.masterGain = null;
  }
}
