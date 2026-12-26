import * as THREE from 'three/webgpu';
import { attribute, int, ivec2, textureLoad, vec2, vec3, vertexIndex } from 'three/tsl';
import type { Kit, KitPart } from './kit.ts';
import type { PartName } from './materials.ts';

/**
 * Alle Netze ab der zweiten Entfernungsstufe in einer Textur, zerlegt in Päckchen mit gleich
 * vielen Dreiecken. Ein Exemplar im Zeichenaufruf ist ein Päckchen, seine Ecken liest der Shader
 * aus der Textur. So braucht jedes Material nur einen Aufruf, egal wie viele Modelle zu sehen sind.
 */

/** Dreiecke je Päckchen. Größere brauchen weniger Exemplare, verschwenden aber leere Ecken. */
const TRIANGLES = 32;
const CORNERS = TRIANGLES * 3;
/** Je Ecke: Ort und Normale, dann Bildkoordinaten, Farbe und Oberfläche */
const TEXELS = 2;
/** Ein Vielfaches von TEXELS, damit keine Ecke über den Zeilenrand läuft */
const WIDTH = 4096;

export interface PoolRange {
  part: PartName;
  /** Nummer des ersten Päckchens */
  first: number;
  count: number;
}

/** Was der Shader je Ecke statt der Attribute eines Netzes liest */
export interface Corner {
  position: THREE.Node<'vec3'>;
  normal: THREE.Node<'vec3'>;
  uv: THREE.Node<'vec2'>;
  color: THREE.Node<'vec3'>;
  /** Nummer der Texturebene */
  layer: THREE.Node<'float'>;
  /** Rauheit, Metall, Einfärbbarkeit */
  surface: THREE.Node<'vec3'>;
}

export class PropPool {
  readonly texture: THREE.DataTexture;
  /** Bereiche je Netzliste aus dem Baukasten */
  private readonly ranges = new Map<readonly KitPart[], PoolRange[]>();

  constructor(kit: Kit) {
    const lists = new Set([...kit.values()].flatMap((levels) => levels.slice(1)));
    let clusters = 0;
    for (const parts of lists) {
      this.ranges.set(parts, parts.map(({ part, geometry }) => {
        const count = Math.ceil(geometry.index!.count / CORNERS);
        const range = { part, first: clusters, count };
        clusters += count;
        return range;
      }));
    }
    const height = Math.ceil((clusters * CORNERS * TEXELS) / WIDTH);
    const data = new Float32Array(WIDTH * height * 4);
    for (const [parts, ranges] of this.ranges) {
      parts.forEach(({ geometry }, i) => write(data, ranges[i]!.first * CORNERS * TEXELS * 4, geometry));
    }
    this.texture = new THREE.DataTexture(data, WIDTH, height, THREE.RGBAFormat, THREE.FloatType);
    this.texture.name = 'Ausstattung / Ecken';
    this.texture.needsUpdate = true;
  }

  rangesOf(parts: readonly KitPart[]): readonly PoolRange[] {
    return this.ranges.get(parts)!;
  }

  /** Leeres Netz mit einem Päckchen Ecken; die Exemplare kommen vom Aufrufer. */
  createGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    // Nur die Anzahl zählt. three.js verlangt Ort und Normale trotzdem.
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CORNERS * 3), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(CORNERS * 3), 3));
    return geometry;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Liest eine Ecke. Das Päckchen steht an der letzten Stelle von `propB`. */
export function poolCorner(pool: THREE.DataTexture): Corner {
  const cluster = attribute<'vec4'>('propB', 'vec4').w.add(0.5).toInt();
  const at = cluster.mul(CORNERS).add(int(vertexIndex)).mul(TEXELS);
  const row = at.div(WIDTH);
  const column = at.sub(row.mul(WIDTH));
  const read = (offset: number) => textureLoad(pool, ivec2(column.add(offset), row)) as unknown as THREE.Node<'vec4'>;
  const [a, b] = [read(0), read(1)];
  const normal = unpack(a.w).mul(2).sub(1).normalize();
  // 5 Bit Ebene, 7 Bit Rauheit, 5 Bit Metall, 7 Bit Einfärbbarkeit
  const layer = b.w.div(2 ** 19).floor();
  const below = b.w.sub(layer.mul(2 ** 19));
  const rough = below.div(2 ** 12).floor();
  const rest = below.sub(rough.mul(2 ** 12));
  const metal = rest.div(2 ** 7).floor();
  const tone = unpack(b.z);
  return {
    position: a.xyz,
    normal,
    uv: vec2(b.x, b.y),
    color: tone.mul(tone),
    layer,
    surface: vec3(rough.div(127), metal.div(31), rest.sub(metal.mul(128)).div(127)),
  };
}

/** Drei Werte von 0 bis 1 aus einer ganzen Zahl mit 24 Bit */
function unpack(value: THREE.Node<'float'>): THREE.Node<'vec3'> {
  const x = value.div(65536).floor();
  const rest = value.sub(x.mul(65536));
  const y = rest.div(256).floor();
  return vec3(x, y, rest.sub(y.mul(256))).div(255);
}

const byte = (value: number) => Math.round(THREE.MathUtils.clamp(value, 0, 1) * 255);
const pack = (x: number, y: number, z: number) => byte(x) * 65536 + byte(y) * 256 + byte(z);

function write(data: Float32Array, start: number, geometry: THREE.BufferGeometry): void {
  const index = geometry.index!;
  const [position, normal, uv, color, surface] = ['position', 'normal', 'uv', 'color', '_mat'].map((name) => geometry.getAttribute(name)) as THREE.BufferAttribute[];
  for (let i = 0; i < index.count; i++) {
    const v = index.getX(i);
    const o = start + i * TEXELS * 4;
    data[o] = position!.getX(v);
    data[o + 1] = position!.getY(v);
    data[o + 2] = position!.getZ(v);
    data[o + 3] = pack(normal!.getX(v) / 2 + 0.5, normal!.getY(v) / 2 + 0.5, normal!.getZ(v) / 2 + 0.5);
    data[o + 4] = uv!.getX(v);
    data[o + 5] = uv!.getY(v);
    data[o + 6] = pack(Math.sqrt(color!.getX(v)), Math.sqrt(color!.getY(v)), Math.sqrt(color!.getZ(v)));
    data[o + 7] =
      Math.round(surface!.getX(v) * 255) * 2 ** 19 + Math.round(surface!.getY(v) * 127) * 2 ** 12 +
      Math.round(surface!.getZ(v) * 31) * 2 ** 7 + Math.round(surface!.getW(v) * 127);
  }
}
