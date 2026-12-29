import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, float, positionGeometry, select, smoothstep, varying, vec3, vec4 } from 'three/tsl';
import type { App } from '../core/app.ts';
import type { Falling } from '../weather/falling.ts';
import { GUTTER_SIZE } from './format.ts';
import { ROOFS } from './level.ts';

/** Abstand der Stellen, an denen eine Rinne tropft, in m. Es sind immer dieselben. */
const SPACING = { least: 0.35, most: 1.9 };
/** Sekunden, die ein Tropfen an der Kante wächst, bis er fällt */
const HANGING = 0.7;
const GRAVITY = 9.81;
/** Schneller fällt ein dicker Tropfen nicht, in m/s. */
const FASTEST = 8.5;
/** Halbmesser in m, Belichtungszeit für die Länge der Striche in s */
const DROP = { size: 0.0026, shutter: 0.016, alpha: 0.95 };
const SPRAY = { least: 3, most: 6, size: 0.0014, up: 1.5, out: 0.75 };
/** Tiefer als hier (m) unter der Rinne sucht niemand den Boden. */
const DEEPEST = 25;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Eine Stelle, an der es tropft */
export interface Spout {
  x: number;
  y: number;
  z: number;
  /** eigener Takt, 0,5 bis 2,5 mal die mittlere Pause */
  pace: number;
  /** Sekunden bis zum nächsten Tropfen */
  wait: number;
  floor: number | null;
}

const hash = (n: number): number => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Tropfstellen aller Rinnen in der Nähe. Was es schon gab, behält seinen Takt. */
export function spoutsNear(gutters: Float32Array, x: number, z: number, reach: number, known: ReadonlyMap<string, Spout> = new Map()): Map<string, Spout> {
  const found = new Map<string, Spout>();
  for (let i = 0; i < gutters.length; i += GUTTER_SIZE) {
    const [ax, az, bx, bz, y] = [gutters[i]!, gutters[i + 1]!, gutters[i + 2]!, gutters[i + 3]!, gutters[i + 4]!];
    if (Math.min(ax, bx) > x + reach || Math.max(ax, bx) < x - reach || Math.min(az, bz) > z + reach || Math.max(az, bz) < z - reach) continue;
    const long = Math.hypot(bx - ax, bz - az);
    let at = 0.05 + hash(i) * 0.6;
    for (let k = 0; at < long; k++) {
      const [px, pz] = [ax + ((bx - ax) * at) / long, az + ((bz - az) * at) / long];
      if (Math.hypot(px - x, pz - z) < reach) {
        const id = `${i}:${k}`;
        const pace = 0.5 + 2 * hash(i + k * 3.7);
        found.set(id, known.get(id) ?? { x: px, y, z: pz, pace, wait: hash(i * 1.3 + k) * pace, floor: null });
      }
      at += SPACING.least + (SPACING.most - SPACING.least) * hash(i * 0.7 + k * 5.3);
    }
  }
  return found;
}

/** Tropfen von Dachrinnen: Sie wachsen an der Kante, fallen und zerspringen. Gerechnet auf der CPU, gezeichnet mit dem Regen. */
export class Drips {
  private readonly app: App;
  private readonly gutters: Float32Array;
  private readonly random: () => number;
  private readonly mesh: THREE.Mesh;
  /** Ort und Halbmesser | Geschwindigkeit in m/s */
  private readonly places = new THREE.InstancedBufferAttribute(new Float32Array(ROOFS.drops * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly ways = new THREE.InstancedBufferAttribute(new Float32Array(ROOFS.drops * 4), 4).setUsage(THREE.DynamicDrawUsage);
  /** Tropfen in der Luft; `hang` zählt herunter, solange er an der Rinne hängt. */
  private flying: { x: number; y: number; z: number; vx: number; vy: number; vz: number; floor: number; size: number; hang: number; spray: boolean }[] = [];
  private spouts = new Map<string, Spout>();

  constructor(app: App, falling: Falling, gutters: Float32Array, random: () => number) {
    this.app = app;
    this.gutters = gutters;
    this.random = random;
    this.mesh = falling.particles('Tropfen', ROOFS.drops, this.material(falling));
    this.mesh.geometry.setAttribute('place', this.places);
    this.mesh.geometry.setAttribute('way', this.ways);
    this.mesh.visible = false;
    falling.join(this.mesh);
  }

  /** Sucht die Stellen in der Nähe neu. */
  look(x: number, z: number): void {
    this.spouts = spoutsNear(this.gutters, x, z, ROOFS.near, this.spouts);
  }

  forget(): void {
    this.flying = [];
    this.spouts.clear();
  }

  /** `pause`: mittlere Zeit zwischen zwei Tropfen an einer Stelle in s */
  update(dt: number, pause: number): void {
    if (pause < Infinity) for (const spout of this.spouts.values()) this.release(spout, dt, pause);
    this.fall(dt);
    const { flying, places, ways } = this;
    this.mesh.visible = flying.length > 0;
    if (!flying.length) return;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = flying.length;
    flying.forEach(({ x, y, z, vx, vy, vz, size, hang }, i) => {
      places.setXYZW(i, x, y, z, hang > 0 ? size * (1 - hang / HANGING) ** 0.5 : size);
      ways.setXYZW(i, vx, vy, vz, 0);
    });
    places.needsUpdate = ways.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  private release(spout: Spout, dt: number, pause: number): void {
    // Lässt der Regen nach, wird die nächste Pause länger, die laufende bleibt.
    if ((spout.wait -= dt) > 0) return;
    spout.wait = pause * spout.pace * (0.75 + 0.5 * this.random());
    if (this.flying.length >= ROOFS.drops - SPRAY.most) return;
    const { x, y, z } = spout;
    spout.floor ??= this.floorBelow(x, y, z);
    if (spout.floor > y - 0.3) return;
    this.flying.push({ x, y: y - DROP.size, z, vx: 0, vy: 0, vz: 0, floor: spout.floor, size: DROP.size * (0.8 + 0.4 * this.random()), hang: HANGING, spray: false });
  }

  private floorBelow(x: number, y: number, z: number): number {
    const { ground, colliders } = this.app;
    const [solid] = colliders.surfacesBelow(x, z, y - 0.2, y - DEEPEST);
    return Math.max(ground.heightAt(x, z), solid?.y ?? -Infinity);
  }

  private fall(dt: number): void {
    const { random } = this;
    const left: typeof this.flying = [];
    for (const drop of this.flying) {
      if (drop.hang > 0) drop.hang -= dt;
      else {
        drop.vy = Math.max(-FASTEST, drop.vy - GRAVITY * dt);
        drop.x += drop.vx * dt;
        drop.y += drop.vy * dt;
        drop.z += drop.vz * dt;
      }
      if (drop.y > drop.floor) {
        left.push(drop);
        continue;
      }
      if (drop.spray) continue;
      const count = SPRAY.least + Math.floor(random() * (SPRAY.most - SPRAY.least + 1));
      for (let i = 0; i < count && left.length < ROOFS.drops - 1; i++) {
        const angle = random() * Math.PI * 2;
        const out = SPRAY.out * (0.3 + 0.7 * random());
        const vy = SPRAY.up * (0.4 + 0.6 * random());
        left.push({ x: drop.x, y: drop.floor + 0.003, z: drop.z, vx: Math.cos(angle) * out, vy, vz: Math.sin(angle) * out, floor: drop.floor, size: SPRAY.size * (0.6 + 0.7 * random()), hang: 0, spray: true });
      }
    }
    this.flying = left.slice(0, ROOFS.drops);
  }

  private material(falling: Falling): THREE.NodeMaterial {
    const material = falling.material('Tropfen');
    const shade = vec4(0).toVarying('vDrip') as N;
    material.positionNode = Fn((): N => {
      const place = (attribute('place', 'vec4') as N).toVar();
      const move = (attribute('way', 'vec4') as N).xyz.mul(DROP.shutter * 0.5).toVar();
      const way = place.xyz.sub(cameraPosition).toVar();
      const distance = way.length().toVar();
      const width = falling.pixel(distance).mul(0.6).max(place.w).toVar();
      const long = move.length().toVar();
      const along = select(long.greaterThan(1e-4), move.div(long.max(1e-4)), vec3(0, 1, 0)).toVar();
      const side = along.cross(way.div(distance)).normalize();
      const alpha = place.w.div(width).pow(0.7).mul(DROP.alpha).mul(smoothstep(ROOFS.near + 1, ROOFS.near * 0.7, distance)).mul(smoothstep(0.1, 0.3, distance));
      // Wasser wirft vor allem Licht von hinten in die Kamera.
      shade.assign(vec4((falling.light(place.xyz, 5) as N).mul(0.95), alpha));
      return place.xyz.add(side.mul((positionGeometry as N).x.mul(width))).add(along.mul((positionGeometry as N).y.mul(long.add(width))));
    })();
    const across = varying((positionGeometry as N).xy) as N;
    const soft = float(1).sub(across.x.mul(across.x)).mul(float(1).sub(across.y.mul(across.y))).mul(1.5).min(1);
    material.colorNode = vec4(shade.rgb, shade.a.mul(soft).mul(falling.visible()));
    return material;
  }
}
