import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraViewMatrix, float, Fn, getViewPosition, luminance, mix, mrt, pmremTexture, positionWorld, screenUV,
  select, smoothstep, sRGBTransferEOTF, vec2, vec3, vec4, velocity, viewportDepthTexture, viewportTexture,
} from 'three/tsl';
import { shared } from '../core/shared.ts';
import type { App } from '../core/app.ts';
import type { Effects } from '../effects/pipeline.ts';
import type { Daylight } from '../sky/daylight.ts';
import { sight } from '../sky/sight.ts';
import { sunlight } from '../sky/sunlight.ts';
import { caustics } from './caustics.ts';
import type { WaterMirror } from './mirror.ts';
import { sheetMap, waveLean } from './waves.ts';

/** Klares Wasser für die Stufe `hoch`: Der Grund scheint durch, und die Umgebung spiegelt sich ganz. */
const LOOK = {
  /** So viel Licht schluckt das Moorwasser je Meter: Blau zuerst, deshalb wirkt der Grund braun. */
  absorb: [1, 1.2, 1.8] as const,
  /** Im Luftbild liegt über der Farbe des Wassers noch Himmel. */
  body: 0.6,
  roughness: 0.05,
  /** Brechzahl; daraus folgt, dass Wasser senkrecht gesehen nur 2 % spiegelt. */
  ior: 1.333,
  /** Höchstens diesen Teil des Wegs bis zum Bildrand verschiebt die Brechung den Grund. Mehr zieht ihn dort zu Streifen. */
  edge: 0.3,
  /** So weit ist jede Welle der Kamera mindestens zugewandt, als Sinus des Winkels */
  grazing: 0.02,
  /** So viel vom gebündelten Sonnenlicht der Lichtnetze wirft der Grund zurück */
  caustics: 0.13,
  /** Abweichung der Höhe (m), bis zu der das Spiegelbild einer anderen Wasserfläche noch passt */
  same: [0.05, 0.14] as const,
};

type Vec2 = THREE.Node<'vec2'>;
type Vec3 = THREE.Node<'vec3'>;
type Vec4 = THREE.Node<'vec4'>;

export function clearWater(app: App, daylight: Daylight, effects: Effects, mirror: WaterMirror): THREE.MeshPhysicalNodeMaterial {
  const material = new THREE.MeshPhysicalNodeMaterial({ metalness: 0, ior: LOOK.ior, roughness: LOOK.roughness });
  material.name = 'Klares Wasser';
  material.userData.weather = false;
  // Nach allem Festen gezeichnet, damit das Bild des Grunds schon da ist. Es deckt trotzdem, die Tiefe ist die des Wassers.
  material.transparent = true;
  material.depthWrite = true;

  const linear = () => {
    const map = new THREE.FramebufferTexture(1, 1);
    map.minFilter = map.magFilter = THREE.LinearFilter;
    return map;
  };
  const behind = viewportTexture(screenUV, null, linear());
  // Dieselbe Art wie die Tiefe der Szene, sonst lässt sie sich nicht kopieren.
  const depths = new THREE.DepthTexture(1, 1, app.renderer.reversedDepthBuffer ? THREE.FloatType : THREE.UnsignedIntType);
  const behindDepth = (viewportDepthTexture as unknown as (at: THREE.Node, level: null, map: THREE.DepthTexture) => THREE.TextureNode)(screenUV, null, depths);

  const toward = positionWorld.sub(cameraPosition) as unknown as Vec3;
  const distance = toward.length().toVar('waterFar');
  const direction = toward.div(distance).toVar('waterWay') as unknown as Vec3;
  const lean = (Fn(() => waveLean(distance))() as unknown as Vec2).toVar('waterLean');
  const wave = vec3(lean.x.negate(), 1, lean.y.negate()).normalize().toVar('waterWave') as unknown as Vec3;
  // Knapp über dem Wasser kehrt mancher Wellenhang der Kamera den Rücken zu. Er käme schwarz heraus; in Wahrheit verdeckt ihn der Wellenkamm davor.
  const facing = wave.sub(direction.mul(direction.dot(wave).add(LOOK.grazing).max(0))).normalize().toVar('waterFacing') as unknown as Vec3;

  /** Punkt in der Welt, den ein Bildpunkt hinter dem Wasser zeigt */
  const seenAt = (at: Vec2): Vec3 => {
    const view = getViewPosition(at, (behindDepth.sample(at).level(float(0)) as unknown as Vec4).r, cameraProjectionMatrixInverse) as unknown as Vec3;
    // Zeilenvektor mal Drehung ist die Umkehrung der Drehung.
    return view.mul(cameraViewMatrix.toMat3()).add(cameraPosition) as unknown as Vec3;
  };
  const bent = (direction.refract(facing, 1 / LOOK.ior) as unknown as Vec3).toVar('waterBent');
  const down = bent.y.negate().max(0.3);
  /** rgb der Grund, a der Weg des Lichts durch das Wasser (m) */
  const ground = (Fn(() => {
    const depthAt = (at: Vec2) => positionWorld.y.sub(seenAt(at).y);
    const straight = depthAt(screenUV as unknown as Vec2).toVar();
    const point = positionWorld.add(bent.mul(straight.clamp(0, 1.6).div(down)));
    const clip = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(point, 1))).toVar() as unknown as Vec4;
    const shift = clip.xy.div(clip.w).mul(vec2(0.5, -0.5)).add(0.5).sub(screenUV).toVar() as unknown as Vec2;
    // Zum Rand des Bildes hin wird die Brechung sanft kleiner, denn dahinter gibt es keinen Grund zu lesen.
    const room = shift.greaterThan(0).select(screenUV.oneMinus(), screenUV).mul(LOOK.edge).max(1e-4) as unknown as Vec2;
    const shifted = screenUV.add(shift.sign().mul(room).mul(shift.abs().div(room).negate().exp().oneMinus())).toVar() as unknown as Vec2;
    const deep = depthAt(shifted).toVar();
    // Wo die Brechung auf etwas über dem Wasser trifft, bleibt der gerade Blick.
    const good = deep.greaterThan(0).toVar();
    const at = select(good, shifted, screenUV).toVar() as unknown as Vec2;
    const depth = select(good, deep, straight).max(0).toVar();
    const color = (behind.sample(at).level(float(0)) as unknown as Vec4).rgb;
    return vec4(color, depth.div(down).add(depth));
  })() as unknown as Vec4).toVar('waterGround');
  const left = ground.a.negate().mul(vec3(...LOOK.absorb)).exp().toVar('waterLeft') as unknown as Vec3;

  const up = (Fn(() => {
    const way = direction.reflect(facing).toVar();
    way.y.assign(way.y.max(0.005));
    return way.normalize();
  })() as unknown as Vec3).toVar('waterUp');
  const fresnel = direction.negate().dot(facing).clamp(0, 1).oneMinus().pow(5).mul(0.98).add(0.02).toVar('waterFresnel');
  const covered = mirror.amount.mul(smoothstep(...LOOK.same, positionWorld.y.sub(mirror.level).abs()).oneMinus()).toVar('waterCovered');
  const seen = mirror.lookUp(positionWorld as unknown as Vec3, up).toVar('waterMirror');
  const { haze } = sunlight;
  const mirrored = (Fn(() => {
    // Den Dunst bis zum Wasser rechnen die Bildeffekte, hier fehlt der Rest des Wegs. Himmel verschleiert nichts.
    const thick = (far: THREE.Node<'float'>) => far.sub(haze.from).max(0).mul(-Math.LN2).div(haze.half).exp();
    const rest = thick(distance.add(seen.a)).div(thick(distance).max(1e-4)).oneMinus().mul(haze.max).mul(seen.a.lessThan(sight.far.mul(0.7).min(2900)).select(1, 0));
    const air = daylight.sky.clear(vec3(up.x, up.y.max(0.03), up.z).normalize());
    return mix(seen.rgb, air, rest.max(sight.haze(distance.add(seen.a) as unknown as THREE.Node<'float'>).mul(sight.bank(up.y))));
  })() as unknown as Vec3);
  const sky = (pmremTexture(app.scene.environment!, up, float(LOOK.roughness)) as unknown as Vec4).rgb;
  const image = mix(sky, mirrored, covered).toVar('waterImage') as unknown as Vec3;

  const body = (sRGBTransferEOTF(attribute<'vec4'>('body', 'vec4').rgb) as Vec3).mul(LOOK.body);
  // Als Farbe der Wasserfläche gerechnet, trifft das Lichtnetz dieselbe Sonne und derselbe Schatten.
  const depth = ground.a.div(down.reciprocal().add(1));
  const net = caustics(sheetMap(), positionWorld.xz.add(bent.xz.mul(depth.div(down))) as unknown as Vec2, depth, distance);
  const tint = ground.rgb.div(luminance(ground.rgb).max(1e-4)).clamp(0, 2);
  material.colorNode = body.mul(left.oneMinus()).add(tint.mul(net).mul(LOOK.caustics).mul(left));
  material.emissiveNode = ground.rgb.mul(left).mul(fresnel.oneMinus());
  material.envNode = image;
  material.normalNode = cameraViewMatrix.mul(vec4(facing, 0)).xyz.normalize();

  // Ein Spiegelbild zieht anders vorbei als das Wasser: so, als stünde das Gespiegelte dahinter.
  const place = shared(app.camera.position).add(direction.mul(distance.add(seen.a))) as unknown as Vec3;
  const strong = luminance(image).mul(fresnel).greaterThan(luminance(ground.rgb.mul(left)).mul(0.7)).and(covered.greaterThan(0.5));
  (material as unknown as { mrtNode: THREE.Node }).mrtNode = mrt({
    velocity: vec4(select(strong, effects.motionOf(place), velocity as unknown as Vec2), 0, 1),
    // Die Spiegelung aus dem Bild selbst ersetzt nur, was hier fehlt.
    share: vec4(daylight.indirectShare, daylight.mirrorShare.mul(covered.oneMinus()), 0, 1),
  });
  return material;
}
