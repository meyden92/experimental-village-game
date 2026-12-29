import * as THREE from 'three/webgpu';
import type { CatPlayer } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import type { Lamp } from '../night/lamp-grid.ts';
import type { LampField } from '../night/lamps.ts';
import type { DayCycle } from '../sky/cycle.ts';
import type { Daylight } from '../sky/daylight.ts';
import { waters } from '../water/waters.ts';
import type { Falling } from '../weather/falling.ts';
import { spotsOf } from '../world/spots.ts';
import { activityOf, type Activity } from './activity.ts';
import { Butterfly, type Meadow, type Threat } from './butterfly.ts';
import { KINDS } from './kinds.ts';
import { LIFE } from './level.ts';
import { Moth } from './moth.ts';
import { Motes, SWARM_REACH, type Swarm } from './motes.ts';
import { treePlace, waterPlaces, type Place } from './places.ts';
import { Seats } from './seats.ts';
import { halfSpan, Wings, type Pose } from './wings.ts';

/** Nach so vielen Metern Weg oder Sekunden wird neu gesucht, was in der Nähe ist. */
const LOOK = { way: 4, seconds: 1.5 };
/** So weit (m) lohnen sich Falter an Laternen und an Haustüren. */
const LAMPS = { street: 32, door: 17 };
/** So hoch (m) unter der Kamera endet das Leben in Bodennähe, etwa beim Rundflug. */
const HIGH_ABOVE = 25;
const NIGHT_KINDS = KINDS.flatMap(({ night }, i) => (night ? [i] : []));

const _at = new THREE.Vector3();
const _light = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _still = new THREE.Quaternion();
const _basis = new THREE.Matrix4();
const _angles = new THREE.Euler(0, 0, 0, 'YXZ');
const UP = new THREE.Vector3(0, 1, 0);

export interface Sources {
  falling: Falling;
  lamps: LampField | null;
  cycle: DayCycle;
  daylight: Daylight;
  /** null, wenn die Katze nur im Bild steht */
  player: CatPlayer | null;
}

/** Staub, Mücken, Schmetterlinge und Nachtfalter rund um die Kamera, je nach Uhrzeit, Wetter und Ort */
export class AirLife implements System {
  readonly butterflies: readonly Butterfly[];
  readonly moths: readonly Moth[];
  private readonly app: App;
  private readonly from: Sources;
  private readonly motes: Motes;
  private readonly wings: Wings;
  private readonly spots: ReturnType<typeof spotsOf>;
  private readonly water = waterPlaces(waters);
  private readonly midges = new Seats<Place>(LIFE.midges);
  private readonly swarmsAtLamps = new Seats<Lamp>(LIFE.lamps);
  private readonly mothsAt = new Seats<{ lamp: Lamp }>(LIFE.moths);
  /** Je Lampe ein fester Satz Plätze für Falter, damit sie beim Suchen wiedererkannt werden */
  private readonly perches = new Map<Lamp, { lamp: Lamp }[]>();
  private readonly trees = new Map<string, Place | null>();
  private readonly looked = new THREE.Vector3(Infinity, 0, 0);
  private sinceLook = 0;
  private power = new Map<Lamp, number>();

  static async create(app: App, from: Sources, random: () => number = Math.random): Promise<AirLife> {
    return new AirLife(app, from, await Wings.load(LIFE.butterflies + LIFE.moths), random);
  }

  private constructor(app: App, from: Sources, wings: Wings, random: () => number) {
    this.app = app;
    this.from = from;
    this.wings = wings;
    this.spots = spotsOf(app);
    this.motes = new Motes(from.falling);
    const meadow = this.meadow(random);
    this.butterflies = Array.from({ length: LIFE.butterflies }, () => new Butterfly(meadow));
    this.moths = Array.from({ length: LIFE.moths }, (_, i) => new Moth(NIGHT_KINDS[i % NIGHT_KINDS.length]!, random));
    app.scene.add(wings.mesh);
  }

  update(dt: number): void {
    const { app, from: { cycle, daylight } } = this;
    const { position } = app.camera;
    const { mood } = daylight;
    const active = activityOf({ height: (mood.sky.source ?? mood.sun).elevation, sun: mood.sun.intensity, dark: cycle.dark, weather: cycle.weather.now });
    const above = position.y - app.ground.heightAt(position.x, position.z) > HIGH_ABOVE;
    this.sinceLook += dt;
    if (this.sinceLook > LOOK.seconds || position.distanceTo(this.looked) > LOOK.way) this.look(active, above);
    for (const seats of [this.midges, this.swarmsAtLamps, this.mothsAt]) seats.update(dt);

    this.motes.update(dt, above ? 0 : active.dust, cycle.weather.now.wind, [
      ...this.midges.list.map(({ thing, shown }): Swarm | null => thing && { ...thing, shown: shown * active.midges }),
      ...this.swarmsAtLamps.list.map(({ thing, shown }) => thing && this.around(thing, shown * active.moths)),
    ]);
    this.flyByDay(dt, active.butterflies, above);
    this.flyByNight(dt, active.moths);
    this.wings.commit();
  }

  dispose(): void {
    this.app.scene.remove(this.wings.mesh);
    this.wings.dispose();
    this.motes.dispose();
  }

  /** Sucht Wasser, Bäume und Lampen in der Nähe. */
  private look(active: Activity, above: boolean): void {
    const { app, from: { lamps } } = this;
    const { x, z } = this.looked.copy(app.camera.position);
    this.sinceLook = 0;
    const away = (p: { x: number; z: number }) => Math.hypot(p.x - x, p.z - z);
    const byDistance = (a: Place, b: Place) => away(a) - away(b);
    const near = active.midges > 0 && !above ? [...this.water.filter((p) => away(p) < SWARM_REACH), ...this.nearTrees(x, z).filter((p) => away(p) < SWARM_REACH * 0.7)] : [];
    this.midges.offer(near.sort(byDistance));

    const burning = active.moths > 0 && !above ? [...(lamps?.burning() ?? [])] : [];
    this.power = new Map(burning.map(({ lamp, power }) => [lamp, power]));
    const close = burning.map(({ lamp }) => ({ lamp, d: Math.hypot(lamp.position[0] - x, lamp.position[2] - z) }))
      .filter(({ lamp, d }) => d < (lamp.door ? LAMPS.door : LAMPS.street)).sort((a, b) => a.d - b.d).map(({ lamp }) => lamp);
    this.swarmsAtLamps.offer(close);
    for (const lamp of this.perches.keys()) if (!close.includes(lamp)) this.perches.delete(lamp);
    for (const lamp of close) if (!this.perches.has(lamp)) this.perches.set(lamp, [{ lamp }, { lamp }, { lamp }]);
    // Erst ein Falter an jede Lampe, dann der zweite: Sonst hingen alle an der nächsten.
    this.mothsAt.offer([0, 1, 2].flatMap((i) => close.map((lamp) => this.perches.get(lamp)![i]!)));
  }

  private nearTrees(x: number, z: number): Place[] {
    const { ground, colliders } = this.app;
    const half = SWARM_REACH * 0.7;
    const crowns = [[-half, -half], [half, -half], [-half, half], [half, half]].flatMap(([u, v]) => this.spots.crowns(x + u!, z + v!, half * 1.42));
    if (this.trees.size > 4000) this.trees.clear();
    const found = new Set<Place>();
    for (const crown of crowns) {
      const id = `${crown.x},${crown.z}`;
      let place = this.trees.get(id);
      if (place === undefined) {
        place = treePlace(crown, (u, v) => ground.heightAt(u, v));
        if (place && colliders.overlaps(_at.set(place.x, place.y, place.z), 0.6)) place = null;
        this.trees.set(id, place);
      }
      if (place) found.add(place);
    }
    return [...found];
  }

  private around(lamp: Lamp, shown: number): Swarm {
    const { position: [x, y, z], color, door } = lamp;
    const lit = { color, power: this.power.get(lamp) ?? 0, ...(door && { door }) };
    return door ? { x, y, z, shown: shown * 0.45, wide: 0.42, high: 0.36, lamp: lit } : { x, y: y - 0.12, z, shown, wide: 1.15, high: 0.8, lamp: lit };
  }

  private flyByDay(dt: number, amount: number, above: boolean): void {
    const { from: { player, daylight }, app: { camera } } = this;
    const cat = player && !player.away ? this.threat(player) : null;
    this.butterflies.forEach((fly, i) => {
      fly.update(dt, camera.position, cat, !above && i < Math.ceil(LIFE.butterflies * amount));
      if (fly.state === 'gone') return this.wings.set(i, null);
      const sitting = fly.state === 'sit';
      const pitch = sitting ? 0 : -Math.min(0.7, Math.max(-0.5, fly.vy * 0.3 + 0.15));
      _turn.setFromEuler(_angles.set(pitch, fly.yaw, sitting ? 0 : Math.sin(fly.yaw * 3) * 0.2));
      _at.set(fly.x, fly.y + (sitting ? 0.006 : 0), fly.z);
      this.show(i, fly.kind, fly.shown, fly.flap, 0, daylight.direction, !sitting);
    });
  }

  private flyByNight(dt: number, amount: number): void {
    const { colliders } = this.app;
    const wall = { solid: (x: number, y: number, z: number) => colliders.overlaps(_at.set(x, y, z), 0.03) };
    this.moths.forEach((moth, i) => {
      const slot = LIFE.butterflies + i;
      const { thing, shown } = this.mothsAt.list[i]!;
      if (!thing || shown * amount < 0.02) return this.wings.set(slot, null);
      moth.update(dt, thing.lamp, wall);
      const speed = Math.hypot(moth.vx, moth.vz);
      _turn.setFromEuler(_angles.set(-Math.atan2(moth.vy, Math.max(speed, 0.3)) * 0.7, Math.atan2(moth.vx, moth.vz), 0));
      if (moth.rest > 0 && moth.wall) {
        // An der Wand: Kopf nach oben, Rücken ins Freie
        const [dx, dz] = moth.wall;
        const back = _light.set(dx, 0, dz);
        _still.setFromRotationMatrix(_basis.makeBasis(_at.crossVectors(back, UP), back, UP));
        _turn.slerp(_still, moth.rest);
      }
      const [lx, ly, lz] = thing.lamp.position;
      _light.set(lx - moth.x, ly - moth.y, lz - moth.z).normalize();
      _at.set(moth.x, moth.y, moth.z);
      this.show(slot, moth.kind, shown * amount, moth.flap, moth.rest * 0.75, _light, moth.rest < 1);
    });
  }

  /** Lage und Drehung stehen in `_at` und `_turn`. */
  private show(slot: number, kind: number, shown: number, flap: number, sweep: number, light: THREE.Vector3, flying: boolean): void {
    const pose: Pose = { position: _at, turn: _turn, size: halfSpan(kind) * shown, kind, flap, sweep, light, flying };
    this.wings.set(slot, pose);
  }

  private threat({ motion: { position: { x, y, z }, speed } }: CatPlayer): Threat {
    return { x, y: y + 0.15, z, speed };
  }

  private meadow(random: () => number): Meadow {
    const { spots, app: { ground, colliders } } = this;
    return {
      random,
      green: (x, z) => (spots.dry(x, z) ? spots.green(x, z) : null),
      floor: (x, z) => ground.heightAt(x, z),
      seat: (x, z) => {
        // Sie sonnen sich auf Pflaster, kurzem Rasen, Mauern und Bänken, nicht auf Halmen, die nachgeben.
        const y = ground.heightAt(x, z);
        const [top] = colliders.surfacesBelow(x, z, y + 1.6, y + 0.1);
        if (top) return top.normal.y > 0.9 ? top.y : null;
        const kind = spots.kind(x, z);
        return (kind === 'hard' || kind === 'lawn') && spots.dry(x, z) && spots.clear(x, z, 0.1) ? y + (kind === 'lawn' ? 0.035 : 0) : null;
      },
      blocked: (x, y, z) => colliders.overlaps(_at.set(x, y, z), 0.12) || spots.overgrown(x, z),
    };
  }
}
