import * as THREE from 'three/webgpu';

/**
 * Bringt die Netze eines Teils zur Grafikkarte, bevor er gezeigt wird, jeden Datensatz für sich.
 * Ohne das schickt three.js alles beim ersten Zeichnen: Eine nahe Häuserzelle hat bis zu 20 MB,
 * und das Bild, in dem sie auftaucht oder zum ersten Mal ins Blickfeld kommt, dauert spürbar länger.
 */
export interface Upload {
  bytes: number;
  run(): void;
}

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
/** Innere Teile des Renderers (r188), die three.js beim Zeichnen selbst so benutzt. Bei neuer Version prüfen. */
interface Inside {
  _attributes: { has(attribute: object): boolean; update(attribute: object, type: number): void };
  _geometries: { has(geometry: object): boolean; initGeometry(geometry: object): void };
}
/** Wie AttributeType in three.js */
const VERTEX = 1;
const INDEX = 2;

export function uploadsOf(renderer: THREE.WebGPURenderer, object: THREE.Object3D): Upload[] {
  const { _attributes: attributes, _geometries: geometries } = renderer as unknown as Inside;
  const uploads: Upload[] = [];
  const seen = new Set<THREE.BufferGeometry>();
  object.traverse((node) => {
    const geometry = (node as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!geometry || seen.has(geometry)) return;
    seen.add(geometry);
    const add = (attribute: Attribute, type: number): void => {
      if (!isPlain(attribute) || attributes.has(attribute)) return;
      uploads.push({
        bytes: attribute.array.byteLength,
        run() {
          // Erst angemeldete Netze geben ihre Daten bei dispose() auch frei.
          if (!geometries.has(geometry)) geometries.initGeometry(geometry);
          attributes.update(attribute, type);
        },
      });
    };
    for (const attribute of Object.values(geometry.attributes)) add(attribute, VERTEX);
    if (geometry.index) add(geometry.index, INDEX);
    if (node.frustumCulled && geometry.boundingSphere === null) uploads.push({ bytes: 0, run: () => measure(geometry) });
  });
  return uploads;
}

function isPlain(attribute: Attribute): attribute is THREE.BufferAttribute {
  return attribute instanceof THREE.BufferAttribute && !(attribute instanceof THREE.StorageBufferAttribute || attribute instanceof THREE.StorageInstancedBufferAttribute);
}

/** Hüllkugel wie computeBoundingSphere, bei großen Netzen aber ein Vielfaches schneller. */
export function measure(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position');
  if (!(position instanceof THREE.BufferAttribute) || !(position.array instanceof Float32Array) || position.itemSize !== 3 || position.count === 0 || geometry.morphAttributes.position) {
    geometry.computeBoundingSphere();
    return;
  }
  const { array } = position;
  let [ax, ay, az, bx, by, bz] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < array.length; i += 3) {
    const x = array[i]!, y = array[i + 1]!, z = array[i + 2]!;
    if (x < ax) ax = x;
    if (x > bx) bx = x;
    if (y < ay) ay = y;
    if (y > by) by = y;
    if (z < az) az = z;
    if (z > bz) bz = z;
  }
  const [cx, cy, cz] = [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2];
  let most = 0;
  for (let i = 0; i < array.length; i += 3) {
    const x = array[i]! - cx, y = array[i + 1]! - cy, z = array[i + 2]! - cz;
    const far = x * x + y * y + z * z;
    if (far > most) most = far;
  }
  geometry.boundingBox ??= new THREE.Box3(new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(most));
}
