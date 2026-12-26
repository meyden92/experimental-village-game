import type { AudioEngine, Playing } from './engine.ts';
import { chimeBetween, START_MINUTES } from './clock.ts';
import { windNoise } from './synth.ts';

interface Voice {
  sound: string;
  gain: number;
  /** Mittlerer Abstand zwischen zwei Rufen in Sekunden */
  every: number;
  /** Entfernung zur Katze und Höhe über ihr in Metern */
  distance: [number, number];
  height: [number, number];
  /** Wo man sie hört: 0 nur im Moos, 1 nur im Dorf, null überall */
  village: number | null;
  /** m/s; Schwalben und Lerchen singen im Flug */
  flight?: number;
}

const VOICES: Voice[] = [
  { sound: 'amsel', gain: 0.8, every: 26, distance: [14, 45], height: [5, 11], village: 1 },
  { sound: 'haussperling', gain: 0.55, every: 17, distance: [6, 25], height: [2, 6], village: 1 },
  { sound: 'buchfink', gain: 0.6, every: 34, distance: [18, 55], height: [5, 12], village: null },
  { sound: 'kohlmeise', gain: 0.55, every: 38, distance: [12, 45], height: [3, 9], village: 1 },
  { sound: 'hausrotschwanz', gain: 0.55, every: 44, distance: [15, 45], height: [7, 10], village: 1 },
  { sound: 'tuerkentaube', gain: 0.5, every: 60, distance: [25, 70], height: [6, 12], village: 1 },
  { sound: 'rauchschwalbe', gain: 0.5, every: 40, distance: [8, 25], height: [5, 14], village: null, flight: 9 },
  { sound: 'feldlerche', gain: 0.8, every: 24, distance: [30, 80], height: [25, 60], village: 0, flight: 2 },
  { sound: 'goldammer', gain: 0.6, every: 36, distance: [20, 60], height: [2, 6], village: 0 },
];
/** Bis hierher klingt ein Vogel voll, darüber leiser. */
const BIRD_REACH = 9;
const WIND = { base: 0.1, gust: 0.17, open: 1.5, rush: 0.12 };
const LEAVES = { gain: 0.05, gust: 0.12 };
/** Schlagwerk: Abstand der Viertel- und Stundenschläge in Sekunden */
const BELL = { reach: 90, gain: 0.55, quarter: 1.9, pause: 2.8, hour: 2.5, tail: 7 };

export interface AmbienceState {
  x: number;
  y: number;
  z: number;
  /** 0 im freien Feld, 1 mitten im Dorf */
  village: number;
  /** Tempo der Katze in m/s, für den Fahrtwind */
  speed: number;
}

const between = ([a, b]: [number, number]) => a + Math.random() * (b - a);

/** Abendstimmung im Juni: Wind, Vögel rund um die Katze und die Uhr von St. Ludwig. */
export class Ambience {
  private readonly engine: AudioEngine;
  private readonly sounds: ReadonlyMap<string, AudioBuffer[]>;
  private readonly tower: { x: number; y: number; z: number };
  private readonly wind: BiquadFilterNode;
  private readonly windGain: GainNode;
  private readonly leafGain: GainNode;
  private readonly sources: AudioBufferSourceNode[] = [];
  private readonly next: number[];
  private readonly last = new Map<string, AudioBuffer>();
  private time = 0;
  private gustPhase = Math.random() * 100;

  constructor(engine: AudioEngine, sounds: ReadonlyMap<string, AudioBuffer[]>, tower: { x: number; y: number; z: number }) {
    this.engine = engine;
    this.sounds = sounds;
    this.tower = tower;
    // Kurz nach dem Start soll schon etwas zu hören sein, aber nicht alles auf einmal.
    this.next = VOICES.map(({ every }) => 1 + Math.random() * every * 0.6);

    const { context } = engine;
    const loop = (seed: number, length: number, rate: number) => {
      const buffer = context.createBuffer(2, Math.round(context.sampleRate * length), context.sampleRate);
      for (const channel of [0, 1]) buffer.copyToChannel(windNoise(seed + channel, context.sampleRate, length), channel);
      const source = new AudioBufferSourceNode(context, { buffer, loop: true, playbackRate: rate });
      source.start();
      this.sources.push(source);
      return source;
    };
    this.wind = new BiquadFilterNode(context, { type: 'lowpass', frequency: 300, Q: 0.4 });
    this.windGain = new GainNode(context, { gain: 0 });
    loop(11, 9, 0.8).connect(this.wind).connect(this.windGain).connect(engine.bus('ambience'));
    this.leafGain = new GainNode(context, { gain: 0 });
    loop(29, 7, 1)
      .connect(new BiquadFilterNode(context, { type: 'bandpass', frequency: 4200, Q: 0.35 }))
      .connect(this.leafGain)
      .connect(engine.bus('ambience'));
  }

  update(dt: number, state: AmbienceState): void {
    const before = this.time;
    this.time += dt;
    this.blow(dt, state);
    VOICES.forEach((voice, i) => {
      if (this.time < this.next[i]!) return;
      this.next[i] = this.time + voice.every * (0.45 + Math.random() * 1.1);
      const fits = voice.village === null ? 1 : 1 - Math.abs(voice.village - state.village);
      if (Math.random() < fits) this.sing(voice, state);
    });
    const chime = chimeBetween(START_MINUTES + before / 60, START_MINUTES + this.time / 60);
    if (chime) this.ring(chime.quarters, chime.hours);
  }

  dispose(): void {
    for (const source of this.sources) source.stop();
  }

  private blow(dt: number, { village, speed }: AmbienceState): void {
    this.gustPhase += dt;
    const t = this.gustPhase;
    // Drei Schwingungen ohne gemeinsamen Takt ergeben Böen, die sich nicht wiederholen.
    const wave = Math.sin(t * 0.23) + Math.sin(t * 0.37 + 1.3) * 0.7 + Math.sin(t * 0.91 + 4) * 0.3;
    const gust = Math.max(0, wave / 2) ** 1.5;
    const open = 1 + (1 - village) * (WIND.open - 1);
    const rush = Math.max(0, speed - 2.5) / 4;
    const now = this.engine.context.currentTime;
    this.windGain.gain.setTargetAtTime((WIND.base + gust * WIND.gust) * open + rush * WIND.rush, now, 0.4);
    this.wind.frequency.setTargetAtTime(240 + gust * 420 + rush * 500, now, 0.4);
    this.leafGain.gain.setTargetAtTime((LEAVES.gain + gust * LEAVES.gust) * (0.4 + village * 0.6), now, 0.6);
  }

  private sing(voice: Voice, { x, y, z }: AmbienceState): Playing | null {
    const buffer = this.pick(voice.sound);
    if (!buffer) return null;
    const angle = Math.random() * Math.PI * 2;
    const distance = between(voice.distance);
    const at = { x: x + Math.sin(angle) * distance, y: y + between(voice.height), z: z + Math.cos(angle) * distance };
    const playing = this.engine.play(buffer, {
      bus: 'ambience',
      gain: voice.gain * (0.75 + Math.random() * 0.4),
      rate: 0.97 + Math.random() * 0.06,
      at,
      reach: BIRD_REACH,
      lowpass: 15000 - distance * 90,
      fade: 0.05,
    });
    if (voice.flight && playing.panner) {
      const course = Math.random() * Math.PI * 2;
      const length = buffer.duration;
      const end = this.engine.context.currentTime + length;
      playing.panner.positionX.linearRampToValueAtTime(at.x + Math.sin(course) * voice.flight * length, end);
      playing.panner.positionZ.linearRampToValueAtTime(at.z + Math.cos(course) * voice.flight * length, end);
    }
    return playing;
  }

  /** Nicht zweimal hintereinander dieselbe Aufnahme */
  private pick(sound: string): AudioBuffer | null {
    const all = this.sounds.get(sound) ?? [];
    const fresh = all.filter((buffer) => buffer !== this.last.get(sound));
    const choice = fresh[Math.floor(Math.random() * fresh.length)] ?? all[0] ?? null;
    if (choice) this.last.set(sound, choice);
    return choice;
  }

  private ring(quarters: number, hours: number): void {
    const [bell] = this.sounds.get('glocke') ?? [];
    if (!bell) return;
    const strike = (delay: number, rate: number) =>
      this.engine.play(bell, {
        bus: 'ambience',
        gain: BELL.gain,
        rate,
        at: this.tower,
        reach: BELL.reach,
        lowpass: 2600,
        delay,
        duration: Math.min(bell.duration, BELL.tail),
        fade: 0.01,
      });
    for (let i = 0; i < quarters; i++) strike(i * BELL.quarter, 1.19);
    // Die Stunde schlägt eine tiefere Glocke.
    for (let i = 0; i < hours; i++) strike(quarters * BELL.quarter + BELL.pause + i * BELL.hour, 1);
  }
}
