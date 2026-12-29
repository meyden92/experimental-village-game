import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, faceDirection, float, normalize, positionGeometry, positionPrevious, select, texture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { KINDS } from './kinds.ts';

/**
 * Alle Schmetterlinge und Nachtfalter in einem einzigen Netz. Im Flug sind sie nur wenige Bildpunkte
 * groß und in jedem Bild woanders. Die zeitliche Glättung mischte sie deshalb in den Hintergrund, bis nichts von ihnen
 * übrig blieb. Sie melden ihr eine so große Bewegung, dass sie dort nur das neueste Bild nimmt.
 */

/** Felder der Textur: Arten nebeneinander, Oberseiten in der oberen Hälfte */
const ATLAS = { columns: 4, rows: 4 };
/** x, y, z, Größe | Drehung | Art, Flügelwinkel, vorher, Anlegen nach hinten | Richtung zum Licht, 1 im Flug */
const STRIDE = 16;
/** Gemeldete Bewegung als Anteil der halben Bildhöhe, mehr als `maxVelocityLength` in taau-node.js */
const JUMP = 0.8;
/** So viel Licht lässt ein Flügel im Verhältnis zur beschienenen Seite durch. */
const THROUGH = 0.45;
/** Nachtfalter werden abgedunkelt: So dicht an der Lampe wären sie sonst weiß wie die Wand. */
const NIGHT = 0.22;
const FIRST_NIGHT = KINDS.findIndex(({ night }) => night);
/** Nachtfalter sind pelzig: So viel dicker ist ihr Rumpf. */
const STOUT = 2.2;
const BODY = [0.05, 0.035, 0.026] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface Pose {
  position: THREE.Vector3;
  turn: THREE.Quaternion;
  /** Halbe Spannweite in m */
  size: number;
  kind: number;
  flap: number;
  /** Flügel nach hinten angelegt, in rad */
  sweep: number;
  /** Richtung zum stärksten Licht: Flügel lassen es durch und leuchten auch von hinten. */
  light: THREE.Vector3;
  /** false, solange das Tier sitzt */
  flying: boolean;
}

/** Zwei Flügel als kleine Gitter, dazu Rumpf und Fühler. Vorn ist +z, eine halbe Spannweite ist 1. */
function shape(): THREE.BufferGeometry {
  const position: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const [across, along] = [4, 2];
  for (const side of [1, -1]) {
    const first = position.length / 3;
    for (let j = 0; j <= along; j++) {
      for (let i = 0; i <= across; i++) {
        const [u, v] = [i / across, j / along];
        position.push(side * u * 1.07, 0, (0.47 - v) * 1.07);
        uvs.push(u, v);
      }
    }
    for (let j = 0; j < along; j++) {
      for (let i = 0; i < across; i++) {
        const a = first + j * (across + 1) + i;
        const [b, c, d] = [a + 1, a + across + 1, a + across + 2];
        index.push(...(side > 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
      }
    }
  }
  // Rumpf: sechs Ringe zu fünf Ecken; uv.x unter 0 heißt „kein Flügel“
  const rings = [[0.36, 0.2], [0.3, 0.75], [0.2, 0.7], [0.1, 1.15], [-0.14, 0.8], [-0.5, 0.12]] as const;
  const start = position.length / 3;
  for (const [z, thick] of rings) {
    for (let k = 0; k < 5; k++) {
      const angle = (k / 5) * Math.PI * 2;
      position.push(Math.cos(angle) * thick * BODY[0], Math.sin(angle) * thick * BODY[0] - 0.01, z);
      uvs.push(-1, k / 5);
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let k = 0; k < 5; k++) {
      const [a, b] = [start + r * 5 + k, start + r * 5 + ((k + 1) % 5)];
      index.push(a, b, a + 5, b, b + 5, a + 5);
    }
  }
  for (const side of [1, -1]) {
    const a = position.length / 3;
    position.push(side * 0.012, 0, 0.34, side * 0.03, 0.004, 0.34, side * 0.2, 0.1, 0.66);
    uvs.push(-1, 0, -1, 0, -1, 0);
    index.push(a, a + 1, a + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}

const spin = (q: N, v: N): N => v.add(q.xyz.cross(q.xyz.cross(v).add(v.mul(q.w))).mul(2));

export class Wings {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshPhysicalNodeMaterial>;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly picture: THREE.Texture;
  /** Welche Plätze schon belegt sind */
  private readonly known: boolean[];

  static async load(count: number): Promise<Wings> {
    return new Wings(count, await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}insects/fluegel.webp`));
  }

  private constructor(count: number, picture: THREE.Texture) {
    this.picture = picture;
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.flipY = false;
    picture.anisotropy = 4;
    this.known = Array.from({ length: count }, () => false);
    this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(count * STRIDE), STRIDE).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer;
    const geometry = new THREE.InstancedBufferGeometry();
    const plain = shape();
    geometry.index = plain.index;
    for (const [name, values] of Object.entries(plain.attributes)) geometry.setAttribute(name, values);
    ['flyAt', 'flyTurn', 'flyLook', 'flyLight'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geometry.instanceCount = count;
    this.mesh = new THREE.Mesh(geometry, this.material());
    this.mesh.name = 'Falter';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  /** `null`: Der Platz ist leer. */
  set(slot: number, pose: Pose | null): void {
    const { array } = this.buffer;
    const at = slot * STRIDE;
    if (!pose) {
      array[at + 3] = 0;
      this.known[slot] = false;
      return;
    }
    const { position, turn, size, kind, flap, sweep, light, flying } = pose;
    const before = this.known[slot] ? array[at + 9]! : flap;
    array.set([position.x, position.y, position.z, size, turn.x, turn.y, turn.z, turn.w, kind, flap, before, sweep, light.x, light.y, light.z, flying ? 1 : 0], at);
    this.known[slot] = true;
  }

  commit(): void {
    this.mesh.visible = this.known.includes(true);
    if (this.mesh.visible) this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.picture.dispose();
  }

  private material(): THREE.MeshPhysicalNodeMaterial {
    const material = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.92, specularIntensity: 0.15, side: THREE.DoubleSide, alphaTest: 0.4 });
    material.name = 'Falter';
    material.userData.weather = false;
    const [look, light] = [attribute('flyLook', 'vec4') as N, attribute('flyLight', 'vec4') as N];
    const wing = (uv() as N).x.greaterThanEqual(0);
    const facing = varying(vec3(0, 1, 0)) as N;
    material.positionNode = Fn(() => {
      const p = (positionGeometry as N).toVar();
      const side = p.x.sign().toVar();
      const [c, s] = [look.w.cos(), look.w.sin()];
      const span = p.x.abs().mul(c).add(p.z.min(0).mul(s).mul(0.35)).max(0).toVar();
      const z = p.z.mul(c).sub(p.x.abs().mul(s)).toVar();
      // Die Spitze hängt dem Schlag nach.
      const lag = look.y.sub(look.z).clamp(-0.7, 0.7).mul(0.55).mul(span);
      const [at, turn] = [attribute('flyAt', 'vec4') as N, attribute('flyTurn', 'vec4') as N];
      const angle = look.y.sub(lag).toVar();
      facing.assign(spin(turn, select(wing, vec3(side.mul(angle.sin()).negate(), angle.cos(), 0), normalize(vec3(p.x, p.y.add(0.015), p.z.mul(0.1))))));
      const stout = select(look.x.greaterThan(FIRST_NIGHT - 0.5), float(STOUT), float(1));
      const bent = select(wing, vec3(side.mul(span).mul(angle.cos()), span.mul(angle.sin()), z), p.mul(vec3(stout, stout, 1)));
      const place = spin(turn, bent.mul(at.w)).add(at.xyz).toVar();
      // Zur Bildmitte hin, damit die gemeldete Stelle im Bild liegt
      const seen = (cameraViewMatrix as N).mul(vec4(at.xyz, 1)).xyz.toVar();
      const right = vec3(1, 0, 0).transformDirection((cameraViewMatrix as N).transpose());
      const jump = seen.z.abs().mul(JUMP).div((cameraProjectionMatrix as N).element(1).y).mul(select(seen.x.greaterThan(0), float(-1), float(1))).mul(light.w);
      (positionPrevious as N).assign(place.add(right.mul(jump)));
      return place;
    })();
    const own = varying(look.x) as N;
    const toLight = varying(light.xyz) as N;
    // Flügel sind dünn: Sie leuchten von beiden Seiten, der Rumpf nicht.
    material.normalNode = Fn(() => {
      const n = normalize(facing).toVar();
      const lit = select(wing, n.mul(select(n.dot(toLight).lessThan(0), float(-1), float(1))), n);
      return (cameraViewMatrix as N).mul(vec4(lit as N, 0)).xyz.normalize();
    })();
    material.colorNode = Fn(() => {
      const kind = own.add(0.5).floor().toVar();
      const inside = (uv() as N).clamp(0.004, 0.996);
      // Welche Seite man sieht, sagt die Reihenfolge der Ecken.
      const under = select((faceDirection as N).lessThan(0), float(2), float(0));
      const cell = vec2(kind.mod(ATLAS.columns), kind.div(ATLAS.columns).floor().add(under));
      const seen = (texture(this.picture, inside.add(cell).div(vec2(ATLAS.columns, ATLAS.rows))) as N).toVar();
      // Was von hinten durch den Flügel kommt, ist schwächer.
      const through = select(normalize(facing).mul(faceDirection as N).dot(toLight).lessThan(0), float(THROUGH), float(1));
      return select(wing, vec4(seen.rgb.mul(select(kind.greaterThanEqual(FIRST_NIGHT), float(NIGHT), float(0.8))).mul(through), seen.a), vec4(...BODY, 1));
    })();
    return material;
  }
}

export const halfSpan = (kind: number): number => KINDS[kind]!.span / 2;
