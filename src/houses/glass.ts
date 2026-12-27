import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  bool, cameraPosition, float, Fn, hash, If, mix, normalWorldGeometry, pmremTexture, positionWorld, reflectVector, select, sin, smoothstep, vec2, vec3,
} from 'three/tsl';
import { daylightIndoors, roomLight, roomLit } from '../night/windows.ts';

/**
 * Fensterglas: was sich darin spiegelt, wie sich die Scheibe wölbt und was dahinter liegt.
 * Die Spiegelung der Szene kennt nur Himmel und Boden. Dächer, Wände und Bäume gegenüber sind hier
 * als Silhouette gedacht, damit sich im Glas etwas bewegt, wenn die Katze vorbeiläuft.
 */

/** Leuchtdichte weißer Flächen im Schatten; hält Vorhänge und Zimmer im Verhältnis zur Umgebung. */
export const INTERIOR_LIGHT = 0.42;
/** Rückstrahlung einer Doppelscheibe bei senkrechtem Blick */
export const GLASS_REFLECTANCE = 0.15;
/** Wie weit der gespiegelte Himmel im Glas verblasst. Klares Blau über Vorhang und Zimmer liest sich als getönte Platte. */
const PALE = 0.6;
/** Abstand und Teilung der gespiegelten Bebauung in Metern */
const ACROSS = 64;
const PLOT = 17;
/** Halbe Breite der Kanten in Metern und Deckkraft gegen den Himmel. Harte, dunkle Umrisse lesen sich als zerrissener Vorhang. */
const SOFT = 0.55;
const HAZE = 0.6;
/** Neigung der Scheibe in rad: Einbau, Wölbung durch den Druck im Zwischenraum, feine Schlieren */
const TILT = 0.016;
const BULGE = 0.009;
const RIPPLE = 0.0018;

/** Neigung (x, y) der Scheibe. at: Meter ab Fenstermitte, y ab Unterkante; seed: Zufallswert des Fensters */
export function paneSlope(at: Node<'vec2'>, seed: Node<'float'>): Node<'vec2'> {
  const sash = seed.mul(977).add(select(at.x.greaterThan(0), float(31), float(7)));
  const tilt = vec2(hash(sash), hash(sash.add(3))).sub(0.5).mul(TILT);
  const phase = seed.mul(40);
  const bulge = vec2(sin(at.x.mul(4.6).add(phase)), sin(at.y.mul(3.4).add(phase.mul(1.7)))).mul(BULGE);
  const ripple = vec2(sin(at.x.mul(23).add(sin(at.y.mul(7)).mul(1.5))), sin(at.y.mul(19).add(sin(at.x.mul(9)).mul(1.3)))).mul(RIPPLE);
  return tilt.add(bulge).add(ripple);
}

/** Spiegelung für material.envNode; nur wo isGlass gilt, steht die gedachte Bebauung vor dem Himmel. */
export function glassSurroundings(environment: THREE.Texture, isGlass: Node<'bool'> | null = null): Node<'vec3'> {
  const sky = pmremTexture(environment) as unknown as Node<'vec3'>;
  const opposite = Fn(() => {
    const seen = sky.toVar();
    // Nur Glas rechnet die Häuserzeile, Putz und Dach nehmen den Himmel, wie er ist.
    If(isGlass ?? bool(true), () => {
      seen.assign(mix(seen, vec3(1.03, 1, 0.94).mul(seen.dot(vec3(0.27, 0.6, 0.13))), PALE));
      const n = normalWorldGeometry;
      const out = vec2(n.x, n.z).normalize();
      const ray = reflectVector;
      const flat = vec2(ray.x, ray.z);
      const ahead = flat.dot(out).max(0.08);
      // Treffer auf einer gedachten Straßenfront gegenüber
      const s = positionWorld.xz.dot(vec2(out.y, out.x.negate())).add(flat.dot(vec2(out.y, out.x.negate())).div(ahead).mul(ACROSS)).toVar();
      const y = ray.y.div(ahead).mul(ACROSS).add(1.4).toVar();
      const plot = s.div(PLOT).floor().toVar();
      const seed = hash(plot.add(640)).toVar();
      const x = s.sub(plot.add(0.5).mul(PLOT)).add(seed.sub(0.5).mul(4)).toVar();
      const half = seed.mul(1.6).add(4.2);
      const eave = seed.mul(7).fract().mul(1.6).add(3);
      const ridge = eave.add(select(seed.greaterThan(0.45), half.sub(x.abs()).mul(0.85), float(3.4)));
      const within = smoothstep(half.add(SOFT), half.sub(SOFT), x.abs());
      const house = within.mul(smoothstep(ridge.add(SOFT), ridge.sub(SOFT), y));
      const wall = mix(vec3(0.62, 0.58, 0.5), vec3(0.5, 0.47, 0.42), seed.mul(3).fract());
      const facade = mix(wall, vec3(0.13, 0.07, 0.05), smoothstep(eave.sub(SOFT), eave.add(SOFT), y).mul(select(seed.greaterThan(0.45), float(0), float(1))));
      const crown = sin(s.mul(0.31)).mul(1.5).add(sin(s.mul(0.83).add(1.3)).mul(0.9)).add(sin(s.mul(2.9)).mul(0.14)).add(sin(s.mul(7.3)).mul(0.07)).add(4.4);
      const trees = smoothstep(crown.add(SOFT * 2.5), crown.sub(SOFT * 2.5), y);
      const hedge = smoothstep(1.8, 0.8, y);
      const leaves = vec3(0.075, 0.095, 0.045);
      const color = mix(mix(leaves, facade, house), leaves.mul(0.8), hedge);
      const cover = house.max(trees).max(hedge);
      // Der Dunst nimmt der Ferne etwas Kraft.
      seen.assign(mix(seen, color.mul(daylightIndoors.mul(INTERIOR_LIGHT)), cover.mul(HAZE)));
    });
    return seen;
  })();
  return opposite;
}

/**
 * Zimmer hinter dem Glas: Der Blickstrahl läuft in einen gedachten Raum mit Vorhang.
 * at: Meter ab Fenstermitte, y ab Unterkante. paint: Zufallswert, Vorhang / 8, halbe Breite / 4. Wo visible nicht gilt, wird nicht gerechnet.
 */
export function room(at: Node<'vec2'>, paint: Node<'vec3'>, visible: Node<'bool'> = bool(true)): Node<'vec3'> {
  return Fn(() => {
    const seen = vec3(0).toVar();
    If(visible, () => {
      const n = normalWorldGeometry;
      const view = positionWorld.sub(cameraPosition).normalize();
      const right = vec3(0, 1, 0).cross(n).normalize();
      const deep = view.dot(n).negate().max(0.05);
      const ray = vec2(view.dot(right), view.y).div(deep);
      const s = paint.r;
      const curtain = paint.g.mul(8).add(0.5).floor();
      const half = paint.b.mul(4).max(0.1);
      const hit = (depth: number) => at.add(ray.mul(depth));

      const wide = s.mul(1.3).add(1.5);
      const long = s.mul(7.3).fract().mul(2).add(2.6);
      const offset = s.mul(13.7).fract().sub(0.5).mul(1.4);
      const x = at.x.add(offset);
      const tx = select(ray.x.greaterThan(0), wide.sub(x), wide.negate().sub(x)).div(select(ray.x.abs().lessThan(1e-4), float(1e-4), ray.x));
      const ty = select(ray.y.greaterThan(0), float(1.6).sub(at.y), float(-0.9).sub(at.y)).div(select(ray.y.abs().lessThan(1e-4), float(1e-4), ray.y));
      // Breite Fenster reichen über den gedachten Raum hinaus, dort ist die Wand schon erreicht.
      const t = tx.min(ty).min(long).max(0);
      const end = vec2(x, at.y).add(ray.mul(t));
      const paper = mix(vec3(0.5, 0.45, 0.36), vec3(0.42, 0.45, 0.46), s.mul(5.1).fract());
      const floorOrCeiling = select(ray.y.greaterThan(0), vec3(0.6), vec3(0.2, 0.13, 0.08));
      const wall = select(ty.lessThan(tx).and(ty.lessThan(long)), floorOrCeiling, paper);
      const block = hash(end.x.mul(1.4).add(s.mul(50)).floor().add(512));
      const atBack = select(t.greaterThan(long.sub(0.01)), float(1), float(0));
      const furniture = smoothstep(0.02, 0, end.y.sub(block.mul(1.5).sub(0.7))).mul(0.75).mul(atBack);
      // offene Tür in der Rückwand, dahinter ein hellerer Flur
      const doorway = smoothstep(0.42, 0.4, end.x.sub(offset).abs()).mul(smoothstep(1.12, 1.1, end.y)).mul(atBack).mul(select(s.mul(17).fract().greaterThan(0.5), float(1), float(0)));
      const light = t.mul(-0.55).exp().mul(0.2).add(0.006);
      const things = wall.mul(furniture.oneMinus()).add(vec3(0.12, 0.08, 0.05).mul(furniture)).toVar();
      const inside = mix(things.mul(light), vec3(0.3, 0.23, 0.15), doorway.mul(0.8)).mul(daylightIndoors).toVar();
      // Nachts brennt eine Lampe unter der Decke, vielleicht auch nicht.
      const burning = roomLit(s).toVar();
      const lamp = roomLight(s).mul(burning).toVar();
      If(burning.greaterThan(0), () => {
        const bulb = hit(1.7).sub(vec2(offset.mul(0.6), 1.12)).length();
        const nearLamp = float(1).div(end.sub(vec2(offset.mul(1.6), 1.2)).length().pow(2).mul(0.35).add(0.75));
        inside.addAssign(lamp.mul(things.mul(nearLamp).mul(1.25).add(smoothstep(0.2, 0.17, bulb).mul(2.4))));
      });

      // Stores und Schals: enge und weite Falten, je nach Haus 14 bis 24 cm hinter der Scheibe
      const c = at.add(ray.mul(s.mul(37).fract().mul(0.1).add(0.14)));
      const wave = c.x.mul(41).add(sin(c.x.mul(13).add(s.mul(40))).mul(2.4)).add(sin(c.y.mul(1.7).add(s.mul(9))).mul(0.5));
      const folds = sin(wave).mul(0.5).add(0.5).toVar();
      const cloth = mix(vec3(0.82, 0.8, 0.75), vec3(0.74, 0.62, 0.47), smoothstep(0.6, 0.9, s.mul(3.3).fract()));
      // Laibung, Rahmen und Schiene schatten den Stoff von oben und von der Seite.
      const shade = smoothstep(-0.02, 0.22, half.sub(c.x.abs())).mul(0.45).add(0.55).mul(smoothstep(1.5, 0.3, c.y).mul(0.55).add(0.45));
      const lit = cloth.mul(folds.pow(1.4).mul(0.62).add(0.26)).mul(shade);
      const sides = smoothstep(0.55, 0.6, c.x.abs().div(half).add(folds.mul(0.05)));
      const lace = smoothstep(0.03, 0, c.y.sub(0.52).sub(sin(c.x.mul(50)).abs().mul(0.03)));
      // Zwei Schals mit Spalt: dort sieht man ins dunkle Zimmer.
      const slit = s.mul(23).fract().sub(0.5).mul(half);
      const gap = smoothstep(0.02, 0.05, c.x.sub(slit).abs().sub(s.mul(31).fract().mul(0.2)));
      const net = folds.mul(0.4).add(0.36).mul(gap);
      const cover = select(curtain.equal(1), sides, select(curtain.equal(2), net, select(curtain.equal(3), lace.mul(folds.mul(0.3).add(0.55)), select(curtain.equal(4), net.max(sides), float(0)))));
      // Neben und über dem Stoff sieht man bei schrägem Blick an ihm vorbei in die dunkle Laibung.
      const past = smoothstep(0, 0.05, half.add(0.06).sub(c.x.abs()));
      const hung = mix(inside, lit.mul(daylightIndoors.mul(0.66)).add(lamp.mul(cloth).mul(folds.mul(0.24).add(0.3)).mul(smoothstep(2.4, 0.2, c.sub(vec2(offset.mul(0.5), 0.9)).length()).mul(0.7).add(0.3))), cover.mul(past));

      // Topfpflanze auf dem Fensterbrett
      const p = hit(0.05).sub(vec2(s.mul(19).fract().sub(0.5).mul(half).mul(1.3), 0));
      const pot = smoothstep(0.004, 0, p.x.abs().sub(p.y.mul(0.14).add(0.045))).mul(smoothstep(0.125, 0.12, p.y));
      const leaf = p.sub(vec2(0, 0.22));
      const spikes = sin(leaf.y.atan(leaf.x).mul(11)).mul(0.03).add(sin(leaf.y.atan(leaf.x).mul(5).add(s.mul(30))).mul(0.02)).add(0.1);
      const plant = smoothstep(0.012, 0, leaf.length().sub(spikes));
      const has = select(s.mul(29).fract().greaterThan(0.25).and(half.greaterThan(0.3)), float(1), float(0));
      const green = vec3(0.09, 0.14, 0.05).mul(leaf.y.mul(3).add(0.8)).mul(daylightIndoors);
      seen.assign(mix(mix(hung, green, plant.mul(has)), vec3(0.3, 0.15, 0.09).mul(daylightIndoors), pot.mul(has)));
    });
    return seen;
  })();
}

/** Satiniertes Türglas: der Flur dahinter nur als weicher Verlauf, von oben beschattet. */
export function satin(at: Node<'vec2'>, seed: Node<'float'>): Node<'vec3'> {
  const shapes = sin(at.y.mul(2.7).add(positionWorld.x.sub(cameraPosition.x).mul(0.35))).mul(0.25).add(0.6);
  const sparkle = hash(at.mul(180).floor().dot(vec2(1, 91))).mul(0.12).add(0.94);
  return vec3(0.15, 0.17, 0.165).mul(daylightIndoors).add(roomLight(seed).mul(roomLit(seed)).mul(0.5)).mul(shapes).mul(smoothstep(2.2, 0.4, at.y).mul(0.55).add(0.45)).mul(sparkle);
}

/** Was vom Zimmer durch die Scheibe dringt: flach gesehen fast nichts, dann spiegelt sie nur. */
export const seenThrough = (): Node<'float'> => {
  const facing = positionWorld.sub(cameraPosition).normalize().dot(normalWorldGeometry).abs();
  return facing.oneMinus().pow(5).mul(1 - GLASS_REFLECTANCE).add(GLASS_REFLECTANCE).oneMinus();
};

/**
 * Stegplatten auf dem Terrassendach: milchig, von unten hell vom Himmel durchleuchtet.
 * at: Meter, x quer zu den Stegen; dirt: Laub und Schmutz, 0 bis 1.
 */
export function multiwallGlow(at: Node<'vec2'>, tint: Node<'vec3'>, dirt: Node<'float'>): Node<'vec3'> {
  const near = smoothstep(11, 3, positionWorld.sub(cameraPosition).length());
  const web = smoothstep(0.55, 0.95, sin(at.x.mul(Math.PI / 0.032)).abs()).mul(near).mul(0.3);
  const through = select(normalWorldGeometry.y.lessThan(-0.3), float(1.9), float(0.4));
  return tint.mul(vec3(1, 0.99, 0.95)).mul(web.oneMinus()).mul(dirt.mul(0.55).oneMinus()).mul(through).mul(daylightIndoors.mul(INTERIOR_LIGHT));
}
