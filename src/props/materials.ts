import * as THREE from 'three/webgpu';
import {
  Fn, If, attribute, cameraViewMatrix, cos, float, int, mix, modelWorldMatrix, normalLocal, normalView, positionGeometry, positionLocal, positionPrevious, positionView, positionWorld, sin, smoothstep,
  texture, time, uv, varying, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';
import { loadTexture } from '../core/textures.ts';
import { groundNoise } from '../ground/textures.ts';
import { clothAt, swaying } from '../ground/wind.ts';
import { sunlight } from '../sky/sunlight.ts';
import { poolCorner, type Corner } from './pool.ts';
import { ThinBars } from './thin.ts';

/**
 * Ein Materialsatz für alle Teile. Farbe, Rauheit, Metall und Texturebene stehen in den Ecken,
 * Lage und Einfärbung je Exemplar in `propA` bis `propC`. So reichen wenige Shader für alles. `line` sind Leitungen, die immer
 * mindestens einen Bildpunkt breit bleiben; kit.ts teilt sie zu. `cloth` sind Wäsche und Fahnen, die im Wind schwingen; statt
 * Metall steht in ihren Ecken der Abstand vom Halt in m.
 */
export const PART_NAMES = ['kit', 'cut', 'veil', 'car', 'scan', 'scancut', 'line', 'cloth'] as const;
export type PartName = (typeof PART_NAMES)[number];

/** Leitung: halbe Dicke im Modell und die echte, in m; `pale` ist das Aufhellen in der Ferne. Mehr davon färbt die Abendsonne orange. */
const LINE = { model: 0.02, real: 0.009, pale: 0.16 };
const CLEARCOAT = { strength: 1, roughness: 0.04 };
/** Drähte sind schmaler als ein Bildpunkt und verschwänden sonst in der Ferne. */
const VEIL_BOOST = 1.25;
/** Blätter: wie viel Licht durchscheint und wie weit die Fläche zum Himmel zeigt; ohne beides sind sie im Gegenlicht schwarz */
const LEAF = { through: [1.3, 1.2, 0.5] as const, up: 0.5 };
/** Stoff im Gegenlicht behält seine Farbe, grünliches Licht wie durch Blätter machte weiße Fahnen gelb. */
const CLOTH_THROUGH = [1, 1, 1] as const;
/** Folien: ab welcher Glätte sie zum Rand hin dichter werden, und wie stark */
const FILM = { smooth: 0.25, rough: 0.42, rim: 0.6 };
const NORMAL_STRENGTH = 0.9;
/** Wasser in Becken: alles in `kit`, was glatter ist als `below`. Wellen je [Richtung x, z, Tempo, Neigung], Zahlen je Meter und Sekunde. */
const WATER = {
  below: 0.022,
  rough: 0.05,
  waves: [[5.1, 2.3, 1.1, 0.02], [-3.2, 6.4, 1.5, 0.016], [11.7, -8.3, 2.3, 0.012], [-15.1, -12.9, 2.9, 0.008]] as const,
  /** Lichtnetz auf dem Beckenboden */
  caustics: 0.2,
};
/** Gebrauchsspuren. Farben als Rückstrahlwerte, Muster je Meter; `layer` ist die fleckige Metall-Ebene. */
const WEAR = {
  layer: 3,
  coarse: 0.9,
  fine: 4.3,
  footHeight: 0.2,
  dirt: [0.115, 0.088, 0.06] as const,
  dust: [0.36, 0.32, 0.26] as const,
  amount: { kit: 1, cut: 0, veil: 0.1, car: 0.3, scan: 0.45, scancut: 0, line: 0, cloth: 0 },
};

/** So weit (m) rückt Stoff zur Sonne, bevor er in der Schattenkarte nachsieht: etwas mehr, als seine Falten tief sind */
const CLOTH_LIFT = 0.12;

type Parts = Record<PartName, THREE.NodeMaterial>;

/** Ein Netz, das sich bewegt: Es hat eine eigene Matrix statt der Werte in `propA` bis `propC`. */
export interface Driven {
  tint: THREE.Node<'vec3'>;
  /** Verschiebt das Muster der Gebrauchsspuren, damit gleiche Autos sich unterscheiden */
  shift: THREE.Node<'vec3'>;
  /** Dreht Teile wie Räder gegen den Rest, im Raum des Modells */
  turn(position: THREE.Node<'vec3'>, normal: THREE.Node<'vec3'>): {
    position: THREE.Node<'vec3'>;
    normal: THREE.Node<'vec3'>;
    /** Lage im Bild davor, wenn die Bewegung nicht in der Matrix steckt */
    previous?: THREE.Node<'vec3'>;
  };
}

export interface PropMaterials {
  /** Für ganze Netze */
  byPart: Parts;
  /** Für die Päckchen aus pool.ts */
  pooled(pool: THREE.DataTexture): Parts;
  /** Für fahrende Autos und Umgeworfenes, siehe src/traffic/car-model.ts und src/mischief/stage.ts */
  driven(part: PartName, driven: Driven): THREE.NodeMaterial;
  /** Hält die Leitungen breit genug; vor jedem Bild zu aktualisieren */
  thin: ThinBars;
  dispose(): void;
}

export async function loadPropMaterials(): Promise<PropMaterials> {
  const [own, scan] = await Promise.all([loadMaps(''), loadMaps('scan-')]);
  const made: THREE.NodeMaterial[] = [];
  const thin = new ThinBars();
  const all = (corner: Corner): Parts =>
    Object.fromEntries(
      PART_NAMES.map((part) => {
        const material = createMaterial(part, part.startsWith('scan') ? scan : own, own.color, corner, thin);
        made.push(material);
        return [part, material];
      }),
    ) as Parts;
  return {
    byPart: all(meshCorner()),
    thin,
    pooled: (pool) => all(poolCorner(pool)),
    driven(part, driven) {
      const material = createMaterial(part, part.startsWith('scan') ? scan : own, own.color, meshCorner(), thin, driven);
      made.push(material);
      return material;
    },
    dispose() {
      for (const material of made) material.dispose();
      for (const map of [own.color, own.surface, scan.color, scan.surface]) map.dispose();
    },
  };
}

interface Maps {
  color: THREE.Texture;
  surface: THREE.Texture;
}

async function loadMaps(name: '' | 'scan-'): Promise<Maps> {
  const [color, surface] = await Promise.all([loadTexture(`${name}color`), loadTexture(`${name}normal`)]);
  return { color, surface };
}

/** Die Ecke eines gewöhnlichen Netzes */
function meshCorner(): Corner {
  const surface = attribute<'vec4'>('_mat', 'vec4');
  return {
    position: positionGeometry,
    normal: vec3(normalLocal),
    uv: uv(),
    color: vertexColor().rgb,
    layer: surface.x.mul(255),
    surface: surface.yzw,
  };
}

function createMaterial(part: PartName, maps: Maps, wearMap: THREE.Texture, corner: Corner, thin: ThinBars, driven?: Driven): THREE.NodeMaterial {
  const cloth = part === 'cloth';
  const leafy = part === 'cut' || part === 'scancut' || cloth;
  const material = part === 'car' ? new THREE.MeshPhysicalNodeMaterial() : leafy ? new THREE.MeshSSSNodeMaterial() : new THREE.MeshStandardNodeMaterial();
  material.name = `Ausstattung ${part}`;

  const surface = varying(corner.surface);
  const layer = varying(corner.layer).add(0.5).toInt();
  const at = varying(corner.uv);
  // Exemplar: Ort und Drehung; Streckung, Steigung, Maßstab; Farbe
  const place = attribute<'vec4'>('propA', 'vec4');
  const shape = attribute<'vec4'>('propB', 'vec4');
  const tint = driven ? driven.tint : varying(attribute<'vec4'>('propC', 'vec4').rgb);

  material.positionNode = driven ? Fn(() => {
    const { position, normal, previous } = driven.turn(corner.position, corner.normal);
    normalLocal.assign(normal);
    // Die Drehung der Räder bleibt ohne Bewegungsvektor, die Fahrt steckt in der Matrix.
    positionPrevious.assign(previous ?? position);
    return position;
  })() : Fn(() => {
    const c = cos(place.w);
    const s = sin(place.w);
    const turn = (v: THREE.Node<'vec3'>) =>
      vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    const local = vec3(
      corner.position.x.mul(shape.x),
      corner.position.y.mul(shape.z).add(corner.position.x.mul(shape.x).mul(shape.y)),
      corner.position.z.mul(shape.z),
    );
    const normal = turn(corner.normal);
    normalLocal.assign(normal);
    const seat = turn(local).add(place.xyz);
    if (cloth) {
      const world = modelWorldMatrix.mul(vec4(seat, 1)).xyz.toVar();
      const wind = clothAt({ noise: groundNoise() }, world, normal, corner.surface.y.mul(shape.z));
      normalLocal.assign(wind.normal);
      return swaying(seat, wind.shift, world);
    }
    // Die Normale zeigt von der Mitte der Leitung nach außen.
    const moved = part === 'line' ? seat.add(normal.mul(thin.radius(seat, float(LINE.real)).sub(LINE.model))) : seat;
    // Alles steht still: Für Bewegungsvektoren gilt dieselbe Lage wie im Bild davor.
    positionPrevious.assign(moved);
    return moved;
  })();

  const albedo = texture(maps.color, at).depth(layer);
  const detail = texture(maps.surface, at).depth(layer);
  const paint = part === 'veil' ? vec3(1) : mix(vec3(1), tint.mul(2), surface.z);
  const clean = varying(corner.color).mul(albedo.rgb).mul(2).mul(paint);

  // Gebrauchsspuren: Spritzschmutz am Fuß, Staub und Ausbleichen oben, Flecken überall.
  // Das Muster hängt an der Lage in der Welt, damit kein Exemplar dem anderen gleicht.
  const spot = varying(driven ? corner.position.add(driven.shift) : positionLocal.xyz);
  const height = varying(driven ? corner.position.y : corner.position.y.mul(shape.z));
  const up = varying(normalLocal.y);
  const flat = vec2(spot.x.add(spot.z), spot.y.add(spot.z.sub(spot.x).mul(0.5)));
  const coarse = texture(wearMap, flat.mul(WEAR.coarse)).depth(int(WEAR.layer)).r;
  const fine = texture(wearMap, flat.mul(WEAR.fine)).depth(int(WEAR.layer)).r;
  const blotch = smoothstep(0.38, 0.9, coarse.mul(0.65).add(fine.mul(0.35)));
  const amount = WEAR.amount[part];
  const foot = smoothstep(WEAR.footHeight, 0, height.add(blotch.sub(0.5).mul(0.16))).mul(blotch.mul(0.7).add(0.45));
  const dust = smoothstep(0.35, 0.95, up).mul(blotch.mul(0.5).add(0.25));
  const stain = blotch.mul(0.5).add(0.62);
  const worn = mix(mix(clean.mul(mix(float(1), stain, amount)), vec3(...WEAR.dust), dust.mul(amount * 0.42)), vec3(...WEAR.dirt), foot.mul(amount * 0.65).clamp(0, 0.85));
  material.colorNode = vec4(worn, 1);
  if (part === 'line') material.colorNode = vec4(varying(thin.color(positionLocal, float(LINE.real), corner.color, LINE.pale)), 1);
  material.roughnessNode = mix(surface.x.mul(detail.b).mul(2), float(0.95), foot.add(dust.mul(0.6)).mul(amount).clamp(0, 0.9)).clamp(0.04, 1);
  material.metalnessNode = cloth ? float(0) : surface.y;
  const slope = detail.rg.mul(2).sub(1);
  material.normalNode = bumped(vec3(slope.mul(NORMAL_STRENGTH), float(1).sub(slope.dot(slope)).max(0.05).sqrt()), at);
  if (part === 'kit') addWater(material, surface.x, clean, spot);

  if (leafy) {
    const soft = cloth ? float(1) : surface.y.oneMinus();
    const normal = material.normalNode as THREE.Node<'vec3'>;
    material.normalNode = mix(normal, cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz, soft.mul(LEAF.up)).normalize();
    if (material instanceof THREE.MeshSSSNodeMaterial) {
      material.thicknessColorNode = worn.mul(vec3(...(cloth ? CLOTH_THROUGH : LEAF.through))).mul(soft);
      material.thicknessDistortionNode = float(0.3);
      material.thicknessAmbientNode = float(0.1);
      material.thicknessAttenuationNode = float(0.6);
      material.thicknessPowerNode = float(2.5);
      material.thicknessScaleNode = float(2.7);
    }
    material.side = THREE.DoubleSide;
    if (!cloth) {
      material.opacityNode = albedo.a;
      material.alphaTest = 0.4;
    }
    // Falten beschatten sich sonst selbst, und an ihren Flanken wird die grobe Schattenkarte als Klötzchen sichtbar.
    if (cloth) material.receivedShadowPositionNode = positionWorld.add((sunlight.direction as THREE.Node<'vec3'>).mul(CLOTH_LIFT));
  }
  if (part === 'veil') {
    material.side = THREE.DoubleSide;
    material.transparent = true;
    material.forceSinglePass = true;
    material.depthWrite = false;
    // Glatte Folie spiegelt zum Rand hin und deckt dort mehr als ein rauer Draht.
    const facing = positionView.normalize().dot(normalView).abs();
    const rim = facing.oneMinus().pow(3).mul(smoothstep(FILM.rough, FILM.smooth, surface.x)).mul(FILM.rim);
    material.opacityNode = mix(albedo.a.mul(VEIL_BOOST).min(1).mul(surface.z), 1, rim);
  }
  if (part === 'car' && material instanceof THREE.MeshPhysicalNodeMaterial) {
    material.clearcoat = CLEARCOAT.strength;
    material.clearcoatRoughness = CLEARCOAT.roughness;
  }
  return material;
}

/** Macht aus den glattesten Flächen des Materials Wasser: kein Staub, kleine Wellen, ein wanderndes Lichtnetz. */
function addWater(material: THREE.MeshStandardNodeMaterial, rough: THREE.Node<'float'>, clean: THREE.Node<'vec3'>, spot: THREE.Node<'vec3'>): void {
  const { colorNode, roughnessNode, normalNode } = material;
  const water = rough.lessThan(WATER.below);
  const phase = (k: number) => {
    const [x, z, speed] = WATER.waves[k]!;
    return spot.x.mul(x).add(spot.z.mul(z)).add(time.mul(speed));
  };
  material.colorNode = Fn(() => {
    const color = vec4(colorNode as THREE.Node<'vec4'>).toVar();
    If(water, () => {
      const net = sin(phase(0).add(sin(phase(2)))).add(sin(phase(1).add(sin(phase(3))))).abs().oneMinus().max(0).pow(3);
      color.rgb.assign(clean.mul(net.mul(WATER.caustics).add(1 - WATER.caustics / 4)));
    });
    return color;
  })();
  material.roughnessNode = water.select(float(WATER.rough), roughnessNode as THREE.Node<'float'>);
  material.normalNode = Fn(() => {
    const normal = vec3(normalNode as THREE.Node<'vec3'>).toVar();
    If(water, () => {
      const lean = vec2(0).toVar();
      WATER.waves.forEach(([x, z, , tilt], k) => lean.addAssign(vec2(x, z).normalize().mul(cos(phase(k)).mul(tilt))));
      normal.assign(cameraViewMatrix.mul(vec4(lean.x.negate(), 1, lean.y.negate(), 0)).xyz.normalize());
    });
    return normal;
  })();
}

/** Wie normalMap von three.js, das die Bildkoordinaten nur aus einem Attribut des Netzes nimmt. */
function bumped(bump: THREE.Node<'vec3'>, at: THREE.Node<'vec2'>): THREE.Node<'vec3'> {
  const n = normalView;
  const [q0, q1, s0, s1] = [positionView.dFdx(), positionView.dFdy(), at.dFdx(), at.dFdy()];
  const [across, along] = [q1.cross(n), n.cross(q0)];
  const t = across.mul(s0.x).add(along.mul(s1.x));
  const b = across.mul(s0.y).add(along.mul(s1.y));
  const scale = t.dot(t).max(b.dot(b)).max(1e-20).inverseSqrt();
  return t.mul(bump.x).add(b.mul(bump.y)).mul(scale).add(n.mul(bump.z)).normalize();
}
