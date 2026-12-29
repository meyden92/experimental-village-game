import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, float, Fn, fract, max, mix, modelWorldMatrix, modelWorldMatrixInverse, normalLocal, normalWorld, positionLocal, positionWorld, pow, reflect, smoothstep,
  texture, uniform, uv, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';
import { groundNoise } from '../ground/textures.ts';
import { clothAt, swaying } from '../ground/wind.ts';
import { lateHour, nightfall } from '../night/windows.ts';

/**
 * Materialien der Wahrzeichen. Die Farbe steckt in den Eckpunkten der Modelle, die Kacheln
 * liefern nur Struktur. UV-Koordinaten sind Meter; an Wänden ist v die Höhe über dem Sockel.
 */
const PATH = `${import.meta.env.BASE_URL}landmarks/tex/`;

/** Leuchtdichte eines hellen Ladens hinter dem Schaufenster */
const SHOP_LIGHT = [0.5, 0.42, 0.31] as const;

interface Surface {
  tile: string;
  /** Größe der Kachel in Metern */
  size: [number, number];
  /** Mittelwert der Farbkachel, wird herausgerechnet */
  mean: number;
  roughness: number;
  metalness?: number;
  bump: number;
}

const SURFACES: Record<string, Surface> = {
  putz: { tile: 'putz', size: [2, 2], mean: 0.777, roughness: 0.93, bump: 0.8 },
  putzglatt: { tile: 'stein', size: [1.5, 1.5], mean: 0.79, roughness: 0.85, bump: 0.5 },
  stein: { tile: 'stein', size: [2, 2], mean: 0.79, roughness: 0.82, bump: 1 },
  /** Stein, der keinen Schatten wirft: Böden, Platten, Stufen */
  boden: { tile: 'stein', size: [1.5, 1.5], mean: 0.79, roughness: 0.92, bump: 1.2 },
  holz: { tile: 'holz', size: [1.2, 1.2], mean: 0.77, roughness: 0.75, bump: 0.8 },
  biber: { tile: 'biber', size: [1.44, 1.28], mean: 0.765, roughness: 0.85, bump: 1 },
  pfanne: { tile: 'pfanne', size: [2.4, 2.72], mean: 0.7, roughness: 0.75, bump: 1 },
  trapez: { tile: 'trapez', size: [2, 2], mean: 0.725, roughness: 0.5, metalness: 0.15, bump: 1 },
};

/** Schmutz an Putzwänden: Spritzwasser am Sockel, Läufer und Wolken auf der Fläche. */
const DIRT = { color: 0x6d6656, splashHeight: 0.7, splash: 0.4, streaks: 0.16, clouds: 0.12 };
const GLASS = { color: 0x0b0e11, roughness: 0.05, skyLow: 0xcfdcea, skyHigh: 0x6f9ad0 };

const rgb = (hex: number) => new THREE.Color(hex).toArray() as [number, number, number];

export class LandmarkMaterials {
  private readonly loader = new THREE.TextureLoader();
  private readonly textures = new Map<string, THREE.Texture>();
  private readonly materials = new Map<string, THREE.MeshStandardNodeMaterial>();
  /** 1, solange die Szene keine Umgebung zum Spiegeln hat */
  private readonly fakeSky = uniform(1);

  private readonly anisotropy: number;

  constructor(anisotropy: number) {
    this.anisotropy = anisotropy;
  }

  get(name: string): THREE.MeshStandardNodeMaterial {
    let material = this.materials.get(name);
    if (!material) {
      material = this.create(name);
      material.name = `wahrzeichen-${name}`;
      this.materials.set(name, material);
    }
    return material;
  }

  update(scene: THREE.Scene): void {
    this.fakeSky.value = scene.environment || scene.environmentNode ? 0 : 1;
  }

  /** Wartet, bis alle Kacheln geladen sind. */
  async ready(): Promise<void> {
    await Promise.all(this.loading);
  }

  dispose(): void {
    for (const m of this.materials.values()) m.dispose();
    for (const t of this.textures.values()) t.dispose();
  }

  private readonly loading: Promise<unknown>[] = [];

  private load(file: string): THREE.Texture {
    let map = this.textures.get(file);
    if (!map) {
      let done!: () => void;
      let failed!: (e: unknown) => void;
      this.loading.push(new Promise<void>((resolve, reject) => ((done = resolve), (failed = reject))));
      map = this.loader.load(`${PATH}${file}.webp`, done, undefined, () => failed(new Error(`Textur ${file} fehlt`)));
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = this.anisotropy;
      // Struktur, keine Farbe: ohne Umrechnung lesen
      map.colorSpace = THREE.NoColorSpace;
      this.textures.set(file, map);
    }
    return map;
  }

  private create(name: string): THREE.MeshStandardNodeMaterial {
    const material = new THREE.MeshStandardNodeMaterial();
    const tint = vertexColor().rgb;
    if (name === 'glas' || name === 'schaufenster') {
      // Schaufenster zeigen den hellen Raum dahinter, dessen Farbe steckt in den Eckpunkten.
      this.glass(material);
      if (name === 'schaufenster') {
        material.colorNode = tint;
        // Abends brennt im Laden Licht, nach elf nur noch die Nachtbeleuchtung.
        const night = smoothstep(0.2, 0.32, nightfall).mul(smoothstep(23, 23.05, lateHour).mul(-0.8).add(1));
        material.emissiveNode = (material.emissiveNode as THREE.Node<'vec3'>).add(tint.mul(vec3(...SHOP_LIGHT)).mul(night));
      }
      return material;
    }
    const surface = SURFACES[name];
    if (!surface) {
      material.colorNode = tint;
      material.roughness = name === 'gold' ? 0.28 : name === 'stoff' || name === 'fahne' ? 1 : 0.45;
      material.metalness = name === 'gold' ? 0.75 : name === 'metall' || name === 'blech' ? 0.35 : 0;
      if (name === 'fahne') this.flag(material);
      if (name === 'gitter') {
        const cell = abs(fract(uv().mul(vec2(30, 12))).sub(0.5));
        material.colorNode = tint.mul(mix(0.25, 1, smoothstep(0.3, 0.42, max(cell.x, cell.y))));
      }
      return material;
    }
    const { tile, size, mean, roughness, metalness = 0, bump } = surface;
    const at = uv().div(vec2(...size));
    const albedo = this.load(`${tile}_a`);
    let shade = tint.mul(texture(albedo, at).rgb.div(mean));
    if (name === 'putz') {
      const height = uv().y;
      const upright = smoothstep(0.7, 0.3, abs(normalWorld.y));
      const clouds = texture(albedo, uv().mul(0.083)).g.div(mean);
      const streak = texture(albedo, vec2(uv().x.mul(0.43), height.mul(0.021))).g.div(mean);
      const splash = smoothstep(DIRT.splashHeight, 0, height.add(clouds.sub(1).mul(3))).mul(DIRT.splash);
      const amount = splash
        .add(smoothstep(1.02, 0.86, streak).mul(DIRT.streaks))
        .add(smoothstep(1.03, 0.9, clouds).mul(DIRT.clouds))
        .mul(upright);
      shade = mix(shade, tint.mul(vec3(...rgb(DIRT.color))).mul(1.6), amount.clamp(0, 0.7));
    }
    material.colorNode = shade;
    material.normalMap = this.load(`${tile}_n`);
    // Dieselbe Kachelung wie die Farbe; normalMap liest UV direkt, deshalb über die Texturmatrix
    material.normalMap.repeat.set(1 / size[0], 1 / size[1]);
    material.normalScale.setScalar(bump);
    material.roughness = roughness;
    material.metalness = metalness;
    return material;
  }

  /** Fahnentuch im Wind. In `uv().x` steht der Abstand vom Halt in m. */
  private flag(material: THREE.MeshStandardNodeMaterial): void {
    material.side = THREE.DoubleSide;
    material.positionNode = Fn(() => {
      const world = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
      const toLocal = (v: THREE.Node<'vec3'>) => modelWorldMatrixInverse.mul(vec4(v, 0)).xyz;
      const wind = clothAt({ noise: groundNoise() }, world, modelWorldMatrix.mul(vec4(normalLocal, 0)).xyz.normalize(), uv().x);
      normalLocal.assign(toLocal(wind.normal).normalize());
      return swaying(positionLocal, (way) => toLocal(wind.shift(way)), world);
    })();
  }

  private glass(material: THREE.MeshStandardNodeMaterial): THREE.MeshStandardNodeMaterial {
    material.color.set(GLASS.color);
    material.roughness = GLASS.roughness;
    material.metalness = 0;
    const view = positionWorld.sub(cameraPosition).normalize();
    // Alte Scheiben sind nie ganz plan: jede spiegelt etwas anders.
    const pane = vec3(positionWorld.y.mul(1.7).sin(), positionWorld.x.add(positionWorld.z).mul(2.3).sin(), 0).mul(0.006);
    const n = normalWorld.add(pane).normalize();
    const mirrored = reflect(view, n);
    const fresnel = float(0.06).add(pow(float(1).sub(abs(view.dot(n))), 5).mul(0.94));
    const sky = mix(vec3(...rgb(GLASS.skyLow)), vec3(...rgb(GLASS.skyHigh)), smoothstep(0, 0.6, mirrored.y));
    const strength = smoothstep(-0.05, 0.12, mirrored.y).mul(0.85).add(0.15).mul(fresnel).mul(2.2).mul(this.fakeSky);
    material.emissiveNode = sky.mul(strength);
    return material;
  }
}
