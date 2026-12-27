import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { attribute, float, int, mix, normalMap, select, smoothstep, texture, uniform, uv, varying, vec2, vec3 } from 'three/tsl';
import { loadTexture } from '../core/textures.ts';
import { layerOf, LAYERS, type LayerName } from '../houses/layers.ts';
import { daylightIndoors, porchLight } from '../night/windows.ts';
import { glassSurroundings, GLASS_REFLECTANCE, INTERIOR_LIGHT, multiwallGlow, paneSlope, room, satin, seenThrough } from '../houses/glass.ts';
import { LAYER_MEAN, loadAlbedo, loadSurface } from '../houses/material.ts';
import { SHADE, SHADED } from './shade.ts';

/**
 * Materialien für die Häuser in public/yard/. uv0 sind Meter (Kacheltextur), uv1 ist der Atlas des Hauses
 * mit der Alterungsmaske: R Schmutz, G Bewuchs, B Risse und Abplatzungen, Rost oder Flechten.
 * Ein gebackenes Licht passt auf dieselbe uv1: material.lightMap mit texture.channel = 1.
 */

/** Wohin die Alterung die Farbe zieht, linear */
const GRIME = vec3(0.3, 0.245, 0.18);
const ALGAE = vec3(0.36, 0.43, 0.2);
const MORTAR = vec3(0.34, 0.31, 0.27);
const MOSS_DARK = vec3(0.028, 0.034, 0.009);
const MOSS_LIGHT = vec3(0.075, 0.074, 0.028);
const LICHEN = vec3(0.34, 0.34, 0.25);
const RUST_DARK = vec3(0.085, 0.03, 0.012);
const RUST_LIGHT = vec3(0.19, 0.075, 0.03);
/** Stärke der Alterung je Baustoff */
const RENDER_DIRT = 0.85;
const RENDER_ALGAE = 0.75;
const CRACK = 0.6;
const TILE_DIRT = 0.6;
const PAINT_DIRT = 0.75;
const RENDER_RELIEF = 1.5;
/** Umgebungslicht, das auch in der engsten Ecke einer Laibung bleibt */
const CORNER_LIGHT = 0.3;

export interface YardHouseMaterials {
  materials: Record<string, THREE.MeshStandardNodeMaterial>;
  dispose(): void;
}

export async function createYardHouseMaterials(maskName: string, environment: THREE.Texture): Promise<YardHouseMaterials> {
  const [albedo, surface, wear] = await Promise.all([
    loadAlbedo(),
    loadSurface(),
    loadTexture(maskName, { repeat: false }),
  ]);
  wear.channel = 1;

  const at = uv(0);
  const mask = texture(wear, uv(1)).rgb;
  const tint = varying(attribute<'vec3'>('color', 'vec3'));
  const dirt = smoothstep(0.08, 0.95, mask.r);
  const growth = mask.g;
  const third = mask.b;

  /** Kacheltextur in Metern; Farbe um 1, Relief und Rauheit */
  const layer = (name: LayerName, scale = 1, relief = 1, where: Node<'vec2'> = at) => {
    const size = LAYERS[name];
    const p = where.div(vec2(size[0] * scale, size[1] * scale));
    const depth = int(layerOf(name));
    const detail = texture(surface, p).depth(depth).rgb;
    const xy = detail.xy.mul(2).sub(1).mul(relief);
    const bump = vec3(xy, xy.dot(xy).oneMinus().max(0.05).sqrt()).mul(0.5).add(0.5);
    // glTF zählt v nach unten, die Texturen haben Grün nach oben.
    return { color: texture(albedo, p).depth(depth).rgb.div(LAYER_MEAN), bump, normal: normalMap(bump, vec2(1, -1)), rough: detail.z };
  };
  const make = (color: Node<'vec3'>, rough: Node<'float'>, normal: Node<'vec3'> | null, metal: Node<'float'> = float(0)) => {
    const material = new THREE.MeshStandardNodeMaterial();
    material.colorNode = color.clamp(0, 1);
    material.roughnessNode = rough.clamp(0.04, 1);
    material.metalnessNode = metal;
    if (normal) material.normalNode = normal;
    return material;
  };

  // Putz und Sockel: Wo der Putz abgeplatzt ist, liegt der graue Unterputz frei.
  const plaster = (name: LayerName, relief: number) => {
    // Zwei Körnungen, gegeneinander gedreht und je Stelle verschieden stark: eine allein liest sich als gekritzeltes Muster.
    const turned = vec2(at.x.mul(0.8).add(at.y.mul(0.6)), at.y.mul(0.8).sub(at.x.mul(0.6)));
    const patch = layer('concrete', 1.9, 0, turned).color.r.sub(1).mul(2.2).add(0.5).clamp(0, 1).toVar();
    const coarse = layer(name, 1, relief);
    const small = layer(name, 0.36, relief * 0.8, turned);
    const bump = mix(coarse.bump, small.bump, mix(float(0.75), float(0.3), patch));
    const fine = {
      color: mix(coarse.color, small.color, 0.5), rough: coarse.rough,
      normal: normalMap(bump, vec2(1, -1)),
    };
    const chip = smoothstep(0.52, 0.64, third);
    const rim = smoothstep(0.42, 0.52, third).mul(smoothstep(0.78, 0.6, third));
    // Am Rand einer Abplatzung läuft die Maske durch den Bereich der Risse; dort ist kein Riss.
    const nearby = texture(wear, uv(1)).bias(float(2.5)).b;
    const crack = third.div(0.45).clamp(0, 1).mul(smoothstep(0.55, 0.45, third)).mul(smoothstep(0.3, 0.14, nearby));
    // In den Vertiefungen des Putzes hält sich der Schmutz zuerst.
    const grain = fine.color.r;
    const soiled = dirt.mul(patch.mul(0.9).add(0.5)).mul(grain.oneMinus().mul(0.55).add(1)).mul(RENDER_DIRT).clamp(0, 0.95);
    const green = growth.mul(RENDER_ALGAE).mul(grain.oneMinus().mul(0.5).add(1)).clamp(0, 0.9);
    const skin = tint.mul(fine.color).mul(mix(vec3(1), GRIME, soiled)).mul(mix(vec3(1), ALGAE, green)).mul(crack.mul(CRACK).oneMinus());
    const under = MORTAR.mul(layer('concrete', 0.3).color).mul(dirt.mul(0.4).oneMinus());
    return make(mix(skin, under, chip).mul(rim.mul(0.14).oneMinus()), fine.rough.add(0.05), fine.normal);
  };

  // Dachziegel: gebrannter Ton, Schmutz in den Mulden, Flechten, Moospolster
  const clay = layer('concrete', 0.24, 0.8);
  const tuft = layer('renderCoarse', 0.32, 3);
  const moss = smoothstep(0.38, 0.78, growth.add(tuft.color.r.sub(1).mul(0.5)).mul(smoothstep(0, 0.25, growth)));
  const lichen = smoothstep(0.45, 0.75, third.add(clay.color.r.sub(1).mul(0.9)));
  const fired = tint.mul(mix(vec3(1), clay.color, 0.7)).mul(mix(vec3(1), vec3(0.32, 0.3, 0.29), dirt.mul(TILE_DIRT)));
  const roof = make(
    mix(mix(fired, LICHEN.mul(clay.color), lichen.mul(0.5)), mix(MOSS_DARK, MOSS_LIGHT, tuft.color.r.mul(0.6).clamp(0, 1)), moss),
    mix(clay.rough.mul(0.5).add(0.36), float(0.98), moss.max(lichen)),
    normalMap(mix(clay.bump, tuft.bump, moss), vec2(1, -1)),
  );

  // Lack: Tor, Fensterrahmen, Rollläden
  const speck = layer('concrete', 0.12, 0.35);
  const rusty = smoothstep(0.3, 0.6, third.add(speck.color.r.sub(1).mul(0.35)));
  const film = dirt.mul(speck.color.r.sub(1).mul(0.4).add(1)).mul(PAINT_DIRT).clamp(0, 0.92);
  const lacquer = make(
    mix(tint.mul(mix(vec3(1), GRIME, film)).mul(mix(vec3(1), ALGAE, growth.mul(0.6))), mix(RUST_DARK, RUST_LIGHT, speck.color.r.mul(0.5).clamp(0, 1)), rusty),
    film.mul(0.35).add(0.42).add(rusty.mul(0.35)),
    speck.normal,
  );

  const plank = layer('timber');
  const wood = make(tint.mul(plank.color).mul(mix(vec3(1), GRIME, dirt.mul(0.6))), plank.rough, plank.normal);
  const sheet = layer('concrete', 0.5, 0.3);
  const metal = make(tint.mul(mix(vec3(1), GRIME, dirt.mul(0.7))).mul(sheet.color.mul(0.35).add(0.65)), dirt.mul(0.4).add(0.38), sheet.normal, dirt.mul(0.5).oneMinus().mul(0.45));
  const cells = layer('solar');
  const solar = make(tint.mul(cells.color).mul(dirt.mul(0.25).oneMinus()), cells.rough, null);

  // Glas: uv0 trägt die Art in Hunderterschritten, die Farbe Zufallswert, Vorhang und Breite.
  const kind = at.x.div(100).add(0.5).floor();
  const pane = vec2(at.x.sub(kind.mul(100)), at.y.oneMinus());
  const paint = tint;
  const interior = uniform(INTERIOR_LIGHT);
  const glass = make(vec3(GLASS_REFLECTANCE), select(kind.equal(1), float(0.2), dirt.mul(0.12).add(0.03)), normalMap(vec3(select(kind.equal(8), vec2(0), paneSlope(pane, paint.r)), 1).mul(0.5).add(0.5), vec2(1, -1)), float(1));
  glass.envNode = glassSurroundings(environment);
  const behind = select(kind.equal(0), room(pane, paint), select(kind.equal(1), satin(pane, paint.r), select(kind.equal(3), vec3(0.5, 0.45, 0.35).mul(daylightIndoors).add(porchLight()), vec3(0.03, 0.035, 0.04).mul(daylightIndoors))));
  glass.emissiveNode = select(kind.equal(8), multiwallGlow(pane, paint.pow(vec3(2.2)), dirt), behind.mul(interior).mul(seenThrough()));

  const materials: Record<string, THREE.MeshStandardNodeMaterial> = {
    putz: plaster('renderCoarse', RENDER_RELIEF), stein: plaster('renderOld', 1), ziegel: roof, lack: lacquer, holz: wood, blech: metal, solar, glas: glass,
  };
  // Nahe Bauteile nehmen Laibungen und Rahmen Licht. Im Bildraum ist das auf ein paar Metern Abstand zu fein.
  const shade = mix(float(CORNER_LIGHT), float(1), varying(attribute<'float'>(SHADE.toLowerCase(), 'float')));
  for (const [name, material] of Object.entries(materials)) {
    material.name = name;
    if (SHADED.includes(name)) material.aoNode = shade;
  }
  return {
    materials,
    dispose() {
      wear.dispose();
      for (const material of Object.values(materials)) material.dispose();
    },
  };
}
