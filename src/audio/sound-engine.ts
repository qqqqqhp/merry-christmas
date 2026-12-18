// Background music engine using remote object-storage music.m4a + subtle crystalline Web Audio SFX

const DEFAULT_BGM_URL = `https://objectstorageapi.cloud.sealos.io/1b8ycqx8-public-read-only/merry-christmas-hp/music_pro.m4a`;
const TARGET_BGM_VOLUME = 0.72;

class SoundEngine {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private reverbInput: GainNode | null = null;

  private bgmEl: HTMLAudioElement | null = null;
  private fadeRafId: number | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private mediaSourceConnected = false;

  private muted = false;
  private started = false;
  private preloadPromise: Promise<void> | null = null;

  public preload(timeoutMs = 700): Promise<void> {
    if (this.preloadPromise) return this.preloadPromise;
    const audio = this.ensureBgmElement();
    if (!audio) {
      this.preloadPromise = Promise.resolve();
      return this.preloadPromise;
    }

    this.preloadPromise = new Promise<void>((resolve) => {
      if (audio.readyState >= 2) {
        resolve();
        return;
      }

      let settled = false;
      let timerId: ReturnType<typeof setTimeout> | null = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (timerId !== null) clearTimeout(timerId);
        audio.removeEventListener("loadedmetadata", finish);
        audio.removeEventListener("canplay", finish);
        audio.removeEventListener("error", finish);
        resolve();
      };

      audio.addEventListener("loadedmetadata", finish, { once: true });
      audio.addEventListener("canplay", finish, { once: true });
      audio.addEventListener("error", finish, { once: true });

      audio.preload = "auto";
      audio.load();
      timerId = setTimeout(finish, timeoutMs);
    });

    return this.preloadPromise;
  }

  private ensureBgmElement(): HTMLAudioElement | null {
    if (typeof window === "undefined") return null;
    if (!this.bgmEl) {
      const audio = new Audio(DEFAULT_BGM_URL);
      audio.crossOrigin = "anonymous";
      audio.loop = true;
      audio.preload = "metadata";
      audio.volume = 0;
      audio.muted = this.muted;
      this.bgmEl = audio;
    }
    return this.bgmEl;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : 0.34;
      this.sfxGain.connect(this.ctx.destination);

      // Delicate stereo shimmer delay for subtle interaction chimes
      this.reverbInput = this.ctx.createGain();
      this.reverbInput.gain.value = 0.3;

      const delayL = this.ctx.createDelay(1.0);
      const delayR = this.ctx.createDelay(1.0);
      delayL.delayTime.value = 0.32;
      delayR.delayTime.value = 0.45;

      const filterL = this.ctx.createBiquadFilter();
      filterL.type = "lowpass";
      filterL.frequency.value = 2400;

      const filterR = this.ctx.createBiquadFilter();
      filterR.type = "lowpass";
      filterR.frequency.value = 2100;

      const fbL = this.ctx.createGain();
      const fbR = this.ctx.createGain();
      fbL.gain.value = 0.32;
      fbR.gain.value = 0.3;

      this.reverbInput.connect(delayL);
      this.reverbInput.connect(delayR);
      delayL.connect(filterL);
      delayR.connect(filterR);
      filterL.connect(fbL);
      filterR.connect(fbR);
      fbL.connect(delayR);
      fbR.connect(delayL);

      filterL.connect(this.sfxGain);
      filterR.connect(this.sfxGain);
    }

    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private rampBgmVolume(target: number, durationMs = 1200): void {
    const audio = this.bgmEl;
    if (!audio) return;
    if (this.fadeRafId !== null) {
      cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }

    const startVol = audio.volume;
    const startTime = performance.now();

    const step = (now: number) => {
      if (!this.bgmEl) return;
      const p = Math.min(1, (now - startTime) / durationMs);
      // Smooth cubic ease-out volume swell
      const eased = 1 - Math.pow(1 - p, 3);
      this.bgmEl.volume = Math.max(0, Math.min(1, startVol + (target - startVol) * eased));
      if (p < 1) {
        this.fadeRafId = requestAnimationFrame(step);
      } else {
        this.fadeRafId = null;
      }
    };

    this.fadeRafId = requestAnimationFrame(step);
  }

  private connectAnalyser(): void {
    if (this.mediaSourceConnected || !this.ctx || !this.bgmEl) return;
    try {
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.82;
      const source = this.ctx.createMediaElementSource(this.bgmEl);
      source.connect(analyser);
      analyser.connect(this.ctx.destination);
      this.analyser = analyser;
      this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.mediaSourceConnected = true;
    } catch {
      this.analyser = null;
      this.freqBins = null;
    }
  }

  public getAudioEnergy(): { bass: number; treble: number } {
    if (this.muted || !this.started || !this.analyser || !this.freqBins) {
      return { bass: 0, treble: 0 };
    }
    this.analyser.getByteFrequencyData(this.freqBins);
    const len = this.freqBins.length;
    if (len === 0) return { bass: 0, treble: 0 };

    let bassSum = 0;
    const bassBins = Math.min(6, len);
    for (let i = 0; i < bassBins; i++) {
      bassSum += this.freqBins[i];
    }

    let trebleSum = 0;
    const trebleStart = Math.min(len - 1, 36);
    const trebleEnd = Math.min(len, 110);
    const trebleCount = Math.max(1, trebleEnd - trebleStart);
    for (let i = trebleStart; i < trebleEnd; i++) {
      trebleSum += this.freqBins[i];
    }

    return {
      bass: Math.min(1, bassSum / (bassBins * 255)),
      treble: Math.min(1, trebleSum / (trebleCount * 255)),
    };
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getBgmClock(): { playing: boolean; currentTime: number; outputLatency: number } {
    const audio = this.bgmEl;
    const ctxLatency =
      (this.ctx as (AudioContext & { outputLatency?: number }) | null)?.outputLatency ??
      this.ctx?.baseLatency ??
      0;
    return {
      playing: Boolean(audio && !audio.paused && !this.muted && audio.readyState >= 2),
      currentTime: audio?.currentTime ?? 0,
      outputLatency: Math.max(0, Math.min(0.08, Number.isFinite(ctxLatency) ? ctxLatency : 0)),
    };
  }

  public unlockAndStart(): void {
    this.ensureContext();
    const audio = this.ensureBgmElement();
    this.started = true;
    this.updateSfxGain();
    this.connectAnalyser();

    if (audio) {
      audio.muted = this.muted;
      if (audio.paused && audio.currentTime > 0.25) {
        audio.currentTime = 0;
      }
      if (!this.muted) {
        void audio
          .play()
          .then(() => {
            this.rampBgmVolume(TARGET_BGM_VOLUME, 260);
          })
          .catch(() => {});
      }
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.updateSfxGain();
    const audio = this.ensureBgmElement();
    if (!audio) return;

    if (muted) {
      audio.muted = true;
    } else {
      audio.muted = false;
      if (this.started) {
        void audio
          .play()
          .then(() => {
            this.rampBgmVolume(TARGET_BGM_VOLUME, 500);
          })
          .catch(() => {});
      }
    }
  }

  private updateSfxGain(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.sfxGain.gain.cancelScheduledValues(now);
    this.sfxGain.gain.setTargetAtTime(this.muted ? 0 : 0.34, now, 0.08);
  }

  private midiToFreq(midi: number): number {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  private playBellNote(midi: number, volume: number, duration: number, delayOffset = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain || !this.reverbInput) return;

    const now = ctx.currentTime + delayOffset;
    const freq = this.midiToFreq(midi);

    const osc1 = ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(freq, now);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(volume, now + 0.015);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc1.connect(g1);
    g1.connect(this.sfxGain);
    g1.connect(this.reverbInput);

    osc1.start(now);
    osc1.stop(now + duration + 0.05);
  }

  // ---- Subtle Crystalline Interaction SFX (accenting music.m4a without competing) ----

  public playStartChime(): void {
    if (this.muted) return;
    if (!this.ensureContext()) return;
    [72, 76, 81, 84].forEach((n, i) => {
      this.playBellNote(n, 0.12, 1.9, i * 0.075);
    });
  }

  public playCometFlash(): void {
    if (this.muted) return;
    if (!this.ensureContext()) return;
    this.playBellNote(84, 0.11, 2.0, 0);
    this.playBellNote(91, 0.08, 2.1, 0.06);
  }

  public playStarIgnite(): void {
    if (this.muted) return;
    if (!this.ensureContext()) return;
    [72, 76, 79, 84, 88].forEach((n, i) => {
      this.playBellNote(n, 0.1, 2.6, i * 0.055);
    });
  }

  public playFireworkPop(isText = false): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || !this.reverbInput) return;

    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.14);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.24));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(isText ? 480 : 320, now);
    filter.Q.value = 0.85;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isText ? 0.08 : 0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    noise.start(now);

    if (isText) {
      [84, 88, 93].forEach((n, i) => {
        this.playBellNote(n, 0.055, 1.3, 0.04 + i * 0.05);
      });
    }
  }

  public playScatter(toGalaxy: boolean): void {
    if (this.muted) return;
    if (!this.ensureContext()) return;
    const notes = toGalaxy ? [72, 76, 81, 84, 88] : [88, 84, 79, 76, 72];
    notes.forEach((n, i) => {
      this.playBellNote(n, 0.09, 1.7, i * 0.045);
    });
  }
}

export const soundEngine = new SoundEngine();
