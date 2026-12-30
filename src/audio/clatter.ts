import type { MischiefEvent, MischiefSystem } from '../mischief/index.ts';
import type { AudioEngine } from './engine.ts';
import { chime, jingle, knock, munch, smash, type Rattle } from './synth.ts';

const VARIANTS = 4;
/** Lautstärke und die Entfernung (m), bis zu der es voll zu hören ist */
const KNOCK = { gain: 0.5, reach: 3, full: 3.2, quiet: 0.35 };
const SMASH = { gain: 0.85, reach: 5 };
const MUNCH = { gain: 0.3, reach: 1.5 };
const FIND = { gain: 0.22, reach: 3 };
const CHIME = 0.32;
/** Zwei gleiche Stöße dichter hintereinander (s) hört niemand auseinander. */
const APART = 0.035;

/** Was die Katze umwirft, zerbricht und frisst */
export class Clatter {
  private readonly engine: AudioEngine;
  private readonly made = new Map<string, AudioBuffer[]>();
  private last = -1;

  constructor(engine: AudioEngine, mischief: MischiefSystem | null) {
    this.engine = engine;
    mischief?.listeners.add((event) => this.hear(event));
  }

  /** Aufgabe oder ganzes Kapitel geschafft */
  chime(big: boolean): void {
    this.play(`chime ${big}`, (_, rate) => chime(big, rate), CHIME, 1);
  }

  private hear(event: MischiefEvent): void {
    const { type, at: { x, y, z } } = event;
    const at = { x, y, z };
    if (type === 'knock') {
      const now = this.engine.context.currentTime;
      if (now - this.last < APART) return;
      this.last = now;
      const level = Math.min(1, event.strength / KNOCK.full) ** 1.3;
      if (level > 0.02) this.play(event.stuff, (seed, rate) => knock(event.stuff as Rattle, seed, rate), KNOCK.gain * Math.max(KNOCK.quiet * 0.3, level), KNOCK.reach, at);
    } else if (type === 'break') {
      const stuff = event.stuff === 'glas' || event.stuff === 'ton' ? event.stuff : 'porzellan';
      this.play(`${stuff} bricht`, (seed, rate) => smash(stuff, seed, rate), SMASH.gain, SMASH.reach, at);
    } else if (type === 'crunch') this.play('biss', munch, MUNCH.gain, MUNCH.reach, at);
    else if (type === 'find') this.play('fund', jingle, FIND.gain, FIND.reach, at);
  }

  private play(name: string, make: (seed: number, rate: number) => Float32Array<ArrayBuffer>, gain: number, reach: number, at?: { x: number; y: number; z: number }): void {
    const { engine } = this;
    if (!engine.running) return;
    let list = this.made.get(name);
    if (!list) this.made.set(name, (list = []));
    // Jede Spielart entsteht erst, wenn sie zum ersten Mal erklingt.
    const pick = Math.floor(Math.random() * VARIANTS);
    const index = Math.min(pick, list.length);
    let buffer = list[index];
    if (!buffer) {
      const { sampleRate } = engine.context;
      const data = make(index, sampleRate);
      list.push((buffer = new AudioBuffer({ length: data.length, sampleRate })));
      buffer.copyToChannel(data, 0);
    }
    engine.play(buffer, { bus: 'cat', gain: gain * (0.88 + Math.random() * 0.24), rate: name.startsWith('chime') ? 1 : 0.92 + Math.random() * 0.16, at, reach });
  }
}
