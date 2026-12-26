import * as THREE from 'three/webgpu';
import {
  Fn, exp, float, fract, getViewPosition, interleavedGradientNoise,
  luminance, mix, mrt, output, pass, renderOutput, rtt, screenCoordinate, screenSize, smoothstep, uniform, uv, vec2, vec3, vec4, velocity,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { taau } from 'three/addons/tsl/display/TAAUNode.js';
import type { App, System } from '../core/app.ts';
import type { Daylight } from '../sky/daylight.ts';

/** Alles, was den Bildeindruck bestimmt. */
const LOOK = {
  exposure: 0.74,
  /** Kontrast und Sättigung nach der Tonwertkurve */
  contrast: 1.26,
  saturation: 1.2,
  /** Farbstich der dunklen und hellen Töne, 1 ist neutral */
  shadows: [0.985, 1, 1.025] as const,
  highlights: [1.01, 1.002, 0.985] as const,
  vignette: 0.1,
  grain: 0.012,
  sharpen: 0.22,
};
const OCCLUSION = { radius: 0.8, thickness: 0.6, samples: 12, strength: 1.7, scale: 0.75, fade: [25, 70] as const };
/**
 * Dunst ab `from` Metern; nach `half` weiteren Metern ist die Hälfte des Kontrasts weg.
 * `edge` blendet das Ende der geladenen Welt in den Himmel, siehe `until` in src/world/plain/.
 */
const HAZE = { from: 80, half: 900, max: 0.92, edge: [420, 690] as const };
const BLOOM = { strength: 0.16, radius: 0.55, threshold: 3.2 };
/** Unschärfe der Ferne in Pixeln bei 1080 Zeilen */
const FAR_BLUR = { from: 90, to: 700, pixels: 1.3 };
/** Bildpunkte, die höchstens gerechnet werden; der Rest entsteht durch zeitliches Hochskalieren. */
const MAX_PIXELS = 1920 * 1080;
const MIN_SCALE = 0.5;

type Vec3 = THREE.Node<'vec3'>;
type Vec4 = THREE.Node<'vec4'>;

/** Zeichnet die Szene durch die Bildeffekte. Ersetzt `app.draw`. */
export class Effects implements System {
  private readonly app: App;
  private readonly daylight: Daylight;
  private readonly pipeline: THREE.RenderPipeline;
  private readonly scenePass: THREE.PassNode;
  private readonly occlusion: ReturnType<typeof ao>;
  private readonly composed: ReturnType<typeof rtt>;
  private readonly resolved: ReturnType<typeof taau>;
  private readonly disposables: { dispose(): void }[] = [];
  private readonly frame = uniform(0);
  private scale = 0;

  constructor(app: App, daylight: Daylight) {
    this.app = app;
    this.daylight = daylight;
    const { renderer, scene, camera } = app;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = LOOK.exposure;

    this.scenePass = pass(scene, camera, { samples: 0 });
    this.scenePass.contextNode = daylight.lightContext;
    this.scenePass.setMRT(mrt({ output, velocity, indirect: daylight.indirectShare }));
    const motion = this.scenePass.getTexture('velocity');
    motion.format = THREE.RGFormat;
    const share = this.scenePass.getTexture('indirect');
    share.format = THREE.RedFormat;
    share.type = THREE.UnsignedByteType;

    const color = this.scenePass.getTextureNode('output');
    const depth = this.scenePass.getTextureNode('depth');
    const viewZ = this.scenePass.getViewZNode();

    // Ohne Normalen: GTAO leitet sie aus der Tiefe ab, das spart einen Durchgang über alle Geometrie.
    this.occlusion = ao(depth, null as unknown as THREE.Node, camera);
    this.occlusion.radius.value = OCCLUSION.radius;
    this.occlusion.thickness.value = OCCLUSION.thickness;
    this.occlusion.samples.value = OCCLUSION.samples;
    this.occlusion.scale.value = OCCLUSION.strength;
    this.occlusion.useTemporalFiltering = true;

    this.composed = rtt(this.compose(color, viewZ), null, null, { depthBuffer: false });
    this.resolved = taau(this.composed as unknown as THREE.TextureNode, depth, this.scenePass.getTextureNode('velocity'), camera);
    const sharp = this.resolved.getTextureNode();
    const glow = bloom(sharp as unknown as Vec4, BLOOM.strength, BLOOM.radius, BLOOM.threshold);

    this.pipeline = new THREE.RenderPipeline(renderer);
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = this.develop(this.resolved as unknown as THREE.TextureNode, sharp, glow as unknown as Vec4, viewZ);
    this.disposables.push(this.pipeline, this.scenePass, this.occlusion, this.composed, this.resolved, glow);
    app.draw = () => this.draw();
  }

  private draw(): void {
    this.frame.value = (this.frame.value + 1) % 64;
    this.fitScale();
    this.daylight.beforeDraw();
    this.pipeline.render();
  }

  /** Rechnet auf hochauflösenden Bildschirmen weniger Bildpunkte, als am Ende zu sehen sind. */
  private fitScale(): void {
    const { width, height } = this.app.renderer.getDrawingBufferSize(new THREE.Vector2());
    const wanted = Math.sqrt(MAX_PIXELS / (width * height));
    const scale = this.app.params.renderScale ?? THREE.MathUtils.clamp(wanted, MIN_SCALE, 1);
    if (scale === this.scale) return;
    this.scale = scale;
    this.scenePass.setResolutionScale(scale);
    this.composed.setResolutionScale(scale);
    this.occlusion.resolutionScale = scale * OCCLUSION.scale;
  }

  /** Szene, Umgebungsverdeckung nur auf dem indirekten Anteil, Dunst. */
  private compose(color: THREE.TextureNode, viewZ: THREE.Node<'float'>): Vec4 {
    const share = this.scenePass.getTextureNode('indirect');
    const occlusion = this.occlusion.getTextureNode();
    const depth = this.scenePass.getTextureNode('depth');
    return Fn(() => {
      const beauty = (color as unknown as Vec4).rgb.toVar();
      const distance = viewZ.negate().toVar();
      const open = mix((occlusion as unknown as Vec4).r, float(1), smoothstep(...OCCLUSION.fade, distance));
      beauty.mulAssign(open.oneMinus().mul((share as unknown as Vec4).r).oneMinus());

      const { camera } = this.app;
      const inverse = uniform(camera.projectionMatrixInverse);
      const world = uniform(camera.matrixWorld);
      const view = getViewPosition(uv(), (depth as unknown as Vec4).r, inverse) as unknown as Vec3;
      const way = world.mul(vec4(view, 0)).xyz as unknown as Vec3;
      const far = way.length().toVar();
      const isSky = distance.greaterThan(camera.far * 0.9);
      const amount = exp(far.sub(HAZE.from).max(0).mul(-Math.LN2 / HAZE.half)).oneMinus().mul(HAZE.max)
        .max(smoothstep(...HAZE.edge, way.xz.length()).mul(0.96));
      const direction = way.div(far.max(0.001));
      const haze = this.daylight.sky.clear(vec3(direction.x, direction.y.max(0.03), direction.z).normalize());
      const hazed = mix(beauty, haze, amount);
      return vec4(isSky.select((color as unknown as Vec4).rgb, hazed), 1);
    })() as unknown as Vec4;
  }

  /** Vom Licht zum fertigen Bild: Schärfe, Ferne, Glanz, Tonwertkurve, Farbe, Korn. */
  private develop(first: THREE.TextureNode, image: THREE.TextureNode, glow: Vec4, viewZ: THREE.Node<'float'>): THREE.Node {
    return Fn(() => {
      const at = uv();
      const pixel = vec2(1).div(screenSize);
      const read = (offset: THREE.Node<'vec2'>) => (image.sample(at.add(offset)) as unknown as Vec4).rgb;
      const center = (first as unknown as Vec4).rgb.toVar();
      const ring = vec3(0).toVar();
      const blurred = vec3(0).toVar();
      const far = smoothstep(FAR_BLUR.from, FAR_BLUR.to, viewZ.negate()).toVar();
      const reach = screenSize.y.div(1080).mul(FAR_BLUR.pixels).mul(far);
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) ring.addAssign(read(pixel.mul(vec2(x, y))));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        blurred.addAssign(read(pixel.mul(vec2(Math.cos(a), Math.sin(a))).mul(reach)));
      }
      // Schärfen im Verhältnis zur Helligkeit, damit an der Sonne keine Ränder entstehen
      const detail = center.sub(ring.div(4)).div(center.add(ring.div(4)).add(0.02)).clamp(-0.3, 0.3);
      const sharpened = center.mul(detail.mul(LOOK.sharpen * 2).add(1));
      const hdr = mix(sharpened, blurred.div(6), far.mul(0.8)).add(glow.rgb);

      const mapped = (renderOutput(vec4(hdr.max(0), 1)) as unknown as Vec4).rgb.toVar();
      const light = luminance(mapped);
      const tinted = mapped.mul(mix(vec3(...LOOK.shadows), vec3(...LOOK.highlights), smoothstep(0.1, 0.8, light)));
      const saturated = mix(vec3(luminance(tinted)), tinted, LOOK.saturation);
      // Kontrast um das mittlere Grau, Enden bleiben erhalten
      const curved = saturated.clamp(0, 1).toVar();
      const s = curved.mul(curved).mul(curved.mul(-2).add(3));
      curved.assign(mix(curved, s, (LOOK.contrast - 1) * 2));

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
