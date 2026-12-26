import * as THREE from 'three/webgpu';

/** Richtung zur Sonne. Azimut im Uhrzeigersinn ab Norden, x = Ost, z = Süd. */
export function sunDirection(elevation: number, azimuth: number): THREE.Vector3 {
  const el = THREE.MathUtils.degToRad(elevation);
  const az = THREE.MathUtils.degToRad(azimuth);
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
}
