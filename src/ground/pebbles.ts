import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, float, Fn, fract, int, max, min, mix, normalFlat, positionGeometry, select, smoothstep, texture, transformNormalToView, vec2, vec3, vec4,
} from 'three/tsl';
import type { App } from '../core/app.ts';
import { quality } from '../core/quality.ts';
import { fixedLevel } from '../core/textures.ts';
import { layerIndex, TEXTURE_MEAN, type GroundTextures, type Layer } from './textures.ts';
import { still } from './wind.ts';
import { YARD } from './yard-data.ts';

/**
 * Kies der Zufahrt in den ersten Metern um die Kamera als echte Steine. Eine Zelle voller Steine wiederholt
 * sich gedreht und gespiegelt. Wo und wie groß sie liegen, liest der Shader aus der Maske des Hofs,
 * die Farbe aus dem Bild darunter. Weiter weg übernimmt landMaterial in yard.ts.
 */
const CELL = 1;
const COUNT = { mac: 2700, hoch: 4600, max: 7000 }[quality.name];
/** Halbmesser in Metern: viele kleine, wenige große */
const SMALLEST = 0.0028;
const LARGEST = 0.0165;
/** Wie schnell die Steine in der Liste kleiner werden */
const FALL = 3;
/** So viele Meter je Meter Halbmesser ist ein Stein zu sehen */
const REACH = { per: 640 * quality.detail, low: 2.4 * quality.detail, high: 7 * quality.detail };
/** So viele Steine sind gebrochener Schotter mit ebenen Flächen, der Rest rundliche Kiesel */
const BROKEN = 0.3;
/** Modelle nach Größe: bis zu diesem Platz der Liste 80, 20 und 8 Dreiecke je Stein */
const MODELS = [Math.round(COUNT * 0.04), Math.round(COUNT * 0.33), COUNT] as const;
/** Zellen weiter weg als das lesen nur den Anfang der Liste. */
const STEPS = [0, 2.6, 3.4, 4.4, 5.6].map((from) => from * quality.detail);
/** So viele Zellen liegen höchstens in Reichweite */
const MOST_CELLS = (2 * Math.ceil(REACH.high / CELL) + 2) ** 2;
/** Höhen aus level.bin: Zehntelmillimeter, 0,1 m Abstand */
export const LEVEL_COUNT = YARD.size * 10 + 1;

/** Verkleinerung des Kiesbilds, die nur noch seine Farbe zeigt */
const PAINT_TEXELS = 256;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export const radiusAt = (rank: number): number => SMALLEST + (LARGEST - SMALLEST) * (1 - rank) ** FALL;
const endOf = (radius: number): number => Math.min(Math.max(radius * REACH.per, REACH.low), REACH.high);
/** Wie viele Steine der Liste in dieser Entfernung noch zu sehen sind */
export function pebblesAt(distance: number): number {
  let count = COUNT;
  while (count > 0 && endOf(radiusAt((count - 1) / COUNT)) < distance) count -= 10;
  return Math.max(count, 0);
}

function pebbleGeometry(): { attributes: Record<string, THREE.BufferAttribute>; index: THREE.BufferAttribute; ends: number[] } {
  let seed = 9;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shapes = [new THREE.IcosahedronGeometry(1, 1), new THREE.IcosahedronGeometry(1, 0), new THREE.OctahedronGeometry(1, 0)].map((solid) => {
    const ball = solid.getAttribute('position');
    const points: THREE.Vector3[] = [];
    const index: number[] = [];
    for (let i = 0; i < ball.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(ball, i);
      let k = points.findIndex((q) => q.distanceTo(p) < 1e-3);
      if (k < 0) k = points.push(p) - 1;
      index.push(k);
    }
    return { points, index };
  });
  const position: number[] = [], normal: number[] = [], stone: number[] = [], edge: number[] = [], index: number[] = [], ends: number[] = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3(), turn = new THREE.Quaternion(), euler = new THREE.Euler();
  for (let i = 0; i < COUNT; i++) {
    const { points, index: own } = shapes[MODELS.findIndex((end) => i < end)]!;
    const start = position.length / 3;
    const broken = random() < BROKEN;
    // Jeder anders verbeult: Kiesel rund, Schotter hoch und eckig
    const scale = new THREE.Vector3(0.85 + random() * 0.4, (broken ? 0.62 : 0.58) + random() * 0.3, (broken ? 0.6 : 0.75) + random() * 0.35);
    turn.setFromEuler(euler.set((random() - 0.5) * 0.7, random() * 6.283, (random() - 0.5) * 0.7));
    const x = (0.5 + i * 0.7548776662466927 + random() * 0.05) % 1, z = (0.5 + i * 0.5698402909980532 + random() * 0.05) % 1;
    const luck = random();
    for (const point of points) {
      const bump = broken ? 0.7 + random() * 0.45 : 0.88 + random() * 0.18;
      p.copy(point).multiplyScalar(bump).multiply(scale).applyQuaternion(turn);
      n.copy(point).divide(scale).normalize().applyQuaternion(turn);
      position.push(p.x, p.y, p.z);
      normal.push(n.x, n.y, n.z);
      stone.push(x, z, i / COUNT, luck);
      edge.push(broken ? 1 : 0);
    }
    for (const k of own) index.push(start + k);
    ends.push(index.length);
  }
  return {
    attributes: {
      position: new THREE.Float32BufferAttribute(position, 3), normal: new THREE.Float32BufferAttribute(normal, 3), stone: new THREE.Float32BufferAttribute(stone, 4), broken: new THREE.Float32BufferAttribute(edge, 1),
    },
    index: new THREE.Uint32BufferAttribute(index, 1),
    ends,
  };
}

export interface PebbleMatter { layer: Layer; size: number; color: readonly number[] }

function pebbleMaterial(ground: GroundTextures, mask: THREE.Texture, packed: THREE.Texture, level: THREE.Texture, matter: PebbleMatter): THREE.NodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const tint = vec3(0).toVarying('vPebbleTint') as N;
  const facing = vec3(0, 1, 0).toVarying('vPebbleNormal') as N;
  /** Wie sehr der Stein ebene Bruchflächen zeigt, in der Ferne nicht mehr */
  const flatness = float(0).toVarying('vPebbleFlat') as N;
  material.positionNode = Fn(() => {
    const cell = attribute('cell', 'vec2') as N;
    const own = attribute('stone', 'vec4') as N;
    const turn = fract(cell.dot(vec2(0.1271, 0.3117)).mul(vec2(43.758, 22.971))).toVar() as N;
    const flat = own.xy.sub(0.5);
    const swapped = select(turn.x.greaterThan(0.5), flat.yx, flat) as N;
    const side = vec2(select(turn.y.greaterThan(0.5), 1, -1), select(fract(turn.x.mul(7.3)).greaterThan(0.5), 1, -1));
    const at = cell.add(0.5).add(swapped.mul(side)).mul(CELL).toVar() as N;
    const plan = at.sub(vec2(YARD.x, YARD.z)).div(YARD.size).toVar() as N;
    const share = (texture(mask, plan) as N).level(0).toVar();
    const firm = smoothstep(0.25, 0.68, (texture(packed, plan) as N).level(0).r).toVar();
    const nest = (texture(ground.noise, at.div(1.9)) as N).level(0).r.mul(0.6).add((texture(ground.noise, at.div(7)) as N).level(0).g.mul(0.4)).toVar();
    const place = (texture(level, plan.mul(LEVEL_COUNT - 1).add(0.5).div(LEVEL_COUNT)) as N).level(0).r;

    const loose = firm.oneMinus().toVar();
    // Fein in der Spur, grob daneben und am Rand
    const wanted = float(1).sub(own.z).pow(FALL).mul(LARGEST - SMALLEST).add(SMALLEST).toVar();
    const radius = min(wanted, mix(float(0.0045), float(LARGEST), loose.mul(smoothstep(0.15, 0.75, nest).mul(0.8).add(0.2)))).toVar();
    const often = smoothstep(0.3, 0.75, share.a).mul(share.g.mul(0.5).oneMinus()).mul(mix(float(0.3), smoothstep(0.1, 0.8, nest).mul(0.5).add(0.58), loose));
    const shown = own.w.lessThan(often);
    const root = vec3(at.x, place, at.y).toVar();
    const distance = root.sub(cameraPosition).length();
    const end = radius.mul(REACH.per).clamp(REACH.low, REACH.high).toVar();
    const size = radius.mul(smoothstep(end, end.mul(0.7), distance)).toVar();

    // Dieselbe Farbe wie der gemalte Kies darunter, damit die Steine aus ihm herauswachsen und nicht darauf liegen
    const below = (texture(ground.color, at.div(matter.size)) as N).depth(int(layerIndex(matter.layer))).level(fixedLevel(ground.color, PAINT_TEXELS)).rgb.div(TEXTURE_MEAN);
    const luck = fract(own.w.mul(71.3).add(turn.x)).toVar();
    const paint = mix(below.mul(vec3(...matter.color)), vec3(0.4, 0.352, 0.27), 0.4)
      .mul(luck.mul(0.8).add(0.66)).mul(mix(vec3(1.04, 0.99, 0.9), vec3(0.96, 1, 1.05), fract(luck.mul(13.7))))
      .mul(mix(float(0.95), float(1.12), firm)).mul(share.b.mul(0.45).oneMinus());
    const n = attribute('normal', 'vec3') as N;
    // Unten, wo der Stein im Boden steckt, kommt kaum Himmel hin
    tint.assign(paint.mul(smoothstep(-0.3, 0.6, positionGeometry.y).mul(0.75).add(0.42)));
    // Weiter weg sieht man nur noch die Flanken; ein Haufen Steine wirkt dort aber so hell wie die Fläche.
    // Deshalb liegen sie dort flacher und heller.
    const afar = smoothstep(0.8, 3, distance).toVar();
    tint.mulAssign(afar.mul(0.42).add(1));
    flatness.assign((attribute('broken', 'float') as N).mul(afar.oneMinus()).mul(0.75));
    facing.assign(n.add(vec3(0, afar.mul(1.6).add(0.45), 0)));
    const lift = size.mul(mix(float(-0.2), float(0.25), fract(luck.mul(5.1))));
    return still(select(shown.and(size.greaterThan(0.0006)), root.add(positionGeometry.mul(size).mul(vec3(1, afar.mul(-0.55).add(1), 1))).add(vec3(0, lift, 0)), vec3(root.x, -1000, root.z)));
  })();
  material.colorNode = vec4(max(tint, vec3(0.01)), 1);
  material.normalNode = mix(transformNormalToView(facing.normalize()), normalFlat, flatness).normalize();
  return material;
}

export function createPebbles(app: App, ground: GroundTextures, mask: THREE.Texture, packed: THREE.Texture, levels: Int16Array, gravel: (x: number, z: number) => boolean, matter: PebbleMatter): { update(): void; dispose(): void } {
  const level = new THREE.DataTexture(Uint16Array.from(levels, (v) => THREE.DataUtils.toHalfFloat(v / 10000)), LEVEL_COUNT, LEVEL_COUNT, THREE.RedFormat, THREE.HalfFloatType);
  level.minFilter = level.magFilter = THREE.LinearFilter;
  level.unpackAlignment = 2;
  level.needsUpdate = true;
  const { attributes, index, ends } = pebbleGeometry();
  const material = pebbleMaterial(ground, mask, packed, level, matter);
  const group = new THREE.Group();
  group.name = 'Kies vor der Kamera';
  const meshes = STEPS.map((from) => {
    const geometry = new THREE.InstancedBufferGeometry();
    for (const [name, data] of Object.entries(attributes)) geometry.setAttribute(name, data);
    geometry.setIndex(index);
    geometry.setDrawRange(0, ends[Math.max(pebblesAt(from), 1) - 1]!);
    const cells = new THREE.InstancedBufferAttribute(new Float32Array(MOST_CELLS * 2), 2);
    cells.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('cell', cells);
    // Ohne diese Null zeichnet WebGPU unendlich viele Stücke.
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    group.add(mesh);
    return { mesh, cells };
  });
  app.scene.add(group);
  // Zellen ganz ohne Kies fallen gleich weg.
  const taken = new Uint8Array(YARD.size * YARD.size);
  for (let r = 0; r < YARD.size; r++) for (let c = 0; c < YARD.size; c++) {
    for (let k = 0; k < 9; k++) if (gravel(YARD.x + c + ((k % 3) + 0.5) / 3, YARD.z + r + (Math.floor(k / 3) + 0.5) / 3)) taken[r * YARD.size + c] = 1;
  }
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4(), box = new THREE.Box3();
  return {
    update() {
      const { camera } = app;
      const { x, y, z } = camera.position;
      const counts = STEPS.map(() => 0);
      if (x > YARD.x - REACH.high && z > YARD.z - REACH.high && x < YARD.x + YARD.size + REACH.high && z < YARD.z + YARD.size + REACH.high) {
        matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
        for (let r = Math.max(Math.floor(z - REACH.high) - YARD.z, 0); r < Math.min(z + REACH.high - YARD.z, YARD.size); r++) {
          for (let c = Math.max(Math.floor(x - REACH.high) - YARD.x, 0); c < Math.min(x + REACH.high - YARD.x, YARD.size); c++) {
            if (!taken[r * YARD.size + c]) continue;
            const ground = levels[(r * 10 + 5) * LEVEL_COUNT + c * 10 + 5]! / 10000;
            box.min.set(YARD.x + c - 0.03, ground - 0.2, YARD.z + r - 0.03);
            box.max.set(YARD.x + c + 1.03, ground + 0.2, YARD.z + r + 1.03);
            const distance = Math.hypot(Math.max(box.min.x - x, x - box.max.x, 0), Math.max(box.min.y - y, y - box.max.y, 0), Math.max(box.min.z - z, z - box.max.z, 0));
            if (distance > REACH.high || !frustum.intersectsBox(box)) continue;
            const step = STEPS.findLastIndex((from) => distance >= from);
            meshes[step]!.cells.setXY(counts[step]!++, YARD.x + c, YARD.z + r);
          }
        }
      }
      meshes.forEach(({ mesh, cells }, i) => {
        mesh.geometry.instanceCount = counts[i]!;
        mesh.visible = counts[i]! > 0;
        if (!counts[i]) return;
        cells.clearUpdateRanges();
        cells.addUpdateRange(0, counts[i]! * 2);
        cells.needsUpdate = true;
      });
    },
    dispose() {
      app.scene.remove(group);
      for (const { mesh } of meshes) mesh.geometry.dispose();
      material.dispose();
      level.dispose();
    },
  };
}
