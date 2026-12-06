// Pure Web Audio API tactile SFX synthesizer (zero external files, zero ambient BGM).

const MUTE_STORAGE_KEY = 'pairwise_muted_v1';
const MASTER_GAIN = 0.42;
const MAX_ACTIVE_VOICES = 12;

const SWATCH_HZ = [392.0, 440.0, 523.25, 587.33, 659.25];
const PAIR_PENTATONIC_HZ = [329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99];
const NEAR_MISS_HZ = [349.23, 466.16, 493.88];
const SOLVE_CHORD_HZ = [392.0, 493.88, 523.25, 659.25];

interface VoiceOptions {
  freqStart: number;
  freqEnd?: number;
  durationSec: number;
  peakGain: number;
  delaySec?: number;
  type?: OscillatorType;
  harmonicGain?: number;
  cutoffHz?: number;
}

function loadMutedPreference(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = loadMutedPreference();
  private sessionConfigured = false;
  private unlockListenersBound = false;
  private activeVoices = 0;
  private lastSolveAt = 0;

  constructor() {
    this.bindUnlockListeners();
  }

  private bindUnlockListeners(): void {
    if (typeof window === 'undefined' || this.unlockListenersBound) return;
    this.unlockListenersBound = true;

    const unlock = () => {
      const audio = this.ensureContext(true);
      if (audio && audio.ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      }
    };

    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
      }
    } catch {
      // Ignore storage restriction
    }

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(muted ? 0 : MASTER_GAIN, now + 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(fromGesture: boolean): { ctx: AudioContext; out: AudioNode } | null {
    if (typeof window === 'undefined') return null;

    if (!this.sessionConfigured) {
      this.sessionConfigured = true;
      try {
        const nav = navigator as unknown as { audioSession?: { type: string } };
        if (nav.audioSession) {
          nav.audioSession.type = 'playback';
        }
      } catch {
        // Ignore on browsers without audioSession
      }
    }

    if (!this.ctx) {
      if (!fromGesture) return null;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.setValueAtTime(this.muted ? 0 : MASTER_GAIN, ctx.currentTime);

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, ctx.currentTime);
      compressor.knee.setValueAtTime(12, ctx.currentTime);
      compressor.ratio.setValueAtTime(4, ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, ctx.currentTime);
      compressor.release.setValueAtTime(0.12, ctx.currentTime);

      master.connect(compressor);
      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
    }

    if (this.ctx.state === 'suspended' && fromGesture) {
      void this.ctx.resume();
    }

    if (!this.masterGain) return null;
    return { ctx: this.ctx, out: this.masterGain };
  }

  public startAmbient(): void {
    // No ambient BGM.
  }

  public setTension(_active: boolean): void {
    // No ambient BGM.
  }

  private scheduleVoice(ctx: AudioContext, out: AudioNode, opts: VoiceOptions): void {
    if (this.muted || ctx.state !== 'running' || this.activeVoices >= MAX_ACTIVE_VOICES) return;

    const {
      freqStart,
      freqEnd,
      durationSec,
      peakGain,
      delaySec = 0,
      type = 'sine',
      harmonicGain = 0,
      cutoffHz = 2800,
    } = opts;

    const start = ctx.currentTime + delaySec + 0.004;
    const attackEnd = start + Math.min(0.008, durationSec * 0.15);
    const end = start + Math.max(0.025, durationSec);

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, start);
    if (freqEnd !== undefined && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), end);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, start);

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peakGain, attackEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(filter);
    filter.connect(env);
    env.connect(out);

    let harmonicOsc: OscillatorNode | null = null;
    let harmonicEnv: GainNode | null = null;
    if (harmonicGain > 0) {
      harmonicOsc = ctx.createOscillator();
      harmonicEnv = ctx.createGain();
      harmonicOsc.type = 'triangle';
      harmonicOsc.frequency.setValueAtTime(freqStart * 2, start);
      harmonicEnv.gain.setValueAtTime(0.0001, start);
      harmonicEnv.gain.linearRampToValueAtTime(harmonicGain, attackEnd);
      harmonicEnv.gain.exponentialRampToValueAtTime(0.0001, start + durationSec * 0.55);
      harmonicOsc.connect(harmonicEnv);
      harmonicEnv.connect(filter);
      harmonicOsc.start(start);
      harmonicOsc.stop(end + 0.01);
    }

    this.activeVoices++;
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      osc.disconnect();
      harmonicOsc?.disconnect();
      harmonicEnv?.disconnect();
      filter.disconnect();
      env.disconnect();
    };

    osc.start(start);
    osc.stop(end + 0.01);
  }

  private playVoice(opts: VoiceOptions, fromGesture = true): void {
    if (this.muted) return;
    const audio = this.ensureContext(fromGesture);
    if (!audio) return;

    const { ctx, out } = audio;
    if (ctx.state === 'running') {
      this.scheduleVoice(ctx, out, opts);
      return;
    }

    if (fromGesture && ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (ctx.state === 'running') {
          this.scheduleVoice(ctx, out, opts);
        }
      });
    }
  }

  /** Crisp, soft tactile wood-tick for tiles and UI controls. */
  public playTap(): void {
    this.playVoice({
      freqStart: 420,
      freqEnd: 180,
      durationSec: 0.045,
      peakGain: 0.24,
      cutoffHz: 1800,
    });
  }

  /** Warm marimba pop when selecting a color swatch tile. */
  public playSwatchTap(colorIndex: number): void {
    const freq = SWATCH_HZ[colorIndex % SWATCH_HZ.length];
    this.playVoice({
      freqStart: freq,
      durationSec: 0.095,
      peakGain: 0.24,
      harmonicGain: 0.04,
      cutoffHz: 2600,
    });
  }

  /** Pleasant rising C-pentatonic chime when a new pair is unlocked. */
  public playPairUnlock(foundCount: number): void {
    const freq = PAIR_PENTATONIC_HZ[Math.max(0, foundCount - 1) % PAIR_PENTATONIC_HZ.length];
    this.playVoice({
      freqStart: freq,
      durationSec: 0.22,
      peakGain: 0.24,
      harmonicGain: 0.035,
      cutoffHz: 3000,
    });
  }

  /** Unresolved suspended cue when board is full and 1 pair short. */
  public playNearMissSting(): void {
    NEAR_MISS_HZ.forEach((freq, idx) => {
      this.playVoice({
        freqStart: freq,
        durationSec: 0.28,
        peakGain: 0.12,
        delaySec: idx * 0.035,
        cutoffHz: 2200,
      });
    });
  }

  /** Gentle two-note chime on home load (only plays if audio is already unlocked). */
  public playReadyChime(): void {
    [392.0, 523.25].forEach((freq, idx) => {
      this.playVoice(
        {
          freqStart: freq,
          durationSec: 0.22,
          peakGain: 0.15,
          delaySec: idx * 0.06,
          cutoffHz: 2400,
        },
        false
      );
    });
  }

  /** Rewarding warm resolution arpeggio on board solve or Play trigger (350ms deduped). */
  public playSolveChord(): void {
    const now = Date.now();
    if (now - this.lastSolveAt < 350) return;
    this.lastSolveAt = now;
    SOLVE_CHORD_HZ.forEach((freq, idx) => {
      this.playVoice({
        freqStart: freq,
        durationSec: 0.34,
        peakGain: 0.14,
        delaySec: idx * 0.045,
        harmonicGain: 0.025,
        cutoffHz: 3200,
      });
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
      this.activeVoices = 0;
    }
  }
}

export const sound = new SoundEngine();
