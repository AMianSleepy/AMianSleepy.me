// Web Audio API Music-Box Christmas Synthesizer
// Zero external audio files — works reliably on mobile, desktop, and WeChat WebView.

type NoteName =
  | 'C4' | 'D4' | 'E4' | 'F4' | 'Fs4' | 'G4' | 'A4' | 'Bb4' | 'B4'
  | 'C5' | 'D5' | 'E5' | 'F5' | 'Fs5' | 'G5' | 'A5' | 'B5'
  | 'C6' | 'D6' | 'E6' | 'G6';

type BassNoteName = 'G3' | 'C4' | 'D4' | 'E4' | 'F4' | 'G4';

type MelodyStep = readonly [NoteName | null, number, BassNoteName | null];

interface WebkitAudioWindow extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

const NOTE_FREQ: Record<NoteName, number> = {
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, Fs4: 369.99, G4: 392.00, A4: 440.00, Bb4: 466.16, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, Fs5: 739.99, G5: 783.99, A5: 880.00, B5: 987.77,
  C6: 1046.50, D6: 1174.66, E6: 1318.51, G6: 1567.98
};

const BASS_FREQ_MAP: Record<BassNoteName, number> = {
  G3: 196.0, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0
};

// [note, durationInBeats, bassNoteOptional]
const MELODY_WISH: readonly MelodyStep[] = [
  ['D4', 1, 'G3'], ['G4', 1, null], ['G4', 0.5, null], ['A4', 0.5, null], ['G4', 0.5, null], ['Fs4', 0.5, null],
  ['E4', 1, 'C4'], ['E4', 1, null], ['E4', 1, null],
  ['A4', 1, 'D4'], ['A4', 0.5, null], ['B4', 0.5, null], ['A4', 0.5, null], ['G4', 0.5, null],
  ['Fs4', 1, 'D4'], ['D4', 1, null], ['D4', 1, null],
  ['B4', 1, 'G4'], ['B4', 0.5, null], ['C5', 0.5, null], ['B4', 0.5, null], ['A4', 0.5, null],
  ['G4', 1, 'E4'], ['E4', 1, null], ['D4', 0.5, null], ['D4', 0.5, null],
  ['E4', 1, 'C4'], ['A4', 1, 'D4'], ['Fs4', 1, null],
  ['G4', 2, 'G3'], [null, 1, null]
];

const MELODY_JINGLE: readonly MelodyStep[] = [
  ['E5', 1, 'C4'], ['E5', 1, null], ['E5', 2, null],
  ['E5', 1, 'C4'], ['E5', 1, null], ['E5', 2, null],
  ['E5', 1, 'C4'], ['G5', 1, null], ['C5', 1.5, null], ['D5', 0.5, null],
  ['E5', 3.5, 'C4'], [null, 0.5, null],
  ['F5', 1, 'F4'], ['F5', 1, null], ['F5', 1.5, null], ['F5', 0.5, null],
  ['F5', 1, 'C4'], ['E5', 1, null], ['E5', 1, null], ['E5', 0.5, null], ['E5', 0.5, null],
  ['E5', 1, 'G4'], ['D5', 1, null], ['D5', 1, null], ['E5', 1, null],
  ['D5', 2, 'G4'], ['G5', 2, null],
  ['E5', 1, 'C4'], ['E5', 1, null], ['E5', 2, null],
  ['E5', 1, 'C4'], ['E5', 1, null], ['E5', 2, null],
  ['E5', 1, 'C4'], ['G5', 1, null], ['C5', 1.5, null], ['D5', 0.5, null],
  ['E5', 3.5, 'C4'], [null, 0.5, null],
  ['F5', 1, 'F4'], ['F5', 1, null], ['F5', 1.5, null], ['F5', 0.5, null],
  ['F5', 1, 'C4'], ['E5', 1, null], ['E5', 1, null], ['E5', 0.5, null], ['E5', 0.5, null],
  ['G5', 1, 'G4'], ['G5', 1, null], ['F5', 1, null], ['D5', 1, null],
  ['C5', 3, 'C4'], [null, 1, null]
];

const PLAYLIST: readonly MelodyStep[] = [...MELODY_WISH, ...MELODY_JINGLE];

export class ChristmasAudio {
  ctx: AudioContext | null;
  masterGain: GainNode | null;
  delayNode: DelayNode | null;
  isPlaying: boolean;
  stepIndex: number;
  nextNoteTime: number;
  timerId: number | null;
  prologueTimerId: number | null;
  isInPrologue: boolean;
  tempoSecPerBeat: number;

  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.delayNode = null;
    this.isPlaying = false;
    this.stepIndex = 0;
    this.nextNoteTime = 0;
    this.timerId = null;
    this.prologueTimerId = null;
    this.isInPrologue = false;
    this.tempoSecPerBeat = 0.44;
  }

  ensureContext(): AudioContext | null {
    try {
      let ctx = this.ctx;
      if (!ctx) {
        const win = window as WebkitAudioWindow;
        const AudioCtx = win.AudioContext || win.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
        this.ctx = ctx;

        const masterGain = ctx.createGain();
        masterGain.gain.value = 0.55;
        this.masterGain = masterGain;

        // Subtle warm delay echo for music-box ambience
        const delayNode = ctx.createDelay(1.0);
        delayNode.delayTime.value = 0.28;
        this.delayNode = delayNode;
        const feedback = ctx.createGain();
        feedback.gain.value = 0.28;
        const wetFilter = ctx.createBiquadFilter();
        wetFilter.type = 'lowpass';
        wetFilter.frequency.value = 2200;

        delayNode.connect(wetFilter);
        wetFilter.connect(feedback);
        feedback.connect(delayNode);
        wetFilter.connect(masterGain);

        masterGain.connect(ctx.destination);
      }

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }

  playMusicBoxNote(freq: number, startTime: number, durationSec: number, volume = 0.14): void {
    if (!this.ctx || !this.masterGain || !this.delayNode || !freq) return;

    const oscMain = this.ctx.createOscillator();
    const oscOver = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    oscMain.type = 'sine';
    oscMain.frequency.setValueAtTime(freq, startTime);

    // Subtle bell-like 2x harmonic overtone
    oscOver.type = 'triangle';
    oscOver.frequency.setValueAtTime(freq * 2, startTime);

    const overGain = this.ctx.createGain();
    overGain.gain.setValueAtTime(0.18, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + Math.max(durationSec * 1.45, 0.55));

    oscMain.connect(gain);
    oscOver.connect(overGain);
    overGain.connect(gain);

    gain.connect(this.masterGain);
    gain.connect(this.delayNode);

    const stopTime = startTime + Math.max(durationSec * 1.6, 0.65);
    oscMain.start(startTime);
    oscOver.start(startTime);
    oscMain.stop(stopTime);
    oscOver.stop(stopTime);
  }

  playBassNote(noteName: BassNoteName | null, startTime: number): void {
    if (!this.ctx || !this.masterGain || !noteName) return;
    const freq = BASS_FREQ_MAP[noteName];
    if (!freq) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.5, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(0.08, startTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + 1.2);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + 1.3);
  }

  scheduler(): void {
    if (!this.isPlaying || !this.ctx) return;

    while (this.nextNoteTime < this.ctx.currentTime + 0.25) {
      const step = PLAYLIST[this.stepIndex];
      const [note, beats, bass] = step;
      const dur = beats * this.tempoSecPerBeat;
      if (note && NOTE_FREQ[note]) {
        this.playMusicBoxNote(NOTE_FREQ[note], this.nextNoteTime, dur, 0.14);
      }
      if (bass) {
        this.playBassNote(bass, this.nextNoteTime);
      }
      this.nextNoteTime += dur;
      this.stepIndex = (this.stepIndex + 1) % PLAYLIST.length;
    }

    this.timerId = window.setTimeout(() => this.scheduler(), 80);
  }

  start(): boolean {
    const ctx = this.ensureContext();
    if (!ctx) return false;

    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.55, ctx.currentTime, 0.08);
    }

    if (this.isPlaying) return true;
    this.isPlaying = true;
    this.nextNoteTime = ctx.currentTime + 0.08;
    this.scheduler();
    return true;
  }

  stop(): void {
    this.isPlaying = false;
    this.isInPrologue = false;
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.prologueTimerId !== null) {
      clearTimeout(this.prologueTimerId);
      this.prologueTimerId = null;
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    }
  }

  async toggleAsync(): Promise<boolean> {
    if (this.isPlaying || this.isInPrologue) {
      this.stop();
      return false;
    }
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    if (ctx.state !== 'running') return false;
    return this.start();
  }

  isRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  // Layered Apple-style prologue soundscape: warm pad + sparse ascending crystal bells -> melody handoff
  startPrologue(melodyDelayMs = 5400): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return false;

    this.masterGain.gain.setTargetAtTime(0.55, ctx.currentTime, 0.08);

    this.isInPrologue = true;
    const now = ctx.currentTime;
    const durSec = melodyDelayMs / 1000;

    // 1. Warm airy ambient pad chord (C4 + G4 + D5 + E5)
    const padVoices: readonly number[] = [
      NOTE_FREQ.C4 * 0.5,
      NOTE_FREQ.G4 * 0.5,
      NOTE_FREQ.D5 * 0.5,
      NOTE_FREQ.E5 * 0.5
    ];
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(420, now);
    padFilter.frequency.exponentialRampToValueAtTime(1100, now + durSec * 0.75);
    padFilter.connect(this.masterGain);

    padVoices.forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.032, now + 1.8);
      gain.gain.exponentialRampToValueAtTime(0.025, now + Math.max(2.0, durSec - 0.5));
      gain.gain.exponentialRampToValueAtTime(0.0005, now + durSec + 1.2);

      osc.connect(gain);
      gain.connect(padFilter);
      osc.start(now);
      osc.stop(now + durSec + 1.3);
    });

    // 2. Sparse, meditative ascending crystal notes synced with bottom-to-top spiral rise
    const crystalSteps: ReadonlyArray<readonly [number, number, number]> = [
      [0.35, NOTE_FREQ.G4, 0.08],
      [1.35, NOTE_FREQ.B4, 0.09],
      [2.35, NOTE_FREQ.D5, 0.1],
      [3.35, NOTE_FREQ.Fs5, 0.11],
      [4.30, NOTE_FREQ.B5, 0.12]
    ];
    crystalSteps.forEach(([offsetSec, freq, vol]) => {
      this.playMusicBoxNote(freq, now + offsetSec, 1.3, vol);
    });

    // 3. Crown star ignition chord & seamless transition into music-box melody
    this.prologueTimerId = window.setTimeout(() => {
      this.prologueTimerId = null;
      if (!this.isInPrologue) return;
      this.isInPrologue = false;

      const t = ctx.currentTime;
      [NOTE_FREQ.G5, NOTE_FREQ.B5, NOTE_FREQ.D6, NOTE_FREQ.G6].forEach((freq, idx) => {
        this.playMusicBoxNote(freq, t + idx * 0.075, 1.25, 0.11);
      });

      this.start();
    }, melodyDelayMs + 450);

    return true;
  }

  // Shimmering ascending chime for opening reveal
  playRevealChime(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [NOTE_FREQ.C5, NOTE_FREQ.E5, NOTE_FREQ.G5, NOTE_FREQ.B5, NOTE_FREQ.C6, NOTE_FREQ.E6, NOTE_FREQ.G6];
    notes.forEach((freq, idx) => {
      this.playMusicBoxNote(freq, ctx.currentTime + idx * 0.085, 0.9, 0.1);
    });
  }

  // Crystalline sparkle when tapping the tree
  playSparkleChime(): void {
    if (!this.isPlaying) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const pool = [NOTE_FREQ.G5, NOTE_FREQ.A5, NOTE_FREQ.B5, NOTE_FREQ.D6, NOTE_FREQ.E6];
    const base = pool[Math.floor(Math.random() * pool.length)];
    this.playMusicBoxNote(base, ctx.currentTime, 0.45, 0.085);
    this.playMusicBoxNote(base * 1.25, ctx.currentTime + 0.07, 0.4, 0.06);
  }

  getNoiseBuffer(durationSec = 1.0): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = Math.floor(this.ctx.sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  playFireworkLaunch(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(0.5);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.5;
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(2100, now + 0.42);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.45);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.48);
  }

  playFireworkBurst(shellType = 'chrysanthemum'): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.delayNode || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // 1. Warm sub-bass thump
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.28);
    subGain.gain.setValueAtTime(0.16, now);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.34);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.36);

    // 2. Crisp aerial crackle burst (filtered noise)
    const dur = shellType === 'willow' ? 0.95 : 0.65;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(dur);
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(shellType === 'ring' ? 2400 : 1750, now);
    hp.Q.value = 0.9;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.14, now);
    nGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(this.masterGain);
    nGain.connect(this.delayNode);
    noise.start(now);
    noise.stop(now + dur + 0.05);

    // 3. Shimmering high celestial chimes
    const notes = [NOTE_FREQ.B5, NOTE_FREQ.D6, NOTE_FREQ.E6, NOTE_FREQ.G6];
    const baseNote = notes[Math.floor(Math.random() * notes.length)];
    this.playMusicBoxNote(baseNote, now + 0.04, 0.85, 0.075);
    this.playMusicBoxNote(baseNote * 1.5, now + 0.12, 0.7, 0.045);
  }
}
