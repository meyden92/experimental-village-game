import * as THREE from 'three/webgpu';
import { Fn, attribute, mix, normalLocal, positionGeometry, positionPrevious, uniform, varying, vec3, vec4 } from 'three/tsl';
import type { SystemFactory } from '../core/app.ts';
import places from './pylons.json';

/**
 * Hochspannungsleitungen: Gittermasten und Seile an ihren echten Orten, siehe tools/props/pylons.ts.
 * Sie bleiben immer geladen, denn über das flache Moos sieht man sie kilometerweit.
 *
 * Alles besteht aus dünnen Stäben. Der Shader hält jeden Stab so breit, dass das zeitliche
 * Glätten ihn auch in der Ferne noch trifft, sonst zerfiele er in Punkte.
 */
const DETAIL_DISTANCE = 450;
const DETAIL_HYSTERESIS = 30;
/** Weiter entfernte Masten werfen keinen sichtbaren Schatten mehr. */
const SHADOW_DISTANCE = 260;
/** Mindestbreite eines Stabs in Bildpunkten der Ausgabe */
const MIN_PIXELS = 1.15;
/** So weit hellt ein Stab auf, der breiter gezeichnet wird, als er ist: Himmel, der daneben durchschiene */
const THIN = { color: [0.42, 0.46, 0.5], amount: 0.55 } as const;
/** Verzinkter Stahl, Seil, Isolator, Beton: Rückstrahlwerte */
const COLOR = { steel: [0.3, 0.33, 0.32], cable: [0.16, 0.165, 0.17], glass: [0.12, 0.06, 0.04], concrete: [0.34, 0.33, 0.3] } as const;

/** Donaumast für 110 kV: Höhen in m und halbe Breiten des Schafts */
const SHAFT = [[0, 2.5], [4.6, 2.02], [8.6, 1.62], [12, 1.27], [14.8, 0.99], [17.1, 0.78], [19, 0.66], [20.3, 0.62], [21.9, 0.57], [23.5, 0.52], [24.7, 0.48], [28, 0.06]] as const;
const LEVEL = { lower: 6, upper: 9 };
/** Ausleger: Höhe, halbe Länge, Abstände der Seile von der Mitte */
const ARMS = [{ level: LEVEL.lower, half: 6.6, hang: [3.7, 6.4] }, { level: LEVEL.upper, half: 4.7, hang: [4.5] }] as const;
const STRING = 1.35;
const SAG = 0.026;
const CABLE_PARTS = 18;

type Point = readonly [number, number, number];

/** Sammelt Stäbe als vierkantige Rohre. Ecken tragen Mitte, Richtung nach außen und halbe Dicke. */
class Bars {
  private readonly center: number[] = [];
  private readonly out: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];

  add(a: Point, b: Point, r: number, color: readonly [number, number, number], sides = 4): this {
    const axis = _axis.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    _u.set(0, 1, 0);
    if (Math.abs(axis.y) > 0.9) _u.set(1, 0, 0);
    _u.cross(axis).normalize();
    _v.crossVectors(axis, _u);
    const first = this.center.length / 3;
    for (const end of [a, b]) {
      for (let i = 0; i < sides; i++) {
        const angle = ((i + 0.5) * 2 * Math.PI) / sides;
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        this.center.push(...end);
        this.out.push(_u.x * c + _v.x * s, _u.y * c + _v.y * s, _u.z * c + _v.z * s, r);
        this.color.push(...color);
      }
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.index.push(first + i, first + j, first + sides + j, first + i, first + sides + j, first + sides + i);
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.center, 3));
    geometry.setAttribute('barOut', new THREE.Float32BufferAttribute(this.out, 4));
    // Die Normale zeigt über die Kante nach außen und rundet den Stab.
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.out.filter((_, i) => i % 4 < 3), 3));
    geometry.setAttribute('barColor', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const _axis = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();

/** Mast mit Fuß bei 0, Leitung entlang z. Die ferne Fassung lässt kurze Streben weg. */
function towerGeometry(detailed: boolean): THREE.BufferGeometry {
  const bars = new Bars();
  const { steel, glass, concrete } = COLOR;
  const corners = (y: number, w: number): Point[] => [[-w, y, -w], [w, y, -w], [w, y, w], [-w, y, w]];
  for (let k = 1; k < SHAFT.length; k++) {
    const [low, high] = [corners(SHAFT[k - 1]![0], SHAFT[k - 1]![1]), corners(SHAFT[k]![0], SHAFT[k]![1])];
    const thick = k < 6 ? 0.075 : 0.055;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      bars.add(low[i]!, high[i]!, thick, steel);
      if (!detailed && k > LEVEL.upper) continue;
      bars.add(low[i]!, high[j]!, 0.034, steel);
      if (detailed) bars.add(low[j]!, high[i]!, 0.034, steel).add(high[i]!, high[j]!, 0.03, steel);
    }
  }
  if (detailed) {
    for (const [x, y, z] of corners(-0.3, SHAFT[0][1])) bars.add([x, y, z], [x, 0.35, z], 0.42, concrete);
  }
  for (const { level, half, hang } of ARMS) {
    const [y, w] = SHAFT[level]!;
    const [top, wide] = SHAFT[level + 1]!;
    for (const side of [-1, 1]) {
      const tip: Point = [side * half, y + 0.12, 0];
      for (const z of [-1, 1]) {
        bars.add([side * w, y, z * w], tip, 0.05, steel).add([side * wide, top, z * wide], tip, 0.045, steel);
        const steps = detailed ? 5 : 0;
        for (let i = 0; i < steps; i++) {
          const point = (t: number, upper: boolean): Point =>
            upper ? [side * (wide + (half - wide) * t), top + (y + 0.12 - top) * t, z * wide * (1 - t)] : [side * (w + (half - w) * t), y + 0.12 * t, z * w * (1 - t)];
          bars.add(point(i / steps, false), point((i + 0.5) / steps, true), 0.024, steel).add(point((i + 0.5) / steps, true), point((i + 1) / steps, false), 0.024, steel);
          if (z > 0) bars.add(point(i / steps, false), [point((i + 1) / steps, false)[0], point((i + 1) / steps, false)[1], -point((i + 1) / steps, false)[2]], 0.022, steel);
        }
      }
      for (const x of hang) {
        bars.add([side * x, y + 0.14, 0], [side * x, y - 0.22, 0], 0.035, steel).add([side * x, y - 0.2, 0], [side * x, y - STRING, 0], 0.018, steel);
        for (let i = 0; i < (detailed ? 8 : 1); i++) {
          const at = y - 0.2 - i * 0.13;
          bars.add([side * x, at, 0], [side * x, at - (detailed ? 0.06 : 1), 0], detailed ? 0.12 : 0.08, glass, detailed ? 8 : 4);
        }
      }
    }
  }
  return bars.build();
}

/** Aufhängepunkte der Seile quer zur Leitung: Abstand von der Mitte, Höhe, halbe Dicke */
const CABLES = [
  ...ARMS.flatMap(({ level, hang }) => hang.flatMap((x) => [-1, 1].map((side) => [side * x, SHAFT[level]![0] - STRING, 0.014] as const))),
  [0, SHAFT.at(-1)![0], 0.009] as const,
];

type Tower = readonly [x: number, y: number, z: number, yaw: number];

function cableGeometry(from: Tower, to: Tower): THREE.BufferGeometry {
  const bars = new Bars();
  const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
  for (const [x, y, r] of CABLES) {
    const end = ([tx, ty, tz, yaw]: Tower): Point => [tx + Math.cos(yaw) * x - from[0], ty + y - from[1], tz - Math.sin(yaw) * x - from[2]];
    const [a, b] = [end(from), end(to)];
    const sag = length * SAG * (x === 0 ? 0.8 : 1);
    const point = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    for (let i = 0; i < CABLE_PARTS; i++) bars.add(point(i / CABLE_PARTS), point((i + 1) / CABLE_PARTS), r, COLOR.cable, 3);
  }
  return bars.build();
}

export const pylons: SystemFactory = (app) => {
  const eye = uniform(new THREE.Vector3());
  /** Breite eines Bildpunkts in 1 m Entfernung */
  const pixel = uniform(0.001);
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.62, metalness: 0.35 });
  material.name = 'Freileitung';
  // Lage des Netzes ohne Drehung der Kamera; die Entfernung zählt in der Welt.
  const seat = uniform(new THREE.Matrix4()).onObjectUpdate(({ object }, self) => { self.value.copy(object!.matrixWorld); });
  const bar = attribute<'vec4'>('barOut', 'vec4');
  const distance = seat.mul(vec4(positionGeometry, 1)).xyz.sub(eye).length();
  material.positionNode = Fn(() => {
    const moved = positionGeometry.add(bar.xyz.mul(bar.w.max(distance.mul(pixel).mul(MIN_PIXELS / 2))));
    normalLocal.assign(bar.xyz);
    positionPrevious.assign(moved);
    return moved;
  })();
  const cover = bar.w.div(distance.mul(pixel).mul(MIN_PIXELS / 2)).min(1);
  material.colorNode = varying(mix(attribute<'vec3'>('barColor', 'vec3'), vec3(...THIN.color), cover.oneMinus().mul(THIN.amount)));

  const group = new THREE.Group();
  group.name = 'Freileitungen';
  const geometries = [towerGeometry(true), towerGeometry(false)] as const;
  const feet = footGeometry();
  const towers = (places.towers as unknown as Tower[]).map(([x, y, z, yaw], i) => {
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometries[1], material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.receiveShadow = true;
    mesh.updateMatrixWorld(true);
    group.add(mesh);
    app.colliders.add(`freileitung:${i}`, feet, { matrix: mesh.matrixWorld, blocksCamera: false });
    return mesh;
  });
  const cables = places.lines.flatMap((line) =>
    line.slice(1).map((to, i) => {
      const from = places.towers[line[i]!] as unknown as Tower;
      const mesh = new THREE.Mesh(cableGeometry(from, places.towers[to] as unknown as Tower), material);
      mesh.position.set(from[0], from[1], from[2]);
      group.add(mesh);
      return mesh;
    }),
  );
  group.traverse((object) => {
    object.updateMatrixWorld(true);
    object.matrixAutoUpdate = false;
  });
  app.scene.add(group);

  const size = new THREE.Vector2();
  const choose = (): void => {
    eye.value.copy(app.camera.position);
    app.renderer.getDrawingBufferSize(size);
    pixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(app.camera.fov / 2))) / size.y;
    for (const mesh of towers) {
      const distance = mesh.position.distanceTo(app.camera.position);
      mesh.geometry = geometries[distance < DETAIL_DISTANCE + (mesh.geometry === geometries[0] ? DETAIL_HYSTERESIS : 0) ? 0 : 1];
      mesh.castShadow = distance < SHADOW_DISTANCE;
    }
  };
  choose();
  app.beforeDraw.add(choose);
  return {
    dispose() {
      app.beforeDraw.delete(choose);
      group.removeFromParent();
      towers.forEach((_, i) => app.colliders.remove(`freileitung:${i}`));
      for (const geometry of [...geometries, feet, ...cables.map((mesh) => mesh.geometry)]) geometry.dispose();
      material.dispose();
    },
  };
};

/** Fundamente und Eckstiele bis über Kopfhöhe, für die Kollision */
function footGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const [w, h] = [SHAFT[0][1], 2.6];
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    for (const [half, low, high] of [[0.38, -0.3, 0.35], [0.09, 0.35, h]] as const) {
      const box = new THREE.BoxGeometry(half * 2, high - low, half * 2).toNonIndexed();
      const lean = (low + high) / 2 > 1 ? 0.14 : 0;
      box.translate(sx * (w - lean), (low + high) / 2, sz * (w - lean));
      position.push(...box.getAttribute('position').array);
      box.dispose();
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  return geometry;
}
