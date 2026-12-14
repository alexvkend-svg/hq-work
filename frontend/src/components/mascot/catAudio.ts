type AudioCtxConstructor = new () => AudioContext;

function getAudioContextConstructor(): AudioCtxConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioCtxConstructor;
    webkitAudioContext?: AudioCtxConstructor;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function createNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
  brown: boolean
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  if (brown) {
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.025 * white) / 1.025;
      data[i] = lastOut * 3.2;
    }
  } else {
    // Soft pink-ish noise
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.18) * 0.65;
    }
  }

  return buffer;
}

export class CatAudioEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private disposed = false;

  // Purr synthesis graph
  private purrMasterGain: GainNode | null = null;
  private purrNoiseSource: AudioBufferSourceNode | null = null;
  private purrBaseOsc: OscillatorNode | null = null;
  private purrLfoOsc: OscillatorNode | null = null;
  private purrBreathOsc: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private currentPurrIntensity = 0;

  constructor(initialMuted = true) {
    this.muted = initialMuted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.disposed) return;

    if (muted) {
      this.applyPurrGain(0);
      return;
    }

    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Ignore autoplay block until next user gesture
      });
    }
    this.applyPurrGain(this.currentPurrIntensity);
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ctx) return this.ctx;

    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;

    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      this.noiseBuffer = createNoiseBuffer(ctx, 1.5, false);
      this.buildPurrGraph(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  private buildPurrGraph(ctx: AudioContext): void {
    try {
      const brownBuffer = createNoiseBuffer(ctx, 2.2, true);

      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = brownBuffer;
      noiseSource.loop = true;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 140;
      lowpass.Q.value = 1.6;

      // Soft warm 26Hz body vibration
      const baseOsc = ctx.createOscillator();
      baseOsc.type = 'triangle';
      baseOsc.frequency.value = 26;

      const baseOscGain = ctx.createGain();
      baseOscGain.gain.value = 0.22;

      const mixGain = ctx.createGain();
      mixGain.gain.value = 1.0;

      // ~26Hz flutter amplitude modulation
      const amGain = ctx.createGain();
      amGain.gain.value = 0.65;

      const lfoOsc = ctx.createOscillator();
      lfoOsc.type = 'sine';
      lfoOsc.frequency.value = 25.5;

      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.35;

      // Gentle slow breathing swell (~0.42Hz)
      const breathGain = ctx.createGain();
      breathGain.gain.value = 0.8;

      const breathOsc = ctx.createOscillator();
      breathOsc.type = 'sine';
      breathOsc.frequency.value = 0.42;

      const breathDepth = ctx.createGain();
      breathDepth.gain.value = 0.2;

      const masterGain = ctx.createGain();
      masterGain.gain.value = 0;

      noiseSource.connect(lowpass);
      lowpass.connect(mixGain);

      baseOsc.connect(baseOscGain);
      baseOscGain.connect(mixGain);

      mixGain.connect(amGain);
      lfoOsc.connect(lfoDepth);
      lfoDepth.connect(amGain.gain);

      amGain.connect(breathGain);
      breathOsc.connect(breathDepth);
      breathDepth.connect(breathGain.gain);

      breathGain.connect(masterGain);
      masterGain.connect(ctx.destination);

      noiseSource.start();
      baseOsc.start();
      lfoOsc.start();
      breathOsc.start();

      this.purrNoiseSource = noiseSource;
      this.purrBaseOsc = baseOsc;
      this.purrLfoOsc = lfoOsc;
      this.purrBreathOsc = breathOsc;
      this.purrMasterGain = masterGain;
    } catch {
      // AudioContext graph init failed safely
    }
  }

  private applyPurrGain(intensity: number): void {
    if (!this.ctx || !this.purrMasterGain) return;
    const clamped = Math.max(0, Math.min(1, intensity));
    const targetGain = this.muted || clamped <= 0.01 ? 0 : clamped * 0.14;
    try {
      const now = this.ctx.currentTime;
      this.purrMasterGain.gain.setTargetAtTime(targetGain, now, 0.14);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  public updatePurr(intensity: number): void {
    this.currentPurrIntensity = Math.max(0, Math.min(1, intensity));
    if (this.disposed) return;

    if (this.muted || this.currentPurrIntensity <= 0.01) {
      this.applyPurrGain(0);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Autoplay gated until user gesture
      });
    }

    this.applyPurrGain(this.currentPurrIntensity);
  }

  public playSwat(): void {
    if (this.muted || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.8;
      filter.frequency.setValueAtTime(1450, now);
      filter.frequency.exponentialRampToValueAtTime(380, now + 0.11);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      src.start(now);
      src.stop(now + 0.13);
    } catch {
      // Safe no-op on audio failure
    }
  }

  public playHiss(): void {
    if (this.muted || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.2;
      filter.frequency.setValueAtTime(3400, now);
      filter.frequency.exponentialRampToValueAtTime(2200, now + 0.28);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.075, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      src.start(now);
      src.stop(now + 0.32);
    } catch {
      // Safe no-op on audio failure
    }
  }

  public playSplat(): void {
    if (this.muted || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.17);
    } catch {
      // Safe no-op
    }
  }

  public playScratch(): void {
    if (this.muted || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 3.2;
      filter.frequency.setValueAtTime(2600, now);
      filter.frequency.exponentialRampToValueAtTime(1150, now + 0.07);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.045, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      src.start(now);
      src.stop(now + 0.09);
    } catch {
      // Safe no-op
    }
  }

  public playMunch(): void {
    if (this.muted || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.4;
      filter.frequency.setValueAtTime(920, now);
      filter.frequency.exponentialRampToValueAtTime(480, now + 0.06);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.04, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      src.start(now);
      src.stop(now + 0.08);
    } catch {
      // Safe no-op
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    try {
      this.purrNoiseSource?.stop();
      this.purrBaseOsc?.stop();
      this.purrLfoOsc?.stop();
      this.purrBreathOsc?.stop();
    } catch {
      // Ignore already stopped sources
    }

    try {
      this.purrMasterGain?.disconnect();
    } catch {
      // Ignore
    }

    const ctx = this.ctx;
    this.ctx = null;
    this.purrMasterGain = null;
    this.purrNoiseSource = null;
    this.purrBaseOsc = null;
    this.purrLfoOsc = null;
    this.purrBreathOsc = null;
    this.noiseBuffer = null;

    if (ctx) {
      ctx.close().catch(() => {
        // Ignore close errors
      });
    }
  }
}
