import * as THREE from 'three/webgpu';
import type { App, System } from '../core/app.ts';
import type { DayCycle } from '../sky/cycle.ts';
import type { Daylight } from '../sky/daylight.ts';
import type { Falling } from '../weather/falling.ts';
import { Drips } from './drips.ts';
import { decodeRoofs, type RoofFile } from './format.ts';
import { heating, RoofWater } from './heating.ts';
import { Smoke } from './smoke.ts';

/** Nach so vielen Metern oder Sekunden wird neu gesucht; ein Weg über `jump` ist ein Sprung der Kamera. */
const LOOK = { way: 3, seconds: 1.5, jump: 25 };
/** So lange läuft das Tropfen nach einem Sprung schon, in s */
const AHEAD = 2.5;

export interface Sources {
  falling: Falling;
  cycle: DayCycle;
  daylight: Daylight;
}

/** Was auf den Dächern vom Wetter erzählt: Rauch an kalten Morgen, Tropfen von den Rinnen nach dem Regen */
export class RoofLife implements System {
  private readonly app: App;
  private readonly from: Sources;
  private readonly smoke: Smoke;
  private readonly drips: Drips;
  private readonly water = new RoofWater();
  private readonly looked = new THREE.Vector3(Infinity, 0, 0);
  private since = 0;

  static async create(app: App, from: Sources, random: () => number = Math.random): Promise<RoofLife> {
    const answer = await fetch(`${import.meta.env.BASE_URL}roofs/roofs.bin`);
    if (!answer.ok) throw new Error(`roofs.bin: ${answer.status}`);
    return new RoofLife(app, from, decodeRoofs(await answer.arrayBuffer()), random);
  }

  private constructor(app: App, from: Sources, { chimneys, gutters }: RoofFile, random: () => number) {
    this.app = app;
    this.from = from;
    this.smoke = new Smoke(from.falling, chimneys);
    this.drips = new Drips(app, from.falling, gutters, random);
  }

  update(dt: number): void {
    const { app: { camera: { position } }, from: { cycle, daylight }, water, smoke, drips } = this;
    const { now } = cycle.weather;
    const heat = cycle.running ? heating(cycle.hour, now) : 0;
    water.update(dt, now);
    this.since += dt;
    const moved = position.distanceTo(this.looked);
    if (moved > LOOK.way || this.since > LOOK.seconds) {
      const jumped = !(moved < LOOK.jump);
      this.since = 0;
      this.looked.copy(position);
      smoke.look(position.x, position.z, heat, jumped);
      if (jumped) drips.forget();
      drips.look(position.x, position.z);
      if (jumped) for (let t = 0; t < AHEAD; t += 0.05) drips.update(0.05, water.pause);
    }
    smoke.update(dt, now.wind, daylight.mood.haze);
    drips.update(dt, water.pause);
  }

  dispose(): void {
    this.smoke.dispose();
    this.drips.dispose();
  }
}
