import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cos, float, Fn, fract, mix, modelWorldMatrix, positionGeometry, sin, transformNormalToView, vec3, vec4,
} from 'three/tsl';
import type { CellPart, LayerFactory } from '../world/layer.ts';
import { distanceToLine, reedBelts, type ReedBelt } from '../world/survey.ts';
import { sampleTerrain } from '../world/terrain.ts';
import { inLake, watersNear, type Lake } from '../water/waters.ts';
import { drift, generator, mixed } from './drift.ts';
import { catPush, clearCamera } from './near-cat.ts';
import { groundTextures, type GroundTextures } from './textures.ts';
import { still, windAt, windBefore } from './wind.ts';

/**
 * Schilf an Ufern. Wo es steht, sagt der Bestandsplan (`reed`). Ein Büschel ist ein Netz aus einzelnen
 * Halmen mit langen Blättern und Rispen; ein Teil der Halme ist vom Vorjahr und strohfarben.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Höhe des Netzes in Metern, die Lagen strecken es auf das gemessene Maß */
const TALL = 2;
/** Abstand der Büschel und Halbmesser eines Büschels in Metern */
const GAP = 0.46;
const SPREAD = 0.36;
/** Je Stufe: Reichweite, Halme je Büschel, Blätter je Halm, Teilstücke je Blatt, Breite und Fäden der Rispe */
const LEVELS = [
  { until: 9, stalks: 9, leaves: 9, steps: 4, wide: 1, strands: 12 },
  { until: 40, stalks: 9, leaves: 7, steps: 2, wide: 1.2, strands: 5 },
  { until: 260, stalks: 5, leaves: 5, steps: 2, wide: 2, strands: 3 },
] as const;
/** Linear: Halm und Blatt im Sommer, vom Vorjahr, Rispe */
const COLOR = { green: [0.085, 0.135, 0.032], dry: [0.42, 0.33, 0.165], plume: [0.23, 0.18, 0.105], oldPlume: [0.5, 0.42, 0.26] } as const;
/** Anteil der Halme vom Vorjahr */
const OLD = 0.42;

export interface ReedMesh {
  position: number[];
  normal: number[];
  color: number[];
  index: number[];
}

/** Baut ein Büschel, gleich für jeden Aufruf. */
export function reedClump({ stalks, leaves, steps, wide, strands }: (typeof LEVELS)[number]): ReedMesh {
  const mesh: ReedMesh = { position: [], normal: [], color: [], index: [] };
  const random = generator(4711);
  const between = (a: number, b: number) => a + (b - a) * random();
  const point = new THREE.Vector3(), along = new THREE.Vector3(), side = new THREE.Vector3(), face = new THREE.Vector3(), step = new THREE.Vector3();

  /** Band ab `foot`, das sich von `lean` um `bend` neigt (0 senkrecht) und nach `profile` breit ist */
  const ribbon = (foot: THREE.Vector3, yaw: number, lean: number, bend: number, length: number, count: number, width: (t: number) => number, color: (t: number) => readonly number[]): void => {
    const start = mesh.position.length / 3;
    point.copy(foot);
    side.set(-Math.sin(yaw), 0, Math.cos(yaw));
    for (let i = 0; i <= count; i++) {
      const t = i / count, angle = lean + bend * t;
      along.set(Math.cos(yaw) * Math.sin(angle), Math.cos(angle), Math.sin(yaw) * Math.sin(angle));
      face.crossVectors(along, side).negate();
      if (face.y < 0) face.negate();
      face.y += 0.35;
      face.normalize();
      const last = i === count;
      for (const s of last ? [0] : [-1, 1]) {
        const half = (width(t) / 2) * s;
        mesh.position.push(point.x + side.x * half, point.y, point.z + side.z * half);
        // Quer leicht gewölbt, sonst glänzt jedes Blatt als eine Fläche.
        step.copy(face).addScaledVector(side, s * 0.45).normalize();
        mesh.normal.push(step.x, step.y, step.z);
        mesh.color.push(...color(t));
      }
      if (last) mesh.index.push(start + i * 2 - 2, start + i * 2 - 1, start + i * 2);
      else if (i > 0) mesh.index.push(start + i * 2 - 2, start + i * 2 - 1, start + i * 2, start + i * 2 - 1, start + i * 2 + 1, start + i * 2);
      point.addScaledVector(along, length / count);
    }
  };

  const foot = new THREE.Vector3(), at = new THREE.Vector3();
  for (let k = 0; k < stalks; k++) {
    const old = fractionOf(k * 0.6180339887) < OLD;
    const turn = k * 2.39996 + between(-0.4, 0.4), out = Math.sqrt((k + 0.5) / stalks) * SPREAD;
    foot.set(Math.cos(turn) * out, 0, Math.sin(turn) * out);
    const height = TALL * between(0.72, 1) * (old ? 0.92 : 1);
    const yaw = between(0, Math.PI * 2), lean = between(0.01, old ? 0.16 : 0.07);
    const tone = between(0.78, 1.2);
    const shades = (base: readonly number[], amount: number) => base.map((v) => v * tone * amount);
    const body = old ? COLOR.dry : COLOR.green;
    /** Unten im Bestand kommt wenig Licht an. */
    const lit = (y: number) => 0.35 + 0.65 * Math.min(y / (TALL * 0.55), 1);
    const reach = (t: number) => at.copy(foot).add(step.set(Math.cos(yaw) * Math.sin(lean), Math.cos(lean), Math.sin(yaw) * Math.sin(lean)).multiplyScalar(height * t));
    // Halm: zwei Bänder über Kreuz, damit er von jeder Seite gleich dick ist
    for (const cross of steps > 2 ? [0, Math.PI / 2] : [0]) {
      const across = yaw + cross;
      const start = mesh.position.length / 3;
      for (const t of [0, 0.5, 0.97]) {
        const p = reach(t);
        for (const s of [-1, 1]) {
          const half = 0.0045 * wide * (1 - 0.55 * t) * s;
          mesh.position.push(p.x - Math.sin(across) * half, p.y, p.z + Math.cos(across) * half);
          mesh.normal.push(-Math.sin(across) * s * 0.7 + Math.cos(across) * 0.6, 0.3, Math.cos(across) * s * 0.7 + Math.sin(across) * 0.6);
          mesh.color.push(...shades(old ? COLOR.dry : [0.16, 0.18, 0.06], lit(p.y)));
        }
      }
      for (const row of [0, 2]) mesh.index.push(...[0, 1, 2, 1, 3, 2].map((i) => start + row + i));
    }
    // Blätter wechselständig, sie drehen sich mit dem Wind auf eine Seite
    for (let i = 0; i < leaves; i++) {
      const t = 0.24 + (0.68 * (i + between(0, 0.6))) / leaves;
      // Vom Vorjahr hängt nur noch jedes zweite Blatt.
      const kept = !old || i % 2 === 0;
      const heading = (i % 2 ? 0 : Math.PI) + turn + between(-0.7, 0.7), length = between(0.34, 0.56) * (1 - 0.35 * Math.abs(t - 0.6));
      const width = between(0.018, 0.03) * wide, up = between(0.35, 0.7), bend = between(0.7, old ? 2.1 : 1.5), shade = between(0.8, 1.2);
      if (kept) {
        const p = reach(t).clone();
        ribbon(p, heading, up, bend, length, steps, (s) => width * Math.min(1, 0.55 + s * 2) * (1 - s * s * 0.75), (s) => shades(body, shade * lit(p.y) * (1 + 0.25 * s)));
      }
    }
    // Rispe: Fäden, die nach einer Seite überhängen
    if (k % 3 === 2 && !old) continue;
    const plume = old ? COLOR.oldPlume : COLOR.plume;
    for (let i = 0; i < strands; i++) {
      const p = reach(0.86 + (0.13 * i) / strands).clone();
      ribbon(p, yaw + between(-1.1, 1.1), between(0.1, 0.55), between(0.5, 1.2), between(0.13, 0.22), 2,
        (s) => (0.014 + 0.05 / strands) * wide * (0.5 + s), () => shades(plume, between(0.8, 1.15)));
    }
  }
  return mesh;
}
const fractionOf = (v: number): number => v - Math.floor(v);

/** Ein Büschel: x, y, z, Drehung, Streckung in die Höhe, Zufall */
export const REED_STRIDE = 6;

/**
 * Büschel eines Schilfgürtels in einem Ausschnitt. Der Rand ist ausgefranst. Im Wasser stehen die Halme auf dem
 * Grund und ragen so weit über den Spiegel wie an Land über den Boden.
 */
export function reedsOf({ line, w, h }: ReedBelt, lakes: readonly Lake[], contains: (x: number, z: number) => boolean, heightAt: (x: number, z: number) => number): number[] {
  const [xs, zs] = [line.map(([x]) => x), line.map(([, z]) => z)];
  const cell = (v: number) => Math.floor(v / GAP);
  const found: number[] = [];
  for (let row = cell(Math.min(...zs) - w); row <= cell(Math.max(...zs) + w); row++) {
    for (let column = cell(Math.min(...xs) - w); column <= cell(Math.max(...xs) + w); column++) {
      const random = generator(mixed(column, row) ^ 90210);
      const x = (column + random()) * GAP, z = (row + random()) * GAP;
      if (!contains(x, z)) continue;
      const inward = (w / 2) * (0.72 + 0.4 * drift(x, z, 1.7)) - distanceToLine(x, z, line);
      if (inward < 0 || random() > 0.45 + inward * 0.9) continue;
      const ground = heightAt(x, z);
      const lake = lakes.find((own) => own.level > ground && inLake(own, x, z));
      const surface = lake ? lake.level : ground;
      const tall = h * (0.8 + 0.3 * drift(x + 50, z, 2.6)) * (0.9 + 0.2 * random()) * (0.75 + 0.25 * Math.min(inward / 0.8, 1));
      found.push(x, ground - 0.03, z, random() * Math.PI * 2, (surface - ground + 0.03 + tall) / TALL, random());
    }
  }
  return found;
}

function reedMaterial(textures: GroundTextures): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6, metalness: 0 });
  material.specularIntensity = 0.4;
  const normal = vec3(0, 1, 0).toVarying('vReedNormal') as N;
  const tint = vec3(1).toVarying('vReedTint') as N;
  const turned = (v: N, angle: N): N => vec3(v.x.mul(cos(angle)).sub(v.z.mul(sin(angle))), v.y, v.x.mul(sin(angle)).add(v.z.mul(cos(angle))));
  material.positionNode = Fn(() => {
    const place = attribute('place', 'vec4') as N;
    const form = attribute('form', 'vec2') as N;
    /** Zellen sind nur verschoben, in Weltmetern rechnen Wind und Katze. */
    const root = (modelWorldMatrix as N).mul(vec4(place.xyz, 1)).xyz.toVar();
    const local = turned(positionGeometry.mul(vec3(1, form.x, 1)), place.w).toVar();
    const up = positionGeometry.y.div(TALL).toVar();
    const limber = up.mul(up).mul(positionGeometry.y).mul(form.x).toVar();
    const wind = windAt(textures, root.xz) as N;
    const own = windAt(textures, root.xz.add(positionGeometry.xz.mul(3)).add(up)) as N;
    const push = catPush(root).toVar();
    const sway = wind.mul(0.32).add(own.mul(0.16)).toVar();
    const bend = sway.mul(limber).add(push.xy.mul(0.3).mul(up));
    const clear = clearCamera(root).toVar();
    local.addAssign(vec3(bend.x, bend.length().mul(-0.25), bend.y));
    normal.assign(turned(attribute('normal', 'vec3') as N, place.w).add(vec3(wind.x, 0.25, wind.y)));
    const each = fract(form.y.mul(vec3(1, 7.3, 17.9))) as N;
    tint.assign((attribute('color', 'vec3') as N).mul(mix(vec3(0.82), vec3(1.2, 1.12, 1.05), each)));
    const back = windBefore(textures, root.xz, wind, root.sub(cameraPosition).length()).mul(0.32).mul(limber).mul(clear);
    return still(place.xyz.add(local.mul(vec3(1, clear, 1))), vec3(back.x, 0, back.y));
  })();
  material.normalNode = transformNormalToView(normal.normalize());
  material.colorNode = tint;
  material.thicknessColorNode = tint.mul(vec3(1.25, 1.15, 0.6));
  material.thicknessDistortionNode = float(0.3);
  material.thicknessAmbientNode = float(0.1);
  material.thicknessAttenuationNode = float(0.6);
  material.thicknessPowerNode = float(2.5);
  material.thicknessScaleNode = float(1.8);
  return material;
}

const CELL = 62.5;
/** Kantenlänge der Felder, die ihre Stufe einzeln wählen */
const PATCH = 6.25;

export const reeds: LayerFactory = async (app, world) => {
  const material = reedMaterial(await groundTextures());
  const clumps = LEVELS.map((level) => {
    const { position, normal, color, index } = reedClump(level);
    return {
      position: new THREE.Float32BufferAttribute(position, 3), normal: new THREE.Float32BufferAttribute(normal, 3),
      color: new THREE.Float32BufferAttribute(color, 3), index: new THREE.Uint16BufferAttribute(index, 1),
    };
  });
  const reach = LEVELS.at(-1)!.until;
  return {
    id: 'schilf',
    cellSize: CELL,
    levels: [{ until: reach }],
    build(cell): CellPart | null {
      const near = reedBelts.filter(({ line, w }) => line.some(([x, z]) => Math.abs(x - cell.x - CELL / 2) < CELL + w && Math.abs(z - cell.z - CELL / 2) < CELL + w));
      if (near.length === 0) return null;
      const { heights } = world.tile(cell.entry);
      const { lakes } = watersNear(cell.entry);
      const patches = new Map<string, number[]>();
      for (const belt of near) {
        const found = reedsOf(belt, lakes, (x, z) => cell.contains(x, z), (x, z) => sampleTerrain(heights, cell.entry, x, z));
        for (let i = 0; i < found.length; i += REED_STRIDE) {
          const key = `${Math.floor((found[i]! - cell.x) / PATCH)},${Math.floor((found[i + 2]! - cell.z) / PATCH)}`;
          (patches.get(key) ?? patches.set(key, []).get(key)!).push(...found.slice(i, i + REED_STRIDE));
        }
      }
      if (patches.size === 0) return null;
      const object = new THREE.Group();
      object.name = 'Schilf';
      const drawn = [...patches.values()].map((found) => patchOf(found, cell.x, cell.z));
      for (const { meshes } of drawn) object.add(...meshes);
      const show = () => {
        for (const { meshes, box } of drawn) {
          const away = box.distanceToPoint(app.camera.position);
          const level = LEVELS.findIndex(({ until }) => away < until);
          meshes.forEach((mesh, i) => (mesh.visible = i === level));
        }
      };
      show();
      return {
        object,
        update: show,
        dispose() {
          for (const { meshes } of drawn) {
            for (const { geometry } of meshes) {
              // Die Ecken teilen sich alle Zellen.
              geometry.setIndex(null);
              for (const name of ['position', 'normal', 'color']) geometry.deleteAttribute(name);
              geometry.dispose();
            }
          }
        },
      };
    },
    dispose() {
      material.dispose();
    },
  };

  /** Ein Feld Schilf: je Stufe ein Netz mit denselben Lagen, dazu der Kasten in Weltmetern */
  function patchOf(found: readonly number[], left: number, top: number): { meshes: THREE.Mesh[]; box: THREE.Box3 } {
    const count = found.length / REED_STRIDE;
    const places = new Float32Array(count * 4), forms = new Float32Array(count * 2);
    const bounds = new THREE.Box3(), corner = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const [x, y, z, yaw, stretch, luck] = found.slice(i * REED_STRIDE, (i + 1) * REED_STRIDE) as [number, number, number, number, number, number];
      places.set([x - left, y, z - top, yaw], i * 4);
      forms.set([stretch, luck], i * 2);
      bounds.expandByPoint(corner.set(x - left, y, z - top)).expandByPoint(corner.setY(y + TALL * stretch));
    }
    bounds.expandByScalar(1);
    const place = new THREE.InstancedBufferAttribute(places, 4), form = new THREE.InstancedBufferAttribute(forms, 2);
    const meshes = clumps.map(({ index, ...corners }) => {
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setIndex(index);
      for (const [name, own] of Object.entries({ ...corners, place, form })) geometry.setAttribute(name, own);
      geometry.instanceCount = count;
      geometry.boundingBox = bounds;
      geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
    return { meshes, box: bounds.clone().translate(new THREE.Vector3(left, 0, top)) };
  }
};
