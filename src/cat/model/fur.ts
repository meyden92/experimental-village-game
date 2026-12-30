import * as THREE from 'three/webgpu';
import {
  Fn, attribute, dFdx, dFdy, float, instanceIndex, luminance, mix, mrt, normalLocal, normalView, normalize, positionGeometry, positionLocal, positionPrevious, positionView, positionViewDirection, diffuseColor,
  saturation, sin, smoothstep, specularColorBlended, specularF90, tangentLocal, texture, time, transformNormalToView, uniform, uv, varying, vec2, vec3,
} from 'three/tsl';
import { quality } from '../../core/quality.ts';
import { crisp } from '../../effects/detail.ts';
import type { Coat } from './coat.ts';

/**
 * Schalen ganz nah und fern je Grafikstufe. `reach` schiebt hinaus, ab wann einzelne Haare in eine ruhige Fläche übergehen:
 * Bei mehr gerechneten Bildpunkten sind sie erst weiter weg zu schmal.
 */
const STAGE = { mac: { near: 9, far: 2, reach: 1 }, hoch: { near: 16, far: 4, reach: 1.2 }, max: { near: 26, far: 7, reach: 1.45 } }[quality.name];

/** Alles, was das Aussehen des Fells bestimmt. Längen in Metern. */
export const FUR = {
  /** Schalen bei voller Nähe und in der Ferne. Die feine Zeichnung machen die Deckhaare aus hairs.ts. */
  shells: { near: STAGE.near, far: STAGE.far, /** Zuwachs je zusätzlicher Felllänge */ long: 0.3 },
  /** Kameraabstand, bis zu dem alle Schalen gezeichnet werden, und ab dem die wenigsten reichen */
  distance: { near: 0.7 * STAGE.reach, far: 6 * STAGE.reach },
  /** Kameraabstand, zwischen dem einzelne Haare in eine ruhige Fläche übergehen */
  calm: { near: 0.6 * STAGE.reach, far: 1.7 * STAGE.reach },
  /** Kameraabstand, zwischen dem die Farben für die Ferne kräftiger werden, und wie stark */
  remote: { near: 2.5, far: 12, contrast: 1.12, saturation: 0.84 },
  /** Zwischen diesen Kameraabständen treten Strähnen und Streifen gegen ihre Umgebung hervor, in jeder Grafikstufe gleich. Stärke 0 wie in der Textur */
  locks: { near: 0.6, far: 1.7, strength: 0.45 },
  /** So viel der Haarlänge liegt unter der Fläche des Modells, damit die Katze nicht dicker wird. */
  inset: 0.5,
  /** Neigung in Strichrichtung: Weg entlang des Körpers je Haarlänge */
  lean: 1.15,
  /** Wie steil sich das Haar aufrichtet, 1 steht senkrecht */
  rise: 0.72,
  /** So viel davon bleibt sehr langem Fell */
  limp: 0.62,
  /** Wiederholungen der Haartextur über die Körpertextur */
  tiling: 32,
  /** Haardicke am Ansatz als Anteil des Haarabstands */
  thickness: 0.95,
  /** Zittern der Spitzen im Wind als Anteil der Haarlänge */
  flutter: 0.16,
  rootShade: 0.58,
  tipLight: 1.2,
  roughness: 0.62,
  /** Glanz bei streifendem Licht, 1 wie eine glatte Fläche. Trockenes Fell hat ihn kaum, sonst liegen im Abendlicht weiße Flecken darauf. */
  gloss: 0.05,
  /**
   * Licht am einzelnen Haar, siehe `FurLightingModel`. Winkel in rad.
   * `tilt`: Neigung der Schuppen, sie trennt den weißen vom farbigen Glanz. `width`: Breite des weißen Glanzes.
   * `shine`: Stärke des weißen und des farbigen Glanzes. `through`: Stärke der Sonne, die durchs Haar scheint, für Deckhaare und für die
   * dichte Fläche darunter. `diffuse`: So viel vom gestreuten Licht bleibt, den Rest trägt der Glanz.
   */
  strand: { tilt: 0.05, width: 0.3, shine: { white: 0.45, colored: 1.3 }, through: { hairs: 2, body: 0.6 }, diffuse: 0.88 },
  /** Nasses Fell: Höhe am stehenden Körper, bis zu der es nass wird, am Hals zählt der Weg nach vorn mit. Dazu, was von Länge, Helligkeit, Rauheit und Glanz bleibt. `shine` ist die Rauheit oben auf den Strähnen. */
  wet: { full: 0.3, none: 0.39, length: 0.3, shade: 0.34, roughness: 0.58, shine: 0.38, gloss: 0.12 },
  /** Sättigung der Fellfarbe, 1 wie in der Textur. Warmes Abendlicht färbt das Fell schon genug. */
  /** Helles Rotfell ist sandfarben, dunkles satt. Gleich gedämpft würden die Streifen im blauen Himmelslicht violett. */
  saturation: { light: 0.56, deep: 0.54 },
  /** Helligkeit der Fellfarbe, 1 wie in der Textur. Heller als Pflaster und Holz ringsum steht die Katze wie ausgeschnitten im Bild. */
  brightness: { red: 0.67, white: 0.86 },
  /** Farbe weicher lesen, von bis (m) und um welchen Faktor */
  soft: { near: 2.5, far: 6, blur: 2.2 },
};

const TILE = 512;
const STRANDS = 64;

/**
 * Kachelbare Textur mit einem Haar je Zelle.
 * R: Nähe zur Haarmitte, G: Länge des Haars, B: Helligkeit des Haars.
 */
export function strandTexture(): THREE.DataTexture {
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const cell = TILE / STRANDS;
  const strands = Array.from({ length: STRANDS * STRANDS }, (_, i) => ({
    x: ((i % STRANDS) + random()) * cell,
    y: (Math.floor(i / STRANDS) + random()) * cell,
    length: 0.45 + 0.55 * random() ** 0.7,
    tone: random(),
  }));
  const data = new Uint8Array(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      let best = Infinity;
      let found = strands[0]!;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const s = strands[((cy + j + STRANDS) % STRANDS) * STRANDS + ((cx + i + STRANDS) % STRANDS)]!;
          let dx = Math.abs(s.x - x - 0.5);
          let dy = Math.abs(s.y - y - 0.5);
          dx = Math.min(dx, TILE - dx);
          dy = Math.min(dy, TILE - dy);
          const d = Math.hypot(dx, dy);
          if (d < best) [best, found] = [d, s];
        }
      }
      const at = (y * TILE + x) * 4;
      data[at] = 255 * Math.max(0, 1 - best / (cell * 0.72));
      data[at + 1] = 255 * found.length;
      data[at + 2] = 255 * found.tone;
      data[at + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(data, TILE, TILE);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Verschiebt den Punkt und seine Lage im vorigen Bild gleich, sonst zieht das zeitliche Hochskalieren Schlieren. */
const displaced = (offset: THREE.Node<'vec3'>) =>
  Fn(() => {
    const shift = offset.toVar();
    positionPrevious.addAssign(shift);
    return positionLocal.add(shift);
  })();

/** Haarlänge je Punkt; das Tangentenattribut trägt die Strichrichtung. */
const furShape = attribute<'vec2'>('furLength', 'vec2');
const furLength = furShape.x;
/** So tief liegt die Haut unter dem gebauten Modell, siehe fur-length.ts. Nur bei langem Fell weniger als die Haarlänge. */
const furInset = furShape.y;
/** 1 bei der roten Katze, kleiner je länger das Fell: Langes Haar legt sich, statt abzustehen. */
export const upright = (length: THREE.Node<'float'>, inset: THREE.Node<'float'>) => mix(float(FUR.limp), float(1), inset.div(length.max(1e-5)).clamp(0, 1));

/** Wie nass die Katze ist, 0 trocken bis 1 eben aus dem Wasser. Kopf und Nacken bleiben trocken. */
export const soaked = uniform(0);
// Die Grenze läuft in Zungen in das trockene Fell, sonst steht der Nacken wie ein Kragen über dem Rücken.
const wetHere = () => {
  const { x, y, z } = positionGeometry;
  const tongues = sin(x.mul(150).add(z.mul(60))).add(sin(z.mul(130).add(y.mul(90)).sub(x.mul(45)))).mul(0.014);
  return smoothstep(FUR.wet.full, FUR.wet.none, y.add(z.sub(0.08).max(0).mul(1.1)).add(tongues)).oneMinus().mul(soaked);
};
/** Nässe an dieser Stelle, für die Fläche */
export const wet = () => varying(wetHere(), 'furWet');
/** Nasses Haar liegt an. */
export const wetLength = () => mix(float(1), float(FUR.wet.length), wetHere());

/** Abstand der Katze zur Kamera in Metern */
const away = () => varying(positionView.z.negate(), 'furAway');

/** 0 bis zum Spielabstand, 1 weit weg. Dort ist die Katze nur noch wenige Bildpunkte groß. */
export const remote = () => smoothstep(FUR.remote.near, FUR.remote.far, away());

/** In der Ferne mitteln sich Streifen und Schatten zwischen den Haaren zu einem blassen Ton. Kräftigere Farben gleichen das aus. */
export const coatColor = ({ map, dark }: Coat) => {
  const at = uv();
  // Einzelne Strähnen sind ab ein paar Metern schmaler als ein Bildpunkt und werden zu Körnern: dort weicher lesen, die Streifen bleiben.
  const soft = mix(float(1), float(FUR.soft.blur), smoothstep(FUR.soft.near, FUR.soft.far, away()));
  const dx = crisp(dFdx(at)).mul(soft);
  const dy = crisp(dFdy(at)).mul(soft);
  const sharp = (texture(map, at).grad(dx, dy) as unknown as THREE.Node<'vec4'>).rgb;
  // Aus Spielabstand fehlen die Schatten zwischen einzelnen Haaren. Der Unterschied zur weichgezeichneten Umgebung ersetzt sie.
  const around = (texture(map, at).grad(dx.mul(float(7).div(soft)), dy.mul(float(7).div(soft))) as unknown as THREE.Node<'vec4'>).rgb;
  // Weißes Fell sieht mit dunklen Strähnen schmutzig aus.
  const colored = smoothstep(0.42, 0.18, around.b);
  const relief = sharp.g.add(0.02).div(around.g.add(0.02)).clamp(0.6, 1.35).pow(smoothstep(FUR.locks.near, FUR.locks.far, away()).mul(remote().oneMinus()).mul(colored).mul(FUR.locks.strength).mul(dark.mul(0.3).oneMinus()));
  const color = saturation(sharp.mul(relief).mul(mix(float(FUR.brightness.white), float(FUR.brightness.red), colored)) as unknown as THREE.Node<'vec3'>, mix(float(FUR.saturation.deep), float(FUR.saturation.light), smoothstep(0.08, 0.4, sharp.g))) as unknown as THREE.Node<'vec3'>;
  const damp = color.mul(mix(float(1), float(FUR.wet.shade), wet())) as unknown as THREE.Node<'vec3'>;
  // Der Kontrast hängt an der Helligkeit. Je Farbe gerechnet macht er das Orange knallig, die Katze sieht dann aus wie Spielzeug.
  const light = luminance(damp).max(0.001).pow(mix(float(FUR.remote.contrast - 1), float(0), dark).mul(remote()));
  return saturation(damp.mul(light) as unknown as THREE.Node<'vec3'>, mix(float(1), float(FUR.remote.saturation), remote())) as unknown as THREE.Node<'vec3'>;
};

/**
 * Umgebungsverdeckung und Kontaktschatten rechnen mit der Tiefe des Bildes. An einzelnen Haaren finden sie überall
 * Kanten und tupfen schwarze Punkte. Halbe Wirkung für beides, siehe `share` in effects/pipeline.ts.
 */
export const softOcclusion = () => mrt({ share: vec2(0.5, 0) });

/**
 * 0 ganz nah, 1 ab Spielabstand. Einzelne Haare sind dort schmaler als ein Bildpunkt: Was sie nah lebendig macht,
 * wird zu Körnern. Mit dem Abstand gehen Helligkeit und Licht der Haare deshalb in die ruhige Fläche über.
 */
export const calm = () => smoothstep(FUR.calm.near, FUR.calm.far, away());

/** 1 am Umriss, 0 auf der Fläche, die zur Kamera zeigt */
export const outline = (normal: THREE.Node<'vec3'>) => smoothstep(0.45, 0.9, float(1).sub(normal.dot(positionViewDirection).abs()));

/**
 * Fell liegt schräg, seine Fläche schaut etwas in Strichrichtung. Je kürzer es wird, desto weniger, und die Haut
 * bekommt dieselbe Neigung: Sonst hat sie am Rand des Fells ein anderes Licht, und um die Augen steht ein Ring.
 */
const combed = () => {
  const comb = normalize(varying(transformNormalToView(tangentLocal) as unknown as THREE.Node<'vec3'>, 'furComb'));
  return { comb, tilt: comb.mul(smoothstep(0.0003, 0.0045, varying(furLength, 'furCombed')).mul(0.28)) };
};

/** Spiegelung senkrecht auf ein Haar, Brechzahl 1,55 */
const F0 = 0.0465;

/** Wie ein Haar an dieser Stelle liegt, alles im Raum der Kamera */
export interface Fiber {
  /** Richtung zur Spitze */
  along: THREE.Node<'vec3'>;
  /** Fläche des Körpers, zu der das Haar gehört. Am Umriss ist das Fell dünn genug, dass Licht hindurchkommt. */
  surface: THREE.Node<'vec3'>;
  /** Stärke des Lichts durchs Haar, siehe `FUR.strand.through` */
  through: number;
  /** 0 auf nackter Haut */
  covered: THREE.Node<'float'>;
}

/**
 * Licht am Haar nach Marschner u. a. 2003, in der genäherten Form von Karis (Physically Based Hair Shading in Unreal, 2016).
 * Ein Haar ist ein durchsichtiger, gefärbter Zylinder mit schrägen Schuppen und gibt Sonne auf drei Wegen weiter:
 * R prallt außen ab (weißer Glanz), TT geht hindurch (leuchtet im Gegenlicht), TRT kehrt innen um (Glanz in Fellfarbe).
 * Alles hängt an der Farbe der Lampe samt ihrem Schatten, im Schatten eines Hauses leuchtet nichts.
 */
class FurLightingModel extends THREE.PhysicalLightingModel {
  private readonly fiber: Fiber;

  constructor(fiber: Fiber) {
    super();
    this.fiber = fiber;
  }

  direct(data: Parameters<THREE.PhysicalLightingModel['direct']>[0], builder: THREE.NodeBuilder): void {
    const { lightDirection, lightColor, reflectedLight } = data as unknown as {
      lightDirection: THREE.Node<'vec3'>; lightColor: THREE.Node<'vec3'>;
      reflectedLight: { directDiffuse: THREE.Node<'vec3'>; directSpecular: THREE.Node<'vec3'> };
    };
    const { along, surface, through, covered } = this.fiber;
    const { tilt, width, shine, diffuse } = FUR.strand;
    super.direct({ ...data, lightColor: lightColor.mul(mix(float(1), float(diffuse), covered)) } as typeof data, builder);

    const view = positionViewDirection;
    const sinLight = along.dot(lightDirection).clamp(-1, 1).toVar();
    const sinView = along.dot(view).clamp(-1, 1).toVar();
    const cosLight = sinLight.mul(sinLight).oneMinus().max(1e-4).sqrt();
    const cosView = sinView.mul(sinView).oneMinus().max(1e-4).sqrt().toVar();
    // Winkel um das Haar herum: 1 Kamera und Sonne auf derselben Seite, -1 Gegenlicht
    const around = lightDirection.dot(view).sub(sinLight.mul(sinView)).div(cosLight.mul(cosView)).clamp(-1, 1).toVar();
    const half = around.mul(0.5).add(0.5).sqrt().toVar();
    // Kosinus des halben Unterschieds der beiden Neigungen
    const cosDelta = cosLight.mul(cosView).add(sinLight.mul(sinView)).mul(0.5).add(0.5).clamp(0.05, 1).sqrt().toVar();
    const slope = sinLight.add(sinView).toVar();
    const lobe = (shift: THREE.Node<'float'>, spread: THREE.Node<'float'>) => {
      const x = slope.sub(shift).div(spread);
      return x.mul(x).mul(-0.5).exp().div(spread.mul(Math.sqrt(2 * Math.PI)));
    };
    const fresnel = (cos: THREE.Node<'float'>) => cos.oneMinus().clamp().pow(5).mul(1 - F0).add(F0);
    const color = diffuseColor.rgb.max(vec3(1e-3)).toVar();

    // Nasse Haare liegen glatt aneinander, der Glanz wird schmal.
    const spread = mix(float(width), float(width * 0.55), wet()).toVar();
    const wide = spread.mul(1.6);

    const outside = lobe(half.mul(cosView).sub(sinView.mul(tilt)).mul(-2 * tilt), spread.mul(Math.SQRT2).mul(half.max(0.25)))
      .mul(half).mul(0.25).mul(fresnel(lightDirection.dot(view).mul(0.5).add(0.5).clamp().sqrt()));

    const bent = cosDelta.mul(0.36).add(float(1.19).div(cosDelta)).reciprocal().toVar();
    const offset = half.mul(bent.mul(around.mul(-0.8).add(0.6)).add(1)).clamp(0, 1).toVar();
    const enter = fresnel(cosDelta.mul(offset.mul(offset).oneMinus().sqrt())).oneMinus();
    const depth = offset.mul(bent).pow(2).oneMinus().sqrt().mul(0.5).div(cosDelta);
    // Nur dünnes Fell lässt Sonne durch, das ist am Umriss. Mitten auf der Flanke liegt der Körper davor.
    const thin = float(1).sub(surface.dot(view).abs()).pow(2.5);
    const inside = color.pow(vec3(depth)).mul(lobe(float(tilt), spread).mul(around.mul(-3.65).sub(3.98).exp()).mul(enter.mul(enter)))
      .mul(thin).mul(through).mul(wet().mul(0.6).oneMinus());

    const inner = fresnel(cosDelta.mul(0.5));
    const back = color.pow(vec3(float(0.8).div(cosDelta))).mul(lobe(float(4 * tilt), wide).mul(around.mul(17).sub(16.78).exp()).mul(inner.oneMinus().pow(2).mul(inner)));

    // Glanz sieht nur, wer auf die Seite zur Sonne schaut: Auf der anderen steht der Körper dazwischen.
    const facing = smoothstep(-0.15, 0.35, surface.dot(lightDirection));
    reflectedLight.directSpecular.addAssign(lightColor.mul(back.mul(shine.colored).add(outside.mul(shine.white)).mul(facing).add(inside)).mul(covered));
  }
}
/** Licht auf Fell, für Haut, Schalen und Deckhaare gleich */
export function furLight(material: THREE.MeshStandardNodeMaterial, fiber: Fiber): void {
  material.setupLightingModel = () => new FurLightingModel(fiber);
  material.setupSpecular = () => {
    THREE.MeshStandardNodeMaterial.prototype.setupSpecular.call(material);
    // Den Glanz der Haare rechnet `FurLightingModel`. Als Fläche spiegelt Fell kaum, sonst liegt der Himmel als grauer Schleier in den Falten.
    specularColorBlended.assign(specularColorBlended.mul(mix(float(0.3), float(0.6), wet())));
    specularF90.assign(mix(float(FUR.gloss), float(FUR.wet.gloss), wet()));
  };
}

/** Richtung der Haare in der Fläche: im Strich, am Ansatz steiler als an der Spitze. `aside` lenkt einzelne Haare zur Seite. */
const lying = (comb: THREE.Node<'vec3'>, surface: THREE.Node<'vec3'>, height: THREE.Node<'float'>, aside: THREE.Node<'float'>) =>
  normalize(comb.mul(FUR.lean).add(surface.mul(height.mul(-0.4).add(1).mul(FUR.rise))).add(comb.cross(surface).mul(aside)));

/** Haut unter dem Fell. Sie liegt um die halbe Haarlänge tiefer als das gebaute Modell. */
export function skinMaterial(coat: Coat): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 });
  const covered = varying(smoothstep(0.0008, 0.003, furLength));
  const color = coatColor(coat);
  material.colorNode = color.mul(mix(float(1), mix(float(FUR.rootShade), float(0.86), calm()), covered));
  material.roughnessNode = mix(mix(float(0.62), float(1), covered), float(FUR.wet.roughness), wet());
  material.positionNode = displaced(normalLocal.mul(furInset).mul(-FUR.inset));
  const { comb, tilt } = combed();
  material.normalNode = normalize(normalView.add(tilt));
  material.mrtNode = softOcclusion();
  furLight(material, { along: lying(comb, normalView, float(0.3), float(0)), surface: normalView, through: FUR.strand.through.body, covered });
  material.castShadowPositionNode = positionLocal.sub(normalLocal.mul(furInset.mul(0.15).add(0.0018)));
  return material;
}

export type Sway = ReturnType<typeof uniform<'vec3', THREE.Vector3>>;

export interface FurMaterial {
  material: THREE.MeshStandardNodeMaterial;
  /** Auslenkung der Spitzen je Haarlänge in Achsen des Modells, aus Fahrtwind und Trägheit */
  sway: Sway;
  /** Zahl der Schalen, muss zu `mesh.count` passen */
  shells: { value: number };
}

/** Haare aus Schalen: Jede Instanz ist eine Schicht, Instanz 0 die äußerste, damit verdeckte Schichten früh wegfallen. */
export function furMaterial(coat: Coat, strands: THREE.Texture): FurMaterial {
  const shells = uniform(FUR.shells.near);
  const height = float(1).sub(float(instanceIndex).div(shells));
  const h = varying(height, 'furHeight');
  const length = varying(furLength, 'furLengthV');

  const material = new THREE.MeshStandardNodeMaterial({ roughness: FUR.roughness });
  const up = normalLocal.mul(height.mul(FUR.rise).add(height.mul(height).mul(-0.12)).mul(upright(furLength, furInset)));
  const along = tangentLocal.mul(height.pow(1.4).mul(FUR.lean));
  const sway = uniform(new THREE.Vector3()) as Sway;
  // Böen laufen als Wellen über das Fell.
  const gust = sin(time.mul(5.3).add(positionLocal.z.mul(38)).add(positionLocal.y.mul(21)))
    .add(sin(time.mul(8.9).sub(positionLocal.z.mul(61)).add(positionLocal.x.mul(47))).mul(0.6));
  const bend = sway.add(tangentLocal.cross(normalLocal).mul(gust.mul(FUR.flutter)));
  const flat = bend.sub(normalLocal.mul(bend.dot(normalLocal).min(0)));
  material.positionNode = displaced(up.add(along).add(flat.mul(height.mul(height)).mul(wetHere().oneMinus())).mul(furLength).sub(normalLocal.mul(furInset).mul(FUR.inset * 0.72)).mul(wetLength()));

  const clump = texture(strands, uv().mul(FUR.tiling / 7.3).add(0.37)) as unknown as THREE.Node<'vec4'>;
  // Die Haare stehen in der Textur in Reihen. Leicht verzogen fällt das Raster nicht mehr auf.
  const wave = sin(uv().yx.mul(FUR.tiling * 9.1)).add(sin(uv().mul(FUR.tiling * 23.7))).mul(0.012);
  const strand = texture(strands, uv().mul(FUR.tiling).add(wave)) as unknown as THREE.Node<'vec4'>;
  const reach = strand.g.mul(mix(mix(float(0.72), float(1.08), clump.r), mix(float(0.35), float(1.25), smoothstep(0.25, 0.6, clump.r)), wet())).clamp(0, 1);
  const rest = h.div(reach).toVar();
  material.maskNode = length.greaterThan(0.0007).and(
    strand.r.greaterThan(rest.mul(rest).mul(0.55).add(1 - FUR.thickness).add(rest.greaterThan(1).select(float(2), float(0)))),
  );
  // Schatten wirft die Haut, die Schalen wären dafür zu teuer.

  const base = coatColor(coat);
  const still = calm();
  // Kurzes Fell verdeckt seinen Ansatz nicht. Dort zeigen die Deckhaare den Strich, die Punkte der Schalen sähen aus wie Gewebe.
  const short = smoothstep(0.007, 0.0015, length);
  const tone = strand.b.sub(0.5).mul(short.oneMinus().mul(0.2).add(0.1)).add(clump.b.sub(0.5).mul(0.12)).mul(float(1).sub(still.mul(0.75))).add(1);
  const depth = mix(mix(float(FUR.rootShade), float(FUR.tipLight), smoothstep(0, 0.95, h)), float(1), still.mul(0.75));
  // Nasse Haare kleben zu Strähnen, dazwischen bleibt es dunkel.
  const wide = texture(strands, uv().mul(FUR.tiling / 17).add(0.61)) as unknown as THREE.Node<'vec4'>;
  const ridge = smoothstep(0.1, 0.75, clump.r.mul(0.45).add(wide.r.mul(0.55)));
  const locks = mix(float(1), ridge.mul(0.5).add(0.62), wet().mul(short.oneMinus()));
  material.colorNode = base.mul(tone).mul(locks).mul(mix(depth, float(1), short.mul(0.9)));

  // Haare streuen das Licht entlang des Strichs, nicht wie eine glatte Haut.
  const { comb, tilt } = combed();
  const side = strand.b.sub(0.5).mul(short.oneMinus().mul(0.75).add(0.15)).mul(mix(float(1).sub(still.mul(0.8)), float(0.5), wet()));
  material.normalNode = normalize(normalView.add(tilt).add(comb.cross(normalView).mul(side)));

  // Licht, das am Rand durch die Haarspitzen fällt
  const rim = float(1).sub(normalView.dot(positionViewDirection).abs()).pow(3);
  material.roughnessNode = mix(mix(float(FUR.roughness), float(1), rim), mix(float(0.75), float(FUR.wet.shine), ridge.mul(ridge)), wet());
  material.mrtNode = softOcclusion();
  furLight(material, { along: lying(comb, normalView, h, side), surface: normalView, through: FUR.strand.through.body, covered: float(1) });
  return { material, shells, sway };
}

/** 0 ganz nah, 1 in der Ferne */
export function furDistance(distance: number): number {
  const { near, far } = FUR.distance;
  return Math.sqrt(THREE.MathUtils.clamp((distance - near) / (far - near), 0, 1));
}

/** Zahl der Schalen nach Abstand zur Kamera. Langes Fell braucht mehr, sonst sieht man die Schichten. */
export function shellCount(distance: number, length = 1): number {
  const near = FUR.shells.near * THREE.MathUtils.clamp(1 + (length - 1) * FUR.shells.long, 1, 2);
  return Math.round(THREE.MathUtils.lerp(near, FUR.shells.far, furDistance(distance)));
}
