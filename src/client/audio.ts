// Pure Web Audio API tactile SFX synthesizer (zero external files, zero ambient BGM).

const PENTATONIC_HZ = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 987.77, 1046.5];
const SWATCH_HZ = [392.0, 440.0, 523.25, 587.33, 659.25];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private sessionConfigured = false;
  private lastSolveAt = 0;

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): { ctx: AudioContext; out: AudioNode } | null {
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
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      const master = this.ctx.createGain();
      master.gain.setValueAtTime(0.35, this.ctx.currentTime);
      master.connect(this.ctx.destination);
      this.masterGain = master;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    return { ctx: this.ctx, out: this.masterGain! };
  }

  public startAmbient(): void {
    // No ambient BGM.
  }

  public setTension(_active: boolean): void {
    // No ambient BGM.
  }

  private playTone(
    freqStart: number,
    freqEnd: number | null,
    durationSec: number,
    peakGain: number,
    delaySec = 0
  ): void {
    const audio = this.ensureContext();
    if (!audio || this.muted) return;
    const { ctx, out } = audio;

    const resumeOffset = ctx.state === 'suspended' ? 0.04 : 0;
    const start = ctx.currentTime + delaySec + resumeOffset + 0.005;
    const end = start + durationSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqStart, start);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, end);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.015, durationSec * 0.2));
    gain.gain.linearRampToValueAtTime(0, end);

    osc.connect(gain);
    gain.connect(out);

    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };

    osc.start(start);
    osc.stop(end + 0.01);
  }

  /** Crisp light tactile click for tiles and controls. */
  public playTap(): void {
    this.playTone(580, 260, 0.045, 0.32);
  }

  /** Pitched pop when selecting a color swatch tile. */
  public playSwatchTap(colorIndex: number): void {
    const freq = SWATCH_HZ[colorIndex % SWATCH_HZ.length];
    this.playTone(freq, null, 0.08, 0.32);
  }

  /** Rising pentatonic bell chime when a new pair is unlocked. */
  public playPairUnlock(foundCount: number): void {
    const freq = PENTATONIC_HZ[Math.max(0, foundCount - 1) % PENTATONIC_HZ.length];
    this.playTone(freq, null, 0.22, 0.32);
  }

  /** Unresolved suspended chime when board is full and 1 pair short. */
  public playNearMissSting(): void {
    const notes = [349.23, 466.16, 493.88];
    notes.forEach((freq, idx) => {
      this.playTone(freq, null, 0.28, 0.14, idx * 0.03);
    });
  }

  /** No-op on load so chime only plays once on actual solve. */
  public playReadyChime(): void {
    // Removed load chime so success sound only plays once on completion
  }

  /** Warm, mellow single-beat bell note on board solve or play trigger (350ms deduped). */
  public playSolveChord(): void {
    const now = Date.now();
    if (now - this.lastSolveAt < 350) return;
    this.lastSolveAt = now;
    this.playTone(523.25, null, 0.22, 0.32, 0);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
    }
  }
}

export const sound = new SoundEngine();
