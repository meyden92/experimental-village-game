import places from '../../data/orte.json' with { type: 'json' };
import type { App, System } from '../core/app.ts';
import type { CatPlayer } from '../cat/player.ts';
import { footingAt, villageAt, type VillageMap } from '../ui/map-data.ts';
import type { Footing } from '../world/terrain.ts';
import type { DayCycle } from '../sky/cycle.ts';
import { Ambience, quietEvening, type SkyState } from './ambience.ts';
import type { AudioEngine } from './engine.ts';
import type { BirdSystem } from '../birds/index.ts';
import type { TerritorySystem } from '../territory/index.ts';
import type { MischiefSystem } from '../mischief/index.ts';
import type { StorySystem } from '../story/index.ts';
import { Clatter } from './clatter.ts';
import type { HuntSystem } from '../hunt/index.ts';
import type { TrafficSystem } from '../traffic/index.ts';
import { BirdVoices } from './bird-voices.ts';
import { CarSounds } from './cars.ts';
import { Paws } from './paws.ts';
import { Prey } from './prey.ts';
import { moodOf, type Mouthing } from './calls.ts';
import { loadSamples, type SoundBank } from './samples.ts';
import { Voice } from './voice.ts';

/** Uhrturm von St. Ludwig, Höhe der Glocken geschätzt */
const TOWER = { ...places.find((p) => p.name === 'St. Ludwig')!, y: 25 };
/** So oft wird neu bestimmt, wie dörflich die Umgebung ist (Sekunden) */
const LOOK_AROUND = 1.5;
/** Tiefer als hier (Meter unter dem Boden) steht nichts, worauf die Katze laufen kann. */
const REACH = 0.15;
/** Bis zu diesem Tempo gilt der Gang als Schleichen. */
const SNEAK_SPEED = 0.7;

/** Lautstärke der Klänge im Menü */
const MENU = 0.25;
export type MenuSound = 'klick' | 'menue-auf' | 'menue-zu';

/** Fahrtwind auf dem Rundflug, wie bei einer Katze mit diesem Tempo (m/s) */
const FLIGHT_WIND = 5;

const NONE: ReadonlyMap<string, AudioBuffer[]> = new Map();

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
  /** Uhr und Wetter; ohne sie bleibt es ein ruhiger Abend */
  private cycle: DayCycle | null = null;
  private seconds = 0;
  private voice: Voice | null = null;
  private cars: CarSounds | null = null;
  private samples: ReadonlyMap<string, AudioBuffer[]> | null = null;
  private readonly bank: SoundBank = () => this.samples ?? NONE;
  private traffic: TrafficSystem | null = null;
  private village = 1;
  private clock = LOOK_AROUND;
  private disposed = false;

  constructor(app: App, player: CatPlayer, engine: AudioEngine) {
    this.app = app;
    this.player = player;
    this.engine = engine;
    this.paws = new Paws(engine, this.bank);
    // Das Spiel wartet nicht auf die Aufnahmen; bis dahin gibt es nur berechnete Klänge.
    void loadSamples(engine.context).then((sounds) => {
      if (this.disposed) return;
      this.samples = sounds;
      this.voice = new Voice(engine, sounds);
      this.ambience = new Ambience(engine, sounds, TOWER);
      this.startCars();
      player.onMeow = () => this.meow();
    });
  }

  update(dt: number): void {
    const { app, engine, player } = this;
    // Ohne laufenden Ton sammelte sich sonst alles für später an.
    if (!engine.running) return;
    app.camera.updateMatrixWorld();
    engine.listen(app.camera);

    const { motion } = player;
    // Auf dem Rundflug hört man, was unter der Kamera liegt.
    const { x, y, z } = player.away ? app.camera.position : motion.position;
    this.clock += dt;
    this.seconds += dt;
    if (this.map && this.clock > LOOK_AROUND) {
      this.clock = 0;
      this.village = villageAt(this.map, x, z);
    }
    this.ambience?.update(dt, { x, y, z, village: this.village, speed: player.away ? FLIGHT_WIND : motion.speed, sky: this.sky() });
    this.cars?.update(dt, app.camera.position, this.cycle?.weather.now.rain ?? 0);
    if (player.away) return;
    this.paws.update(dt, {
      mode: motion.mode,
      speed: motion.speed / motion.size,
      impact: motion.impact,
      sneaking: motion.speed < SNEAK_SPEED || motion.low,
      at: motion.position,
      footing: () => this.footing(x, y, z),
    });
    this.voice?.update(dt, motion.mode === 'ground' && motion.speed < 0.05, this.rest?.content);
  }

  /** Uhr, Regen, Wind und Donner */
  feel(cycle: DayCycle): void {
    this.cycle = cycle.running ? cycle : null;
    cycle.weather.onFlash = (distance) => this.ambience?.flash(distance);
  }

  private sky(): SkyState {
    const { cycle } = this;
    if (!cycle) return quietEvening(this.seconds);
    const { rain, snow, wind } = cycle.weather.now;
    return { minutes: cycle.clock.days * 1440, dark: cycle.dark, rain, snow, wind };
  }

  /** Rascheln und Piepsen der Mäuse */
  follow(hunt: HuntSystem): void {
    const prey = new Prey(this.engine, this.bank);
    hunt.listeners.add((event, at) => prey.hear(event, at));
  }

  /** Fell und Krallen beim Markieren */
  hearMarking(territory: TerritorySystem): void {
    territory.listeners.add((event, at) => {
      if (!this.engine.running) return;
      if (event === 'rub') this.paws.brush(at);
      if (event === 'pull') this.paws.scratch(at, 1.5, true);
    });
  }

  /** Rufe, Warnrufe und Flügelschlag der Vögel rund um die Katze */
  hearBirds(birds: BirdSystem): void {
    const voices = new BirdVoices(this.engine, this.bank);
    birds.listeners.add((event, look, at) => voices.hear(event, look, at));
  }

  /** Töpfe, Scherben, Schmatzen und der Klang einer geschafften Aufgabe */
  hearMischief(mischief: MischiefSystem, story: StorySystem | null): void {
    const clatter = new Clatter(this.engine, mischief, this.bank);
    story?.listeners.add((news) => {
      if (news !== 'count') clatter.chime(news === 'chapter');
    });
  }

  /** Motoren, Reifen und Hupen */
  hearCars(traffic: TrafficSystem): void {
    this.traffic = traffic;
    this.startCars();
  }

  /** Klänge des Menüs */
  menu(sound: MenuSound): void {
    const buffers = this.bank().get(sound);
    if (buffers && this.engine.running) this.engine.play(buffers[Math.floor(Math.random() * buffers.length)]!, { bus: 'cat', gain: MENU });
  }

  private startCars(): void {
    if (this.traffic && this.samples) this.cars ??= new CarSounds(this.engine, this.traffic, this.samples);
  }

  dispose(): void {
    this.disposed = true;
    this.player.onMeow = null;
    this.cars?.dispose();
    this.ambience?.dispose();
    this.engine.dispose();
  }

  /** undefined: Der Ton ist aus, das Maul bewegt sich trotzdem. */
  private meow(): Mouthing | null | undefined {
    if (!this.engine.running) return undefined;
    const { motion, hunter, rester } = this.player;
    const mood = moodOf({
      swimming: motion.swimming,
      rain: this.cycle?.weather.now.rain ?? 0,
      lying: !!rester?.pose,
      watching: !!hunter?.gaze,
      speed: motion.speed / motion.size,
    });
    return this.voice?.meow(this.head(), mood, motion.size);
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
