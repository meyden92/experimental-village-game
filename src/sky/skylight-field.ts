import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, exp2, float, floor, int, ivec2, luminance, max, mix, outputStruct, positionWorld, screenCoordinate,
  select, smoothstep, struct, texture, vec2, vec3, vec4,
} from 'three/tsl';
import { shared } from '../core/shared.ts';
import type { Ground } from '../world/terrain.ts';
import { quality } from '../core/quality.ts';
import { sunlight } from './sunlight.ts';

/**
 * Himmelslicht-Feld: Wie viel Himmel sieht ein Punkt, und wie viel Sonnenlicht werfen Wände und
 * Boden ihm zu? Gerechnet aus einem Höhenbild der Umgebung von oben, in mehreren Höhen über dem Boden.
 * Es läuft mit der Kamera mit und braucht keine vorberechneten Dateien.
 *
 * Wer große, dichte Körper baut (Häuser, Mauern, Hallen), schaltet dafür die Ebene SKY_BLOCKER ein:
 * `mesh.layers.enable(SKY_BLOCKER)`.
 */
export const SKY_BLOCKER = 1;

const FIELD = {
  /** Kantenlänge des abgedeckten Quadrats in Metern */
  size: 128,
  texels: { mac: 128, hoch: 192, max: 256 }[quality.name],
  heightTexels: { mac: 512, hoch: 768, max: 1024 }[quality.name],
  /** Höhen über dem Boden: base * (2^i - 1) */
  slices: 5,
  base: 0.6,
  /** Neu gerechnet nach so viel Weg oder so vielen Bildern */
  distance: 10,
  frames: 90,
  /** oder so weit gewanderter Sonne (Kosinus) */
  turned: Math.cos(THREE.MathUtils.degToRad(0.5)),
};
const MARCH = { directions: { mac: 12, hoch: 16, max: 24 }[quality.name], steps: { mac: 10, hoch: 12, max: 16 }[quality.name], first: 0.5, last: 60, elevations: 4 };
/** Mittlere Rückstrahlung von Fassaden und Boden in der Umgebung */
const WALL_ALBEDO = new THREE.Color(0.64, 0.58, 0.49);
export const GROUND_ALBEDO = new THREE.Color(0.24, 0.225, 0.17);
/** Rückstrahlung des Bodens auf Wände: Pflaster und Kies sind heller als der Durchschnitt mit Gras. */
const PAVING = new THREE.Color(0.36, 0.31, 0.23);
/** Abprall sichtbarer Sonne etwas betont: Das Feld kennt nur einen Sprung, echtes Licht viele. */
const BOUNCE = 2.3;
/** So weit verliert Sonnenlicht beim Abprall seine Farbe: Auf dieselben Flächen fällt auch blaues Himmelslicht. */
const BOUNCE_GREY = 0.4;
/** Der Boden behält mehr Wärme: Besonntes Pflaster liegt offen da. */
const PAVING_GREY = 0.14;
/**
 * Widerschein vom Boden am Fuß der Wände und ab `to` Metern Höhe: Unten werfen Pflaster und Wand sich das Licht mehrfach zu,
 * oben nehmen Beete, Autos und Zäune etwas weg. Ohne den Verlauf liegt eine schattige Wand flach und grau da.
 * Ganz am Boden bleibt nur `low` davon, voll ist es ab `full` Metern: Eine Wand im Schatten sieht dort nur ihren eigenen Schatten.
 */
const FOOT = { near: 2.5, above: 0.7, to: 3.2, low: 0.28, full: 1.1 };
/** So viel weniger Himmelslicht bekommen Flächen, die der Sonne ganz abgewandt sind. Hell ist der Himmel bei tiefer Sonne nur um sie herum. Eine Wolkendecke gleicht das aus. */
const AWAY = 0.36;
/**
 * Wände dichter als `to` Meter werfen weniger zurück, ab `from` nur noch den Anteil `least`: Dort liegt meist der
 * Schatten des eigenen Dachs, und das Raster von 1 m trennt Vor- und Rücksprünge der Wand nicht.
 */
const NEAR_WALL = { from: 0.6, to: 4.5, least: 0.1 };
const NOTHING = -500;
/**
 * Angenommener Dachüberstand in Metern: wie weit er vor der Wand hängt, wie dick er mindestens ist, größter
 * Höhensprung zwischen zwei Bildpunkten desselben Dachs. soffit: So viel davon trifft Unterseiten.
 */
const EAVES = { depth: 1.7, thickness: 0.1, step: 0.7, soffit: 0.35 };
const TAU = Math.PI * 2;

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;

export class SkylightField {
  private readonly renderer: THREE.WebGPURenderer;
  private readonly scene: THREE.Scene;
  private readonly heights: THREE.RenderTarget;
  private readonly field: THREE.RenderTarget;
  private readonly heightCamera: THREE.OrthographicCamera;
  private readonly heightMaterial = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  private readonly bakeMaterial = new THREE.NodeMaterial();
  private readonly quad: THREE.QuadMesh;
  /** Nordwestecke des Ausschnitts */
  private readonly corner = shared(new THREE.Vector2());
  /** Boden als Ebene y = a x + b z + c, relativ zur Ecke */
  private readonly plane = shared(new THREE.Vector3());
  private readonly ready = shared(0);
  private readonly bakedAt = new THREE.Vector2(Infinity, 0);
  private age = 0;
  /** Sonnenstand, für den das Feld gerechnet ist */
  private readonly bakedFor = new THREE.Vector3();

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.heights = new THREE.RenderTarget(FIELD.heightTexels, FIELD.heightTexels, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    this.heights.texture.name = 'Himmelslicht / Höhen';
    this.field = new THREE.RenderTarget(FIELD.texels * FIELD.slices, FIELD.texels, {
      count: 2,
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });
    this.field.textures[0]!.name = 'Himmelslicht / Himmel';
    this.field.textures[1]!.name = 'Himmelslicht / Rückstrahlung';

    const half = FIELD.size / 2;
    this.heightCamera = new THREE.OrthographicCamera(-half, half, half, -half, 0, 400);
    this.heightCamera.up.set(0, 0, -1);
    this.heightCamera.layers.set(SKY_BLOCKER);
    this.heightMaterial.colorNode = vec4(positionWorld.y, 0, 0, 1);

    this.bakeMaterial.name = 'Himmelslicht';
    this.bakeMaterial.fragmentNode = this.bakeNode();
    this.quad = new THREE.QuadMesh(this.bakeMaterial);
  }

  /** Rechnet das Feld neu, wenn die Kamera weit genug gelaufen, die Sonne gewandert ist oder die Welt sich geändert haben kann. */
  update(camera: THREE.Camera, ground: Ground, force = false): void {
    const { x, z } = camera.position;
    this.age++;
    const moved = Math.hypot(x - this.bakedAt.x, z - this.bakedAt.y);
    const sun = sunlight.direction.value;
    if (!force && moved < FIELD.distance && this.age < FIELD.frames && sun.dot(this.bakedFor) > FIELD.turned) return;
    this.age = 0;
    this.bakedFor.copy(sun);
    this.bakedAt.set(x, z);

    const texel = FIELD.size / FIELD.texels;
    const west = Math.round((x - FIELD.size / 2) / texel) * texel;
    const north = Math.round((z - FIELD.size / 2) / texel) * texel;
    this.corner.value.set(west, north);
    this.fitGround(ground, west, north);

    const { heightCamera, renderer, scene } = this;
    heightCamera.position.set(west + FIELD.size / 2, camera.position.y + 200, north + FIELD.size / 2);
    heightCamera.lookAt(heightCamera.position.x, 0, heightCamera.position.z);
    heightCamera.updateMatrixWorld();

    const target = renderer.getRenderTarget();
    const { background, overrideMaterial } = scene;
    const clearColor = renderer.getClearColor(new THREE.Color() as never).clone();
    const clearAlpha = renderer.getClearAlpha();
    const { toneMapping } = renderer;
    const shadows = renderer.shadowMap.enabled;
    scene.background = null;
    scene.overrideMaterial = this.heightMaterial;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(new THREE.Color(NOTHING, 0, 0), 1);
    renderer.setRenderTarget(this.heights);
    renderer.render(scene, heightCamera);
    scene.overrideMaterial = overrideMaterial;
    scene.background = background;
    renderer.setRenderTarget(this.field);
    this.quad.render(renderer);
    renderer.setRenderTarget(target);
    renderer.setClearColor(clearColor, clearAlpha);
    renderer.toneMapping = toneMapping;
    renderer.shadowMap.enabled = shadows;
    this.ready.value = 1;
  }

  /**
   * Indirektes Licht an einem Punkt: rgb ist die Bestrahlungsstärke aus Himmel und Rückstrahlung,
   * a der sichtbare Anteil des Himmels.
   */
  irradiance(position: V3, normal: V3, sky: V3): THREE.Node<'vec4'> {
    return Fn(() => {
      // Etwas vor die Fläche: Im Körper selbst gibt es kein Licht.
      const local = position.xz.add(normal.xz.mul(0.7)).sub(this.corner).toVar();
      const height = position.y.sub(this.groundAt(local)).add(normal.y.mul(0.1)).max(0);
      // Dächer lesen die Schicht über sich, die darunter liegt im Haus.
      const lift = normal.y.max(0).mul(smoothstep(1.5, 3, height));
      const slice = height.div(FIELD.base).add(1).log2().add(lift).clamp(0, FIELD.slices - 1).toVar();
      const lower = floor(slice).min(FIELD.slices - 2).toVar();
      const at = local.div(FIELD.size).toVar();
      const inset = 0.5 / FIELD.texels;
      const u = at.x.clamp(inset, 1 - inset);
      const pick = (source: THREE.Texture) => {
        const read = (i: F) => texture(source, vec2(u.add(i).div(FIELD.slices), at.y)).level(float(0));
        return mix(read(lower), read(lower.add(1)), slice.sub(lower));
      };
      const seen = pick(this.field.textures[0]!).toVar();
      const bounce = pick(this.field.textures[1]!).toVar();

      // Außerhalb und vor dem ersten Lauf: freier Himmel über sonnigem Boden
      const centred = at.sub(0.5).abs();
      const inside = smoothstep(0.42, 0.5, max(centred.x, centred.y)).oneMinus().mul(this.ready);
      seen.assign(mix(vec4(0, Math.PI, 0, TAU), seen, inside));
      bounce.assign(mix(vec4(0, 0, 0, 0.57), bounce, inside));

      const open = normal.y.add(1).mul(Math.PI / 2).max(0.02);
      const visible = seen.w.div(4).add(normal.dot(seen.xyz).div(2)).div(open).clamp(0, 1).toVar();
      const walls = bounce.z.div(4).add(normal.xz.dot(bounce.xy).div(2)).max(0);
      const fromWalls = vec3(...WALL_ALBEDO.toArray()).mul(walls);
      const fromGround = vec3(...PAVING.toArray()).mul(bounce.w.mul(normal.y.oneMinus().mul(0.5)))
        .mul(smoothstep(0, FOOT.to, height).oneMinus().pow(1.4).mul(FOOT.near - FOOT.above).add(FOOT.above))
        .mul(smoothstep(0, FOOT.full, height).mul(1 - FOOT.low).add(FOOT.low));
      const full = vec3(sunlight.color as unknown as V3);
      const grey = vec3(luminance(full));
      const bounced = mix(full, grey, BOUNCE_GREY);
      const reflected = mix(full, grey, PAVING_GREY);
      // Himmelslicht kommt nach einem Sprung noch einmal bläulich zurück; ohne diesen Rest wären Nischen schwarz.
      const away = normal.dot(sunlight.direction).negate().max(0).mul(sunlight.overcast.oneMinus().mul(AWAY)).oneMinus().toVar();
      const rest = sky.mul(visible.oneMinus()).mul(0.19);
      return vec4(sky.mul(visible).add(rest).mul(away).add(fromWalls.mul(bounced).add(fromGround.mul(reflected)).mul(BOUNCE)), visible);
    })();
  }

  /**
   * Himmel, den ein Vorsprung über dem Punkt nimmt, 0 bis 1: Dachüberstand, Vordach, Gaube. Das Feld selbst
   * ist dafür zu grob, das Höhenbild aber kennt die Oberkante genau über jedem Punkt.
   * under ist 1 auf Unterseiten: Ihnen nimmt das eigene Dach nur wenig, sie leben vom Widerschein des Bodens. Wie hoch es
   * über ihnen aufhört, zählt dort nicht, sonst zeichnen Geländer und Dach das Raster des Höhenbilds unter den Balkon.
   */
  covered(position: V3, under: F): F {
    return Fn(() => {
      const texel = FIELD.size / FIELD.heightTexels;
      const place = position.xz.sub(this.corner).div(texel).sub(0.5).toVar();
      const inner = place.fract().toVar();
      const corners = ([[0, 0], [1, 0], [0, 1], [1, 1]] as const).map(([x, y]) => {
        const cell = ivec2(place.floor().add(vec2(x, y)).clamp(0, FIELD.heightTexels - 1));
        return { x, y, top: texture(this.heights.texture).load(cell).r.toVar() };
      });
      const highest = corners.reduce<F>((most, { top }) => max(most, top), float(NOTHING)).toVar();
      // Dachhaut zwischen den Bildpunkten gemittelt, damit an der Wand keine Stufen stehen. Freie Nachbarn am Dachrand zählen als offen.
      const skin = float(0).toVar();
      const share = float(0).toVar();
      const over = float(0).toVar();
      for (const { x, y, top } of corners) {
        const weight = (x ? inner.x : inner.x.oneMinus()).mul(y ? inner.y : inner.y.oneMinus()).toVar();
        const same = select(highest.sub(top).lessThan(EAVES.step), float(1), float(0)).toVar();
        skin.addAssign(mix(highest, top, same).mul(weight));
        share.addAssign(same.mul(weight));
        over.addAssign(smoothstep(-0.05, 0.05, top.sub(position.y)).mul(weight));
      }
      // Die Unterseite liegt etwas unter der Dachhaut. Ziegel selbst liegen damit nie unter ihrem Nachbarn.
      const gap = skin.sub(position.y).sub(EAVES.thickness).toVar();
      const slope = gap.max(0.02).div(EAVES.depth).toVar();
      const taken = slope.div(slope.mul(slope).add(1).sqrt()).oneMinus().mul(smoothstep(-0.05, 0.05, gap)).mul(share);
      const inside = smoothstep(0.44, 0.5, max(position.x.sub(this.corner.x).div(FIELD.size).sub(0.5).abs(), position.z.sub(this.corner.y).div(FIELD.size).sub(0.5).abs())).oneMinus();
      return mix(taken, over.mul(EAVES.soffit), under).mul(inside).mul(this.ready);
    })();
  }

  /** Oberkante von Häusern und Mauern über einer Stelle, weit unten, wo keine stehen. Auch im Vertex-Shader. */
  topAt(position: V3): F {
    const cell = position.xz.sub(this.corner).mul(FIELD.heightTexels / FIELD.size).floor();
    const inside = cell.x.greaterThanEqual(0).and(cell.y.greaterThanEqual(0)).and(cell.x.lessThan(FIELD.heightTexels)).and(cell.y.lessThan(FIELD.heightTexels)).and(this.ready.greaterThan(0));
    return inside.select(texture(this.heights.texture).load(ivec2(cell.clamp(0, FIELD.heightTexels - 1))).r, float(NOTHING));
  }

  private groundAt(local: V2): F {
    return this.plane.x.mul(local.x).add(this.plane.y.mul(local.y)).add(this.plane.z);
  }

  /** Ausgleichsebene durch 5 x 5 Bodenhöhen. Für das flache Donaumoos genau genug. */
  private fitGround(ground: Ground, west: number, north: number): void {
    const n = 5;
    const step = FIELD.size / (n - 1);
    let [mean, sx, sz] = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const y = ground.heightAt(west + i * step, north + j * step);
        mean += y / (n * n);
        sx += y * (i - 2);
        sz += y * (j - 2);
      }
    }
    // Summe der Quadrate von -2..2 ist 10, je Richtung fünfmal
    const a = sx / (50 * step);
    const b = sz / (50 * step);
    this.plane.value.set(a, b, mean - (a + b) * (FIELD.size / 2));
  }

  private bakeNode(): THREE.Node {
    const texelsPerMeter = FIELD.heightTexels / FIELD.size;
    /** Oberkante der Umgebung an einer Stelle in Metern ab der Ecke */
    const top = (local: V2): F => {
      const cell = ivec2(local.mul(texelsPerMeter).floor()).toVar();
      const inside = local.x.greaterThan(0).and(local.y.greaterThan(0))
        .and(local.x.lessThan(FIELD.size)).and(local.y.lessThan(FIELD.size));
      return inside.select(texture(this.heights.texture).load(cell).r, float(NOTHING));
    };
    const sun = sunlight.direction;
    /** Waagrechter Anteil der Richtung; genau im Zenit hätte sie keinen */
    const flat = sun.xz.length().max(1e-3);
    const rise = sun.y.div(flat);
    const toSun = sun.xz.div(flat);
    /** 1, wenn die Sonne diese Stelle trifft */
    const sunny = (local: V2, y: F, steps: number): F => {
      const blocked = float(0).toVar();
      for (let i = 0; i < steps; i++) {
        const d = 0.8 * (45 / 0.8) ** (i / (steps - 1));
        blocked.assign(max(blocked, smoothstep(-0.2, 0.4, top(local.add(toSun.mul(d))).sub(y.add(rise.mul(d))))));
      }
      return blocked.oneMinus();
    };

    const Baked = struct({ sky: 'vec4', bounce: 'vec4' }, 'SkylightTexel');
    const baked = (Fn(() => {
      const cell = screenCoordinate.xy.floor();
      const slice = floor(cell.x.div(FIELD.texels)).toVar();
      const start = vec2(cell.x.sub(slice.mul(FIELD.texels)), cell.y).add(0.5).mul(FIELD.size / FIELD.texels).toVar();
      const ground = this.groundAt(start).toVar();
      const y = ground.add(exp2(slice).sub(1).mul(FIELD.base).max(0.12)).toVar();

      // Mitten in einem Haus: vom nächsten freien Punkt oder vom Dach aus rechnen, sonst strahlt das Dunkel nach außen.
      const origin = start.toVar();
      If(top(start).greaterThan(y), () => {
        const found = float(0).toVar();
        for (const reach of [0.8, 1.6, 2.6]) {
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * TAU;
            const candidate = start.add(vec2(Math.cos(a) * reach, Math.sin(a) * reach)).toVar();
            If(found.lessThan(0.5).and(top(candidate).lessThan(y)), () => {
              origin.assign(candidate);
              found.assign(1);
            });
          }
        }
        If(found.lessThan(0.5), () => {
          y.assign(top(start).add(0.2));
        });
      });

      const sky = vec4(0).toVar();
      const walls = vec4(0).toVar();
      const groundLight = float(0).toVar();
      const weight = TAU / (MARCH.directions * MARCH.elevations);
      Loop(MARCH.directions, ({ i }) => {
        const angle = float(int(i)).add(0.5).mul(TAU / MARCH.directions);
        const way = vec2(angle.cos(), angle.sin()).toVar();
        const horizon = float(0).toVar();
        const hit = float(MARCH.last).toVar();
        for (let s = 0; s < MARCH.steps; s++) {
          const d = MARCH.first * (MARCH.last / MARCH.first) ** (s / (MARCH.steps - 1));
          const slope = top(origin.add(way.mul(d))).sub(y).div(d).toVar();
          If(slope.greaterThan(0.6).and(hit.greaterThan(MARCH.last - 1)), () => {
            hit.assign(d);
          });
          horizon.assign(max(horizon, slope));
        }
        If(horizon.greaterThan(0.1).and(hit.greaterThan(MARCH.last - 1)), () => {
          hit.assign(20);
        });
        const sine = horizon.div(horizon.mul(horizon).add(1).sqrt()).toVar();

        // Besonnte Wand gegenüber
        const facing = way.negate().dot(toSun).max(0).mul(flat);
        const wallAt = origin.add(way.mul(hit.sub(1).max(0.3)));
        const wall = facing.mul(sunny(wallAt, y.add(hit.mul(horizon).mul(0.5)), 6)).div(Math.PI)
          .mul(smoothstep(NEAR_WALL.from, NEAR_WALL.to, hit).mul(1 - NEAR_WALL.least).add(NEAR_WALL.least)).toVar();
        for (let e = 0; e < MARCH.elevations; e++) {
          const height = (e + 0.5) / MARCH.elevations;
          const level = Math.sqrt(1 - height * height);
          const free = smoothstep(-0.12, 0.12, float(height).sub(sine)).toVar();
          const direction = vec3(way.x.mul(level), height, way.y.mul(level));
          sky.addAssign(vec4(direction, 1).mul(free.mul(weight)));
          walls.addAssign(vec4(direction.x, direction.z, 1, 0).mul(free.oneMinus().mul(wall).mul(weight)));
        }
        // Besonnter Boden ringsum, nahe Stellen zählen mehr
        const above = y.sub(ground).max(0.3);
        const near = origin.add(way.mul(above.mul(1.2).min(hit)));
        const far = origin.add(way.mul(above.mul(4).add(2).min(hit)));
        groundLight.addAssign(sunny(near, ground.add(0.1), 6).mul(0.65).add(sunny(far, ground.add(0.1), 6).mul(0.35)));
      });
      const sunOnGround = groundLight.div(MARCH.directions).mul(sun.y);
      // Beschatteter Boden wirft wenigstens Himmelslicht zurück.
      const lit = sunOnGround.add(sky.w.div(TAU).mul(0.12));
      return Baked(sky, vec4(walls.xyz, lit));
    })() as unknown as THREE.Node<'vec4'>).toVar() as unknown as { get(name: string): THREE.Node };
    return outputStruct(baked.get('sky'), baked.get('bounce'));
  }

  dispose(): void {
    this.heights.dispose();
    this.field.dispose();
    this.heightMaterial.dispose();
    this.bakeMaterial.dispose();
  }
}
