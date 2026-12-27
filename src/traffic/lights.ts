import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraProjectionMatrix, positionGeometry, positionPrevious, screenSize, smoothstep, varying, vec3, vec4 } from 'three/tsl';
import { glowing } from '../sky/night-sky.ts';
import { Beams } from '../night/beams.ts';
import type { CarBody } from './car-model.ts';
import type { Car } from './drive.ts';

/** Leuchtende Lampen fahrender Autos und die Kegel ihrer Scheinwerfer */

/** Höchstens so viele leuchtende Punkte */
const MOST = 160;
/** Farbe, Helligkeit und halbe Größe des Kerns (m) */
const LAMPS = {
  front: { color: [1, 0.9, 0.74], light: 20, core: 0.075 },
  day: { color: [1, 0.96, 0.9], light: 2.2, core: 0.05 },
  tail: { color: [1, 0.045, 0.02], light: 0.7, core: 0.06 },
  brake: { color: [1, 0.05, 0.02], light: 2.6, core: 0.07 },
  signal: { color: [1, 0.36, 0.03], light: 3.5, core: 0.05 },
} as const;
/** Lichthof: Größe gegen den Kern und Anteil an der Helligkeit; mindestens so viele Bildpunkte groß bleibt der Kern. */
const HALO = { size: 9, share: 0.012, pixels: 0.9 };
/** Blinker: Sekunden je Takt */
const BLINK = 0.72;

const corner = new THREE.Vector3();
const facing = new THREE.Vector3();
const toEye = new THREE.Vector3();

export class CarLights {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>;
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly tone = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly beams: Beams | null;
  private seconds = 0;
  private count = 0;

  constructor(beams: Beams | null) {
    this.beams = beams;
    const plane = new THREE.PlaneGeometry(2, 2);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.attributes.position!);
    geometry.setAttribute('glowAt', this.at);
    geometry.setAttribute('glowTone', this.tone);
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, glowMaterial());
    this.mesh.name = 'Autolampen';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 1100;
  }

  /** `cars` vom nächsten zum fernsten, `dark` von 0 am Tag bis 1 in der Nacht */
  update(dt: number, cars: readonly { car: Car; body: CarBody }[], camera: THREE.Camera, dark: number): void {
    this.seconds += dt;
    this.count = 0;
    const night = THREE.MathUtils.smoothstep(dark, 0.12, 0.3);
    for (const { car, body } of cars) {
      const { front, rear } = body.kind.lamps;
      const blinks = car.signal !== 0 && (this.seconds + car.id * 0.31) % BLINK < BLINK / 2;
      for (const side of [-1, 1]) {
        this.put(body, front, side, 1, camera, night > 0 ? LAMPS.front : LAMPS.day, night > 0 ? night : 1);
        if (night > 0) this.put(body, rear, side, -1, camera, LAMPS.tail, night);
        if (car.braking) this.put(body, rear, side, -1, camera, LAMPS.brake, 1);
        // Links liegt bei +x.
        if (blinks && side === car.signal) {
          this.put(body, [front[0], front[1] + 0.1, front[2] + 0.08], side, 1, camera, LAMPS.signal, 1);
          this.put(body, [rear[0] - 0.07, rear[1], rear[2]], side, -1, camera, LAMPS.signal, 1);
        }
      }
    }
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.at.needsUpdate = this.tone.needsUpdate = true;
    this.beams?.set(night > 0 ? cars.slice(0, Beams.most).map(({ body }) => {
      const [y, , back] = body.kind.lamps.front;
      corner.set(0, y, body.half[1] - back).applyMatrix4(body.object.matrixWorld);
      return { x: corner.x, y: corner.y, z: corner.z, yaw: body.yaw, pitch: Math.tan(body.pitch), share: night };
    }) : []);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private put(body: CarBody, [y, x, back]: readonly [number, number, number], side: number, end: number, camera: THREE.Camera, { color, light, core }: (typeof LAMPS)[keyof typeof LAMPS], share: number): void {
    if (this.count >= MOST) return;
    const { matrixWorld } = body.object;
    corner.set(side * x, y, end * (body.half[1] - back)).applyMatrix4(matrixWorld);
    // Etwas nach außen: Von der Seite sieht man die Lampe der eigenen Seite noch.
    facing.set(side * 0.45, 0, end).transformDirection(matrixWorld);
    toEye.setFromMatrixPosition(camera.matrixWorld).sub(corner).normalize();
    const seen = Math.max(facing.dot(toEye), 0);
    if (seen < 0.05) return;
    const i = this.count++;
    this.at.setXYZW(i, corner.x, corner.y, corner.z, core);
    const power = light * share * Math.min(seen * 1.6, 1);
    this.tone.setXYZ(i, color[0] * power, color[1] * power, color[2] * power);
  }
}

function glowMaterial(): THREE.NodeMaterial {
  const material = glowing('Autolampen');
  const at = attribute<'vec4'>('glowAt', 'vec4');
  const way = at.xyz.sub(cameraPosition);
  const distance = way.length();
  const pixel = distance.mul(2).div((cameraProjectionMatrix as unknown as { element(i: number): THREE.Node<'vec4'> }).element(1).y.mul(screenSize.y));
  const core = pixel.mul(HALO.pixels).max(at.w);
  const size = core.mul(HALO.size);
  material.positionNode = Fn(() => {
    const toLamp = way.div(distance).toVar();
    const right = vec3(0, 1, 0).cross(toLamp).normalize().negate();
    const up = right.cross(toLamp);
    // Vor das Blech, sonst schnitte es den Lichthof ab
    const place = at.xyz.sub(toLamp.mul(distance.mul(0.02).clamp(0.22, 1.2))).add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size))).toVar();
    positionPrevious.assign(place);
    return place;
  })();
  const r = varying(positionGeometry.xy).length().mul(HALO.size);
  // Kleiner als ein Bildpunkt wird die Lampe schwächer statt kleiner.
  const share = varying(at.w.div(core).pow(2));
  const spot = r.pow(2).mul(-1.1).exp();
  const air = r.add(0.6).reciprocal().sub(1 / (HALO.size + 0.6)).max(0).mul(HALO.share * 4);
  material.colorNode = vec4(varying(attribute<'vec3'>('glowTone', 'vec3')).mul(spot.add(air)).mul(share).mul(smoothstep(HALO.size, HALO.size * 0.7, r)), 1);
  return material;
}
