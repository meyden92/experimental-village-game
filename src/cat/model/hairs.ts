import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, float, mix, modelWorldMatrixInverse, normalLocal, normalize,
  positionLocal, positionPrevious, screenSize, sin, smoothstep, tangentLocal, time, transformNormalToView, uniform, varying, vec3, vec4,
} from 'three/tsl';
import { quality } from '../../core/quality.ts';
import { calm, coatColor, FUR, furDistance, furLight, outline, softOcclusion, upright, wet, wetLength, type Sway } from './fur.ts';
import type { Coat } from './coat.ts';

/** Je Grafikstufe: Zahl der Haare, Anteil, der in der Ferne bleibt, Breite und Abstand gegenüber `mac`. Mehr Haare sind feiner, sonst wird das Fell nur dicker. */
const STAGE = {
  mac: { count: 72000, far: 0.26, width: 1, gone: 1 },
  hoch: { count: 150000, far: 0.26, width: 0.8, gone: 1.2 },
  max: { count: 270000, far: 0.26, width: 0.65, gone: 1.45 },
}[quality.name];

/** Einzelne Deckhaare über den Schalen. Sie lösen den glatten Umriss auf und fangen das Licht von hinten. */
export const HAIRS = {
  count: STAGE.count,
  /** Anteil der Haare, der in der Ferne bleibt */
  far: STAGE.far,
  /** Zwischen diesen Kameraabständen verschwinden die Haare ganz. Weiter weg lägen sie als heller Schleier über der Katze. */
  gone: { near: 5 * STAGE.gone, far: 10 * STAGE.gone },
  /** Um diese Felllänge herum setzen die Deckhaare allmählich ein. */
  shortest: 0.0027,
  /** Länge gegenüber dem Fell darunter, kürzestes und längstes Haar */
  length: [0.8, 1.35] as const,
  /** Breite einer Strähne am Ansatz in Metern, im langen Fell und im kurzen des Gesichts */
  width: { long: 0.0006 * STAGE.width, short: 0.00028 * STAGE.width },
  /** Schmaler als so viele Bildpunkte wird keine Strähne, sonst flimmert sie. */
  pixels: 0.24,
  /** Länge am Umriss aus Spielabstand gegenüber der Nähe */
  outline: 1.12,
  /** Wie weit einzelne Haare vom Strich abweichen */
  stray: 0.3,
  rise: 0.7,
  lean: 1.05,
  /** Anteil des Lichts, das wie bei einem Haar rundum fällt statt nur auf die Seite zur Sonne */
  scatter: 0.6,
};
/** Glieder je Haar */
const JOINTS = 3;
const VERTICES = JOINTS * 2 + 1;

/** Verteilt die Haare über die Haut, dichter wo das Fell lang ist. Alle Punkte eines Haars tragen seine Wurzel. */
export function hairGeometry(skin: THREE.BufferGeometry, count = HAIRS.count): THREE.BufferGeometry {
  let seed = 11;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const from = (name: string) => skin.getAttribute(name);
  const [position, normal, tangent, uv, skinIndex, skinWeight, furLength] =
    ['position', 'normal', 'tangent', 'uv', 'skinIndex', 'skinWeight', 'furLength'].map(from) as THREE.BufferAttribute[];
  const index = skin.index!;
  const triangles = index.count / 3;
  const sums = new Float64Array(triangles);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let sum = 0;
  for (let t = 0; t < triangles; t++) {
    const [i, j, k] = [index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2)];
    a.fromBufferAttribute(position!, i);
    b.fromBufferAttribute(position!, j).sub(a);
    c.fromBufferAttribute(position!, k).sub(a);
    const length = (furLength!.getX(i) + furLength!.getX(j) + furLength!.getX(k)) / 3;
    sum += b.cross(c).length() * THREE.MathUtils.smoothstep(length, HAIRS.shortest * 0.5, HAIRS.shortest * 1.5) * (0.35 + length / 0.01 + 3 * (1 - THREE.MathUtils.smoothstep(length, 0.004, 0.0075)));
    sums[t] = sum;
  }

  const total = count * VERTICES;
  const out = {
    position: new Float32Array(total * 3), normal: new Float32Array(total * 3), tangent: new Float32Array(total * 4), uv: new Float32Array(total * 2),
    skinIndex: new Uint16Array(total * 4), skinWeight: new Float32Array(total * 4),
    /** Länge, zwei Zufallszahlen, Einzug der Haut */
    hair: new Float32Array(total * 4),
    /** Stelle entlang des Haars, Seite */
    strand: new Float32Array(total * 2),
  };
  const faces = new Uint32Array(count * (JOINTS * 2 - 1) * 3);
  let face = 0;
  for (let n = 0; n < count; n++) {
    const want = random() * sum;
    let [low, high] = [0, triangles - 1];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (sums[mid]! < want) low = mid + 1;
      else high = mid;
    }
    let [u, v] = [random(), random()];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const corners = [0, 1, 2].map((i) => index.getX(low * 3 + i));
    const weights = [1 - u - v, u, v];
    const near = corners[weights.indexOf(Math.max(...weights))]!;
    const blend = (source: THREE.BufferAttribute, item: number) => corners.reduce((s, at, i) => s + source.getComponent(at, item) * weights[i]!, 0);
    const [first, second] = [random(), random()];
    const length = blend(furLength!, 0);
    const [root, facing, place] = [[0, 1, 2].map((k) => blend(position!, k)), [0, 1, 2].map((k) => blend(normal!, k)), [blend(uv!, 0), blend(uv!, 1)]];
    for (let i = 0; i < VERTICES; i++) {
      const at = n * VERTICES + i;
      for (let k = 0; k < 3; k++) {
        out.position[at * 3 + k] = root[k]!;
        out.normal[at * 3 + k] = facing[k]!;
        out.tangent[at * 4 + k] = tangent!.getComponent(near, k);
      }
      // Nächster Punkt der Haut, siehe shapes.ts. Ein eigenes Attribut wäre das neunte, WebGPU erlaubt acht.
      out.tangent[at * 4 + 3] = near;
      out.uv.set(place, at * 2);
      for (let k = 0; k < 4; k++) {
        out.skinIndex[at * 4 + k] = skinIndex!.getComponent(near, k);
        out.skinWeight[at * 4 + k] = skinWeight!.getComponent(near, k);
      }
      out.hair.set([length, first, second, length], at * 4);
      out.strand.set([Math.floor(i / 2) / JOINTS, i === VERTICES - 1 ? 0 : (i % 2) * 2 - 1], at * 2);
    }
    const base = n * VERTICES;
    for (let j = 0; j < JOINTS; j++) {
      const at = base + j * 2;
      faces.set([at, at + 1, at + 2], face);
      face += 3;
      if (j === JOINTS - 1) continue;
      faces.set([at + 1, at + 3, at + 2], face);
      face += 3;
    }
  }
  const geometry = new THREE.BufferGeometry();
  const sizes = { position: 3, normal: 3, tangent: 4, uv: 2, skinIndex: 4, skinWeight: 4, hair: 4, strand: 2 };
  for (const [name, size] of Object.entries(sizes)) geometry.setAttribute(name, new THREE.BufferAttribute(out[name as keyof typeof out], size));
  geometry.setIndex(new THREE.BufferAttribute(faces, 1));
  return geometry;
}

/** Zahl der Punkte, die bei diesem Abstand gezeichnet werden. Das kurze Fell im Gesicht braucht nur ganz nah alle Haare, bei 1,5 m ist es noch knapp die Hälfte. Die Haare liegen in zufälliger Folge, deshalb genügt ein Anfangsstück. */
export const hairRange = (distance: number): number =>
  distance > HAIRS.gone.far ? 0 : Math.round(HAIRS.count * THREE.MathUtils.lerp(1, HAIRS.far, Math.sqrt(furDistance(distance)))) * (JOINTS * 2 - 1) * 3;

/** `sun` zeigt zur Sonne, in der Welt. */
export function hairMaterial(coat: Coat, sway: Sway, sun: THREE.Vector3): THREE.MeshStandardNodeMaterial {
  const hair = attribute<'vec4'>('hair', 'vec4');
  const strand = attribute<'vec2'>('strand', 'vec2');
  const t = strand.x;
  const random = hair.y.sub(0.5).mul(2);
  const other = hair.z.sub(0.5).mul(2);
  const length = hair.x.mul(mix(float(HAIRS.length[0]), float(HAIRS.length[1]), hair.z.mul(hair.z)));

  const aside = tangentLocal.cross(normalLocal);
  const stiff = upright(hair.x, hair.w);
  const up = normalLocal.mul(float(HAIRS.rise).add(other.mul(HAIRS.stray * 0.5))).mul(stiff);
  const along = tangentLocal.mul(HAIRS.lean).add(aside.mul(random.mul(HAIRS.stray)));
  const gust = sin(time.mul(5.3).add(positionLocal.z.mul(38)).add(positionLocal.y.mul(21))).add(sin(time.mul(11).add(hair.y.mul(6.28))).mul(0.5));
  const bend = sway.add(aside.mul(gust.mul(FUR.flutter)));
  const flat = bend.sub(normalLocal.mul(bend.dot(normalLocal).min(0)));

  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, side: THREE.DoubleSide });
  const path = up.mul(t.sub(t.mul(t).mul(0.18))).add(along.mul(t.pow(1.35))).add(flat.mul(t.mul(t)));
  // Richtung des Haars an dieser Stelle, für Breite und Licht
  const direction = normalize(up.mul(float(1).sub(t.mul(0.36))).add(along.mul(t.pow(0.35).mul(1.35))).add(flat.mul(t.mul(2))));

  material.positionNode = Fn(() => {
    const root = positionLocal.toVar();
    // Aus Spielabstand trägt der Umriss das Fell allein, dort sind die Haare etwas länger.
    const center = path.mul(length).mul(wetLength()).mul(mix(float(1), mix(float(1), float(HAIRS.outline), stiff.mul(stiff)), smoothstep(FUR.calm.near, FUR.calm.far, root.sub((modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)) as unknown as THREE.Node<'vec4'>).xyz).length()))).sub(normalLocal.mul(hair.w.mul(FUR.inset * 0.72)));
    const eye = (modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)) as unknown as THREE.Node<'vec4'>).xyz.sub(root).toVar();
    const pixel = eye.length().mul(2).div((cameraProjectionMatrix as unknown as { element(i: number): THREE.Node<'vec4'> }).element(1).y.mul(screenSize.y));
    const width = mix(float(HAIRS.width.short), float(HAIRS.width.long), smoothstep(0.0035, 0.008, hair.x)).mul(hair.y.mul(0.6).add(0.7)).max(pixel.mul(HAIRS.pixels)).mul(float(1).sub(t.mul(t).mul(0.8)));
    // Aus Spielabstand zeichnen die Haare nur noch den Umriss. Auf der Fläche wären sie Körner über den ruhigen Schalen.
    const facing = normalLocal.dot(normalize(eye)).abs();
    const shown = mix(float(1), smoothstep(0.8, 0.4, facing), smoothstep(FUR.calm.near, FUR.calm.far, eye.length())).mul(smoothstep(HAIRS.gone.far, HAIRS.gone.near, eye.length()));
    const across = normalize(direction.cross(eye));
    const shift = center.add(across.mul(strand.y.mul(width).mul(shown).mul(0.5))).toVar();
    positionPrevious.addAssign(shift);
    return root.add(shift);
  })();

  const at = varying(t, 'hairAt');
  const tone = varying(hair.y, 'hairTone');
  const still = calm();
  const shade = mix(mix(float(0.72), float(1.22), smoothstep(0, 0.8, at)), float(1), still.mul(0.85));
  material.colorNode = coatColor(coat).mul(shade).mul(tone.sub(0.5).mul(0.36).mul(float(1).sub(still.mul(0.75))).add(1));

  // Ein Haar ist ein Zylinder: Es leuchtet, sobald Licht quer darauf fällt, auch von hinten.
  const toSun = uniform(sun);
  const light = normalize((cameraViewMatrix.mul(vec4(toSun, 0)) as unknown as THREE.Node<'vec4'>).xyz);
  const comb = normalize(varying(transformNormalToView(direction) as unknown as THREE.Node<'vec3'>, 'hairComb'));
  const round = normalize(light.sub(comb.mul(light.dot(comb))).add(vec3(0, 0, 1e-4)));
  // Nicht `normalView`: Das dreht sich auf der Rückseite der Bänder um und macht jedes zweite Haar schwarz.
  const surface = normalize(varying(transformNormalToView(normalLocal) as unknown as THREE.Node<'vec3'>, 'hairSurface'));
  material.normalNode = normalize(mix(surface, round, at.mul(HAIRS.scatter).mul(smoothstep(-0.75, -0.1, surface.dot(light))).mul(mix(float(1), outline(surface), still))));
  material.roughnessNode = mix(float(0.95), float(FUR.wet.roughness), wet());
  material.mrtNode = softOcclusion();
  furLight(material, { along: comb, surface, through: FUR.strand.through.hairs, covered: float(1) });
  return material;
}
