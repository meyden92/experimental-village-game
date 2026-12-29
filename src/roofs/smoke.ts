import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraFar, cameraNear, cameraPosition, float, fract, instanceIndex, mix, perspectiveDepthToViewZ, positionGeometry, positionView, screenUV, sin, smoothstep, texture, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { shared, sharedList } from '../core/shared.ts';
import { sunlight } from '../sky/sunlight.ts';
import type { Falling } from '../weather/falling.ts';
import { CHIMNEY_SIZE } from './format.ts';
import { ROOFS } from './level.ts';

/** Ein Schwaden lebt so viele Sekunden, steigt und wird dabei breiter. Größen als Halbmesser in m. */
const PUFF = { life: 14, rise: 0.85, small: 0.17, wide: 1.45, alpha: 0.8 };
/** Weg mit dem leichten Westwind der Vorgabe in m/s */
const BLOWN = 1.05;
/** Farbe von trockenem Holzrauch im Himmelslicht und wie stark er gegen die Sonne aufleuchtet */
const LIGHT = { tint: [0.8, 0.85, 0.94], sky: 0.56, sun: 0.055, against: 0.32 } as const;
/** Anteil aller Schornsteine, die rauchen, wenn im ganzen Ort geheizt wird */
const SHARE = 0.6;
/** Sekunden, in denen ein Feuer an- oder ausgeht */
const KINDLE = 6;
const WEST = new THREE.Vector2(0.92, 0.39);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Jeder Schornstein hat seine feste Zahl, danach fangen die Leute an zu heizen: die kleinsten zuerst. */
export const habit = (x: number, z: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** Nummern der Schornsteine, die bei dieser Heizung (0 bis 1) rauchen und nah genug sind, die nächsten zuerst */
export function smoking(chimneys: Float32Array, x: number, z: number, heat: number, reach: number, most: number): number[] {
  const found: { i: number; d: number }[] = [];
  for (let i = 0; i < chimneys.length / CHIMNEY_SIZE; i++) {
    const [cx, cz] = [chimneys[i * CHIMNEY_SIZE]!, chimneys[i * CHIMNEY_SIZE + 2]!];
    const d = Math.hypot(cx - x, cz - z);
    if (d < reach && habit(cx, cz) < heat * SHARE) found.push({ i, d });
  }
  return found.sort((a, b) => a.d - b.d).slice(0, most).map(({ i }) => i);
}

/** Rauch aus Schornsteinen als weiche Schwaden im Bild von Regen und Schnee. Alles bewegt sich im Shader. */
export class Smoke {
  private readonly chimneys: Float32Array;
  private readonly falling: Falling;
  private readonly mesh: THREE.Mesh;
  private readonly clouds = cloudTexture();
  private readonly seconds = shared(0);
  private readonly wind = shared(1);
  /** Dunst, in dem ferner Rauch verschwindet: ab hier, und in dieser Entfernung zur Hälfte */
  private readonly haze = { from: shared(0), half: shared(1000) };
  private readonly slots = Array.from({ length: ROOFS.plumes }, () => ({ chimney: -1, shown: 0, wanted: false }));
  /** Mündung und Stärke */
  private readonly data = this.slots.map(() => new THREE.Vector4());
  private readonly dataNode = sharedList(this.data, 'vec4') as N;

  constructor(falling: Falling, chimneys: Float32Array) {
    this.chimneys = chimneys;
    this.falling = falling;
    this.mesh = falling.particles('Rauch', ROOFS.plumes * ROOFS.puffs, this.material());
    this.mesh.visible = false;
    falling.join(this.mesh);
  }

  /** Verteilt die Plätze neu. `now`: ohne Übergang, nach einem Sprung der Kamera */
  look(x: number, z: number, heat: number, now: boolean): void {
    const wanted = new Set(smoking(this.chimneys, x, z, heat, ROOFS.sight, ROOFS.plumes));
    for (const slot of this.slots) slot.wanted = wanted.delete(slot.chimney);
    for (const slot of this.slots) {
      if (slot.wanted || (slot.shown > 0 && !now)) continue;
      const [next] = wanted;
      slot.shown = 0;
      slot.chimney = next ?? -1;
      if (next === undefined) continue;
      wanted.delete(next);
      slot.wanted = true;
      if (now) slot.shown = 1;
    }
  }

  update(dt: number, wind: number, haze: { from: number; half: number }): void {
    this.seconds.value += dt;
    this.wind.value = wind;
    this.haze.from.value = haze.from;
    this.haze.half.value = haze.half;
    this.mesh.visible = false;
    this.slots.forEach((slot, i) => {
      slot.shown = Math.min(1, Math.max(0, slot.shown + (slot.wanted ? dt : -dt) / KINDLE));
      const at = slot.chimney * CHIMNEY_SIZE;
      if (slot.shown > 0) this.data[i]!.set(this.chimneys[at]!, this.chimneys[at + 1]!, this.chimneys[at + 2]!, slot.shown);
      else this.data[i]!.w = 0;
      this.mesh.visible ||= slot.shown > 0;
    });
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.clouds.dispose();
  }

  private material(): THREE.NodeMaterial {
    const { falling, seconds, wind } = this;
    const material = falling.material('Rauch');
    const shade = vec4(0).toVarying('vSmoke') as N;
    /** Ausschnitt der Wolkentextur und Halbmesser des Schwadens */
    const form = vec4(0).toVarying('vSmokeForm') as N;
    material.positionNode = Fn((): N => {
      const own = attribute('seed', 'vec4') as N;
      const plume = this.dataNode.element((instanceIndex as N).toInt().div(ROOFS.puffs)).toVar();
      const turn = fract(plume.x.mul(0.137).add(plume.z.mul(0.271))).toVar();
      const part = fract((seconds as N).div(PUFF.life).add(float(instanceIndex as N).mod(ROOFS.puffs).add(own.w.mul(0.7)).div(ROOFS.puffs)).add(turn)).toVar();
      const age = part.mul(PUFF.life).toVar();
      // Was gleichzeitig herauskam, schwankt gleich: So bleibt die Fahne ein Band und zerfällt nicht in Bälle.
      const born = (seconds as N).sub(age).add(turn.mul(90)).toVar();
      const spread = part.mul(part.mul(0.65).add(0.35)).toVar();
      const sway = (vec3 as N)(sin(born.mul(0.61)).add(sin(born.mul(1.43).add(1.7)).mul(0.5)), sin(born.mul(0.93).add(0.6)).mul(0.45), sin(born.mul(0.53).add(2.1)).add(sin(born.mul(1.71)).mul(0.45))).mul(spread.mul(1.15));
      const loose = (own.xyz as N).sub(0.5).mul(spread.mul(1.5));
      // Der warme Rauch steigt erst schnell, dann trägt ihn der Wind.
      const strong = (wind as N).pow(0.75).toVar();
      const carried = age.mul(BLOWN).mul(strong).mul(smoothstep(-0.05, 0.3, part)).mul(turn.mul(0.4).add(0.8)).toVar();
      const height = float(1).sub(part.mul(-2.1).exp()).mul(PUFF.life * PUFF.rise * 0.52).div(strong.mul(0.6).add(0.4)).toVar();
      const middle = plume.xyz.add((vec3 as N)(carried.mul(WEST.x), height.add(0.05), carried.mul(WEST.y))).add(sway).add(loose).toVar();
      const way = middle.sub(cameraPosition).toVar();
      const distance = way.length().toVar();
      const toCamera = way.div(distance).negate().toVar();
      const size = mix(float(PUFF.small), float(PUFF.wide), part.pow(0.62)).mul(own.y.mul(0.5).add(0.75)).toVar();
      const width = size.max(falling.pixel(distance).mul(0.8)).toVar();
      const right = (vec3(0, 1, 0) as N).cross(way).normalize().toVar();
      const up = (toCamera as N).cross(right).toVar();

      const thin = part.oneMinus().pow(1.35).mul(smoothstep(0, 0.008, part)).div(part.mul(1.6).add(1));
      const clear = distance.sub(this.haze.from).max(0).mul(-Math.LN2).div(this.haze.half).exp();
      const reach = smoothstep(ROOFS.sight, ROOFS.sight * 0.75, distance).mul(smoothstep(0.6, 3.5, distance));
      const alpha = thin.mul(plume.w).mul(PUFF.alpha).mul(clear).mul(reach).div(strong.mul(0.35).add(0.65)).mul(size.div(width)).toVar();
      const against = toCamera.dot(sunlight.direction as N).negate().max(0).pow(4).mul(LIGHT.against).add(LIGHT.sun);
      const lit = (falling.sky as N).mul(LIGHT.sky).add((sunlight.color as N).mul(against as N).mul(falling.roofs.sunlitAir(middle) as N)).mul(vec3(...LIGHT.tint) as N);
      shade.assign((vec4 as N)(lit, alpha));
      form.assign((vec4 as N)((own.xz as N).mul(7), size, part));
      return (middle as N).add(right.mul((positionGeometry as N).x.mul(width))).add(up.mul((positionGeometry as N).y.mul(width)))
        .add(vec3(0, alpha.lessThan(0.002).select(float(-9000), float(0)), 0));
    })();
    const at = varying((positionGeometry as N).xy) as N;
    const near = at.mul(0.17).add(form.xy);
    const cloud = (texture(this.clouds, near.add(vec2(0, form.w.mul(-0.12)))) as N).r;
    // Der Rand franst nach dem Rauschen aus, sonst sähe man Kreise.
    const body = smoothstep(1, 0.1, at.length().add(cloud.oneMinus().mul(0.75)).sub(0.2));
    const behind = perspectiveDepthToViewZ((falling.depth.sample(screenUV) as N).r, cameraNear, cameraFar) as N;
    const soft = smoothstep(0, 1, (positionView as N).z.sub(behind).div(form.z.mul(0.6).add(0.04)).add(0.15));
    material.colorNode = vec4(shade.rgb.mul(cloud.mul(0.35).add(0.8)), shade.a.mul(body).mul(soft));
    return material;
  }
}

/** Kachelbares Wolkenrauschen, 128 Punkte breit */
function cloudTexture(): THREE.DataTexture {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const lattice = (x: number, y: number, cells: number): number => {
    const v = Math.sin((((x % cells) + cells) % cells) * 127.1 + (((y % cells) + cells) % cells) * 311.7 + cells * 17.3) * 43758.5453;
    return v - Math.floor(v);
  };
  const noise = (u: number, v: number, cells: number): number => {
    const [x, y] = [u * cells, v * cells];
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const ease = (t: number) => t * t * (3 - 2 * t);
    const [a, b] = [ease(x - i), ease(y - j)];
    const row = (k: number) => lattice(i, j + k, cells) * (1 - a) + lattice(i + 1, j + k, cells) * a;
    return row(0) * (1 - b) + row(1) * b;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v] = [x / size, y / size];
      const value = noise(u, v, 8) * 0.5 + noise(u, v, 16) * 0.28 + noise(u, v, 32) * 0.15 + noise(u, v, 64) * 0.07;
      pixels.fill(Math.round(Math.min(1, Math.max(0, (value - 0.5) * 1.7 + 0.5)) * 255), (y * size + x) * 4, (y * size + x) * 4 + 4);
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
