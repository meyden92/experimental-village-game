import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightNode } from 'three/addons/lights/SunLightNode.js';
import type { SystemFactory } from '../core/app.ts';

/**
 * Vorläufiges Tageslicht. Das Paket „Licht, Himmel, Bildeffekte“ ersetzt es.
 * Sonnenstand für Karlshuld (48,68° N, 11,28° O) am 5. Juni um 18 Uhr Sommerzeit.
 */
const SUN = { elevation: 28.7, azimuth: 272, color: 0xffe2bd, intensity: 4 };
const AMBIENT = { sky: 0xbfd6ff, ground: 0x6b6a50, intensity: 1.6 };
/** SunLight verteilt zwei Stufen auf diese Weite; je weiter, desto unschärfer der Schatten der Katze. */
const SHADOW = { distance: 200, mapSize: 2048 };
const EXPOSURE = 0.5;

/** Richtung zur Sonne. Azimut im Uhrzeigersinn ab Norden, x = Ost, z = Süd. */
export function sunDirection(elevation: number, azimuth: number): THREE.Vector3 {
  const el = THREE.MathUtils.degToRad(elevation);
  const az = THREE.MathUtils.degToRad(azimuth);
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
}

export const daylight: SystemFactory = ({ scene, renderer, camera }) => {
  const direction = sunDirection(SUN.elevation, SUN.azimuth);

  SunLight.registerNode(SunLightNode);
  const sun = new SunLight(SUN.color, SUN.intensity);
  sun.position.copy(direction);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(SHADOW.mapSize);
  sun.shadow.camera.far = SHADOW.distance;

  const ambient = new THREE.HemisphereLight(AMBIENT.sky, AMBIENT.ground, AMBIENT.intensity);

  const sky = new SkyMesh();
  sky.scale.setScalar(1000);
  sky.sunPosition.value.copy(direction);
  sky.cloudCoverage.value = 0;
  sky.frustumCulled = false;

  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = EXPOSURE;
  renderer.shadowMap.enabled = true;

  scene.add(sun, ambient, sky);
  return {
    update: () => void sky.position.copy(camera.position),
    dispose() {
      scene.remove(sun, ambient, sky);
      sun.dispose();
      ambient.dispose();
      sky.dispose();
    },
  };
};
