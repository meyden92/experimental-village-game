import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, abs, dFdx, dFdy, exp, float, fract, getNormalFromDepth, getViewPosition, int, interleavedGradientNoise,
  luminance, mix, output, pass, renderOutput, rtt, screenCoordinate, screenSize, select, sin, smoothstep, textureSize, uniform, uv, vec2, vec3, vec4, velocity,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { App, System } from '../core/app.ts';
import { quality } from '../core/quality.ts';
import type { Daylight } from '../sky/daylight.ts';
import { sight } from '../sky/sight.ts';
import { sunlight } from '../sky/sunlight.ts';
import { setTextureScale } from './detail.ts';
import { blendedMrt } from './blended-mrt.ts';
import { bounceLight, bounces } from './bounce.ts';
import { grounded } from './grounding.ts';
import { Pace } from './pace.ts';
import { Veil } from './veil.ts';
import { Occlusion } from './occlusion.ts';
import { DepthProbe } from './probe.ts';
import { taau } from './taau-node.js';
import type { LampField } from '../night/lamps.ts';
import { LEVEL } from '../night/level.ts';
import { Falling } from '../weather/falling.ts';
import { GroundFog } from '../weather/ground-fog.ts';
import { HeatHaze } from '../weather/heat.ts';
import { LandMap } from '../weather/land-map.ts';
import { waveLean } from '../water/waves.ts';

/** Was in jeder Stimmung gleich bleibt. Belichtung, Farbe und Dunst stehen in src/sky/moods.ts. */
const LOOK = {
  vignette: 0.04,
  grain: 0.012,
  sharpen: 0.32,
};
/** `least`: Rest, der immer bleibt. Dinge von wenigen Pixeln (Steinchen, flache Blätter) schätzt GTAO sonst als ganz verdeckt, also schwarz. */
const OCCLUSION = { radius: 1.1, thickness: 0.9, samples: { mac: 18, hoch: 27, max: 40 }[quality.name], strength: 4.2, least: 0.22, scale: quality.occlusion, fade: [25, 70] as const };
/**
 * Kontaktschatten der Sonne im Bildraum, für alles, was für die Schattenkarten zu klein ist.
 * `length` in Metern, `perMeter` verlängert den Weg mit der Entfernung, `thickness` ist die angenommene Dicke:
 * Zu dick werfen Katzenpfoten nach hinten einen zweiten, breiteren Schatten. `tint` färbt, was ohne Sonne bleibt.
 */
const CONTACT = { steps: { mac: 24, hoch: 32, max: 48 }[quality.name], length: 0.14, perMeter: 0.012, thickness: 0.01, strength: 0.9, fade: [22, 40] as const, tint: [0.82, 0.98, 1.28] as const };
const BLOOM = { strength: 0.16, radius: 0.55, threshold: 3.2 };
/** Wie viel vom Licht der Dachüberstand der Wand darunter nimmt, je Farbe: Der Himmel fehlt, der warme Widerschein vom Boden bleibt. */
const EAVES = [0.93, 0.96, 0.99] as const;
/** Wie stark Dinge den Boden zu ihren Füßen abdunkeln */
const FEET = 0.88;
/** Wie stark Dinge die Wand dicht hinter sich abdunkeln */
const BEHIND = 0.8;
/** So viel der Verdeckung im Bildraum entfällt am Boden: Sie hält dünne Halme für dichte Körper, und größere Dinge kennt dort schon der Fußschatten. */
const THIN = 0.65;
/** Lichtstrahlen im Dunst bis `reach` Meter */
const SHAFTS = { steps: LEVEL.shafts, reach: 60 };
/** Spiegelung nahen Bodens: Weg in Metern, angenommene Dicke der Dinge */
const MIRROR = { steps: LEVEL.mirror, /** Halbierungen, die den Treffer genau festlegen */ refine: 5, /** Übergang am seitlichen Bildrand, Anteil des Bildes */ edge: 0.06, /** oberste Bildzeile, und wie weit es darüber weitergeht */ rim: 0.003, above: 0.8, reach: 45, /** auf fernem Wasser: Weg je Meter Entfernung und höchstens */ perMeter: 3, farthest: 500, thickness: 1.5, /** Auf den ersten Metern gelten Dinge als dünn, sonst spiegelten sich Halme vor dem Wasser als dunkle Klötze. */ thin: 0.3 };
/** Anteil des Kontrasts, der in den Tiefen ankommt. Volle Stärke ließe Schatten absaufen. */
const TOE = 0.3;
/** Unschärfe der Ferne in Pixeln bei 1080 Zeilen */
const FAR_BLUR = { from: 90, to: 700, pixels: { mac: 1.3, hoch: 1, max: 0.6 }[quality.name] };
/** Laternenlicht in der trüben Luft: Weg des Blicks in m, gestreuter Anteil je Meter und Nebel */
const MIST = { reach: 70, share: 0.011 };
const MIN_SCALE = 0.5;
/**
 * Springt die Kamera weiter als `distance` Meter, gelten `frames` Bilder lang keine alten Bilder. So lange brauchen
 * Schattenkarten und Verdeckung; was die Glättung vorher sammelt, bliebe als helle Pünktchen auf Ziegeln stehen.
 */
const JUMP = { distance: 8, frames: 4 };

type Vec3 = THREE.Node<'vec3'>;
type Vec4 = THREE.Node<'vec4'>;

/**
 * Staucht helles Licht für die zeitliche Glättung und zurück. In vollem Umfang gemittelt gewänne an
 * jeder Kante die helle Seite, und besonnte Wände bekämen Treppen gegen dunkle Balken.
 */
const squeeze = (c: Vec3): Vec3 => c.div(max3(c).add(1));
const release = (c: Vec3): Vec3 => c.div(max3(c).min(0.9985).oneMinus());
const max3 = (c: Vec3) => c.r.max(c.g).max(c.b);

/** Zeichnet die Szene durch die Bildeffekte. Ersetzt `app.draw`. */
export class Effects implements System {
  private readonly app: App;
  private readonly daylight: Daylight;
  private readonly pipeline: THREE.RenderPipeline;
  private readonly scenePass: THREE.PassNode;
  private readonly occlusion: Occlusion;
  private readonly airPass: ReturnType<typeof rtt> | null;
  private readonly composed: ReturnType<typeof rtt>;
  private readonly motion: ReturnType<typeof rtt>;
  private readonly resolved: ReturnType<typeof taau>;
  private readonly disposables: { dispose(): void }[] = [];
  readonly falling: Falling;
  private readonly land: LandMap;
  private readonly fog: GroundFog;
  private readonly heat: HeatHaze;
  private readonly frame = uniform(0);
  private readonly mist = uniform(0);
  private readonly lamps: LampField | null;
  /** Von der Welt ins Bild, jetzt und im Bild davor, ohne das Zittern der zeitlichen Glättung */
  private readonly outlook = { now: uniform(new THREE.Matrix4()), before: uniform(new THREE.Matrix4()) };
  private scale = 0;
  /** Passt die Auflösung der Bildrate an, solange `App.pacing` das will */
  private readonly pace = new Pace(1000 / 60);
  private aimed = 0;
  private drawnAt = 0;
  private readonly veil: Veil | null;
  private readonly seenFrom = new THREE.Vector3(Infinity, 0, 0);
  private settling = 0;
  /** Harte Wechsel des Lichts, die schon gezeigt sind */
  private cuts = 0;

  constructor(app: App, daylight: Daylight, lamps: LampField | null = null) {
    this.app = app;
    this.daylight = daylight;
    this.lamps = lamps;
    const { renderer, scene, camera } = app;
    renderer.toneMapping = THREE.AgXToneMapping;

    this.scenePass = pass(scene, camera, { samples: 0 });
    this.scenePass.contextNode = daylight.lightContext;
    this.scenePass.setMRT(blendedMrt({ output, velocity, share: vec2(daylight.indirectShare, daylight.mirrorShare) }, ['velocity', 'share']));
    const motion = this.scenePass.getTexture('velocity');
    motion.format = THREE.RGFormat;
    const share = this.scenePass.getTexture('share');
    share.format = THREE.RGFormat;
    share.type = THREE.UnsignedByteType;

    const color = this.scenePass.getTextureNode('output');
    const depth = this.scenePass.getTextureNode('depth');
    const viewZ = this.scenePass.getViewZNode();

    // Ohne Normalen: GTAO leitet sie aus der Tiefe ab, das spart einen Durchgang über alle Geometrie.
    this.occlusion = new Occlusion(depth, camera);
    this.occlusion.radius.value = OCCLUSION.radius;
    this.occlusion.thickness.value = OCCLUSION.thickness;
    this.occlusion.samples.value = OCCLUSION.samples;
    this.occlusion.scale.value = OCCLUSION.strength;
    this.occlusion.useTemporalFiltering = true;
    this.occlusion.reach.value = OCCLUSION.fade[1];

    this.land = new LandMap(app);
    this.fog = new GroundFog(this.land, daylight.sky.noise);
    this.heat = new HeatHaze(this.land, daylight.sky.noise);
    this.airPass = bounces ? rtt(this.airOnly(depth), null, null, { depthBuffer: false }) : null;
    if (this.airPass) this.disposables.push(this.airPass);
    this.composed = rtt(this.compose(color, viewZ), null, null, { depthBuffer: false });
    this.motion = rtt(this.withMirrored(this.scenePass.getTextureNode('velocity')), null, null, { depthBuffer: false, format: THREE.RGFormat });
    this.resolved = taau(this.composed as unknown as THREE.TextureNode, depth, this.motion as unknown as THREE.TextureNode, camera);
    const sharp = this.resolved.getTextureNode();
    const glow = bloom(vec4(release((sharp as unknown as Vec4).rgb), 1) as unknown as Vec4, BLOOM.strength, BLOOM.radius, BLOOM.threshold);

    const { manual, hide, without } = app.params;
    this.veil = (!manual || hide) && !without.has('verdecktes') ? new Veil(app, this.scenePass.renderTarget.depthTexture!) : null;
    if (this.veil) this.disposables.push(this.veil);
    this.falling = new Falling(app, depth, daylight, lamps);
    this.pipeline = new THREE.RenderPipeline(renderer);
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = this.develop(this.resolved as unknown as THREE.TextureNode, sharp, glow as unknown as Vec4, viewZ, depth);
    this.disposables.push(this.pipeline, this.scenePass, this.occlusion, this.composed, this.motion, this.resolved, glow, this.falling, this.land);
    app.draw = () => this.draw();
    // Erst beim ersten Pin einer Meldung angelegt, vorher kostet es nichts.
    let probe: DepthProbe | null = null;
    app.seenAt = (x, y) => {
      if (!probe) this.disposables.push((probe = new DepthProbe(renderer, camera, this.scenePass.renderTarget.depthTexture!)));
      return probe.at(x, y);
    };
  }

  warmUp(): void {
    this.falling.warmUp();
  }

  update(dt: number): void {
    const { half } = this.daylight.mood.haze;
    this.mist.value = MIST.share * Math.min(1, Math.max(0, 60 / half - 0.1));
    this.veil?.aim();
    this.falling.update(dt, this.daylight.mood);
    this.land.update();
    this.heat.update(dt);
  }

  private draw(): void {
    this.frame.value = (this.frame.value + 1) % 64;
    this.keepPace();
    this.fitScale();
    this.forgetAfterJump();
    this.veil?.aim();
    this.daylight.beforeDraw();
    const { camera } = this.app;
    camera.updateMatrixWorld();
    this.outlook.before.value.copy(this.outlook.now.value);
    this.outlook.now.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.pipeline.render();
    this.veil?.record();
    for (const next of this.app.afterDraw) next();
  }

  /** Ein Ziel mit denselben Bildern wie die Szene. Nur dann gelten dafür dieselben Shader. */
  createTarget(name: string): THREE.RenderTarget {
    const { textures } = this.scenePass.renderTarget;
    const target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, count: textures.length });
    textures.forEach(({ name: own, format, type }, i) => Object.assign(target.textures[i]!, { name: own, format, type }));
    target.depthTexture = new THREE.DepthTexture(1, 1);
    target.depthTexture.name = `${name} / Tiefe`;
    Object.assign(target.depthTexture, { isRenderTargetTexture: true });
    return target;
  }

  /** Größe, in der die Szene gerechnet wird */
  get drawnSize(): { width: number; height: number } {
    return this.scenePass.renderTarget;
  }

  /** Zeichnet die Szene im selben Licht aus einer anderen Kamera. Ohne Bildeffekte und Belichtung. */
  drawScene(camera: THREE.Camera, target: THREE.RenderTarget): void {
    const { renderer, scene } = this.app;
    const pass = this.scenePass as unknown as { _getContextNode(renderer: THREE.WebGPURenderer): THREE.ContextNode<unknown> };
    const own = renderer as unknown as { contextNode: THREE.ContextNode<unknown> };
    const before = { target: renderer.getRenderTarget(), mrt: renderer.getMRT(), context: own.contextNode, name: scene.name };
    renderer.setRenderTarget(target);
    renderer.setMRT(this.scenePass.getMRT());
    own.contextNode = pass._getContextNode(renderer);
    scene.name = 'Spiegelung';
    renderer.render(scene, camera);
    scene.name = before.name;
    own.contextNode = before.context;
    renderer.setMRT(before.mrt);
    renderer.setRenderTarget(before.target);
  }

  /** Bewegung im Bild (NDC) für eine Stelle, die an ihrem Platz bleibt, während die Kamera wandert */
  motionOf(place: Vec3): THREE.Node<'vec2'> {
    const [now, before] = [this.outlook.now.mul(vec4(place, 1)), this.outlook.before.mul(vec4(place, 1))] as unknown as [Vec4, Vec4];
    return now.xy.div(now.w).sub(before.xy.div(before.w)) as unknown as THREE.Node<'vec2'>;
  }

  private forgetAfterJump(): void {
    const { position } = this.app.camera;
    const moved = position.distanceTo(this.seenFrom) > JUMP.distance;
    if (moved || this.cuts !== this.daylight.cuts) {
      this.settling = JUMP.frames;
      this.cuts = this.daylight.cuts;
      this.daylight.refresh();
    }
    this.seenFrom.copy(position);
    if (this.settling === 0) return;
    this.settling--;
    // TAAUNode beginnt neu, sobald die Größe seines letzten Bildes nicht stimmt; einen eigenen Schalter hat es nicht.
    (this.resolved as unknown as { _resolveRenderTarget: THREE.RenderTarget })._resolveRenderTarget.setSize(1, 1);
    (this.resolved as unknown as { _historyRenderTarget: THREE.RenderTarget })._historyRenderTarget.setSize(1, 1);
  }

  private keepPace(): void {
    const { aim } = this.app.pacing;
    const now = performance.now();
    if (aim !== this.aimed) {
      this.aimed = aim;
      this.pace.reset(1000 / (aim || 60));
    } else if (aim > 0) this.pace.frame(now - this.drawnAt);
    this.drawnAt = now;
    this.app.pixelShare = this.pace.share;
  }

  /** Rechnet auf hochauflösenden Bildschirmen weniger Bildpunkte, als am Ende zu sehen sind. */
  private fitScale(): void {
    const { width, height } = this.app.renderer.getDrawingBufferSize(new THREE.Vector2());
    const wanted = Math.sqrt(quality.drawnPixels / (width * height));
    const full = THREE.MathUtils.clamp(wanted, MIN_SCALE, 1);
    const scale = this.app.params.renderScale ?? Math.max(full * Math.sqrt(this.pace.share), MIN_SCALE);
    if (scale === this.scale) return;
    this.scale = scale;
    setTextureScale(scale);
    this.scenePass.setResolutionScale(scale);
    this.airPass?.setResolutionScale(scale);
    this.composed.setResolutionScale(scale);
    this.motion.setResolutionScale(scale);
    this.occlusion.resolutionScale = scale * OCCLUSION.scale;
  }

  /**
   * Bewegung der Bildpunkte für die zeitliche Glättung. Ein Spiegelbild zieht anders vorbei als das Wasser, auf dem es
   * liegt: so, als stünde das Gespiegelte hinter der Oberfläche. Ohne das zöge es beim Laufen körnige Schlieren.
   */
  private withMirrored(velocity: THREE.TextureNode): Vec4 {
    const { camera } = this.app;
    const inverse = uniform(camera.projectionMatrixInverse);
    const world = uniform(camera.matrixWorld);
    return Fn(() => {
      const moved = (velocity as unknown as Vec4).xy.toVar();
      const away = (this.composed as unknown as Vec4).a.toVar();
      If(away.greaterThan(0), () => {
        const ray = getViewPosition(uv(), float(0.5), inverse) as unknown as Vec3;
        const place = uniform(camera.position).add((world.mul(vec4(ray, 0)).xyz as unknown as Vec3).normalize().mul(away)).toVar();
        moved.assign(this.motionOf(place as unknown as Vec3));
      });
      return vec4(moved, 0, 1);
    })() as unknown as Vec4;
  }

  /** Szene, Umgebungsverdeckung nur auf dem indirekten Anteil, Dunst. Im Alphakanal: wie weit weg ein Spiegelbild scheint, sonst 0. */
  private compose(color: THREE.TextureNode, viewZ: THREE.Node<'float'>): Vec4 {
    const { haze } = sunlight;
    const { without } = this.app.params;
    const share = this.scenePass.getTextureNode('share');
    const occlusion = this.occlusion.getTextureNode();
    const depth = this.scenePass.getTextureNode('depth');
    return Fn(() => {
      const { camera } = this.app;
      const seen = (color as unknown as Vec4).rgb.toVar();
      const reflected = float(0).toVar();
      const distance = viewZ.negate().toVar();
      const jitter = this.jitter().toVar();
      const inverse = uniform(camera.projectionMatrixInverse);
      const world = uniform(camera.matrixWorld);
      const view = (getViewPosition(uv(), (depth as unknown as Vec4).r, inverse) as unknown as Vec3).toVar();
      const way = (world.mul(vec4(view, 0)).xyz as unknown as Vec3).toVar();
      const far = way.length().toVar();
      // Unterseite oder nicht, grob aus der Tiefe. An Kanten springt die Tiefe, dort sagt die Richtung nichts.
      const edge = dFdx(far).abs().add(dFdy(far).abs()).div(far.max(0.001));
      const facing = dFdx(way).cross(dFdy(way)).normalize().toVar();
      const under = smoothstep(-0.25, -0.45, facing.y).mul(smoothstep(0.02, 0.01, edge)).toVar();
      // Auch eine Leiste, die nur Millimeter vorsteht, kippt die Richtung an ihrer Kante. In Zimmern gäbe das helle Punkte.
      If(under.greaterThan(0), () => {
        const surer = getNormalFromDepth(uv(), depth.value as unknown as THREE.Node, inverse) as unknown as Vec3;
        under.mulAssign(smoothstep(-0.25, -0.45, (world.mul(vec4(surer, 0)) as unknown as Vec4).y));
      });
      const direction = way.div(far.max(0.001)).toVar();
      // Den Himmel verdeckt und verschleiert nichts, und in vielen Ansichten füllt er ein Drittel des Bildes.
      If(distance.lessThanEqual(sight.sky), () => {
        const beauty = seen.toVar();
        const open = float(1).toVar();
        if (!without.has('verdeckung')) {
          If(distance.lessThan(OCCLUSION.fade[1]), () => {
            open.assign(mix(this.occlusionAt(occlusion, depth, distance).mul(1 - OCCLUSION.least).add(OCCLUSION.least), float(1), smoothstep(...OCCLUSION.fade, distance)));
          });
        }
        const contact = without.has('kontakt') ? float(0) : this.contactShadow(view, distance, (share as unknown as Vec4).r, depth, jitter);
        const place = (uniform(camera.position).add(way) as unknown as Vec3).toVar();
        // Wolkenschatten hier statt in jedem Material: Es kostet nur einmal je Bildpunkt und keine Textur der Materialien.
        const shaded = without.has('wolkenschatten') ? contact : contact.oneMinus().mul(this.daylight.sky.cloudShadow(place).oneMinus()).oneMinus();
        // Was nicht aus dem indirekten Licht kommt, kommt von der Sonne.
        // Im Schatten bleibt das kühlere Licht vom Himmel, sonst säumt ein brauner Rand die blauen Schatten der Schattenkarte.
        const indirect = (share as unknown as Vec4).r;
        beauty.mulAssign(mix(vec3(1), mix(vec3(...CONTACT.tint), vec3(1), indirect).mul(indirect), shaded));
        const eaves = this.daylight.underEaves(place, under).mul(vec3(...EAVES)).oneMinus();
        const feet = this.daylight.atFeet(place, facing as unknown as Vec3).mul(FEET).oneMinus();
        const behind = this.daylight.behindThings(place, way.negate() as unknown as Vec3, jitter).mul(BEHIND).oneMinus();
        open.assign(mix(open, float(1), this.daylight.onGround(place).mul(THIN)));
        beauty.mulAssign(open.min(feet).mul(eaves).mul(behind).oneMinus().mul((share as unknown as Vec4).r).oneMinus());
        beauty.mulAssign(grounded(place, distance));
        if (bounces && !without.has('widerschein')) {
          beauty.addAssign(bounceLight({ camera, daylight: this.daylight, color, depth, frame: this.frame }, { seen, share: (share as unknown as Vec4).r, view, place, distance }));
        }
        const amount = exp(far.sub(haze.from).max(0).mul(-Math.LN2).div(haze.half)).oneMinus().mul(haze.max).max(sight.haze(far));
        const air = this.daylight.sky.clear(vec3(direction.x, direction.y.max(0.03), direction.z).normalize());
        if (!without.has('spiegel')) beauty.assign(this.mirror(beauty, view, direction, (share as unknown as Vec4).g, color, depth, jitter, reflected));
        seen.assign(mix(beauty, air, amount));
      }).Else(() => {
        If(sight.closed.greaterThan(0), () => {
          const air = this.daylight.sky.clear(vec3(direction.x, direction.y.max(0.03), direction.z).normalize());
          seen.assign(mix(seen, air, sight.bank(direction.y)));
        });
      });
      const air = this.airPass ? (this.airPass as unknown as Vec4).toVar() : this.airBefore(direction as unknown as Vec3, far, jitter).toVar();
      seen.assign(seen.mul(air.a).add(air.rgb));
      // Schon belichtet, damit Glättung und Glanz bei Nacht dieselben Schwellen haben wie am Tag
      return vec4(squeeze(seen.max(0).mul(sunlight.exposed)), reflected);
    })() as unknown as Vec4;
  }

  /**
   * Die Luft vor einer Fläche: Bodennebel, Sonnenstrahlen und Lichtkegel der Laternen. rgb kommt zum Bild dazu, a bleibt von ihm übrig.
   * Auf den hohen Stufen ein eigener Durchgang, denn WebGPU erlaubt je Shader nur 16 Texturen, und der Widerschein braucht dort schon viele.
   */
  private airBefore(direction: Vec3, far: THREE.Node<'float'>, jitter: THREE.Node<'float'>): Vec4 {
    const { haze, shafts } = sunlight;
    const { without } = this.app.params;
    const { camera } = this.app;
    const eye = uniform(camera.position) as unknown as Vec3;
    return Fn(() => {
      const result = vec4(0, 0, 0, 1).toVar();
      if (!without.has('bodennebel')) {
        If(sunlight.groundFog.greaterThan(0), () => { result.assign(this.fog.over(this.daylight, eye, direction, far, jitter)); });
      }
      if (!without.has('strahlen')) {
        If(shafts.greaterThan(0), () => {
          const reach = far.min(SHAFTS.reach).toVar();
          const lit = float(0).toVar();
          Loop(SHAFTS.steps, ({ i }: { i: THREE.Node<'int'> }) => {
            const point = eye.add(direction.mul(reach.mul(float(i).add(jitter).div(SHAFTS.steps)))).toVar();
            lit.addAssign(this.daylight.sunlitAir(point as unknown as Vec3));
          });
          // Zur Sonne hin streut Dunst viel stärker als quer dazu.
          const towards = direction.dot(sunlight.direction).mul(0.5).add(0.5);
          const glow = towards.pow(5).mul(1.6).add(0.12).mul(shafts).mul(this.daylight.sky.cloudShadow(eye).oneMinus());
          result.rgb.addAssign(vec3(sunlight.hue as unknown as Vec3).mul(glow.mul(lit.div(SHAFTS.steps)).mul(reach.div(SHAFTS.reach))));
        });
      }
      if (LEVEL.mist && this.lamps) {
        // Lichtkegel der Laternen in Nebel, Regen und Schnee
        const { lamps } = this;
        If(this.mist.greaterThan(0).and(lamps.on.greaterThan(0)), () => {
          const reach = far.min(MIST.reach).toVar();
          const lit = vec3(0).toVar();
          Loop(LEVEL.mist, ({ i }: { i: THREE.Node<'int'> }) => {
            const step = float(i).add(jitter).div(LEVEL.mist).toVar();
            // Nah dichter, dort sind die Kegel am größten im Bild.
            const along = step.mul(step).mul(reach).toVar();
            const point = uniform(camera.position).add(direction.mul(along)).toVar();
            const thin = along.mul(-Math.LN2).div(haze.half).exp().mul(step.mul(2)).toVar();
            lamps.shine((toLamp, light) => {
              // Tröpfchen streuen vor allem nach vorn.
              const phase = direction.dot(toLamp).max(0).pow(4).mul(2.2).add(0.35);
              lit.addAssign(light.mul(phase).mul(thin));
            }, point as unknown as Vec3, false);
          });
          result.rgb.addAssign(lit.mul(this.mist).mul(reach.div(LEVEL.mist)));
        });
      }
      return result;
    })() as unknown as Vec4;
  }

  /** `airBefore` für jeden Bildpunkt, nur aus der Tiefe */
  private airOnly(depth: THREE.TextureNode): Vec4 {
    const { camera } = this.app;
    return Fn(() => {
      const view = getViewPosition(uv(), (depth as unknown as Vec4).r, uniform(camera.projectionMatrixInverse)) as unknown as Vec3;
      const way = (uniform(camera.matrixWorld).mul(vec4(view, 0)).xyz as unknown as Vec3).toVar();
      const far = way.length().toVar();
      return this.airBefore(way.div(far.max(0.001)) as unknown as Vec3, far, this.jitter().toVar());
    })() as unknown as Vec4;
  }

  private jitter(): THREE.Node<'float'> {
    return fract(interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588238))));
  }

  /**
   * Die Verdeckung ist kleiner gerechnet als das Bild. Beim Vergrößern zählen nur Nachbarn in ähnlicher
   * Entfernung, sonst bekäme eine dunkle Wand neben jedem Balken einen hellen Saum.
   */
  private occlusionAt(occlusion: THREE.TextureNode, depth: THREE.TextureNode, distance: THREE.Node<'float'>): THREE.Node<'float'> {
    const inverse = uniform(this.app.camera.projectionMatrixInverse);
    const size = vec2(textureSize(occlusion as never, int(0)) as unknown as THREE.Node<'vec2'>).toVar();
    const place = uv().mul(size).sub(0.5).toVar();
    const corner = place.floor().toVar();
    const inner = place.sub(corner).toVar();
    const sum = float(0).toVar();
    const weights = float(0).toVar();
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const at = corner.add(vec2(x + 0.5, y + 0.5)).div(size).toVar();
      const away = (getViewPosition(at, (depth.sample(at) as unknown as Vec4).r, inverse) as unknown as Vec3).z.add(distance).abs();
      const near = (x ? inner.x : inner.x.oneMinus()).mul(y ? inner.y : inner.y.oneMinus()).add(0.01);
      const weight = near.div(away.div(distance.mul(0.01).add(0.01)).pow(2).add(0.02));
      sum.addAssign((occlusion.sample(at) as unknown as Vec4).r.mul(weight));
      weights.addAssign(weight);
    }
    return sum.div(weights);
  }

  /** Spiegelbild von Häusern und Bäumen in Wasser und Pfützen. Was seitlich außerhalb des Bildes liegt, bleibt Himmel. */
  private mirror(
    beauty: Vec3, view: Vec3, direction: Vec3, share: THREE.Node<'float'>, color: THREE.TextureNode, depth: THREE.TextureNode,
    jitter: THREE.Node<'float'>, /** nimmt den Weg über das Wasser bis zum Gespiegelten auf */ reflected: ReturnType<THREE.Node<'float'>['toVar']>,
  ): Vec3 {
    const { camera } = this.app;
    const projection = uniform(camera.projectionMatrix);
    const inverse = uniform(camera.projectionMatrixInverse);
    const toView = uniform(camera.matrixWorldInverse);
    const result = beauty.toVar();
    If(share.greaterThan(0.02), () => {
      const lean = waveLean(view.length(), uniform(camera.position).add(direction.mul(view.length())) as unknown as Vec3).toVar();
      const facing = vec3(lean.x.negate(), 1, lean.y.negate()).normalize();
      const up = direction.reflect(facing).toVar();
      up.y.assign(up.y.max(0.002));
      const way = toView.mul(vec4(up, 0)).xyz as unknown as Vec3;
      const found = float(0).toVar();
      // Weiter weg deckt ein Bildpunkt viel Boden ab; der erste Schritt muss darüber hinaus.
      const start = view.length().mul(0.02).add(0.03).toVar();
      const image = vec3(0).toVar();
      // Auf einem See stehen die gespiegelten Bäume am anderen Ufer.
      const reach = view.length().mul(MIRROR.perMeter).clamp(MIRROR.reach, MIRROR.farthest).toVar();
      // Letzte freie Stelle auf dem Weg und erste verdeckte
      const [clear, hit] = [float(0).toVar(), float(0).toVar()];
      const seen = (travelled: THREE.Node<'float'>) => {
        const point = view.add(way.mul(travelled)).toVar();
        const clip = projection.mul(vec4(point, 1)) as unknown as Vec4;
        const at = clip.xy.div(clip.w).mul(vec2(0.5, -0.5)).add(0.5).toVar();
        // Was oben aus dem Bild ragt, geht dort so weiter wie am Bildrand, nur mit unregelmäßigem Umriss wie eine Baumkrone.
        const over = float(MIRROR.rim).sub(at.y).max(0).toVar();
        const ragged = sin(over.mul(43)).mul(0.016).add(sin(over.mul(117).add(1)).mul(0.008)).mul(smoothstep(0, 0.05, over));
        const spot = vec2(at.x.add(ragged), at.y.max(MIRROR.rim)).toVar();
        const behind = (getViewPosition(spot, (depth.sample(spot) as unknown as Vec4).r, inverse) as unknown as Vec3).z.sub(point.z).toVar();
        return { at, behind, ahead: clip.w.greaterThan(0) };
      };
      Loop(MIRROR.steps, ({ i }: { i: THREE.Node<'int'> }) => {
        If(found.lessThan(0.5), () => {
          const t = float(i).add(jitter).add(0.2).div(MIRROR.steps).toVar();
          const travelled = t.mul(t).mul(reach).add(start).toVar();
          const { at, behind, ahead } = seen(travelled);
          const inside = at.x.greaterThan(0).and(at.x.lessThan(1)).and(at.y.greaterThan(-MIRROR.above)).and(ahead);
          If(inside.and(behind.greaterThan(start.mul(0.25))).and(behind.lessThan(travelled.mul(travelled).mul(0.35).add(MIRROR.thin).min(travelled.mul(0.5).add(MIRROR.thickness)))), () => {
            hit.assign(travelled);
            found.assign(1);
          });
          If(found.lessThan(0.5), () => { clear.assign(travelled); });
        });
      });
      If(found.greaterThan(0.5), () => {
        // Der Treffer liegt irgendwo zwischen zwei Schritten. Ohne genaue Stelle wäre das Spiegelbild naher Dinge körnig.
        for (let i = 0; i < MIRROR.refine; i++) {
          const half = clear.add(hit).mul(0.5).toVar();
          const covered = seen(half).behind.greaterThan(start.mul(0.25)).toVar();
          clear.assign(select(covered, clear, half));
          hit.assign(select(covered, half, hit));
        }
        const at = seen(hit).at;
        // Über dem Bildrand zeigt es denselben Baum noch einmal kopfüber, das fällt im Wasser weniger auf als eine Kante.
        image.assign((color.sample(vec2(at.x, abs(at.y))) as unknown as Vec4).rgb);
        // Zum Bildrand hin geht das Spiegelbild in den Himmel über, sonst endet es an einer harten Kante.
        found.assign(smoothstep(0, MIRROR.edge, at.x.min(at.x.oneMinus())).mul(smoothstep(-MIRROR.above, -MIRROR.above / 2, at.y)));
        reflected.assign(view.length().add(hit));
      });
      const fresnel = up.y.oneMinus().max(0).pow(5).mul(0.98).add(0.02);
      const sky = this.daylight.sky.clear(up.normalize());
      // Der gespiegelte Himmel steckt schon in der Farbe und muss dem Bild der Häuser weichen.
      const bright = luminance(beauty).max(1e-3);
      const mirrored = luminance(sky).mul(fresnel).div(bright).clamp(0, 0.85);
      const strength = found.mul(share);
      result.assign(beauty.mul(mirrored.mul(strength).oneMinus()).add(image.mul(fresnel).mul(strength)));
    });
    return result;
  }

  /** Anteil der Sonne, den nahe kleine Dinge verdecken: Weg zur Sonne gegen die Tiefe des Bildes geprüft. */
  private contactShadow(
    view: Vec3, distance: THREE.Node<'float'>, indirect: THREE.Node<'float'>, depth: THREE.TextureNode, jitter: THREE.Node<'float'>,
  ): THREE.Node<'float'> {
    const { camera } = this.app;
    const projection = uniform(camera.projectionMatrix);
    const inverse = uniform(camera.projectionMatrixInverse);
    const toView = uniform(camera.matrixWorldInverse);
    const hidden = float(0).toVar();
    // Wo ohnehin keine Sonne hinkommt, gibt es nichts zu verdecken.
    If(distance.lessThan(CONTACT.fade[1]).and(indirect.lessThan(0.97)).and(sunlight.sharp.greaterThan(0.1)), () => {
      const toSun = toView.mul(vec4(sunlight.direction, 0)).xyz as unknown as Vec3;
      const reach = distance.mul(CONTACT.perMeter).add(CONTACT.length).toVar();
      // Der erste Schritt lässt die eigene Fläche hinter sich, auch wenn ein Bildpunkt viel Boden abdeckt.
      const start = distance.mul(0.0025).add(0.004).toVar();
      // Flach gesehener Boden wird von Bildzeile zu Bildzeile viel tiefer. So viel Unterschied ist noch kein Verdecker.
      const grain = abs(dFdx(view.z)).add(abs(dFdy(view.z))).min(0.4).toVar();
      Loop(CONTACT.steps, ({ i }: { i: THREE.Node<'int'> }) => {
        // Der erste Treffer liegt am nächsten und zählt am meisten, danach ist die Suche fertig.
        If(hidden.equal(0), () => {
          const way = float(i).add(jitter).div(CONTACT.steps).toVar();
          const point = view.add(toSun.mul(mix(start, reach, way.mul(way)))).toVar();
          const clip = projection.mul(vec4(point, 1)) as unknown as Vec4;
          const at = clip.xy.div(clip.w).mul(vec2(0.5, -0.5)).add(0.5);
          const seen = getViewPosition(at, (depth.sample(at) as unknown as Vec4).r, inverse) as unknown as Vec3;
          const behind = seen.z.sub(point.z);
          const blocks = behind.greaterThan(start.mul(0.5).add(grain)).and(behind.lessThan(start.mul(2).add(grain).add(way.mul(CONTACT.thickness)).add(CONTACT.thickness)));
          If(blocks, () => {
            hidden.assign(float(1).sub(way.mul(way).mul(0.5)));
          });
        });
      });
    });
    return hidden.mul(sunlight.sharp.mul(CONTACT.strength)).mul(smoothstep(...CONTACT.fade, distance).oneMinus());
  }

  /** Vom Licht zum fertigen Bild: Schärfe, Ferne, Glanz, Tonwertkurve, Farbe, Korn. */
  private develop(first: THREE.TextureNode, image: THREE.TextureNode, glow: Vec4, viewZ: THREE.Node<'float'>, depth: THREE.TextureNode): THREE.Node {
    const { look } = sunlight;
    const { camera } = this.app;
    const inverse = uniform(camera.projectionMatrixInverse);
    const world = uniform(camera.matrixWorld);
    return Fn(() => {
      const at = uv();
      /** Wo im fertigen Bild gelesen wird, über heißem Boden etwas daneben */
      const seenAt = vec2(at).toVar();
      const pixel = vec2(1).div(screenSize);
      const read = (offset: THREE.Node<'vec2'>) => (image.sample(seenAt.add(offset)).level(float(0)) as unknown as Vec4).rgb;
      const center = (first as unknown as Vec4).rgb.toVar();
      /** Anteil des Himmels, den heißer Asphalt spiegelt, und seine Stelle im Bild */
      const [mirrored, above] = [float(0).toVar(), vec2(0).toVar()];
      if (!this.app.params.without.has('hitze')) {
        If(sunlight.heat.greaterThan(0), () => {
          const way = (world.mul(vec4(getViewPosition(at, (depth.sample(at) as unknown as Vec4).r, inverse) as unknown as Vec3, 0)).xyz as unknown as Vec3).toVar();
          const away = way.length().toVar();
          const direction = way.div(away).toVar() as unknown as Vec3;
          const bend = this.heat.bend(uniform(camera.position) as unknown as Vec3, direction, away).toVar();
          If(bend.xy.abs().dot(vec2(1)).greaterThan(0.02), () => {
            const moved = at.add(bend.xy.mul(screenSize.y.div(1080)).mul(pixel)).toVar();
            // Was näher steht, flimmert nicht und darf auch nicht in die Ferne dahinter ausfransen.
            const there = (getViewPosition(moved, (depth.sample(moved) as unknown as Vec4).r, inverse) as unknown as Vec3).z.negate();
            If(there.greaterThan(viewZ.negate().mul(0.6)), () => {
              seenAt.assign(moved);
              center.assign(read(vec2(0)));
            });
          });
          If(bend.z.greaterThan(0.01), () => {
            const clip = this.outlook.now.mul(vec4(uniform(camera.position).add(direction.mul(vec3(1, -1, 1)).mul(100)), 1)) as unknown as Vec4;
            above.assign(clip.xy.div(clip.w).mul(vec2(0.5, -0.5)).add(0.5).add(bend.xy.mul(pixel)));
            mirrored.assign(bend.z.mul(smoothstep(0, 0.03, above.y)));
          });
        });
      }
      const ring = vec3(0).toVar();
      const blurred = vec3(0).toVar();
      const far = smoothstep(FAR_BLUR.from, FAR_BLUR.to, viewZ.negate()).toVar();
      const reach = screenSize.y.div(1080).mul(FAR_BLUR.pixels).mul(far);
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) ring.addAssign(read(pixel.mul(vec2(x, y))));
      If(far.greaterThan(0.01), () => {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.3;
          blurred.addAssign(read(pixel.mul(vec2(Math.cos(a), Math.sin(a))).mul(reach)));
        }
      });
      // Schärfen im Verhältnis zur Helligkeit, damit an der Sonne keine Ränder entstehen
      const detail = center.sub(ring.div(4)).div(center.add(ring.div(4)).add(0.02)).clamp(-0.3, 0.3);
      const sharpened = center.mul(detail.mul(LOOK.sharpen * 2).add(1));
      const hdr = release(mix(sharpened, blurred.div(6), far.mul(0.8)).max(0)).add(glow.rgb).toVar();
      If(mirrored.greaterThan(0), () => { hdr.assign(mix(hdr, release((image.sample(above).level(float(0)) as unknown as Vec4).rgb), mirrored)); });
      // Regen und Schnee fallen vor allem anderen, in demselben Licht
      const falling = this.falling.image.sample(at) as unknown as Vec4;
      hdr.assign(hdr.mul(falling.a.oneMinus()).add(falling.rgb.mul(sunlight.exposed)));

      const mapped = (renderOutput(vec4(hdr.max(0), 1)) as unknown as Vec4).rgb.toVar();
      const light = luminance(mapped);
      const tinted = mapped.mul(mix(look.shadows, look.highlights, smoothstep(0.1, 0.8, light)));
      const saturated = mix(vec3(luminance(tinted)), tinted, look.saturation);
      // Kontrast um das mittlere Grau, Enden bleiben erhalten
      const curved = saturated.clamp(0, 1).toVar();
      const s = curved.mul(curved).mul(curved.mul(-2).add(3));
      curved.assign(mix(curved, s, smoothstep(0.08, 0.5, curved).mul(1 - TOE).add(TOE).mul(look.contrast.sub(1).mul(2))));

      const corner = at.sub(0.5).length().mul(1.414);
      curved.mulAssign(smoothstep(0.45, 1.15, corner).mul(LOOK.vignette).oneMinus());
      const noise = fract(interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588238)))).sub(0.5);
      return vec4(curved.add(noise.mul(LOOK.grain)), 1);
    })() as unknown as THREE.Node;
  }

  dispose(): void {
    this.app.draw = () => this.app.renderer.render(this.app.scene, this.app.camera);
    for (const item of this.disposables) item.dispose();
  }
}
