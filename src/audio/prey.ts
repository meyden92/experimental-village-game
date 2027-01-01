import type { HuntEvent } from '../hunt/hunt.ts';
import type { AudioEngine } from './engine.ts';
import type { SoundBank } from './samples.ts';
import { munch, rustle, squeak } from './synth.ts';

const VARIANTS = 5;
/** Lautstärke und die Entfernung (m), bis zu der es voll zu hören ist */
const RUSTLE = { gain: 0.34, reach: 2.2 };
const MUNCH = { gain: 0.3, reach: 1.6 };
const SQUEAK = { gain: 0.16, reach: 2 };

/** Was von den Mäusen zu hören ist. Das Rascheln verrät, wo eine sitzt. */
export class Prey {
  private readonly engine: AudioEngine;
  private readonly recorded: SoundBank;
  private readonly rustles: AudioBuffer[];
  private readonly squeaks: AudioBuffer[];
  private readonly bites: AudioBuffer[];

  constructor(engine: AudioEngine, recorded: SoundBank) {
    this.engine = engine;
    this.recorded = recorded;
    this.rustles = this.render(rustle);
    this.squeaks = this.render(squeak);
    this.bites = this.render(munch);
  }

  hear(event: HuntEvent, { x, y, z }: { x: number; y: number; z: number }): void {
    if (!this.engine.running) return;
    const at = { x, y, z };
    const sounds = this.recorded();
    const rustles = sounds.get('rascheln') ?? this.rustles;
    const play = (buffers: AudioBuffer[], { gain, reach }: typeof RUSTLE, share = 1) =>
      this.engine.play(any(buffers), { bus: 'ambience', gain: gain * share * (0.8 + Math.random() * 0.4), rate: 0.93 + Math.random() * 0.14, at, reach });
    if (event === 'bite') play(sounds.get('biss') ?? this.bites, MUNCH);
    if (event === 'bite' || event === 'eaten') return;
    if (event === 'squeak' || event === 'caught') play(sounds.get('piepsen') ?? this.squeaks, SQUEAK, event === 'caught' ? 0.7 : 1);
    if (event === 'laid' || event === 'brought') play(rustles, RUSTLE, 0.3);
    else if (event !== 'gone') play(rustles, RUSTLE, event === 'rustle' ? 0.8 : 1.2);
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

const any = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
