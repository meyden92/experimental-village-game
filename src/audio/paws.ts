import { gallop, STILL, strideCycles, touchdown } from '../cat/gait.ts';
import type { Mode } from '../cat/motion.ts';
import type { Footing } from '../world/terrain.ts';
import type { AudioEngine } from './engine.ts';
import type { SoundBank } from './samples.ts';
import { clawScratch, furBrush, pawStep } from './synth.ts';

const VARIANTS = 6;
const GAIN = { sneak: 0.05, walk: 0.28, run: 0.6, land: 0.75, claw: 0.3, brush: 0.16 };
const LOUDNESS: Record<Footing, number> = {
  asphalt: 0.8, stone: 0.8, gravel: 1.1, soil: 0.8, grass: 1, water: 1.2, wood: 1, tile: 0.9, metal: 1,
};
/** Bei einer Landung klingt der Belag unter dem weichen Aufprall leiser mit. */
const LAND_FOOTING = 0.5;
/** Weg zwischen zwei Griffen beim Klettern in Metern */
const CLIMB_REACH = 0.16;

export interface PawState {
  mode: Mode;
  speed: number;
  /** Aufprall der letzten Landung in m/s */
  impact: number;
  sneaking: boolean;
  at: { x: number; y: number; z: number };
  footing: () => Footing;
}

/** Welche Pfoten zwischen zwei Phasen (in Zyklen) aufsetzen */
export function footfalls(from: number, to: number, speed: number): number {
  let count = 0;
  for (let foot = 0; foot < 4; foot++) {
    const at = touchdown(foot, speed);
    count += Math.floor(to - at) - Math.floor(from - at);
  }
  return count;
}

/** Sekunden nach dem Griff an die Kante */
const HAUL_SCRATCHES = [0.2, 0.36];

/** Pfoten auf jedem Belag, Landungen und Krallen. */
export class Paws {
  private readonly engine: AudioEngine;
  private readonly recorded: SoundBank;
  private readonly steps = new Map<Footing, AudioBuffer[]>();
  private readonly claws: AudioBuffer[];
  private readonly brushes: AudioBuffer[];
  private phase = 0;
  private climbed = 0;
  private hung = 0;
  private mode: Mode = 'ground';

  constructor(engine: AudioEngine, recorded: SoundBank) {
    this.engine = engine;
    this.recorded = recorded;
    this.claws = this.render(clawScratch);
    this.brushes = this.render(furBrush);
  }

  update(dt: number, state: PawState): void {
    const { mode, speed, at } = state;
    if (mode === 'ground' && (this.mode === 'air' || this.mode === 'leap')) this.land(state);
    else if (mode === 'climb' && this.mode !== 'climb') this.scratch(at, 1.4);
    else if (mode === 'hang' && this.mode !== 'hang') {
      this.scratch(at, 1.2);
      this.hung = 0;
    } else if (mode === 'ground' && this.mode === 'hang') this.land({ ...state, impact: 0 });
    this.mode = mode;

    // Beim Hochziehen kratzen die Hinterpfoten noch zweimal an der Wand.
    if (mode === 'hang') {
      const before = this.hung;
      this.hung += dt;
      if (HAUL_SCRATCHES.some((time) => before < time && this.hung >= time)) this.scratch(at, 0.8);
      return;
    }
    if (mode === 'climb') {
      this.climbed += speed * dt;
      if (this.climbed > CLIMB_REACH) {
        this.climbed = 0;
        this.scratch(at, 1);
      }
      return;
    }
    if (mode !== 'ground' || speed < STILL) return;
    const before = this.phase;
    this.phase += strideCycles(speed, dt);
    const count = Math.min(4, footfalls(before, this.phase, speed));
    if (count === 0) return;
    const level = state.sneaking ? GAIN.sneak : GAIN.walk + (GAIN.run - GAIN.walk) * gallop(speed);
    const footing = state.footing();
    for (let i = 0; i < count; i++) this.step(footing, level, at, (i / count) * dt);
  }

  private land({ at, impact, footing }: PawState): void {
    const strength = Math.min(1, 0.25 + impact / 9);
    const ground = footing();
    const thud = this.recorded().get('landung');
    if (thud) {
      this.engine.play(any(thud), { bus: 'cat', gain: GAIN.land * strength, rate: 0.93 + Math.random() * 0.14, at });
      this.step(ground, GAIN.land * strength * LAND_FOOTING, at, 0.02, 0.85);
      return;
    }
    // Vorder- und Hinterpfoten kommen knapp nacheinander auf.
    this.step(ground, GAIN.land * strength, at, 0, 0.82);
    this.step(ground, GAIN.land * strength * 0.8, at, 0.045, 0.76);
  }

  private step(footing: Footing, gain: number, at: PawState['at'], delay: number, pitch = 1): void {
    let buffers = this.recorded().get(`pfote-${footing}`) ?? this.steps.get(footing);
    if (!buffers) this.steps.set(footing, (buffers = this.render((seed, rate) => pawStep(footing, seed, rate))));
    this.engine.play(any(buffers), {
      bus: 'cat',
      gain: gain * LOUDNESS[footing] * (0.75 + Math.random() * 0.5),
      rate: pitch * (0.93 + Math.random() * 0.14),
      at,
      delay,
    });
  }

  /** Fell an einem Pfosten */
  brush(at: PawState['at']): void {
    this.engine.play(any(this.brushes), { bus: 'cat', gain: GAIN.brush, rate: 0.92 + Math.random() * 0.16, at });
  }

  /** Ein Griff der Krallen; `pull` ist das lange Ziehen beim Kratzen am Stamm. */
  scratch(at: PawState['at'], strength: number, pull = false): void {
    this.engine.play(any(this.recorded().get(pull ? 'kratzen' : 'krallen') ?? this.claws), { bus: 'cat', gain: GAIN.claw * strength * (0.8 + Math.random() * 0.4), rate: 0.9 + Math.random() * 0.2, at });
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
