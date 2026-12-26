import { FlyControls } from 'three/addons/controls/FlyControls.js';
import type { SystemFactory } from './app.ts';

/** Freie Flugkamera zum Umsehen: ziehen dreht, WASD bewegt, R/F hebt und senkt. */
export const freeCamera: SystemFactory = ({ camera, renderer }) => {
  const controls = new FlyControls(camera, renderer.domElement);
  controls.movementSpeed = 12;
  controls.rollSpeed = 0.6;
  controls.dragToLook = true;
  return {
    update: (dt) => controls.update(dt),
    dispose: () => controls.dispose(),
  };
};
