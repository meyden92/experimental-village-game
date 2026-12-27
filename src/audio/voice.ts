import type { AudioEngine, Playing } from './engine.ts';
import { seamless } from './synth.ts';

/** Kürzester Abstand zwischen zwei Miauern in Sekunden */
const PAUSE = 0.35;
const PURR = { after: 9, content: 0.5, gain: 0.4, fadeIn: 4, fadeOut: 0.6, overlap: 0.6 };

/** Stimme der Katze: Miauen auf Knopfdruck, Schnurren, wenn sie eine Weile ruht. */
export class Voice {
  private readonly engine: AudioEngine;
  private readonly sounds: ReadonlyMap<string, AudioBuffer[]>;
  private queue: AudioBuffer[] = [];
  private quietUntil = 0;
  private still = 0;
  private readonly purrLoop: AudioBuffer | null;
  private purr: Playing | null = null;

  constructor(engine: AudioEngine, sounds: ReadonlyMap<string, AudioBuffer[]>) {
    this.engine = engine;
    this.sounds = sounds;
    const [purr] = sounds.get('schnurren') ?? [];
    this.purrLoop = purr ? loopOf(purr) : null;
  }

  meow(at: { x: number; y: number; z: number }): void {
    const now = this.engine.context.currentTime;
    if (now < this.quietUntil) return;
    // Erst alle Aufnahmen einmal, dann neu mischen.
    if (this.queue.length === 0) this.queue = (this.sounds.get('miauen') ?? []).toSorted(() => Math.random() - 0.5);
    const buffer = this.queue.pop();
    if (!buffer) return;
    const rate = 0.98 + Math.random() * 0.05;
    this.stopPurring();
    this.still = 0;
    this.quietUntil = now + buffer.duration / rate + PAUSE;
    this.engine.play(buffer, { bus: 'cat', gain: 0.9, rate, at, fade: 0.01 });
  }

  /** `content`: Liegt an einem Platz, der ihr gefällt, und schnurrt gleich. */
  update(dt: number, resting: boolean, content = false): void {
    this.still = resting ? this.still + dt : 0;
    if (!resting) this.stopPurring();
    else if (this.still > (content ? PURR.content : PURR.after) && !this.purr) this.startPurring();
  }

  private startPurring(): void {
    if (!this.purrLoop) return;
    // Ohne Ort: Die Katze steht dabei immer vor der Kamera.
    this.purr = this.engine.play(this.purrLoop, { bus: 'cat', gain: 0, duration: 3600 });
    this.purr.source.loop = true;
    this.purr.level.linearRampToValueAtTime(PURR.gain, this.engine.context.currentTime + PURR.fadeIn);
  }

  private stopPurring(): void {
    if (!this.purr) return;
    const { currentTime } = this.engine.context;
    this.purr.level.cancelScheduledValues(currentTime);
    this.purr.level.setTargetAtTime(0, currentTime, PURR.fadeOut / 4);
    this.purr.source.stop(currentTime + PURR.fadeOut);
    this.purr = null;
  }
}

function loopOf(source: AudioBuffer): AudioBuffer {
  const { sampleRate } = source;
  const data = seamless(source.getChannelData(0), Math.round(PURR.overlap * sampleRate));
  const buffer = new AudioBuffer({ length: data.length, sampleRate });
  buffer.copyToChannel(data, 0);
  return buffer;
}
