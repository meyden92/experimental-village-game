/**
 * Rechnet für jede Ecke eines Hausmodells, wie viel Umgebungslicht nahe Bauteile ihr nehmen (Laibung, Fensterrahmen,
 * Sparren, Stufen), und legt es als Attribut `_SHADE` in dieselbe Datei. src/yard/house-material.ts liest es.
 * Aufruf: node tools/yard/house/shade.ts public/yard/house.glb
 */
import { readFile, writeFile } from 'node:fs/promises';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { SHADE, SHADED } from '../../../src/yard/shade.ts';

const RAYS = 192;
/** Weiter weg als so viele Meter zählt nichts, dafür gibt es das Himmelslicht-Feld und den Dachüberstand. */
const REACH = 0.7;
const LIFT = 0.004;
/** Mehr Treffer auf Rückseiten: Die Ecke steckt in einem anderen Bauteil und ist nie zu sehen. */
const BURIED = 0.4;

interface Gltf {
  buffers: { byteLength: number }[];
  bufferViews: object[];
  accessors: { count: number; [key: string]: unknown }[];
  materials: { name: string }[];
  meshes: { name: string; primitives: { material: number; attributes: Record<string, number> }[] }[];
}

const file = process.argv[2];
if (!file) throw new Error('Aufruf: shade.ts <Modell.glb>');
const bytes = await readFile(file);
const jsonLength = bytes.readUInt32LE(12);
const json = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength)) as Gltf;
const body = bytes.subarray(28 + jsonLength, 28 + jsonLength + bytes.readUInt32LE(20 + jsonLength));

const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '');
scene.updateMatrixWorld(true);
const meshes: { name: string; geometry: THREE.BufferGeometry }[] = [];
scene.traverse((o) => {
  if (!(o instanceof THREE.Mesh)) return;
  const from = o.geometry as THREE.BufferGeometry;
  const geometry = new THREE.BufferGeometry();
  for (const key of ['position', 'normal'] as const) {
    const a = from.getAttribute(key);
    const values = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) values.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
    geometry.setAttribute(key, new THREE.BufferAttribute(values, 3));
  }
  geometry.setIndex(Array.from(from.index!.array));
  geometry.applyMatrix4(o.matrixWorld);
  meshes.push({ name: (o.material as THREE.Material).name, geometry });
});
const primitives = json.meshes.flatMap((m) => m.primitives);
if (primitives.length !== meshes.length || primitives.some((p, i) => json.accessors[p.attributes.POSITION!]!.count !== meshes[i]!.geometry.getAttribute('position').count)) throw new Error('Netze und Teile der Datei passen nicht zusammen');
if (primitives.some((p) => SHADE in p.attributes)) throw new Error(`${file} hat schon ${SHADE}`);

const solid = mergeGeometries(meshes.filter((m) => m.name !== 'schatten').map((m) => m.geometry));
const bvh = new MeshBVH(solid);

/** Gleichmäßig nach dem Kosinus verteilte Richtungen um +z */
const fan = Array.from({ length: RAYS }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / RAYS);
  const turn = i * Math.PI * (3 - Math.sqrt(5));
  return new THREE.Vector3(r * Math.cos(turn), r * Math.sin(turn), Math.sqrt(1 - r * r));
});
const up = new THREE.Vector3(0, 0, 1);

function shadeOf(geometry: THREE.BufferGeometry): Uint8Array {
  const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')];
  const open = new Float32Array(position.count);
  const [n, turn, ray] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Ray()];
  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(normal, i).normalize();
    turn.setFromUnitVectors(up, n);
    ray.origin.fromBufferAttribute(position, i).addScaledVector(n, LIFT);
    let [taken, inside] = [0, 0];
    for (const way of fan) {
      ray.direction.copy(way).applyQuaternion(turn);
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, REACH);
      if (!hit) continue;
      if (hit.face!.normal.dot(ray.direction) > 0) inside++;
      taken += 1 - hit.distance / REACH;
    }
    open[i] = inside > RAYS * BURIED ? Number.NaN : 1 - taken / RAYS;
  }
  // Verdeckte Ecken übernehmen den Wert ihrer Nachbarn, sonst zöge sich ihr Dunkel über das sichtbare Dreieck.
  const index = geometry.index!.array;
  for (let round = 0; round < 6; round++) {
    const [sum, count] = [new Float32Array(open.length), new Uint16Array(open.length)];
    for (let t = 0; t < index.length; t += 3)
      for (const a of [0, 1, 2])
        for (const b of [0, 1, 2]) {
          const [to, from] = [index[t + a]!, index[t + b]!];
          if (Number.isNaN(open[to]!) && !Number.isNaN(open[from]!)) {
            sum[to]! += open[from]!;
            count[to]!++;
          }
        }
    count.forEach((c, i) => {
      if (c) open[i] = sum[i]! / c;
    });
  }
  // Ecken von Attributen liegen auf vier Bytes.
  const packed = new Uint8Array(open.length * 4);
  open.forEach((v, i) => {
    packed[i * 4] = Math.round((Number.isNaN(v) ? 1 : Math.min(Math.max(v, 0), 1)) * 255);
  });
  return packed;
}

const parts: Buffer[] = [Buffer.from(body)];
let end = body.length;
meshes.forEach(({ name, geometry }, i) => {
  if (!SHADED.includes(name)) return;
  const values = shadeOf(geometry);
  primitives[i]!.attributes[SHADE] = json.accessors.length;
  json.accessors.push({ bufferView: json.bufferViews.length, componentType: 5121, normalized: true, count: values.length / 4, type: 'SCALAR' });
  json.bufferViews.push({ buffer: 0, byteOffset: end, byteLength: values.length, byteStride: 4, target: 34962 });
  parts.push(Buffer.from(values));
  end += values.length;
  const sorted = values.filter((_, k) => k % 4 === 0).toSorted();
  console.log(`${name}: ${sorted.length} Ecken, Mitte ${(sorted[sorted.length >> 1]! / 255).toFixed(2)}, dunkelstes Zehntel bis ${(sorted[Math.floor(sorted.length / 10)]! / 255).toFixed(2)}`);
});
json.buffers[0]!.byteLength = end;

const text = Buffer.from(JSON.stringify(json));
const head = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
const top = Buffer.alloc(20);
top.write('glTF', 0);
top.writeUInt32LE(2, 4);
top.writeUInt32LE(28 + head.length + end, 8);
top.writeUInt32LE(head.length, 12);
top.write('JSON', 16);
const lead = Buffer.alloc(8);
lead.writeUInt32LE(end, 0);
lead.write('BIN\0', 4);
await writeFile(file, Buffer.concat([top, head, lead, ...parts]));
