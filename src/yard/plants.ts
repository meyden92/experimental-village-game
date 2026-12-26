import * as THREE from 'three/webgpu';
import { attribute, float, Fn, max, mix, normalize, positionGeometry, positionWorld, sin, texture, time, transformNormalToView, uv, vec2, vec3 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { App } from '../core/app.ts';
import { catClearance } from '../cat/occlusion.ts';
import { groundTextures, type GroundTextures } from '../ground/textures.ts';
import { still, windAt } from '../ground/wind.ts';
import layout from '../../tools/yard/plants/layout.json';

/**
 * Bäume und Sträucher rund um den Hof der 19a, aus Scans von Poly Haven.
 * Netze und Texturen macht tools/yard/plants/reduce.py, die Standorte stehen in layout.json.
 */

const ROOT = `${import.meta.env.BASE_URL}yard/plants/`;
/** Bis zu dieser Entfernung (m) steht die feine Stufe, ein Strauch wechselt früher. */
const FINE = { tree: 48, shrub: 18 };
/** Ganz ausgeblendet hinter dieser Entfernung */
const END = 260;

/** Farbton je Art, multipliziert mit dem Foto, und Anteil des Lichts, das durch das Laub scheint */
const LOOK = {
  ash: { tint: [1.0, 1.0, 0.8], glow: 1.1, rough: 0.6, wind: 1 },
  lime: { tint: [0.95, 1.0, 0.7], glow: 1.1, rough: 0.62, wind: 1 },
  spruce: { tint: [0.62, 0.86, 0.72], glow: 0.35, rough: 0.7, wind: 0.5 },
  shrub: { tint: [0.72, 0.88, 0.55], glow: 0.9, rough: 0.5, wind: 0.8 },
} as const;
type Species = keyof typeof LOOK;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

function image(name: string, color: boolean, repeat: boolean): Promise<THREE.Texture> {
  return new THREE.TextureLoader().loadAsync(`${ROOT}${name}.webp`).then((map) => {
    map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.flipY = false;
    map.anisotropy = 8;
    map.wrapS = map.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    return map;
  });
}

/** Der Stamm schwankt mit den Böen, das Laub zittert zusätzlich. */
function sway(ground: GroundTextures, strength: number, leaf: boolean): N {
  return Fn(() => {
    // G Zufallswert je Blatt, B Höhe in der Pflanze
    const extra = attribute('color', 'vec4') as N;
    const world = positionWorld as N;
    const wind = windAt(ground, world.xz) as N;
    const bend = extra.b.mul(extra.b).mul(0.35 * strength);
    const shiver = leaf ? sin(time.mul(6).add(extra.g.mul(60))).mul(0.012 * strength).add(wind.x.mul(0.06 * strength)) : float(0);
    return still(positionGeometry.add(vec3(wind.x.mul(bend).add(shiver), shiver.mul(0.7), wind.y.mul(bend).add(shiver.mul(0.5)))));
  })();
}

function leafMaterial(ground: GroundTextures, species: Species, color: THREE.Texture, normal: THREE.Texture): THREE.NodeMaterial {
  const { tint, glow, rough, wind } = LOOK[species];
  const material = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, metalness: 0, roughness: rough });
  material.name = `Hof ${species} Laub`;
  const extra = attribute('color', 'vec4') as N;
  const sample = (texture(color, uv()) as N).toVar();
  const each = extra.g.toVarying('vYardLeaf') as N;
  const hue = vec3(each.mul(0.34).add(0.83), each.mul(0.2).add(0.9), float(1.1).sub(each.mul(0.3)));
  const paint = sample.rgb.mul(vec3(...tint)).mul(hue).toVar();
  // Das Innere der Krone ist dunkler, aber nie schwarz: Licht scheint durch die Blätter.
  const open = extra.r.toVarying('vYardOpen') as N;
  material.colorNode = paint.mul(mix(0.5, 1, open));
  material.aoNode = max(open, 0.25);
  const relief = (texture(normal, uv()) as N).xy.mul(2).sub(1);
  const base = normalize((attribute('normal', 'vec3') as N).toVarying('vYardNormal')) as N;
  material.normalNode = transformNormalToView(normalize(base.add(vec3(relief.x, relief.y, 0).mul(0.35))));
  material.thicknessColorNode = paint.mul(vec3(1.25, 1.2, 0.5)).mul(glow).mul(mix(0.35, 1, open));
  material.thicknessDistortionNode = float(0.35);
  material.thicknessAmbientNode = float(0.12);
  material.thicknessAttenuationNode = float(0.7);
  material.thicknessPowerNode = float(2.2);
  material.thicknessScaleNode = float(1.8);
  material.maskNode = sample.a.greaterThan(0.4).and(catClearance());
  material.maskShadowNode = sample.a.greaterThan(0.4);
  material.positionNode = sway(ground, wind, true);
  return material;
}

function woodMaterial(ground: GroundTextures, species: Species, color: THREE.Texture, normal: THREE.Texture): THREE.NodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ map: color, normalMap: normal, roughness: 0.92, metalness: 0 });
  material.name = `Hof ${species} Holz`;
  const extra = attribute('color', 'vec4') as N;
  const moss = extra.b.oneMinus().pow(14).mul(0.35);
  material.colorNode = mix((texture(color, uv()) as N).rgb.mul(vec2(1, 0.95).xyy), vec3(0.05, 0.065, 0.02), moss).mul(mix(0.55, 1, extra.r));
  material.positionNode = sway(ground, LOOK[species].wind, false);
  material.maskNode = catClearance();
  return material;
}

interface Kind {
  /** Geometrien je Fassung und Stufe, fein zuerst */
  parts: Map<string, { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; material: THREE.Material }[]>;
  heights: number[];
  materials: THREE.Material[];
  maps: THREE.Texture[];
}

async function loadKind(ground: GroundTextures, loader: GLTFLoader, species: Species): Promise<Kind> {
  const { scene } = await loader.loadAsync(`${ROOT}${species}.glb`);
  scene.updateMatrixWorld(true);
  const kind: Kind = { parts: new Map(), heights: [], materials: [], maps: [] };
  const byPart = new Map<string, Promise<THREE.Material>>();
  const materialOf = (part: string): Promise<THREE.Material> => {
    let made = byPart.get(part);
    if (!made) {
      const leaf = part === 'leaf';
      made = Promise.all([image(`${species}_${part}_c`, true, !leaf), image(`${species}_${part}_n`, false, !leaf)]).then(([color, normal]) => {
        kind.maps.push(color, normal);
        const material = leaf ? leafMaterial(ground, species, color, normal) : woodMaterial(ground, species, color, normal);
        kind.materials.push(material);
        return material;
      });
      byPart.set(part, made);
    }
    return made;
  };
  const jobs: Promise<void>[] = [];
  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const [, variant, level, part] = /^v(\d+)_l(\d+)_(\w+?)$/.exec(node.name) ?? [];
    if (!variant || !level || !part) throw new Error(`Unbekanntes Netz in ${species}.glb: ${node.name}`);
    const geometry = node.geometry as THREE.BufferGeometry;
    if (part === 'leaf' && level === '0') {
      geometry.computeBoundingBox();
      kind.heights[Number(variant)] = geometry.boundingBox!.clone().applyMatrix4(node.matrixWorld).max.y;
    }
    const matrix = node.matrixWorld.clone();
    jobs.push(materialOf(part).then((material) => {
      const key = `${variant}/${level}`;
      const list = kind.parts.get(key) ?? [];
      list.push({ geometry, matrix, material });
      kind.parts.set(key, list);
    }));
  });
  await Promise.all(jobs);
  return kind;
}

export async function createYardPlants(app: App): Promise<{ update(): void; dispose(): void }> {
  const ground = await groundTextures();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const names = [...new Set(layout.map((p) => p.species))] as Species[];
  const kinds = new Map(await Promise.all(names.map(async (name) => [name, await loadKind(ground, loader, name)] as const)));
  const root = new THREE.Group();
  root.name = 'Gehölze am Hof';
  const plants = layout.map(({ species, variant, x, z, h, wide, yaw }) => {
    const kind = kinds.get(species as Species)!;
    const size = h / kind.heights[variant]!;
    const place = new THREE.Group();
    place.rotation.y = yaw;
    place.scale.set(size * wide, size, size * wide);
    place.position.set(x, 0, z);
    const levels = [0, 1].map((level) => {
      const group = new THREE.Group();
      for (const { geometry, matrix, material } of kind.parts.get(`${variant}/${level}`) ?? []) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.applyMatrix4(matrix);
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
      }
      place.add(group);
      return group;
    });
    root.add(place);
    return { place, levels, fine: species === 'shrub' ? FINE.shrub : FINE.tree };
  });
  app.scene.add(root);
  let settled = false;
  return {
    update() {
      const { position } = app.camera;
      const near = Math.hypot(position.x + 595, position.z + 505) < END;
      root.visible = near;
      if (!near) return;
      for (const { place, levels, fine } of plants) {
        // Der Boden kann nach dem Laden der Kacheln noch wechseln
        if (!settled) place.position.y = app.ground.heightAt(place.position.x, place.position.z) - 0.05;
        const close = Math.hypot(place.position.x - position.x, place.position.z - position.z) < fine;
        levels[0]!.visible = close;
        levels[1]!.visible = !close;
      }
      settled = app.world?.tileAt(-595, -505) != null;
    },
    dispose() {
      app.scene.remove(root);
      for (const kind of kinds.values()) {
        for (const list of kind.parts.values()) for (const { geometry } of list) geometry.dispose();
        for (const thing of [...kind.materials, ...kind.maps]) thing.dispose();
      }
    },
  };
}
