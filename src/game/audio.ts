import { WorldDefinition } from './types';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface ScheduledNote {
  time: number; // unscaled songTime (seconds)
  type: 'count' | 'kick' | 'snare' | 'hat' | 'chord' | 'bass' | 'melody' | 'tileAccent';
  beat: number;
  midi?: number;
  chord?: number[];
  duration?: number;
  velocity?: number;
  special?: 'swirl' | 'faster' | 'slower';
}

export class RhythmAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private world: WorldDefinition | null = null;
  private speedScale = 1;
  private songStartAudioTime = 0; // AudioContext time corresponding to songTime = 0 (tile[1].hitTime)
  private scheduleCursor = 0;
  private events: ScheduledNote[] = [];
  private isPlaying = false;
  private muted = false;
  private musicVolume = 0.8;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1;
      this.masterGain.connect(this.ctx.destination);

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.musicVolume;
      this.musicBus.connect(this.masterGain);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.85;
      this.sfxBus.connect(this.masterGain);

      // Pre-build short white noise buffer for snare, hats, and shatter FX
      const len = Math.floor(this.ctx.sampleRate * 0.6);
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public getCurrentAudioTime(): number {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.015);
    }
  }

  public setMusicVolume(volume: number): void {
    this.musicVolume = Math.max(0, Math.min(1, volume));
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.02);
    }
  }

  /**
   * Builds the exact song timeline tightly synchronized to the world's tiles,
   * BPM changes, countdown ticks, and rhythmic phrases.
   */
  private compileEvents(world: WorldDefinition, fromTileIndex: number): ScheduledNote[] {
    const events: ScheduledNote[] = [];
    const { music, tiles, countdownBeats } = world;
    const startBpm = tiles[fromTileIndex]?.bpm ?? world.bpm;
    const startBeatDur = 60 / startBpm;
    const baseHitTime = fromTileIndex === 0 ? 0 : tiles[fromTileIndex].hitTime;

    // Countdown woodblock ticks
    for (let c = countdownBeats; c >= 1; c--) {
      events.push({
        time: baseHitTime - c * startBeatDur,
        type: 'count',
        beat: -c,
        velocity: c === 1 ? 0.95 : 0.72,
      });
    }

    // Walk every tile segment from max(1, fromTileIndex) to end and synthesize aligned music
    let lastChordIdx = -1;
    const startIdx = Math.max(1, fromTileIndex);

    for (let i = startIdx; i < tiles.length; i++) {
      const tile = tiles[i];
      const beatDur = 60 / tile.bpm;

      // Special cue accents on swirl / speed tiles so players hear upcoming twists
      if (tile.reverse) {
        events.push({
          time: tile.hitTime,
          type: 'tileAccent',
          beat: tile.beatIndex,
          special: 'swirl',
          velocity: 0.6,
        });
      } else if (tile.speedChange !== 'none') {
        events.push({
          time: tile.hitTime,
          type: 'tileAccent',
          beat: tile.beatIndex,
          special: tile.speedChange,
          velocity: 0.65,
        });
      }

      // Compute integer / half-beat events spanned by this segment
      const nextTile = tiles[i + 1];
      if (!nextTile) {
        // Final landing chord resolve!
        const finalChord = music.chords[0];
        events.push({
          time: tile.hitTime,
          type: 'chord',
          beat: tile.beatIndex,
          chord: finalChord,
          duration: 2.4,
          velocity: 0.65,
        });
        events.push({
          time: tile.hitTime,
          type: 'kick',
          beat: tile.beatIndex,
          velocity: 0.85,
        });
        break;
      }

      const segStartBeat = tile.beatIndex;
      const segEndBeat = nextTile.beatIndex;

      // Emit exact tile-anchored subtle pulse tick on every tile (gives authentic musical feel)
      const intBeat = Math.round(segStartBeat);
      const isOnIntegerBeat = Math.abs(segStartBeat - intBeat) < 0.04;
      const mod4 = ((intBeat % 4) + 4) % 4;

      if (isOnIntegerBeat) {
        // Chord progression on measure boundaries
        const chordIdx = Math.floor(Math.max(0, intBeat) / music.beatsPerChord) % music.chords.length;
        const chord = music.chords[chordIdx];

        if (chordIdx !== lastChordIdx) {
          lastChordIdx = chordIdx;
          events.push({
            time: tile.hitTime,
            type: 'chord',
            beat: intBeat,
            chord,
            duration: beatDur * music.beatsPerChord * 0.96,
            velocity: 0.42,
          });
        }

        // Bassline root / fifth pattern
        const bassMidi = chord[0] - (music.groove === 'driving' || music.groove === 'finale' ? 12 : 0);
        if (mod4 === 0 || mod4 === 2 || music.groove === 'driving' || music.groove === 'finale') {
          events.push({
            time: tile.hitTime,
            type: 'bass',
            beat: intBeat,
            midi: mod4 === 2 ? bassMidi + (chord[2] - chord[0]) : bassMidi,
            duration: beatDur * 0.8,
            velocity: mod4 === 0 ? 0.58 : 0.44,
          });
        }

        // Kick & Snare groove
        if (mod4 === 0 || mod4 === 2 || (music.groove === 'finale' && mod4 === 3)) {
          events.push({
            time: tile.hitTime,
            type: 'kick',
            beat: intBeat,
            velocity: mod4 === 0 ? 0.82 : 0.68,
          });
        }
        if (mod4 === 1 || mod4 === 3) {
          events.push({
            time: tile.hitTime,
            type: 'snare',
            beat: intBeat,
            velocity: music.groove === 'warm' ? 0.36 : 0.48,
          });
        }
      } else {
        // Syncopated / triplet / off-beat tile gets crisp hi-hat + gentle bass ghost note
        events.push({
          time: tile.hitTime,
          type: 'hat',
          beat: segStartBeat,
          velocity: 0.28,
        });
      }

      // Melodic note on every tile to lock melody tightly to player taps!
      const patIdx = ((i - 1) % music.melodyPattern.length + music.melodyPattern.length) % music.melodyPattern.length;
      const chordIdxForMel =
        Math.floor(Math.max(0, segStartBeat) / music.beatsPerChord) % music.chords.length;
      const chordRootOffset = music.chords[chordIdxForMel][0] - music.chords[0][0];
      const melMidi = music.melodyBase + music.melodyPattern[patIdx] + chordRootOffset;
      events.push({
        time: tile.hitTime,
        type: 'melody',
        beat: segStartBeat,
        midi: melMidi,
        duration: Math.max(0.18, Math.min(0.65, (nextTile.hitTime - tile.hitTime) * 0.92)),
        velocity: isOnIntegerBeat ? 0.34 : 0.26,
      });

      // Fill internal half-beats when a tile span is long (e.g. 1.5 or 2.0 beats) so music breathes smoothly
      const span = segEndBeat - segStartBeat;
      if (span >= 1.35) {
        const halfCount = Math.floor(span / 0.5);
        for (let h = 1; h < halfCount; h++) {
          const t = tile.hitTime + h * 0.5 * beatDur;
          if (t < nextTile.hitTime - 0.08) {
            events.push({
              time: t,
              type: 'hat',
              beat: segStartBeat + h * 0.5,
              velocity: 0.2,
            });
          }
        }
      } else if (span >= 0.9) {
        const t = tile.hitTime + 0.5 * beatDur;
        if (t < nextTile.hitTime - 0.06) {
          events.push({
            time: t,
            type: 'hat',
            beat: segStartBeat + 0.5,
            velocity: 0.18,
          });
        }
      }
    }

    events.sort((a, b) => a.time - b.time);
    return events;
  }

  public start(world: WorldDefinition, speedScale: number, fromTileIndex = 0): void {
    const ctx = this.ensureContext();
    this.stop();

    this.world = world;
    this.speedScale = speedScale;

    // Recreate musicBus cleanly so any stopped notes never bleed over
    if (this.musicBus) {
      try {
        this.musicBus.disconnect();
      } catch {
        // Ignore
      }
    }
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicVolume;
    this.musicBus.connect(this.masterGain!);

    this.events = this.compileEvents(world, fromTileIndex);
    this.scheduleCursor = 0;

    const startBpm = world.tiles[fromTileIndex]?.bpm ?? world.bpm;
    const baseSongTime = fromTileIndex === 0 ? 0 : world.tiles[fromTileIndex].hitTime;
    const countdownDuration = (world.countdownBeats * (60 / startBpm)) / speedScale;
    const leadInPad = 0.09;

    // Map AudioContext.currentTime + leadInPad + countdownDuration => baseSongTime
    this.songStartAudioTime = ctx.currentTime + leadInPad + countdownDuration - baseSongTime / speedScale;
    this.isPlaying = true;
    this.pump();
  }

  public stop(): void {
    this.isPlaying = false;
    if (this.musicBus && this.ctx) {
      const bus = this.musicBus;
      try {
        bus.gain.cancelScheduledValues(this.ctx.currentTime);
        bus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Exact unscaled songTime (where tile[1].hitTime === 0) derived directly from AudioContext.
   */
  public getSongTime(): number {
    if (!this.ctx) return 0;
    return (this.ctx.currentTime - this.songStartAudioTime) * this.speedScale;
  }

  /**
   * Computes exact real-time error in milliseconds relative to a tile's hit moment.
   * Positive = player tapped late, Negative = player tapped early.
   */
  public getTimingErrorMs(tileHitTime: number, audioOffsetMs: number): number {
    if (!this.ctx) return 0;
    const expectedAudioTime = this.songStartAudioTime + tileHitTime / this.speedScale;
    return (this.ctx.currentTime - expectedAudioTime) * 1000 - audioOffsetMs;
  }

  /**
   * Lookahead scheduler called every animation frame.
   */
  public pump(): void {
    if (!this.isPlaying || !this.ctx || !this.musicBus || !this.world) return;
    const lookahead = 0.16; // seconds
    const now = this.ctx.currentTime;
    const horizon = now + lookahead;

    while (this.scheduleCursor < this.events.length) {
      const ev = this.events[this.scheduleCursor];
      const audioTime = this.songStartAudioTime + ev.time / this.speedScale;
      if (audioTime > horizon) break;
      if (audioTime >= now - 0.05) {
        this.triggerEvent(ev, Math.max(now, audioTime));
      }
      this.scheduleCursor++;
    }
  }

  private triggerEvent(ev: ScheduledNote, time: number): void {
    if (!this.ctx || !this.musicBus || !this.world) return;
    const scaledDur = (ev.duration ?? 0.25) / this.speedScale;

    switch (ev.type) {
      case 'count':
        this.playWoodblock(time, ev.beat === -1 ? 1140 : 860, ev.velocity ?? 0.7, this.musicBus);
        break;
      case 'kick':
        this.playKick(time, ev.velocity ?? 0.8);
        break;
      case 'snare':
        this.playSnare(time, ev.velocity ?? 0.45);
        break;
      case 'hat':
        this.playHat(time, ev.velocity ?? 0.22);
        break;
      case 'chord':
        if (ev.chord) {
          this.playChord(time, ev.chord, scaledDur, ev.velocity ?? 0.4);
        }
        break;
      case 'bass':
        if (ev.midi !== undefined) {
          this.playBass(time, ev.midi, scaledDur, ev.velocity ?? 0.5);
        }
        break;
      case 'melody':
        if (ev.midi !== undefined) {
          this.playMelody(time, ev.midi, scaledDur, ev.velocity ?? 0.3, this.world.music.timbre);
        }
        break;
      case 'tileAccent':
        this.playTileAccent(time, ev.special ?? 'swirl');
        break;
    }
  }

  private playWoodblock(time: number, freq: number, velocity: number, dest: AudioNode): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.62, time + 0.045);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.28 * velocity, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.085);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + 0.1);
  }

  private playKick(time: number, velocity: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.12);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.45 * velocity, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.22);

    osc.connect(gain);
    gain.connect(this.musicBus!);
    osc.start(time);
    osc.stop(time + 0.24);
  }

  private playSnare(time: number, velocity: number): void {
    if (!this.noiseBuffer) return;
    const ctx = this.ctx!;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, time);
    filter.Q.value = 0.9;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.26 * velocity, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.13);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus!);
    noise.start(time);
    noise.stop(time + 0.15);

    // Subtle tonal body
    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(210, time);
    body.frequency.exponentialRampToValueAtTime(110, time + 0.06);
    bodyGain.gain.setValueAtTime(0.12 * velocity, time);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.07);
    body.connect(bodyGain);
    bodyGain.connect(this.musicBus!);
    body.start(time);
    body.stop(time + 0.08);
  }

  private playHat(time: number, velocity: number): void {
    if (!this.noiseBuffer) return;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6800, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.14 * velocity, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.045);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus!);
    src.start(time);
    src.stop(time + 0.055);
  }

  private playBass(time: number, midi: number, dur: number, velocity: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(midi - 12), time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, time);
    filter.frequency.exponentialRampToValueAtTime(150, time + Math.min(dur, 0.35));

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.24 * velocity, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, time + Math.max(0.18, dur));

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus!);
    osc.start(time);
    osc.stop(time + Math.max(0.2, dur + 0.03));
  }

  private playChord(time: number, chord: number[], dur: number, velocity: number): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1250, time);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.11 * velocity, time + 0.06);
    env.gain.setTargetAtTime(0.06 * velocity, time + 0.14, 0.3);
    env.gain.exponentialRampToValueAtTime(0.001, time + Math.max(0.4, dur));

    filter.connect(env);
    env.connect(this.musicBus!);

    chord.forEach((midi, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(midiToFreq(midi), time);
      osc.detune.setValueAtTime(idx % 2 === 0 ? -4 : 4, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + Math.max(0.45, dur + 0.06));
    });
  }

  private playMelody(
    time: number,
    midi: number,
    dur: number,
    velocity: number,
    timbre: WorldDefinition['music']['timbre']
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (timbre === 'marimba') {
      osc.type = 'sine';
    } else if (timbre === 'pulse' || timbre === 'lead') {
      osc.type = 'triangle';
    } else {
      osc.type = 'sine';
    }

    const freq = midiToFreq(midi);
    osc.frequency.setValueAtTime(freq, time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.2 * velocity, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, time + Math.max(0.12, dur));

    osc.connect(gain);
    gain.connect(this.musicBus!);
    osc.start(time);
    osc.stop(time + Math.max(0.15, dur + 0.04));

    if (timbre === 'celestial' || timbre === 'rhodes') {
      const overtone = ctx.createOscillator();
      const overGain = ctx.createGain();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, time);
      overGain.gain.setValueAtTime(0.001, time);
      overGain.gain.linearRampToValueAtTime(0.055 * velocity, time + 0.005);
      overGain.gain.exponentialRampToValueAtTime(0.001, time + Math.max(0.09, dur * 0.55));
      overtone.connect(overGain);
      overGain.connect(this.musicBus!);
      overtone.start(time);
      overtone.stop(time + Math.max(0.12, dur * 0.6));
    }
  }

  private playTileAccent(time: number, special: 'swirl' | 'faster' | 'slower'): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';

    if (special === 'swirl') {
      osc.frequency.setValueAtTime(520, time);
      osc.frequency.exponentialRampToValueAtTime(980, time + 0.09);
    } else if (special === 'faster') {
      osc.frequency.setValueAtTime(660, time);
      osc.frequency.exponentialRampToValueAtTime(1320, time + 0.1);
    } else {
      osc.frequency.setValueAtTime(680, time);
      osc.frequency.exponentialRampToValueAtTime(340, time + 0.16);
    }

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.09, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

    osc.connect(gain);
    gain.connect(this.musicBus!);
    osc.start(time);
    osc.stop(time + 0.2);
  }

  /** Instant tactile click/chime fired directly on player key/tap input */
  public playHitSound(quality: 'perfect' | 'good' | 'edge', isFire: boolean): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!this.sfxBus) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = isFire ? (quality === 'perfect' ? 880 : 720) : quality === 'perfect' ? 1040 : 820;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.55, now + 0.032);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(quality === 'perfect' ? 0.19 : 0.13, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);

    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** Crystalline shatter FX on fail */
  public playFailSound(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!this.sfxBus) return;
    const now = ctx.currentTime;

    [220, 207.65, 164.81].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + idx * 0.02);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.5, now + 0.42);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.4);

      gain.gain.setValueAtTime(0.11, now + idx * 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxBus!);
      osc.start(now + idx * 0.02);
      osc.stop(now + 0.48);
    });
  }

  /** Radiant harmonic bloom on clearing a world */
  public playVictorySound(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!this.sfxBus) return;
    const now = ctx.currentTime;
    const notes = [60, 64, 67, 72, 76, 79];
    notes.forEach((midi, i) => {
      const t = now + i * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(midi), t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
      osc.connect(gain);
      gain.connect(this.sfxBus!);
      osc.start(t);
      osc.stop(t + 0.9);
    });
  }

  /** Standalone metronome click for Calibration Wizard */
  public playCalibrationTick(accent = false): void {
    const ctx = this.ensureContext();
    if (!this.sfxBus) return;
    this.playWoodblock(ctx.currentTime, accent ? 1180 : 880, accent ? 1 : 0.8, this.sfxBus);
  }
}
