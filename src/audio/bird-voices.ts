import type { BirdEvent } from '../birds/flock.ts';
import type { Look } from '../birds/bird-model.ts';
import type { AudioEngine } from './engine.ts';
import type { SoundBank } from './samples.ts';
import { blackbirdAlarm, scold, whirr } from './synth.ts';

const VARIANTS = 4;
/** Lautstärke und die Entfernung (m), bis zu der es voll zu hören ist */
const CHIRP = { gain: 0.3, reach: 3 };
const SCOLD = { gain: 0.16, reach: 3 };
const ALARM = { gain: 0.3, reach: 5 };
const WINGS = { gain: 0.3, reach: 2.2 };
/** Die Aufnahmen enthalten mehrere Rufe mit Pausen. So lange ist der kurze Einzelruf höchstens (s). */
const SINGLE = 1;

/** Was von den Vögeln zu hören ist */
export class BirdVoices {
  private readonly engine: AudioEngine;
  private readonly samples: SoundBank;
  private readonly wings: { small: AudioBuffer[]; large: AudioBuffer[] };
  private readonly scolds: { small: AudioBuffer[]; large: AudioBuffer[] };
  private readonly alarms: AudioBuffer[];

  constructor(engine: AudioEngine, samples: SoundBank) {
    this.engine = engine;
    this.samples = samples;
    this.wings = { small: this.render((s, r) => whirr(s, r, 16)), large: this.render((s, r) => whirr(s, r, 9)) };
    this.scolds = { small: this.render((s, r) => scold(s, r, 3100, 7, 0.042)), large: this.render((s, r) => scold(s, r, 2500, 3, 0.19)) };
    this.alarms = this.render(blackbirdAlarm);
  }

  hear(event: BirdEvent, look: Look, { x, y, z }: { x: number; y: number; z: number }): void {
    if (!this.engine.running) return;
    const at = { x, y, z };
    const size = look === 'amsel' ? 'large' : 'small';
    const play = (buffers: readonly AudioBuffer[], { gain, reach }: typeof CHIRP) => {
      const buffer = buffers[Math.floor(Math.random() * buffers.length)];
      if (buffer) this.engine.play(buffer, { bus: 'ambience', gain: gain * (0.75 + Math.random() * 0.4), rate: 0.94 + Math.random() * 0.12, at, reach });
    };
    if (event === 'takeoff') play(this.samples().get(size === 'large' ? 'fluegel-gross' : 'fluegel-klein') ?? this.wings[size], WINGS);
    if (event === 'alert') play(this.scolds[size], SCOLD);
    if (event === 'flush') play(size === 'large' ? this.alarms : this.scolds.small, size === 'large' ? ALARM : SCOLD);
    // Die Amsel singt nicht beim Fressen, sondern von oben; das übernimmt die Umgebung.
    if (event === 'chirp' && size === 'small') play(this.samples().get('haussperling')?.filter((b) => b.duration < SINGLE) ?? [], CHIRP);
  }

  private render(make: (seed: number, rate: number) => Float32Array<ArrayBuffer>): AudioBuffer[] {
    const { sampleRate } = this.engine.context;
    return Array.from({ length: VARIANTS }, (_, seed) => {
      const data = make(seed, sampleRate);
      const buffer = new AudioBuffer({ length: data.length, sampleRate });
      buffer.copyToChannel(data, 0);
      return buffer;
    });
  }
}
