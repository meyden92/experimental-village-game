import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraProjectionMatrix, float, mix, mrt, positionGeometry, positionPrevious, screenSize, sin, smoothstep, texture, time, uv, varying, vec3, vec4 } from 'three/tsl';
import { shared } from '../core/shared.ts';
import type { App, System } from '../core/app.ts';
import type { Daylight } from './daylight.ts';
import { shrunk } from './sight.ts';
import { sunDirection } from './sun.ts';

/**
 * Sterne und Mond. Die rund 4000 mit bloßem Auge sichtbaren Sterne stehen an ihren wahren Plätzen und drehen
 * sich mit der Uhrzeit um den Polarstern. Quelle: data/quellen.json.
 */

const FOLDER = `${import.meta.env.BASE_URL}sky/`;
/** Abstand, in dem Sterne und Mond gezeichnet werden, vor dem Himmel und hinter allem anderen */
const REACH = 5900;
/** Breitengrad von Karlshuld; so hoch steht der Himmelspol. */
const LATITUDE = THREE.MathUtils.degToRad(48.683);
const STARS = {
  /** Leuchtdichte eines Sterns der Größe 0 auf seinem kleinsten Fleck */
  light: 2.2,
  /** Halbmesser in Bildpunkten: schwächster Stern, Zuwachs für helle */
  size: [0.72, 0.8] as const,
  /** Helligkeit je Größenklasse, flacher als in Wirklichkeit, sonst blieben nur zwanzig Sterne übrig */
  steps: 0.8,
  twinkle: 0.35,
};
const MOON = {
  /** Halbmesser in rad. Wahr wären 0,0045; so groß empfindet man ihn. */
  radius: 0.0092,
  light: 2.2,
  /** Erdschein auf der dunklen Seite */
  dark: 0.01,
  tint: [1, 0.97, 0.9] as const,
};

export interface Star {
  /** Richtung in Himmelskoordinaten, z zum Himmelsnordpol */
  direction: [number, number, number];
  magnitude: number;
  color: [number, number, number];
}

/** Farbe zum Farbindex B−V: blau unter 0, weiß bei 0,3, orange ab 1,2 */
export function starColor(index: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, (index + 0.3) / 2));
  return [Math.min(1.15, 0.68 + t * 0.95), 0.8 + 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.35)), Math.max(0.4, 1.25 - t * 1.05)];
}

export function readStars(data: Int16Array): Star[] {
  return Array.from({ length: data.length / 4 }, (_, i) => {
    const ascension = (data[i * 4]! / 32767) * Math.PI;
    const declination = ((data[i * 4 + 1]! / 32767) * Math.PI) / 2;
    const flat = Math.cos(declination);
    return {
      direction: [flat * Math.cos(ascension), flat * Math.sin(ascension), Math.sin(declination)],
      magnitude: data[i * 4 + 2]! / 1000,
      color: starColor(data[i * 4 + 3]! / 1000),
    };
  });
}

/** Himmelskoordinaten in Welt (x Ost, y oben, z Süd). `turn` ist die Sternzeit in rad. */
export function skyRotation(turn: number, out = new THREE.Matrix3()): THREE.Matrix3 {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const [up, flat] = [Math.sin(LATITUDE), Math.cos(LATITUDE)];
  // Zuerst um die Polachse: a zeigt zum Himmelsäquator im Süden, b nach Osten.
  // a = x c + y s,  b = −x s + y c;  Ost = b, oben = a flat + z up, Süd = a up − z flat
  return out.set(-s, c, 0, c * flat, s * flat, up, c * up, s * up, -flat);
}

/** Sterne und Mond lassen Bewegung und Lichtanteile des Bildes in Ruhe. */
export const lightOnly = (): THREE.MRTNode => {
  const parts = mrt({ velocity: vec4(0), share: vec4(0) });
  for (const name of ['velocity', 'share']) parts.setBlendMode(name, new THREE.BlendMode(THREE.AdditiveBlending));
  return parts;
};

export class NightSky implements System {
  private readonly app: App;
  private readonly daylight: Daylight;
  private readonly stars: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>;
  private readonly moon: THREE.Mesh<THREE.PlaneGeometry, THREE.NodeMaterial>;
  private readonly picture: THREE.Texture;
  private readonly turn = shared(new THREE.Matrix3());
  private readonly shown = shared(0);
  private readonly moonAt = shared(new THREE.Vector3(0, 1, 0));
  private readonly moonLight = shared(0);
  /** Richtung vom Mond zur Sonne im Bild des Mondes: rechts, oben, zum Betrachter */
  private readonly toSun = shared(new THREE.Vector3(0, 0, 1));
  /** Drehung des Himmels in rad, setzt der Tageslauf */
  siderealTurn = 0;

  static async create(app: App, daylight: Daylight): Promise<NightSky> {
    const [data, picture] = await Promise.all([
      fetch(`${FOLDER}sterne.bin`).then((r) => {
        if (!r.ok) throw new Error(`sky/sterne.bin: ${r.status}`);
        return r.arrayBuffer();
      }),
      new THREE.TextureLoader().loadAsync(`${FOLDER}mond.webp`),
    ]);
    return new NightSky(app, daylight, readStars(new Int16Array(data)), picture);
  }

  private constructor(app: App, daylight: Daylight, stars: readonly Star[], picture: THREE.Texture) {
    this.app = app;
    this.daylight = daylight;
    this.picture = picture;
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.anisotropy = 4;
    const { renderOrder } = daylight.sky.object;
    this.stars = new THREE.Mesh(starGeometry(stars), this.starMaterial());
    this.moon = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.moonMaterial());
    for (const [mesh, name, order] of [[this.stars, 'Sterne', 2], [this.moon, 'Mond', 3]] as const) {
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = renderOrder + order;
      mesh.visible = false;
      app.scene.add(mesh);
    }
  }

  update(): void {
    const { night, sky, sun } = this.daylight.mood;
    skyRotation(this.siderealTurn, this.turn.value);
    this.daylight.sky.turn = this.turn.value;
    this.shown.value = night?.stars ?? 0;
    this.stars.visible = this.shown.value > 0.01;
    const moon = night?.moon;
    this.moonLight.value = moon?.light ?? 0;
    this.moon.visible = moon !== undefined && moon.light > 0.01 && moon.elevation > -1;
    if (!moon || !this.moon.visible) return;
    const toMoon = this.moonAt.value.copy(sunDirection(moon.elevation, moon.azimuth));
    const source = sky.source ?? sun;
    const right = new THREE.Vector3(0, 1, 0).cross(toMoon).normalize().negate();
    const up = right.clone().cross(toMoon).normalize();
    // Die Phase gibt den Winkel vor, die Sonne nur die Seite, von der das Licht kommt.
    const side = sunDirection(source.elevation, source.azimuth);
    const [a, b] = [side.dot(right), side.dot(up)];
    const length = Math.hypot(a, b) || 1;
    const angle = moon.phase * 2 * Math.PI;
    this.toSun.value.set((a / length) * Math.abs(Math.sin(angle)), (b / length) * Math.abs(Math.sin(angle)), -Math.cos(angle));
  }

  dispose(): void {
    for (const mesh of [this.stars, this.moon]) {
      this.app.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.picture.dispose();
  }

  private starMaterial(): THREE.NodeMaterial {
    const material = glowing('Sterne');
    const star = attribute<'vec4'>('star', 'vec4');
    const direction = this.turn.mul(star.xyz) as unknown as THREE.Node<'vec3'>;
    const bright = float(10).pow(star.w.mul(-0.4 * STARS.steps));
    /** Größe eines Bildpunkts in rad */
    const pixel = float(2).div((cameraProjectionMatrix as unknown as { element(i: number): THREE.Node<'vec4'> }).element(1).y.mul(screenSize.y));
    material.positionNode = Fn(() => {
      const at = direction.toVar();
      const right = vec3(0, 1, 0).cross(at).normalize();
      const up = at.cross(right);
      const radius = pixel.mul(bright.sqrt().mul(STARS.size[1]).add(STARS.size[0])).mul(2);
      const place = cameraPosition.add(at.add(right.mul(positionGeometry.x.mul(radius))).add(up.mul(positionGeometry.y.mul(radius))).mul(REACH).mul(shrunk(REACH)));
      positionPrevious.assign(place);
      return place;
    })();
    const height = direction.y;
    // Tief am Horizont schluckt die Luft viel Licht und lässt Sterne funkeln.
    const air = smoothstep(0.02, 0.42, height);
    const phase = star.x.mul(917).add(star.y.mul(653));
    const flicker = sin(time.mul(9).add(phase)).mul(sin(time.mul(5.3).add(phase.mul(1.7)))).mul(STARS.twinkle).mul(air.oneMinus().mul(0.8).add(0.2)).add(1);
    const light = varying(bright.mul(air).mul(flicker).mul(this.shown).mul(this.daylight.sky.covered(direction).oneMinus()).mul(STARS.light));
    const spot = positionGeometry.xy.length().pow(2).mul(-5).exp();
    material.colorNode = vec4(varying(attribute<'vec3'>('tone', 'vec3')).mul(light).mul(spot), 1);
    return material;
  }

  private moonMaterial(): THREE.NodeMaterial {
    const material = glowing('Mond');
    // Er addiert sich wie die Sterne: Die Luft davor leuchtet in der Dämmerung weiter, seine Flecken sind nie dunkler als der Himmel.
    const right = vec3(0, 1, 0).cross(this.moonAt).normalize().negate();
    const up = right.cross(this.moonAt).normalize();
    material.positionNode = Fn(() => {
      const place = cameraPosition.add(this.moonAt.add(right.mul(positionGeometry.x.mul(MOON.radius))).add(up.mul(positionGeometry.y.mul(MOON.radius))).mul(REACH).mul(shrunk(REACH)));
      positionPrevious.assign(place);
      return place;
    })();
    const at = varying(positionGeometry.xy);
    const reach = at.length();
    const ball = vec3(at, reach.mul(reach).oneMinus().max(0).sqrt());
    // Mondstaub wirft Licht vor allem zurück, darum ist der volle Mond bis zum Rand hell.
    const lit = smoothstep(-0.02, 0.28, ball.dot(this.toSun)).mul(0.85).add(ball.dot(this.toSun).max(0).mul(0.15));
    const ground = texture(this.picture, uv()).rgb;
    const edge = smoothstep(1, 0.955, reach);
    // Tief am Himmel ist er gelb wie die späte Sonne.
    const low = smoothstep(0.35, 0.02, this.moonAt.y);
    const tint = mix(vec3(...MOON.tint), vec3(1, 0.62, 0.32), low.mul(0.8));
    material.colorNode = vec4(ground.mul(lit.mul(MOON.light).add(MOON.dark)).mul(tint), 1);
    material.opacityNode = edge.mul(this.moonLight).mul(varying(this.daylight.sky.covered(this.moonAt as unknown as THREE.Node<'vec3'>)).mul(0.9).oneMinus());
    return material;
  }
}

/** Selbstleuchtend, ohne Tiefe, addiert sich auf den Himmel */
export function glowing(name: string): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  material.name = name;
  material.lights = false;
  material.mrtNode = lightOnly();
  return material;
}

function starGeometry(stars: readonly Star[]): THREE.InstancedBufferGeometry {
  const plane = new THREE.PlaneGeometry(2, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = plane.index;
  geometry.setAttribute('position', plane.attributes.position!);
  geometry.setAttribute('uv', plane.attributes.uv!);
  geometry.setAttribute('star', new THREE.InstancedBufferAttribute(new Float32Array(stars.flatMap(({ direction, magnitude }) => [...direction, magnitude])), 4));
  geometry.setAttribute('tone', new THREE.InstancedBufferAttribute(new Float32Array(stars.flatMap(({ color }) => color)), 3));
  geometry.instanceCount = stars.length;
  return geometry;
}
