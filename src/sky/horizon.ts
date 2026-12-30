import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, exp, float, Fn, mix, positionWorld, vec3, vec4 } from 'three/tsl';
import { shared } from '../core/shared.ts';
import type { App, System } from '../core/app.ts';
import { still } from '../ground/wind.ts';
import type { Daylight } from './daylight.ts';
import { shrunk } from './sight.ts';

/**
 * Hügel und Wälder jenseits des Umlands, aus tools/world/horizon.py. Zwei Bänder hintereinander ziehen mit der
 * Kamera mit. Ihre Höhe über dem Horizont folgt aus wahrer Entfernung und Höhe, auch vom Dach aus gesehen.
 */

/** Zahlen je Richtung: Entfernung in 10 m, Höhe in 10 cm, Anteil Wald in Prozent */
const VALUES = 3;
const BANDS = 2;
/** Abstand (m) der gezeichneten Bänder, hinter allem anderen und noch im Kegel der Kamera */
const REACH = 7000;
/** Unterkante, liegt überall unter dem Gelände */
const FOOT = -60;
/** Über die Ferne ist die Luft dünner getrübt als am Boden, wo der Dunst der Stimmung liegt. */
const CLEARER = 4;
/** Anteil des Sonnenlichts, den schräge Hänge und Waldränder zurückwerfen */
const SUNLIT = 0.12;
const COLORS = { wood: [0.03, 0.05, 0.022], field: [0.11, 0.15, 0.06] } as const;

/** `position`: Richtung x, z und oben oder unten; `ridge`: Entfernung, Höhe, Wald */
export function horizonGeometry(data: Int16Array): THREE.BufferGeometry {
  const directions = data.length / VALUES / BANDS;
  const position: number[] = [];
  const ridge: number[] = [];
  const index: number[] = [];
  // Das ferne Band zuerst, das nahe malt darüber.
  for (let band = BANDS - 1; band >= 0; band--) {
    for (let i = 0; i < directions; i++) {
      const at = (band * directions + i) * VALUES;
      const angle = (i / directions) * Math.PI * 2;
      const [a, b] = [((BANDS - 1 - band) * directions + i) * 2, ((BANDS - 1 - band) * directions + ((i + 1) % directions)) * 2];
      for (const top of [0, 1]) {
        position.push(Math.cos(angle), top, Math.sin(angle));
        ridge.push(data[at]! * 10, data[at + 1]! / 10, data[at + 2]! / 100);
      }
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('ridge', new THREE.Float32BufferAttribute(ridge, 3));
  geometry.setIndex(index);
  return geometry;
}

/** Folgt der Stimmung: Licht auf den Hängen und Dunst davor */
const light = shared(new THREE.Color());
const thinning = shared(0);

function follow({ mood }: Daylight): void {
  const { sun, sky, haze } = mood;
  light.value.setRGB(...sun.color).multiplyScalar(sun.intensity * SUNLIT);
  // Ohne Sonne bleibt das Himmelslicht.
  if (sky.source) light.value.add(ambient.setRGB(...sky.saturated).multiplyScalar(0.5 * Math.max(0, 1 - sun.intensity / 3)));
  thinning.value = -Math.LN2 / (haze.half * CLEARER);
}
const ambient = new THREE.Color();

function horizonMaterial({ sky }: Daylight): THREE.NodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false, depthWrite: false });
  material.name = 'Horizont';
  const spoke = attribute<'vec3'>('position', 'vec3');
  const ridge = attribute<'vec3'>('ridge', 'vec3');
  material.positionNode = Fn(() => {
    const top = cameraPosition.y.add(ridge.y.sub(cameraPosition.y).mul(float(REACH).div(ridge.x)));
    const way = vec3(spoke.x.mul(REACH), mix(FOOT, top, spoke.y).sub(cameraPosition.y), spoke.z.mul(REACH));
    return still(cameraPosition.add(way.mul(shrunk(REACH * 1.01)))) as THREE.Node<'vec3'>;
  })();
  const lit = mix(vec3(...COLORS.field), vec3(...COLORS.wood), ridge.z).mul(light);
  const direction = positionWorld.sub(cameraPosition).normalize();
  const air = sky.clear(vec3(direction.x, direction.y.max(0.03), direction.z).normalize());
  const haze = exp(ridge.x.mul(thinning)).oneMinus();
  material.colorNode = vec4(mix(lit, air, haze), 1);
  return material;
}

/** Zeichnet ohne Tiefe gleich nach dem Himmel. So gilt das Band der Nachbearbeitung als Himmel und bekommt nicht noch einmal Dunst. */
export const horizon = async (app: App, daylight: Daylight): Promise<System> => {
  const response = await fetch(`${import.meta.env.BASE_URL}far/horizon.bin`);
  if (!response.ok) throw new Error(`far/horizon.bin: ${response.status}`);
  const mesh = new THREE.Mesh(horizonGeometry(new Int16Array(await response.arrayBuffer())), horizonMaterial(daylight));
  mesh.name = 'Horizont';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = daylight.sky.object.renderOrder + 1;
  app.scene.add(mesh);
  follow(daylight);
  return {
    update: () => follow(daylight),
    dispose() {
      app.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
};
