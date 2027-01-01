import * as THREE from 'three/webgpu';

/**
 * Macht aus flachen Zweigkarten einzelne Blätter: jedes am Mittelnerv gefaltet und für sich gekippt.
 * Nahe der Kamera sieht man daran, dass ein Strauch aus Blättern besteht. Die Karten kommen aus grow.py,
 * die Lage der Blätter darauf aus sprigs.json.
 */

/** Stiel x, y, Spitze x, y und Breite in Anteilen des Bogens, y nach unten */
type Place = readonly number[];
export interface SprigPlan {
  /** Blätter je Zweig, vier Zweige: oben links, oben rechts, unten links, unten rechts */
  leaves: readonly (readonly Place[])[];
  /** Blätter, die im Bogen frei liegen, als Bildvorlage */
  pictures: readonly Place[];
}

export interface LeafForm {
  /** Blätter je Karte */
  take: number;
  /** Größer als auf der Karte, wenn weniger Blätter dieselbe Fläche füllen */
  size: number;
  /** Mit runder Kante aus sechs Ecken, sonst Raute aus vier */
  round: boolean;
}

/** Ecken je Karte: drei Reihen zu zwei Ecken */
const CORNERS = 6;
/** Längs von Stiel bis Spitze, quer in halben Breiten. Ein Fächer vom Stiel aus, der Mittelnerv ist dabei eine Kante. */
const ROUND = [[0, 0], [0.3, 0.92], [0.66, 0.74], [1, 0], [0.66, -0.74], [0.3, -0.92]] as const;
const DIAMOND = [[0, 0], [0.45, 1.05], [1, 0], [0.45, -1.05]] as const;
/** Fotos haben um das Blatt etwas Rand */
const INSIDE = { from: 0.05, to: 0.9 };

export function leavesFromCards(cards: THREE.BufferGeometry, plan: SprigPlan, form: LeafForm): THREE.BufferGeometry {
  const [position, normal, uv, color] = ['position', 'normal', 'uv', 'color'].map((name) => cards.getAttribute(name)) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute];
  const groups = cardsOf(cards);
  const outline = form.round ? ROUND : DIAMOND;
  const n = outline.length;
  const total = groups.length * form.take;
  const out = {
    position: new Float32Array(total * n * 3),
    normal: new Int8Array(total * n * 4),
    uv: new Uint16Array(total * n * 2),
    color: new Uint8Array(total * n * 4),
  };
  /** Schreibt ohne Zwischenliste, es sind Hunderttausende Ecken */
  const put = (target: Float32Array | Int8Array | Uint16Array | Uint8Array, at: number, a: number, b: number, c = 0, d = 0, size = 4): void => {
    const i = at * size;
    target[i] = a;
    target[i + 1] = b;
    if (size > 2) target[i + 2] = c;
    if (size > 3) target[i + 3] = d;
  };
  const fan = form.round ? [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5] : [0, 1, 2, 0, 2, 3];
  const index = new Uint32Array(total * fan.length);
  let seed = 7;
  const random = (): number => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const spread = (a: number): number => (random() * 2 - 1) * a;

  const corner = Array.from({ length: CORNERS }, () => new THREE.Vector3());
  const face = new THREE.Vector3();
  const [root, tip, along, side, up, lit, p] = Array.from({ length: 7 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  let made = 0;
  for (const group of groups) {
    const us = group.map((i) => uv.getX(i));
    const vs = group.map((i) => uv.getY(i));
    const [left, right, top, bottom] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    // Ecken nach Reihe (0 am Fuß) und Seite ordnen
    face.set(0, 0, 0);
    let open = 0;
    for (const [k, i] of group.entries()) {
      const row = Math.round((bottom - vs[k]!) / (bottom - top) * 2);
      corner[row * 2 + (us[k]! > (left + right) / 2 ? 1 : 0)]!.fromBufferAttribute(position, i);
      face.x += normal.getX(i);
      face.y += normal.getY(i);
      face.z += normal.getZ(i);
      open += color.getX(i) / group.length;
    }
    face.normalize();
    const height = color.getZ(group[0]!);
    const onCard = (x: number, y: number, target: THREE.Vector3): THREE.Vector3 => {
      const s = (x - left) / (right - left);
      const t = Math.min(Math.max((bottom - y) / (bottom - top), 0), 1) * 2;
      const row = Math.min(Math.floor(t), 1);
      const at = (r: number, v: THREE.Vector3) => v.copy(corner[r * 2]!).lerp(corner[r * 2 + 1]!, s);
      return at(row, target).lerp(at(row + 1, p), t - row);
    };
    const places = plan.leaves[(left > 0.25 ? 1 : 0) + (top > 0.25 ? 2 : 0)]!;
    // Reihum genommen, damit sich die Blätter über den ganzen Zweig verteilen
    const step = places.length / form.take;
    const start = random() * places.length;
    // Die Blätter eines Zweigs sind sich in der Farbe ähnlich, das ordnet die Krone in Partien.
    const tone = random();
    for (let k = 0; k < form.take; k++) {
      const [x0, y0, x1, y1] = places[Math.floor(start + k * step) % places.length]! as [number, number, number, number, number];
      onCard(x0, y0, root);
      along.copy(onCard(x1, y1, tip)).sub(root);
      // Junge Blätter sind klein, ausgewachsene verschieden groß.
      const length = along.length() * form.size * (0.6 + 0.62 * random() ** 0.7);
      along.normalize();
      side.crossVectors(along, face).normalize();
      up.crossVectors(side, along);
      // Aus der Karte heraus kippen, um die eigene Achse drehen, die Spitze hängt
      along.addScaledVector(up, spread(0.8)).normalize();
      along.y -= 0.12 + random() * 0.2;
      along.normalize();
      side.addScaledVector(up, spread(0.9));
      side.addScaledVector(along, -side.dot(along)).normalize();
      up.crossVectors(side, along);
      const [px, py, qx, qy, wide] = plan.pictures[Math.floor(random() * plan.pictures.length)]! as [number, number, number, number, number];
      const reach = Math.hypot(qx - px, qy - py);
      const half = wide / 2 / reach;
      const fold = 0.12 + random() * 0.28;
      const bend = 0.1 + random() * 0.15;
      const own = tone * 0.5 + random() * 0.5;
      const first = made * n;
      for (let j = 0; j < n; j++) {
        const [l, w] = outline[j]!;
        const at = first + j;
        p.copy(root).addScaledVector(along, l * length).addScaledVector(side, w * half * length)
          .addScaledVector(up, (Math.abs(w) * half * fold - l * l * bend) * length);
        put(out.position, at, p.x, p.y, p.z, 0, 3);
        // Zum Teil die eigene Neigung, zum Teil die der Krone, sonst flimmert das Licht von Blatt zu Blatt
        lit.copy(up).addScaledVector(side, -Math.sign(w) * fold).addScaledVector(along, 2 * l * bend).normalize();
        if (lit.dot(face) < 0) lit.negate();
        lit.multiplyScalar(0.6).addScaledVector(face, 0.4).normalize();
        put(out.normal, at, lit.x * 127, lit.y * 127, lit.z * 127);
        const f = INSIDE.from + l * (INSIDE.to - INSIDE.from);
        // Etwas innerhalb der Blattkante lesen, dahinter liegt schon das Nachbarblatt
        const g = w * half * 0.8;
        put(out.uv, at, (px + (qx - px) * f - (qy - py) * g) * 65535, (py + (qy - py) * f + (qx - px) * g) * 65535, 0, 0, 2);
        put(out.color, at, open * 255, own * 255, height * 255, 255);
      }
      for (let j = 0; j < fan.length; j++) index[made * fan.length + j] = first + fan[j]!;
      made++;
    }
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.BufferAttribute(out.position, 3));
  leaves.setAttribute('normal', new THREE.BufferAttribute(out.normal, 4, true));
  leaves.setAttribute('uv', new THREE.BufferAttribute(out.uv, 2, true));
  leaves.setAttribute('color', new THREE.BufferAttribute(out.color, 4, true));
  leaves.setIndex(new THREE.BufferAttribute(index, 1));
  return leaves;
}

const USED = ['position', 'normal', 'uv', 'color'] as const;

/** Auftrag an leaves.worker.ts: je Eigenschaft Werte und Zahlen je Ecke */
export interface LeafJob {
  id: number;
  index: Uint32Array<ArrayBuffer>;
  attributes: Record<string, { values: Float32Array<ArrayBuffer>; size: number }>;
  plan: SprigPlan;
  form: LeafForm;
}
export interface LeafAnswer {
  id: number;
  index: Uint32Array<ArrayBuffer>;
  attributes: Record<string, { values: Float32Array<ArrayBuffer> | Int8Array<ArrayBuffer> | Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>; size: number; normalized: boolean }>;
  sphere: [x: number, y: number, z: number, radius: number];
}

/** Lässt die Blätter in einem Worker rechnen. Auf dem Hauptthread hielte das den Aufbau des Dorfs auf. */
export class LeafMaker {
  private readonly worker = new Worker(new URL('./leaves.worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, PromiseWithResolvers<THREE.BufferGeometry>>();
  private next = 0;

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<LeafAnswer>) => {
      const geometry = new THREE.BufferGeometry();
      for (const [name, { values, size, normalized }] of Object.entries(data.attributes)) geometry.setAttribute(name, new THREE.BufferAttribute(values, size, normalized));
      geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
      const [x, y, z, radius] = data.sphere;
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
      this.waiting.get(data.id)?.resolve(geometry);
      this.waiting.delete(data.id);
    };
    this.worker.onerror = (event) => {
      for (const request of this.waiting.values()) request.reject(new Error(event.message));
      this.waiting.clear();
    };
  }

  make(cards: THREE.BufferGeometry, plan: SprigPlan, form: LeafForm): Promise<THREE.BufferGeometry> {
    const request = Promise.withResolvers<THREE.BufferGeometry>();
    const id = this.next++;
    this.waiting.set(id, request);
    const attributes = Object.fromEntries(USED.map((name) => [name, plain(cards.getAttribute(name))]));
    this.worker.postMessage({ id, index: new Uint32Array(cards.getIndex()!.array), attributes, plan, form } satisfies LeafJob);
    return request.promise;
  }

  dispose(): void {
    this.worker.terminate();
  }
}

/** Im Modell liegen die Werte gepackt und ineinander verschränkt. */
function plain(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): { values: Float32Array<ArrayBuffer>; size: number } {
  const { count, itemSize: size } = attribute;
  const values = new Float32Array(count * size);
  for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) values[i * size + k] = attribute.getComponent(i, k);
  return { values, size };
}

/** Ecken jeder Karte. Zusammen gehört, was gemeinsame Dreiecke hat. */
function cardsOf(geometry: THREE.BufferGeometry): number[][] {
  const index = geometry.getIndex()!;
  const parent = Uint32Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  for (let i = 0; i < index.count; i += 3) {
    const a = find(index.getX(i));
    parent[find(index.getX(i + 1))] = a;
    parent[find(index.getX(i + 2))] = a;
  }
  const cards = new Map<number, number[]>();
  for (let i = 0; i < parent.length; i++) {
    const root = find(i);
    const card = cards.get(root);
    if (card) card.push(i);
    else cards.set(root, [i]);
  }
  return [...cards.values()].filter((card) => card.length === CORNERS);
}
