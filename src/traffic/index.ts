import * as THREE from 'three/webgpu';
import type { CatPlayer } from '../cat/player.ts';
import type { App, System } from '../core/app.ts';
import { quality } from '../core/quality.ts';
import { setDriving } from '../effects/grounding.ts';
import type { LampField } from '../night/lamps.ts';
import { sharedProps } from '../props/shared.ts';
import { propSolids } from '../props/solids.ts';
import { CAR_SHADOWS } from '../sky/sun-shadow.ts';
import { CarFactory, KINDS, type CarBody, type CarKind } from './car-model.ts';
import { Traffic, type Car, type Pedestrian } from './drive.ts';
import type { LaneFile } from './format.ts';
import { CarLights } from './lights.ts';
import { heightOn, Network, type Spot } from './network.ts';

/** Autos zugleich unterwegs: am Tag, abends und tief in der Nacht. Beschreibung: docs/verkehr.md */
const COUNT = { day: 12, evening: 9, night: 3 };
/** Weiter (m) zeichnet es keine Autos, und bis hier wirft eines einen eigenen Schatten. */
const VISIBLE = 420 * quality.detail;
const SHADE = 130;
/** In diesem Umkreis (m) um die Katze sind Autos fest. */
const SOLID = 22;
/** Weiter (m) ist die Kamera nur ohne die Katze weg, etwa beim Rundflug. */
const AWAY = 45;
/** Ab dieser Bewegung zieht der feste Körper nach (m). */
const MOVED = 0.02;

export interface Driven { car: Car; body: CarBody }

const spot: Spot = { x: 0, z: 0, hx: 0, hz: 0 };
const place = new THREE.Matrix4();
const sphere = new THREE.Sphere(new THREE.Vector3(), 4);
const frustum = new THREE.Frustum();
const view = new THREE.Matrix4();

/** Fahrende Autos: sucht sich ihren Weg über public/traffic/lanes.json und hält für die Katze an. */
export class TrafficSystem implements System {
  readonly traffic: Traffic;
  /** Vom nächsten zum fernsten */
  readonly near: Driven[] = [];
  /** 0 am Tag bis 1 in der Nacht, und die Uhrzeit */
  sky: { readonly dark: number; readonly clock: { readonly hour: number } } | null = null;
  onHonk: (car: Driven) => void = () => {};
  /** So oft wurde die Katze bisher angehupt. */
  honks = 0;
  private readonly app: App;
  private readonly player: CatPlayer | null;
  private readonly network: Network;
  private readonly factory: CarFactory;
  private readonly lights: CarLights;
  private readonly random: () => number;
  private readonly bodies = new Map<Car, CarBody>();
  private readonly solids = new Map<Car, { ids: string[]; x: number; z: number }>();
  private readonly shapes = new Map<CarKind, readonly { geometry: THREE.BufferGeometry; climbable: boolean; blocksCamera: boolean }[]>();
  private readonly lastYaw = new Map<Car, number>();
  private readonly cat = { x: NaN, z: NaN };

  static async create(app: App, player: CatPlayer | null, lamps: LampField | null, random = Math.random): Promise<TrafficSystem> {
    const [response, [kit, materials]] = await Promise.all([fetch(`${import.meta.env.BASE_URL}traffic/lanes.json`), sharedProps()]);
    if (!response.ok) throw new Error(`traffic/lanes.json: ${response.status}`);
    return new TrafficSystem(app, player, new Network(await response.json() as LaneFile), new CarFactory(kit, materials), lamps, random);
  }

  private constructor(app: App, player: CatPlayer | null, network: Network, factory: CarFactory, lamps: LampField | null, random: () => number) {
    this.app = app;
    this.player = player;
    this.network = network;
    this.factory = factory;
    this.random = random;
    this.lights = new CarLights(lamps?.beams ?? null);
    this.traffic = new Traffic(network, { random, builds: KINDS.map(({ build, share }) => ({ build, share })) });
    this.traffic.onGone = (car) => this.forget(car);
    this.traffic.onHonk = (car) => {
      this.honks++;
      const body = this.bodies.get(car);
      if (body) this.onHonk({ car, body });
    };
    app.scene.add(factory.group, this.lights.mesh);
  }

  /** Für tools/traffic/look.ts */
  forChecks() {
    return { traffic: this.traffic, lanes: this.network.lanes, kinds: KINDS };
  }

  update(dt: number): void {
    const { app, traffic, near, bodies } = this;
    const { camera } = app;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    const cat = this.pedestrian(dt);
    traffic.update(dt, camera.position, this.count(), cat, (x, z) => {
      sphere.center.set(x, app.ground.heightAt(x, z) + 1, z);
      return frustum.intersectsSphere(sphere);
    });
    near.length = 0;
    for (const car of traffic.cars) {
      let body = bodies.get(car);
      if (!body) {
        body = this.factory.take(KINDS.find(({ build }) => build === car.build)!, this.random);
        bodies.set(car, body);
      }
      this.pose(dt, car, body);
      near.push({ car, body });
    }
    const far = ({ body: { center } }: Driven) => center.distanceTo(camera.position);
    near.sort((a, b) => far(a) - far(b));
    for (const each of near) {
      const distance = far(each);
      each.body.show(distance < VISIBLE);
      each.body.level(distance);
      this.solidify(each, cat);
    }
    app.driving = near.filter((each) => far(each) < SHADE).slice(0, CAR_SHADOWS).map(({ body }) => body);
    // Ohne Kachel in der Schattenkarte bleibt nur das Dunkel darunter.
    near.forEach(({ body }, i) => (body.caster.visible = i < app.driving.length && body.object.visible));
    setDriving(near.filter(({ body }) => body.object.visible).map(({ body }) => body));
    this.lights.update(dt, near.filter(({ body }) => body.object.visible), camera, this.sky?.dark ?? 0);
  }

  dispose(): void {
    for (const car of [...this.traffic.cars]) this.traffic.remove(car);
    this.app.driving = [];
    setDriving([]);
    this.app.scene.remove(this.factory.group, this.lights.mesh);
    this.factory.dispose();
    this.lights.dispose();
    for (const list of this.shapes.values()) for (const { geometry } of list) geometry.dispose();
  }

  private count(): number {
    const { sky } = this;
    if (!sky) return COUNT.day;
    const { hour } = sky.clock;
    if (hour >= 23 || hour < 5) return COUNT.night;
    return sky.dark > 0.3 || hour >= 20.5 ? COUNT.evening : COUNT.day;
  }

  /** Wo die Katze ist und wohin sie läuft */
  private pedestrian(dt: number): Pedestrian | null {
    const { player, cat, app } = this;
    if (!player) return null;
    const { x, y, z } = player.motion.position;
    // Fliegt die Kamera davon, spielt die Katze gerade nicht mit.
    if (Math.hypot(x - app.camera.position.x, z - app.camera.position.z) > AWAY) return null;
    // Ein Sprung an eine andere Stelle ist kein Tempo.
    const moved = dt > 0 && Math.hypot(x - cat.x, z - cat.z) < 1.5;
    const [vx, vz] = moved ? [(x - cat.x) / dt, (z - cat.z) / dt] : [0, 0];
    cat.x = x;
    cat.z = z;
    return { x, z, vx, vz, height: y - app.ground.heightAt(x, z) };
  }

  private pose(dt: number, car: Car, body: CarBody): void {
    const heightAt = (x: number, z: number) => this.app.ground.heightAt(x, z);
    const under = (offset: number) => {
      const { lane, s } = car.find(offset);
      return heightOn(this.network, lane, s, car.along(offset, spot), heightAt);
    };
    const [front, rear] = [under(car.build.front), under(car.build.rear)];
    // Querneigung nur dort, wo beide Seiten auf der Straße stehen
    const half = car.build.width / 2 - 0.15;
    const [cos, sin] = [Math.cos(car.yaw), Math.sin(car.yaw)];
    const side = (k: number) => heightAt(car.x + cos * half * k, car.z - sin * half * k);
    const bank = Math.atan2(side(1) - side(-1), 2 * half);
    const before = this.lastYaw.get(car) ?? car.yaw;
    this.lastYaw.set(car, car.yaw);
    const turn = Math.atan2(Math.sin(car.yaw - before), Math.cos(car.yaw - before));
    body.pose(dt, car, front, rear, Math.abs(bank) < 0.09 ? bank : 0, dt > 0 ? (car.speed * turn) / dt : 0);
  }

  private solidify({ car, body }: Driven, cat: Pedestrian | null): void {
    const { colliders } = this.app;
    const now = this.solids.get(car);
    const wanted = cat !== null && Math.hypot(cat.x - car.x, cat.z - car.z) < SOLID;
    if (now && wanted && Math.hypot(now.x - car.x, now.z - car.z) < MOVED) return;
    if (now) for (const id of now.ids) colliders.remove(id);
    this.solids.delete(car);
    if (!wanted) return;
    let shapes = this.shapes.get(body.kind);
    if (!shapes) {
      const model = { model: body.kind.name, x: 0, z: 0, yaw: 0, length: 1, scale: 1, color: null, span: 0 };
      this.shapes.set(body.kind, (shapes = propSolids('auto', [model], 0, 0, () => 0).map(({ geometry, climbable, blocksCamera }) => ({ geometry, climbable: climbable ?? false, blocksCamera: blocksCamera ?? true }))));
    }
    place.copy(body.object.matrixWorld);
    const ids = shapes.map(({ geometry, climbable }, i) => {
      const id = `auto-${car.id}-${i}`;
      // Fährt es noch, schöbe es die Kamera vor sich her.
      colliders.add(id, geometry, { matrix: place, climbable, blocksCamera: car.speed < 0.1, roams: true });
      return id;
    });
    this.solids.set(car, { ids, x: car.x, z: car.z });
  }

  private forget(car: Car): void {
    const solid = this.solids.get(car);
    if (solid) for (const id of solid.ids) this.app.colliders.remove(id);
    this.solids.delete(car);
    this.lastYaw.delete(car);
    const body = this.bodies.get(car);
    if (body) this.factory.give(body);
    this.bodies.delete(car);
  }
}
