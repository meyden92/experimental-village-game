import places from '../../data/orte.json' with { type: 'json' };
import type { App, System } from '../core/app.ts';
import type { CatPlayer } from '../cat/player.ts';
import { footingAt, villageAt, type VillageMap } from '../ui/map-data.ts';
import type { Footing } from '../world/terrain.ts';
import { Ambience } from './ambience.ts';
import type { AudioEngine } from './engine.ts';
import type { BirdSystem } from '../birds/index.ts';
import type { TerritorySystem } from '../territory/index.ts';
import type { HuntSystem } from '../hunt/index.ts';
import { BirdVoices } from './bird-voices.ts';
import { Paws } from './paws.ts';
import { Prey } from './prey.ts';
import { loadSamples } from './samples.ts';
import { Voice } from './voice.ts';

/** Uhrturm von St. Ludwig, Höhe der Glocken geschätzt */
const TOWER = { ...places.find((p) => p.name === 'St. Ludwig')!, y: 25 };
/** So oft wird neu bestimmt, wie dörflich die Umgebung ist (Sekunden) */
const LOOK_AROUND = 1.5;
/** Tiefer als hier (Meter unter dem Boden) steht nichts, worauf die Katze laufen kann. */
const REACH = 0.15;
/** Bis zu diesem Tempo gilt der Gang als Schleichen. */
const SNEAK_SPEED = 0.7;

/** Alle Klänge: Umgebung, Pfoten und Stimme der Katze. */
export class Sound implements System {
  map: VillageMap | null = null;
  private readonly app: App;
  private readonly player: CatPlayer;
  readonly engine: AudioEngine;
  private readonly paws: Paws;
  /** Von hier weiß die Stimme, wann es gemütlich ist. */
  rest: { readonly content: boolean } | null = null;
  private ambience: Ambience | null = null;
  private voice: Voice | null = null;
  private samples: ReadonlyMap<string, AudioBuffer[]> = new Map();
  private village = 1;
  private clock = LOOK_AROUND;
  private disposed = false;

  constructor(app: App, player: CatPlayer, engine: AudioEngine) {
    this.app = app;
    this.player = player;
    this.engine = engine;
    this.paws = new Paws(engine);
    // Das Spiel wartet nicht auf die Aufnahmen; bis dahin gibt es nur die Pfoten.
    void loadSamples(engine.context).then((sounds) => {
      if (this.disposed) return;
      this.samples = sounds;
      this.voice = new Voice(engine, sounds);
      this.ambience = new Ambience(engine, sounds, TOWER);
      player.onMeow = () => this.voice?.meow(this.head());
    });
  }

  update(dt: number): void {
    const { app, engine, player } = this;
    // Ohne laufenden Ton sammelte sich sonst alles für später an.
    if (!engine.running) return;
    app.camera.updateMatrixWorld();
    engine.listen(app.camera);

    const { motion } = player;
    const { x, y, z } = motion.position;
    this.clock += dt;
    if (this.map && this.clock > LOOK_AROUND) {
      this.clock = 0;
      this.village = villageAt(this.map, x, z);
    }
    this.paws.update(dt, {
      mode: motion.mode,
      speed: motion.speed / motion.size,
      impact: motion.impact,
      sneaking: motion.speed < SNEAK_SPEED || motion.low,
      at: motion.position,
      footing: () => this.footing(x, y, z),
    });
    this.voice?.update(dt, motion.mode === 'ground' && motion.speed < 0.05, this.rest?.content);
    this.ambience?.update(dt, { x, y, z, village: this.village, speed: motion.speed });
  }

  /** Rascheln und Piepsen der Mäuse */
  follow(hunt: HuntSystem): void {
    const prey = new Prey(this.engine);
    hunt.listeners.add((event, at) => prey.hear(event, at));
  }

  /** Fell und Krallen beim Markieren */
  hearMarking(territory: TerritorySystem): void {
    territory.listeners.add((event, at) => {
      if (!this.engine.running) return;
      if (event === 'rub') this.paws.brush(at);
      if (event === 'pull') this.paws.scratch(at, 1.5);
    });
  }

  /** Rufe, Warnrufe und Flügelschlag der Vögel rund um die Katze */
  hearBirds(birds: BirdSystem): void {
    const voices = new BirdVoices(this.engine, () => this.samples);
    birds.listeners.add((event, look, at) => voices.hear(event, look, at));
  }

  dispose(): void {
    this.disposed = true;
    this.player.onMeow = null;
    this.ambience?.dispose();
    this.engine.dispose();
  }

  private head() {
    const { position, yaw } = this.player.motion;
    return { x: position.x + Math.sin(yaw) * 0.2, y: position.y + 0.27, z: position.z + Math.cos(yaw) * 0.2 };
  }

  private footing(x: number, y: number, z: number): Footing {
    const { colliders, ground } = this.app;
    const [solid] = colliders.surfacesBelow(x, z, y + REACH, y - REACH);
    if (solid && solid.y >= ground.heightAt(x, z)) return solid.footing;
    return ground.footingAt?.(x, z) ?? (this.map ? footingAt(this.map, x, z) : 'grass');
  }
}
