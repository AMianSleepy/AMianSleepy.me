// Web Audio API Music-Box Christmas Synthesizer
// Zero external audio files — works reliably on mobile, desktop, and WeChat WebView.

const NOTE_FREQ = {
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, Fs4: 369.99, G4: 392.00, A4: 440.00, Bb4: 466.16, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, Fs5: 739.99, G5: 783.99, A5: 880.00, B5: 987.77,
  C6: 1046.50, D6: 1174.66, E6: 1318.51, G6: 1567.98
};

// [note, durationInBeats, bassNoteOptional]
const MELODY_WISH = [
  ['D4', 1, 'G3'], ['G4', 1, null], ['G4', 0.5, null], ['A4', 0.5, null], ['G4', 0.5, null], ['Fs4', 0.5, null],
  ['E4', 1, 'C4'], ['E4', 1, null], ['E4', 1, null],
  ['A4', 1, 'D4'], ['A4', 0.5, null], ['B4', 0.5, null], ['A4', 0.5, null], ['G4', 0.5, null],
  ['Fs4', 1, 'D4'], ['D4', 1, null], ['D4', 1, null],
  ['B4', 1, 'G4'], ['B4', 0.5, null], ['C5', 0.5, null], ['B4', 0.5, null], ['A4', 0.5, null],
  ['G4', 1, 'E4'], ['E4', 1, null], ['D4', 0.5, null], ['D4', 0.5, null],
  ['E4', 1, 'C4'], ['A4', 1, 'D4'], ['Fs4', 1, null],
  ['G4', 2, 'G3'], [null, 1, null]
];

const MELODY_JINGLE = [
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

const PLAYLIST = [...MELODY_WISH, ...MELODY_JINGLE];

export class ChristmasAudio {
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

  ensureContext() {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.55;

        // Subtle warm delay echo for music-box ambience
        this.delayNode = this.ctx.createDelay(1.0);
        this.delayNode.delayTime.value = 0.28;
        const feedback = this.ctx.createGain();
        feedback.gain.value = 0.28;
        const wetFilter = this.ctx.createBiquadFilter();
        wetFilter.type = 'lowpass';
        wetFilter.frequency.value = 2200;

        this.delayNode.connect(wetFilter);
        wetFilter.connect(feedback);
        feedback.connect(this.delayNode);
        wetFilter.connect(this.masterGain);

        this.masterGain.connect(this.ctx.destination);
      }

      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  playMusicBoxNote(freq, startTime, durationSec, volume = 0.14) {
    if (!this.ctx || !freq) return;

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

  playBassNote(noteName, startTime) {
    if (!this.ctx || !noteName) return;
    const bassFreqMap = { G3: 196.0, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0 };
    const freq = bassFreqMap[noteName];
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

  scheduler() {
    if (!this.isPlaying || !this.ctx) return;

    while (this.nextNoteTime < this.ctx.currentTime + 0.25) {
      const [note, beats, bass] = PLAYLIST[this.stepIndex];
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

  start() {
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

  stop() {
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

  async toggleAsync() {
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

  isRunning() {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  // Layered Apple-style prologue soundscape: warm pad + sparse ascending crystal bells -> melody handoff
  startPrologue(melodyDelayMs = 5400) {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return false;

    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.55, ctx.currentTime, 0.08);
    }

    this.isInPrologue = true;
    const now = ctx.currentTime;
    const durSec = melodyDelayMs / 1000;

    // 1. Warm airy ambient pad chord (C4 + G4 + D5 + E5)
    const padVoices = [NOTE_FREQ.C4 * 0.5, NOTE_FREQ.G4 * 0.5, NOTE_FREQ.D5 * 0.5, NOTE_FREQ.E5 * 0.5];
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
    const crystalSteps = [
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
  playRevealChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [NOTE_FREQ.C5, NOTE_FREQ.E5, NOTE_FREQ.G5, NOTE_FREQ.B5, NOTE_FREQ.C6, NOTE_FREQ.E6, NOTE_FREQ.G6];
    notes.forEach((freq, idx) => {
      this.playMusicBoxNote(freq, ctx.currentTime + idx * 0.085, 0.9, 0.1);
    });
  }

  // Crystalline sparkle when tapping the tree
  playSparkleChime() {
    if (!this.isPlaying) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const pool = [NOTE_FREQ.G5, NOTE_FREQ.A5, NOTE_FREQ.B5, NOTE_FREQ.D6, NOTE_FREQ.E6];
    const base = pool[Math.floor(Math.random() * pool.length)];
    this.playMusicBoxNote(base, ctx.currentTime, 0.45, 0.085);
    this.playMusicBoxNote(base * 1.25, ctx.currentTime + 0.07, 0.4, 0.06);
  }
}
