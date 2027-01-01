import type { AudioEngine, Playing } from './engine.ts';
import { CALLS, Deck, mouthFor, pitchFor, type Mood, type Mouthing } from './calls.ts';
import { seamless } from './synth.ts';

/** Kürzester Abstand zwischen zwei Miauern in Sekunden */
const PAUSE = 0.35;
const PURR = { after: 9, content: 0.5, gain: 0.4, fadeIn: 4, fadeOut: 0.6, overlap: 0.6 };

interface Take {
  sound: string;
  buffer: AudioBuffer;
}

/** Stimme der Katze: auf Knopfdruck ein Laut, der zur Lage passt, Schnurren, wenn sie eine Weile ruht. */
export class Voice {
  private readonly engine: AudioEngine;
  private readonly decks: Readonly<Record<Mood, Deck<Take>>>;
  private quietUntil = 0;
  private still = 0;
  private readonly purrLoop: AudioBuffer | null;
  private purr: Playing | null = null;

  constructor(engine: AudioEngine, sounds: ReadonlyMap<string, AudioBuffer[]>) {
    this.engine = engine;
    const takes = (names: readonly string[]) => names.flatMap((sound) => (sounds.get(sound) ?? []).map((buffer) => ({ sound, buffer })));
    const deck = (mood: Mood) => {
      const own = takes(CALLS[mood].sounds);
      return new Deck(own.length ? own : takes(CALLS.call.sounds));
    };
    this.decks = { call: deck('call'), greet: deck('greet'), prey: deck('prey'), sleepy: deck('sleepy'), unhappy: deck('unhappy') };
    const [purr] = sounds.get('schnurren') ?? [];
    this.purrLoop = purr ? loopOf(purr) : null;
  }

  /** null: Der vorige Laut ist noch nicht zu Ende. */
  meow(at: { x: number; y: number; z: number }, mood: Mood, size: number): Mouthing | null {
    const now = this.engine.context.currentTime;
    if (now < this.quietUntil) return null;
    const take = this.decks[mood].draw();
    if (!take) return null;
    const { sound, buffer } = take;
    const rate = (0.96 + Math.random() * 0.08) * pitchFor(size);
    const seconds = buffer.duration / rate;
    this.stopPurring();
    this.still = 0;
    this.quietUntil = now + seconds + PAUSE;
    this.engine.play(buffer, { bus: 'cat', gain: CALLS[mood].gain, rate, at, fade: 0.01 });
    return mouthFor(sound, seconds);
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
