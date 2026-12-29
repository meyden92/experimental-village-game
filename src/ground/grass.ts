import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cos, cross, float, floor, Fn, fract, If, int, ivec2, max, mix, mod, normalize, positionGeometry, select, sin,
  smoothstep, step, texture, transformNormalToView, vec2, vec3, vec4,
} from 'three/tsl';
import { cat, fadeInFrontOfCat, meetsTunnel } from '../cat/occlusion.ts';
import type { SystemFactory } from '../core/app.ts';
import { COVER, COVER_HEIGHT, LINE, MOWN, PITCH_HEIGHT, TUFT_GAIN } from './cover.ts';
import { CoverPages, PAGE, PAGE_HEIGHTS, PAGE_PIXELS, type CoverPage } from './cover-pages.ts';
import { buildBlades, buildHerbs, GRASS_CUTS, GRASS_END, GRASS_LEVELS, HERB, cutFor, densities, indexCountAt, PATCH, reachAt } from './grass-geometry.ts';
import { groundTiles } from './index.ts';
import { groundTextures, type GroundTextures } from './textures.ts';
import { still, windAt, windBefore } from './wind.ts';
import { quality } from '../core/quality.ts';

/** Farben in linearem RGB: am Fuß, an der Spitze, trocken. Je Art aus COVER. */
const COLORS = {
  lawn: { base: [0.098, 0.134, 0.04], tip: [0.224, 0.302, 0.08] },
  meadow: { base: [0.036, 0.06, 0.014], tip: [0.118, 0.18, 0.04] },
  weeds: { base: [0.05, 0.08, 0.02], tip: [0.105, 0.16, 0.042] },
  cereal: { base: [0.05, 0.075, 0.025], tip: [0.16, 0.2, 0.07] },
  dry: [0.27, 0.215, 0.105],
} as const;
/** Halbe Halmbreite in Metern bei voller Dichte */
const BLADE_WIDTH = 0.0017;
/** In den letzten Metern vor GRASS_END schrumpfen die Halme in den Boden. */
const FADE = 30;
const HERB_END = 14 * quality.grass.reach;
/** Außerhalb jedes Bildes, Vielfaches der Seitengröße */
const FAR_AWAY = PAGE * 4096;
/** Rasen, der trockener ist, wächst mager im Kies: feine, geneigte Halme in lockeren Horsten. */
const LEAN_LAWN = 0.62;
/** Rasen unter dieser Trockenheit ist Sportrasen, siehe applySurveyCover. */
const TENDED = 0.006;
/** Weiter als bis in diese Stufen reicht der Blick von der Kamera zur Katze nicht. */
const MASKED_LEVELS = 2;
/** Radius, in dem die Katze das Gras beiseitedrückt */
const CAT_PUSH = 0.27;
/** Abstand der Büschel auf festem Boden */
const TUFT = 0.31;
/** Halme so nah an der Kamera würden das Bild füllen. */
const CAMERA_CLEAR = { from: 0.18, to: 0.5 };

/** Helligkeit benachbarter Mähbahnen auf dem Sportplatz */
const PITCH_LANES = 0.13;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const vec = (c: readonly number[]): N => vec3(c[0]!, c[1]!, c[2]!);
/** Mähbahnen längs der Straßen des Dorfs wie in materials.ts: 1 und −1 im Wechsel */
const mowingLane = (at: N): N => {
  const across = at.x.mul(Math.sin((MOWN.turn * Math.PI) / 180)).add(at.y.mul(Math.cos((MOWN.turn * Math.PI) / 180))).div(MOWN.width);
  return smoothstep(0.23, 0.27, abs(fract(across).sub(0.5))).mul(2).sub(1);
};
const hash2 = (p: N): N => {
  const a = fract(vec3(p.x, p.y, p.x).mul(vec3(0.1031, 0.103, 0.0973))).toVar();
  const b = a.add(a.dot(a.yzx.add(33.33)));
  return fract(b.xx.add(b.yz).mul(b.zy));
};

/**
 * Fußpunkt und Bewuchs eines Halms aus Stück, Wuchszelle und Lage. `rootAt` liest die Geländehöhe, `chalkAt` die Linien des Sportplatzes.
 * Beides nur aufrufen, wo wirklich etwas wächst: Die meisten Plätze sind leer, und ihre Ecken sollen nichts kosten.
 */
function rootOf(pages: CoverPages, patch: N): { place: N; rootAt: () => N; cover: N; random: N; hidden: N; chalkAt: () => N } {
  const cell = attribute('cell', 'vec3') as N;
  const own = attribute('blade', 'vec4') as N;
  const origin = cell.xy.add(patch.mul(PATCH)).toVar();
  const turn = hash2(origin).toVar();
  // Jede Wuchszelle gespiegelt oder gedreht, damit sich nichts sichtbar wiederholt.
  const flat = own.xy.sub(PATCH / 2);
  const swapped = select(turn.x.greaterThan(0.5), flat.yx, flat) as N;
  const side = vec2(select(turn.y.greaterThan(0.5), 1, -1), select(fract(turn.x.mul(7.3)).greaterThan(0.5), 1, -1));
  const even = origin.add(PATCH / 2).add(swapped.mul(side)).toVar();
  // Auf festem Boden stehen Pflanzen in Büscheln: Halme an gemeinsame Mittelpunkte rücken.
  const inEven = (mod as N)(origin, PAGE).add(even.sub(origin));
  const growth = (texture(pages.cover, ivec2(inEven.mul(PAGE_PIXELS / PAGE).clamp(0, PAGE_PIXELS - 1))) as N).setSampler(false).depth(int(cell.z.add(0.5))).toVar();
  const there = floor(growth.b.mul(255).add(0.5));
  const inTuft = select(there.equal(COVER.weeds), 0.24, select(there.equal(COVER.lawn).and(growth.a.greaterThan(LEAN_LAWN)), 0.42, 1));
  const knot = floor(even.div(TUFT)).toVar();
  const middle = knot.add(hash2(knot).mul(0.7).add(0.15)).mul(TUFT);
  const place = mix(middle, even, inTuft).toVar() as N;
  const inPage = (mod as N)(origin, PAGE).add(place.sub(origin)).clamp(0, PAGE - 0.001).toVar();
  const layer = int(cell.z.add(0.5));
  const load = (map: THREE.Texture, at: N) => (texture(map, at) as N).setSampler(false).depth(layer);
  const random = hash2(place.mul(173.3)).toVar() as N;
  // Die Bewuchskarte leicht verrauscht lesen, sonst sieht man ihre Pixel als Stufen.
  const pixel = inPage.mul(PAGE_PIXELS / PAGE).add(random.sub(0.5).mul(1.6)).clamp(0, PAGE_PIXELS - 1);
  const cover = load(pages.cover, ivec2(pixel)).toVar();
  const rootAt = (): N => {
    const base = (floor(inPage) as N).toVar();
    const f = inPage.sub(base).toVar() as N;
    const height = (dx: number, dz: number) => load(pages.heights, ivec2(base.add(vec2(dx, dz)).clamp(0, PAGE_HEIGHTS - 1))).r;
    const east = height(1, 0).toVar(), south = height(0, 1).toVar();
    // Gleiche Dreiecke wie sampleTerrain
    const y = select(
      f.x.add(f.y).lessThanEqual(1),
      height(0, 0).mul(f.x.add(f.y).oneMinus()).add(east.mul(f.x)).add(south.mul(f.y)),
      height(1, 1).mul(f.x.add(f.y).sub(1)).add(south.mul(f.x.oneMinus())).add(east.mul(f.y.oneMinus())),
    );
    return vec3(place.x, y, place.y).toVar();
  };
  // Nicht jeder Büschelplatz ist besetzt, und jedes Büschel ist verschieden dicht.
  const taken = select(there.equal(COVER.weeds), smoothstep(0.68, 1, hash2(knot.add(71.7)).x).mul(TUFT_GAIN), 1);
  const chalkAt = (): N => {
    // Weiße Linie auf Sportrasen: Abstand des Halms zur Linie aus Richtung und Lage, die sein Pixel trägt, siehe packLine
    const code = floor(growth.g.mul(255).add(0.5)).toVar();
    const angle = floor(code.div(LINE.steps)).add(0.5).mul(Math.PI / LINE.steps).toVar();
    const offset = (mod as N)(code, LINE.steps).add(0.5).div(LINE.steps).sub(0.5).mul(LINE.reach * 2);
    const beside = (fract(inEven.mul(PAGE_PIXELS / PAGE)).sub(0.5).mul(PAGE / PAGE_PIXELS) as N).dot(vec2(cos(angle), sin(angle))).sub(offset);
    const marked = there.equal(COVER.lawn).and(abs(growth.a.mul(255).sub(LINE.mark)).lessThan(0.5));
    return select(marked.and(abs(beside).lessThan(random.y.mul(0.024).add(0.043))), 1, 0);
  };
  const plain = select(cover.b.lessThan(0.002).and(cover.a.lessThan(TENDED)), vec4(cover.r, PITCH_HEIGHT / COVER_HEIGHT, cover.b, 0), cover).toVar();
  return { place, rootAt, chalkAt, cover: plain, random, hidden: step(cover.r.mul(taken), own.z.add(0.002)) as N };
}

/** Richtung und Stärke, mit der die Katze Pflanzen beiseitedrückt. */
export const catPush = (root: N): N => {
  const away = root.xz.sub(cat.xz).toVar();
  const distance = away.length().max(0.001);
  const near = smoothstep(CAT_PUSH, 0.06, distance).mul(smoothstep(0.7, 0.4, abs(root.y.sub(cat.y))));
  return vec3(away.div(distance).mul(near), near);
};
export const clearCamera = (root: N): N => smoothstep(CAMERA_CLEAR.from, CAMERA_CLEAR.to, root.sub(cameraPosition).length());

function bladeMaterial(pages: CoverPages, textures: GroundTextures, level: number, masked: boolean): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.62, metalness: 0 });
  material.specularIntensity = 0.35;
  const own = GRASS_LEVELS[level]!;
  const next = GRASS_LEVELS[level + 1];
  const full = GRASS_LEVELS[0]!.density;

  const normal = vec3(0, 1, 0).toVarying('vGrassNormal') as N;
  const tint = vec4(0).toVarying('vGrassTint') as N;
  /** Quer über den Halm −1…1 und wie sehr man ihm seine Breite ansieht */
  const rib = vec2(0).toVarying('vGrassRib') as N;
  material.positionNode = Fn(() => {
    const own4 = attribute('blade', 'vec4') as N;
    const { place, rootAt, chalkAt, cover, random, hidden } = rootOf(pages, attribute('spot', 'vec2') as N);
    const lies = vec3(place.x, -1000, place.y).toVar() as N;
    const moved = vec3(0).toVar() as N;
    If(hidden.lessThanEqual(0.5), () => {
      const root = rootAt();
      const t = positionGeometry.x.toVar();
      const side = positionGeometry.y;
      const type = floor(cover.b.mul(255).add(0.5)).toVar();
      const isMeadow = type.equal(COVER.meadow).or(type.equal(COVER.cereal));

      const distance = root.sub(cameraPosition).length().toVar();
      // Mit der Entfernung weniger, dafür breitere Halme. Der Rang entscheidet, wer zuerst geht.
      const lush = densities(level, true), other = densities(level, false);
      const isLawn = type.equal(COVER.lawn).toVar();
      const poor = isLawn.and(cover.a.greaterThan(LEAN_LAWN)).toVar();
      // Sportrasen: überall gleich hoch, ohne Kräuter, in Bahnen gemäht (Trockenheit 0, siehe applySurveyCover)
      const pitch = isLawn.and(cover.a.lessThan(TENDED)).toVar();
      const wanted = mix(select(isLawn, lush[0], other[0]), select(isLawn, lush[1], other[1]), smoothstep(own.from, next?.from ?? GRASS_END, distance)).toVar();
      const stay = smoothstep(0, 0.12, wanted.div(full).sub(own4.z).div(wanted.div(full)));
      const fade = smoothstep(GRASS_END, GRASS_END - FADE, distance);
      If(stay.mul(fade).greaterThan(0), () => {
        const chance = random.x.toVar(), chance2 = random.y.toVar();
        // In der Wiese ragen einzelne Rispen heraus.
        const stem = isMeadow.and(chance2.greaterThan(0.955));
        // Rasen: Horste von Handbreite, dazwischen niedrige Stellen, und einzelne Halme, die der Mäher stehen ließ
        const field = (texture(textures.noise, root.xz.div(11)) as N).level(0).toVar();
        const tuft = (texture(textures.noise, root.xz.div(2.3)) as N).level(0).toVar();
        // Wo oft jemand geht oder spielt, ist der Rasen niedriger, lichter und gelblicher
        const walked = (texture(textures.noise, root.xz.div(7.3).add(0.31)) as N).level(1).r.smoothstep(0.52, 0.72).mul(select(isLawn.and(pitch.not()), 1, 0)).toVar();
        const uneven = select(isLawn.and(pitch.not()), smoothstep(0.3, 0.72, tuft.r.mul(0.6).add(field.a.mul(0.4))).mul(1).add(0.82).mul(select(chance2.greaterThan(0.975), chance.mul(0.5).add(1.35), 1)).mul(mix(float(1), float(0.72), walked)), 1);
        // Rasen hat zwei Lagen: fast die Hälfte der Halme liegt niedrig und quer und deckt den Boden, der Rest steht darüber
        const under = isLawn.and(fract(own4.w.mul(9.7)).lessThan(0.45)).toVar();
        const height = cover.g.mul(COVER_HEIGHT).mul(select(under, 0.62, 1)).mul(chance.mul(0.75).add(0.5)).mul(select(stem, 1.9, 1)).mul(uneven).mul(stay).mul(fade).toVar();
        const angle = own4.w.mul(Math.PI * 2);
        const facing = vec2(cos(angle), sin(angle)).toVar();
        const push = catPush(root).toVar();
        const wind = windAt(textures, root.xz).toVar();
        const give = select(isMeadow, 1.15, 0.6);
        const lean = facing.mul(chance2.mul(0.75).add(0.12)).mul(select(stem, 0.35, select(under, 3.2, select(poor, 2.6, select(isLawn, 1.5, 1)))))
          .add(wind.mul(give))
          .add(push.xy.mul(1.5)).toVar();
        const amount = lean.length().toVar();
        const rise = float(1).div(amount.mul(amount).mul(0.8).add(1).sqrt()).toVar();
        const up = height.mul(rise).mul(clearCamera(root)).mul(push.z.mul(0.35).oneMinus())
          // Unmittelbar vor der Kamera stünden hohe Halme sonst wie Drähte durchs ganze Bild
          .min(mix(float(0.13), float(1.4), smoothstep(0.9, 5, distance)).mul(chance.mul(0.5).add(0.6))).toVar();

        const toCamera = normalize(cameraPosition.sub(root)).toVar();
        // Halme halb zur Kamera drehen, damit keiner zur Linie wird.
        const across = normalize(mix(vec3(facing.y.negate(), 0, facing.x), normalize(vec3(toCamera.z, 0, toCamera.x.negate())), level === 0 ? 0.35 : 0.75)).toVar();
        const thin = float(full).div(wanted).pow(select(isLawn, 0.76, 0.62)).mul(BLADE_WIDTH).mul(chance.mul(0.7).add(0.65)).mul(select(isMeadow, 1.15, select(under, 1.15, select(isLawn, 0.95, 1)))).mul(select(poor, 0.62, select(pitch, 1.45, 1)))
          // Hohe Halme dicht vor der Kamera wären sonst breite Streifen
          .mul(select(isLawn, 1, smoothstep(0.2, 1.6, distance).mul(0.6).add(0.4))).toVar();
        rib.assign(vec2(side, smoothstep(3, 0.8, distance)));
        const profile = select(stem, select(t.greaterThan(0.6), 1.5, 0.5), t.mul(0.55).oneMinus());
        const flat = vec3(lean.x, 0, lean.y).mul(up).mul(t.mul(t));
        const tangent = normalize(vec3(lean.x.mul(t).mul(2), 1, lean.y.mul(t).mul(2)));
        const face = cross(across, tangent).toVar();
        const turned = face.mul(select(face.dot(toCamera).lessThan(0), -1, 1));
        normal.assign(normalize(mix(turned, vec3(0, 1, 0), level === 0 ? 0.5 : 0.7)));

        const pick = (part: 'base' | 'tip') => select(type.equal(COVER.lawn), vec(COLORS.lawn[part]), select(type.equal(COVER.meadow), vec(COLORS.meadow[part]), select(type.equal(COVER.cereal), vec(COLORS.cereal[part]), vec(COLORS.weeds[part]))));
        // Jeder Halm etwas anders, dazu größere Flecken; ein Teil ist trocken.
        const hue = vec3(chance2.sub(0.5).mul(0.32).add(field.r.sub(0.5).mul(0.35)).add(1), 1, chance.sub(0.5).mul(0.25).add(1));
        const dry = step(chance.mul(0.999), cover.a.mul(field.g.mul(1.2).add(0.4)).add(walked.mul(0.4)).add(select(under, 0.2, 0)).mul(select(poor, 0.5, 1))).mul(0.85);
        const gradient = pick('base').mul(mix(float(0.75), float(1), fade.oneMinus())).toVar();
        const color = mix(gradient, pick('tip'), smoothstep(0, 0.85, t)).mul(hue).mul(chance2.mul(0.35).add(0.88)).mul(field.b.sub(0.5).mul(0.9).add(1.05)).mul(walked.mul(0.35).add(1))
          // Satte und gelbliche Horste nebeneinander
          .mul(mix(vec3(1), mix(select(isLawn, vec3(0.88, 1, 0.94), vec3(0.72, 0.86, 0.8)), select(isLawn, vec3(1.2, 1.1, 0.84), vec3(1.4, 1.14, 0.85)), smoothstep(0.32, 0.68, tuft.g)), select(pitch, 0.3, select(isLawn, 1, 0.35)))).toVar();
        // Der niedrige Bewuchs zwischen den Fahrspuren steht auf hellem Kies, der ihn von unten aufhellt
        color.mulAssign(select(poor, vec3(1.25, 1.42, 1.2), vec3(1)));
        // Lockere Horste beschatten ihren Fuß kaum, ohne dunklen Ansatz lösen sie sich im gleich hellen Kies auf
        const foot = select(poor.or(type.equal(COVER.weeds)), smoothstep(0, 0.4, t).mul(0.55).add(0.45), 1).toVar();
        color.mulAssign(select(pitch, mowingLane(root.xz).mul(PITCH_LANES).add(1), 1));
        const chalk = chalkAt().toVar();
        color.assign(mix(color, vec3(0.62, 0.65, 0.57).mul(chance2.mul(0.3).add(0.8)).mul(t.mul(0.35).add(0.65)), chalk.mul(0.92)));
        const seed = select(stem.and(t.greaterThan(0.6)), 1, 0);
        tint.assign(vec4(mix(color, vec(COLORS.dry).mul(select(isLawn, t.mul(0.55).add(0.85), t.mul(0.6).add(0.4))), max(dry.mul(chalk.oneMinus()), seed.mul(0.55))).mul(foot), t));

        const position = root.add(vec3(0, up.mul(t), 0)).add(flat).add(across.mul(side).mul(thin).mul(profile));
        const before = windBefore(textures, root.xz, wind, distance).mul(give);
        lies.assign(select(up.lessThan(0.002), lies, position));
        moved.assign(vec3(before.x, 0, before.y).mul(up).mul(t.mul(t)));
      });
    });
    return still(lies, moved);
  })();
  // Von nahem: helle Mittelrippe, dunkle Rinnen daneben, feine Längsadern, am Rand gerollt
  const wide = abs(rib.x).toVar() as N;
  const vein = mix(float(1), smoothstep(0.16, 0.05, wide).mul(0.35).add(smoothstep(0.1, 0.4, wide).mul(0.18)).add(cos(rib.x.mul(26)).mul(0.07)).add(0.8).sub(smoothstep(0.65, 1, wide).mul(0.28)), rib.y);
  material.colorNode = level === 0 ? tint.rgb.mul(vein) : tint.rgb;
  material.normalNode = transformNormalToView(normalize(normal));
  // Gegenlicht scheint durch die Halme, zur Spitze hin stärker.
  material.thicknessColorNode = tint.rgb.mul(vec3(1.25, 1.2, 0.5)).mul(tint.a.mul(0.8).add(0.2));
  material.thicknessDistortionNode = float(0.25);
  material.thicknessAmbientNode = float(0.12);
  material.thicknessAttenuationNode = float(0.55);
  material.thicknessPowerNode = float(3);
  material.thicknessScaleNode = float(3.1);
  if (masked) fadeInFrontOfCat(material);
  return material;
}

function herbMaterial(pages: CoverPages, textures: GroundTextures, masked: boolean): THREE.NodeMaterial {
  const material = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6, metalness: 0 });
  material.specularIntensity = 0.4;
  const normal = vec3(0, 1, 0).toVarying('vHerbNormal') as N;
  const tint = vec3(0).toVarying('vHerbTint') as N;
  material.positionNode = Fn(() => {
    const own = attribute('blade', 'vec4') as N;
    const lift = attribute('lift', 'float') as N;
    const { place, rootAt, cover, random } = rootOf(pages, vec2(0));
    const lies = vec3(place.x, -1000, place.y).toVar() as N;
    const moved = vec3(0).toVar() as N;
    const kind = floor(own.z.add(0.5)).toVar();
    const type = floor(cover.b.mul(255).add(0.5)).toVar();
    // Jede Art hat eigene Flecken, in denen sie dicht steht.
    const patches = (texture(textures.noise, place.div(17).add(kind.mul(0.137))) as N).level(0).toVar();
    const spot = select(kind.lessThan(2), patches.r, select(kind.equal(HERB.daisy), patches.g, patches.b));
    const wild = select(type.equal(COVER.meadow), 1, select(cover.g.greaterThan(0.045), 0.8, 0.3));
    const often = select(kind.equal(HERB.dandelion).or(kind.equal(HERB.buttercup)), wild, select(kind.equal(HERB.broadleaf), 0.7, 1));
    const blooms = kind.greaterThan(0.5).and(kind.lessThan(4.5));
    // Innerhalb eines Flecks stehen sie in Gruppen, nicht gleichmäßig verstreut.
    const group = (texture(textures.noise, place.div(select(blooms, 1.7, 3.1)).add(kind.mul(0.271))) as N).level(0).a;
    const chance = smoothstep(select(blooms, 0.36, 0.38), select(blooms, 0.48, 0.49), spot.mul(0.3).add(group.mul(0.7))).mul(often).mul(select(type.equal(COVER.weeds), cover.r.mul(1.4), 1));
    If(random.x.lessThan(chance).and(type.equal(COVER.lawn).and(cover.a.lessThan(TENDED)).not()).and(cover.r.greaterThan(0.02)), () => {
      const root = rootAt();
      const distance = root.sub(cameraPosition).length().toVar();
      If(distance.lessThan(HERB_END), () => {
        const size = smoothstep(HERB_END, HERB_END - 4, distance).mul(clearCamera(root)).toVar();
        // Klee deckt den Boden, Blüten stehen über den Halmen
        const stand = select(kind.equal(HERB.clover), 0.8, select(blooms.and(type.equal(COVER.lawn)), select(kind.equal(HERB.dandelion), 2.3, select(kind.equal(HERB.daisy), 1.85, 1.35)), 1.02));
        const height = cover.g.mul(COVER_HEIGHT).mul(random.y.mul(0.45).add(0.75)).mul(stand).clamp(0.018, 0.24).mul(size).toVar();
        // Im gemähten Rasen bleiben die Blätter am Boden klein
        const flat = type.equal(COVER.lawn).and(lift.lessThan(0.5)).and(kind.equal(HERB.broadleaf).or(kind.equal(HERB.dandelion)));
        const push = catPush(root).toVar();
        const wind = windAt(textures, place).toVar();
        const bend = wind.mul(0.8).add(random.sub(0.5).mul(0.5)).add(push.xy.mul(1.4)).toVar();
        const shape = positionGeometry.mul(size).mul(select(type.equal(COVER.meadow), 1.3, select(flat, 0.6, 1))).toVar();
        const position = root.add(shape).add(vec3(bend.x, 1, bend.y).mul(height).mul(vec3(lift, lift.mul(push.z.mul(0.5).oneMinus()), lift)));
        const n = attribute('normal', 'vec3') as N;
        normal.assign(normalize(n.add(vec3(bend.x, 0, bend.y).mul(0.4))));
        tint.assign((attribute('tint', 'vec3') as N).mul(random.y.mul(0.3).add(0.85)).mul(lift.mul(0.45).add(0.55)).mul(select(flat, 2.4, 1)));
        const before = windBefore(textures, place, wind, distance).mul(0.8);
        lies.assign(position);
        moved.assign(vec3(before.x, 0, before.y).mul(height).mul(lift));
      });
    });
    return still(lies, moved);
  })();
  material.colorNode = tint;
  material.normalNode = transformNormalToView(normalize(normal));
  material.thicknessColorNode = tint.mul(vec3(1.2, 1.15, 0.7));
  material.thicknessDistortionNode = float(0.3);
  material.thicknessAmbientNode = float(0.15);
  material.thicknessAttenuationNode = float(0.5);
  material.thicknessPowerNode = float(3);
  material.thicknessScaleNode = float(2.8);
  if (masked) fadeInFrontOfCat(material);
  return material;
}

/** Ein Netz, dessen Stücke jedes Bild neu verteilt werden. */
class Pieces {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>;
  private readonly cells: THREE.InstancedBufferAttribute;
  /** Die ersten Bilder zeichnen auch leere Netze, damit ihr Shader beim Laden übersetzt wird und nicht mitten im Spiel. */
  private warming = 4;
  private readonly found: { x: number; z: number; layer: number; distance: number }[] = [];

  constructor(attributes: Record<string, THREE.BufferAttribute>, index: THREE.BufferAttribute, material: THREE.NodeMaterial, capacity: number, indexCount = index.count) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.instanceCount = 0;
    for (const [name, data] of Object.entries(attributes)) geometry.setAttribute(name, data);
    geometry.setIndex(index);
    geometry.setDrawRange(0, indexCount);
    this.cells = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.cells.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('cell', this.cells);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
  }
  begin(): void {
    this.found.length = 0;
  }
  add(x: number, z: number, layer: number, distance: number): void {
    if (this.found.length * 3 < this.cells.array.length) this.found.push({ x, z, layer, distance });
  }
  end(): void {
    if (this.warming > 0) {
      this.warming--;
      if (this.found.length === 0) this.found.push({ x: FAR_AWAY, z: FAR_AWAY, layer: 0, distance: 0 });
    }
    const count = this.found.length;
    this.mesh.geometry.instanceCount = count;
    this.mesh.visible = count > 0;
    if (count === 0) return;
    // Von vorn nach hinten, dann verwirft die Grafikkarte verdeckte Halme vor dem Rechnen.
    this.found.sort((a, b) => a.distance - b.distance);
    this.found.forEach(({ x, z, layer }, i) => this.cells.array.set([x, z, layer], i * 3));
    this.cells.clearUpdateRanges();
    this.cells.addUpdateRange(0, count * 3);
    this.cells.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Gras, Klee und Wiesenblumen rund um die Kamera. */
export const grass: SystemFactory = async (app) => {
  const { world } = app;
  if (!world) return {};
  const textures = await groundTextures();
  const pages = new CoverPages(world, groundTiles(world));
  const group = new THREE.Group();
  group.name = 'Gras';
  const levels = GRASS_LEVELS.map((level, i) => {
    const { position, blade, patch, index } = buildBlades(level);
    const attributes = { position: new THREE.BufferAttribute(position, 3), blade: new THREE.BufferAttribute(blade, 4), spot: new THREE.BufferAttribute(patch, 2) };
    const triangles = new THREE.BufferAttribute(index, 1);
    // Nur was zwischen Kamera und Katze steht, braucht die Maske.
    const open = bladeMaterial(pages, textures, i, false);
    const masked = i < MASKED_LEVELS ? bladeMaterial(pages, textures, i, true) : null;
    // Gleiche Halme, nur kürzer gelesen: fernere Stücke rechnen keine Halme, die der Shader ausblendet.
    return GRASS_CUTS[i]!.map((from) => {
      const piecesOf = (material: THREE.NodeMaterial) => new Pieces(attributes, triangles, material, 400 * Math.ceil(quality.grass.reach ** 2), indexCountAt(i, from));
      return { open: piecesOf(open), masked: masked && piecesOf(masked) };
    });
  });
  const herbData = buildHerbs();
  const herbAttributes = {
    position: new THREE.BufferAttribute(herbData.position, 3), normal: new THREE.BufferAttribute(herbData.normal, 3), tint: new THREE.BufferAttribute(herbData.color, 3),
    blade: new THREE.BufferAttribute(herbData.blade, 4), lift: new THREE.BufferAttribute(herbData.lift, 1),
  };
  const herbIndex = new THREE.BufferAttribute(herbData.index, 1);
  const [herbs, maskedHerbs] = [false, true].map((masked) => new Pieces(herbAttributes, herbIndex, herbMaterial(pages, textures, masked), 300 * Math.ceil(quality.grass.reach ** 2))) as [Pieces, Pieces];
  const all = [...levels.flat().flatMap(({ open, masked }) => (masked ? [open, masked] : [open])), herbs, maskedHerbs];
  for (const pieces of all) group.add(pieces.mesh);
  app.scene.add(group);

  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const box = new THREE.Box3();
  const patches = PAGE / PATCH;

  /** Teilt ein Stück so lange, bis es zur Entfernung passt. */
  const visit = (page: CoverPage, x: number, z: number, level: number): void => {
    const { size } = GRASS_LEVELS[level]!;
    const c0 = (x - page.x) / PATCH;
    const r0 = (z - page.z) / PATCH;
    let any = false;
    let reach = 0, inLawn = 0;
    for (let r = r0; r < r0 + size / PATCH; r++) {
      for (let c = c0; c < c0 + size / PATCH; c++) {
        if (page.dense[r * patches + c]! > 2) any = true;
        reach = Math.max(reach, page.reach[r * patches + c]!);
        inLawn = Math.max(inLawn, page.lawnReach[r * patches + c]!);
      }
    }
    if (!any) return;
    box.min.set(x - 0.3, page.low - 0.2, z - 0.3);
    box.max.set(x + size + 0.3, page.high + 1.2, z + size + 0.3);
    const distance = box.distanceToPoint(app.camera.position);
    if (distance > GRASS_END || (!frustum.intersectsBox(box) && !app.mirrored?.intersectsBox(box)) || app.hiding?.box(box)) return;
    if (level === 0 || distance >= GRASS_LEVELS[level]!.from) {
      const { open, masked } = levels[level]![cutFor(level, distance, reachAt(level, distance, inLawn, reach))]!;
      const free = !meetsTunnel(box);
      (free ? open : masked ?? open).add(x, z, page.layer, distance);
      if (size === PATCH && distance < HERB_END) (free ? herbs : maskedHerbs).add(x, z, page.layer, distance);
      return;
    }
    const smaller = GRASS_LEVELS[level - 1]!.size;
    for (let dz = 0; dz < size; dz += smaller) for (let dx = 0; dx < size; dx += smaller) visit(page, x + dx, z + dz, level - 1);
  };

  return {
    update() {
      const { x, z } = app.camera.position;
      pages.update(x, z, GRASS_END);
      app.camera.updateMatrixWorld();
      matrix.multiplyMatrices(app.camera.projectionMatrix, app.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(matrix, app.camera.coordinateSystem, app.camera.reversedDepth);
      for (const pieces of all) pieces.begin();
      const top = GRASS_LEVELS.length - 1;
      const { size } = GRASS_LEVELS[top]!;
      for (let pz = Math.floor((z - GRASS_END) / PAGE); pz <= Math.floor((z + GRASS_END) / PAGE); pz++) {
        for (let px = Math.floor((x - GRASS_END) / PAGE); px <= Math.floor((x + GRASS_END) / PAGE); px++) {
          const page = pages.at(px, pz);
          if (!page) continue;
          for (let dz = 0; dz < PAGE; dz += size) for (let dx = 0; dx < PAGE; dx += size) visit(page, page.x + dx, page.z + dz, top);
        }
      }
      for (const pieces of all) pieces.end();
    },
    prepare: (x, z, radius) => pages.prepare(x, z, Math.min(radius, GRASS_END)),
    dispose() {
      app.scene.remove(group);
      for (const pieces of all) pieces.dispose();
      pages.dispose();
    },
  };
};
