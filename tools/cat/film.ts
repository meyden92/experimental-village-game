/**
 * Bewegungen ohne Grafikkarte ansehen, in Sekunden statt Minuten:
 *   node tools/cat/film.ts bogen <aus.png> 0.8,2.2,6.5 [Bilder je Schritt]   ein Schrittzyklus je Zeile
 *   node tools/cat/film.ts film <aus.mp4> 0.8 [Sekunden] [Zeitlupe]          Seitenansicht
 * `low:0.6` schleicht, `kurve:1.4` läuft im Kreis, `spiel` steuert die Katze wie im Spiel: gehen, rennen, wenden, anhalten, springen, setzen, hinlegen.
 * Ein `hinten` am Ende zeigt sie von schräg hinten wie die Spielkamera.
 * Dazu nennt `film` die größten Sprünge von Rumpf und Kopf von Bild zu Bild.
 */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { strideLength } from '../../src/cat/gait.ts';
import { Colliders } from '../../src/cat/collision.ts';
import type { CatModel } from '../../src/cat/cat-model.ts';
import { Animator } from '../../src/cat/model/animator.ts';
import { Rig } from '../../src/cat/model/rig.ts';
import { CatPlayer } from '../../src/cat/player.ts';
import { flatGround } from '../../src/world/terrain.ts';
import { run, skeleton, type Trial } from './haltung.ts';

const SCALE = 620;
const COAT = 1024;

/** Der Körper mit Gewichten, roh aus der glb */
function body(path = 'public/cat/cat.glb') {
  const file = readFileSync(path);
  const size = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + size).toString());
  const start = 28 + size;
  const read = (i: number) => {
    const a = json.accessors[i];
    const view = json.bufferViews[a.bufferView];
    const n = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type as 'VEC2']!;
    const Kind = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType as 5126]!;
    const at = file.byteOffset + start + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new Kind(file.buffer.slice(at, at + n * Kind.BYTES_PER_ELEMENT) as ArrayBuffer);
  };
  const p = json.meshes.find((m: { name: string }) => m.name === 'koerper').primitives[0];
  const inverse = read(json.skins[0].inverseBindMatrices);
  return {
    position: read(p.attributes.POSITION), normal: read(p.attributes.NORMAL), uv: read(p.attributes.TEXCOORD_0),
    joints: read(p.attributes.JOINTS_0), weights: read(p.attributes.WEIGHTS_0), index: read(p.indices),
    names: (json.skins[0].joints as number[]).map((j) => json.nodes[j].name as string),
    inverse: Array.from({ length: json.skins[0].joints.length }, (_, i) => new THREE.Matrix4().fromArray(inverse, i * 16)),
  };
}
const cat = body();
const coat = execFileSync('ffmpeg', ['-v', 'error', '-i', 'public/cat/coat.webp', '-vf', `scale=${COAT}:${COAT}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e8 });
const COUNT = cat.position.length / 3;
const screen = new Float32Array(COUNT * 3);
const light = new Float32Array(COUNT);
const LAMP = new THREE.Vector3(0.75, 0.6, 0.25).normalize();

class Picture {
  readonly data: Uint8Array;
  private readonly depth: Float32Array;
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 3).fill(205);
    this.depth = new Float32Array(width * height);
  }
  clear() {
    this.data.fill(205);
  }
  box(x: number, y: number, w: number, h: number, value: number) {
    for (let j = Math.max(0, y); j < Math.min(this.height, y + h); j++) for (let i = Math.max(0, x); i < Math.min(this.width, x + w); i++) this.data.fill(value, (j * this.width + i) * 3, (j * this.width + i) * 3 + 3);
  }
  /** Seitenansicht: Die Katze läuft nach rechts wie bei Muybridge. Das Gitter steht in der Welt, Linien alle 10 cm. */
  cat(object: THREE.Object3D, bones: Map<string, THREE.Bone>, ox: number, floor: number, cell: number, view = object.matrixWorld.clone().invert()) {
    this.depth.fill(-Infinity);
    const travel = object.position.z;
    for (let k = -8; k < 9; k++) {
      const x = Math.round(ox + (k * 0.1 - (travel % 0.1)) * SCALE);
      if (Math.abs(x - ox) < cell / 2) this.box(x, floor - 230, 1, 230, 185);
    }
    for (let k = 1; k < 5; k++) this.box(ox - cell / 2, floor - k * 0.1 * SCALE, cell, 1, 185);
    this.box(ox - cell / 2, floor, cell, 2, 90);
    const bone = cat.names.map((name, i) => new THREE.Matrix4().multiplyMatrices(view, bones.get(name)!.matrixWorld).multiply(cat.inverse[i]!).elements);
    for (let i = 0; i < COUNT; i++) {
      const [x, y, z] = [cat.position[i * 3]!, cat.position[i * 3 + 1]!, cat.position[i * 3 + 2]!];
      const [a, b, c] = [cat.normal[i * 3]!, cat.normal[i * 3 + 1]!, cat.normal[i * 3 + 2]!];
      let [px, py, pz, nx, ny, nz] = [0, 0, 0, 0, 0, 0];
      for (let j = 0; j < 4; j++) {
        const w = cat.weights[i * 4 + j]!;
        if (!w) continue;
        const e = bone[cat.joints[i * 4 + j]!]!;
        px += w * (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!);
        py += w * (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!);
        pz += w * (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!);
        nx += w * (e[0]! * a + e[4]! * b + e[8]! * c);
        ny += w * (e[1]! * a + e[5]! * b + e[9]! * c);
        nz += w * (e[2]! * a + e[6]! * b + e[10]! * c);
      }
      screen[i * 3] = ox + pz * SCALE;
      screen[i * 3 + 1] = floor - py * SCALE;
      screen[i * 3 + 2] = -px;
      light[i] = 0.42 + 0.68 * Math.max(0, -nx * LAMP.x + ny * LAMP.y + nz * LAMP.z);
    }
    const { index, uv } = cat;
    const { width, height, depth, data } = this;
    for (let t = 0; t < index.length; t += 3) {
      const [i, j, k] = [index[t]!, index[t + 1]!, index[t + 2]!];
      const [x0, y0, x1, y1, x2, y2] = [screen[i * 3]!, screen[i * 3 + 1]!, screen[j * 3]!, screen[j * 3 + 1]!, screen[k * 3]!, screen[k * 3 + 1]!];
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (!area) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(y0, y1, y2))); y <= Math.min(height - 1, Math.max(y0, y1, y2)); y++) {
        for (let x = Math.max(0, Math.ceil(Math.min(x0, x1, x2))); x <= Math.min(width - 1, Math.max(x0, x1, x2)); x++) {
          const b = ((x - x0) * (y2 - y0) - (x2 - x0) * (y - y0)) / area;
          const c = ((x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)) / area;
          const a = 1 - b - c;
          if (a < 0 || b < 0 || c < 0) continue;
          const d = a * screen[i * 3 + 2]! + b * screen[j * 3 + 2]! + c * screen[k * 3 + 2]!;
          const at = y * width + x;
          if (d <= depth[at]!) continue;
          depth[at] = d;
          const u = Math.min(COAT - 1, Math.max(0, Math.floor((a * uv[i * 2]! + b * uv[j * 2]! + c * uv[k * 2]!) * COAT)));
          const v = Math.min(COAT - 1, Math.max(0, Math.floor((a * uv[i * 2 + 1]! + b * uv[j * 2 + 1]! + c * uv[k * 2 + 1]!) * COAT)));
          // Die abgewandten Beine sind dunkler, damit die Schrittfolge lesbar bleibt.
          const l = (a * light[i]! + b * light[j]! + c * light[k]!) * (d < -0.012 ? 0.55 : 1);
          for (let q = 0; q < 3; q++) data[at * 3 + q] = Math.min(255, coat[(v * COAT + u) * 3 + q]! * l);
        }
      }
    }
  }
  save(path: string) {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${this.width}x${this.height}`, '-i', '-', '-frames:v', '1', path], { input: this.data });
  }
}

const trial = (text: string) => {
  const [kind, value] = text.includes(':') ? (text.split(':') as [string, string]) : ['', text];
  const speed = Number(value);
  return { kind, speed, pose: { speed, low: kind === 'low', yawRate: kind === 'kurve' ? 1.6 : 0 } };
};
/** Steuert die Katze auf ebenem Boden wie ein Spieler. */
function play(seconds: number, each: NonNullable<Trial['each']>): void {
  const app = { ground: flatGround, colliders: new Colliders(), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() };
  const { root, bones } = skeleton();
  const object = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.matrixAutoUpdate = false;
  object.add(tilt.add(root));
  const animator = new Animator(new Rig(root, bones), { groundAt: () => 0, random: () => 0.5 });
  const model: CatModel = {
    object,
    update(dt, pose) {
      animator.update(dt, pose, object);
      tilt.matrix.copy(animator.tilt);
    },
    dispose() {},
  };
  const player = new CatPlayer(app as never, { model, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 10 } }, playable: false });
  let time = 0;
  player.pilot = (dt) => {
    time += dt;
    const t = time;
    animator.hold = t < 13 ? null : t < 16 ? 'sit' : t < 18 ? 'stand' : 'lie';
    const go = { x: 0, z: 0, run: false, sneak: false, jump: false };
    if (t > 0.5 && t < 3) return { ...go, z: 1 };
    if (t >= 3 && t < 5) return { ...go, z: 1, run: true };
    if (t >= 5 && t < 6.5) return { ...go, z: 1 };
    if (t >= 6.5 && t < 8.5) return { ...go, z: -1 };
    if (t >= 9.5 && t < 11.5) return { ...go, z: 1, jump: t >= 10.5 && t < 10.5 + dt };
    return go;
  };
  for (let t = 0; t < seconds; t += 1 / 60) {
    player.update(1 / 60);
    object.updateMatrixWorld(true);
    each(t, object, animator, bones);
  }
}
const [mode, out = 'film.png', what = '0.8', ...rest] = process.argv.slice(2);
if (mode === 'bogen') {
  const count = Number(rest[0] ?? 8);
  const rows = what.split(',').map(trial);
  const [w, h] = [500, 270];
  const sheet = new Picture(w * Math.min(count, 6) , h * rows.length * Math.ceil(count / 6));
  rows.forEach(({ speed, pose }, row) => {
    const cycle = strideLength(speed) / speed;
    let shot = 0;
    run({ pose, seconds: 2 + cycle + 0.05, each(t, object, _animator, bones) {
      if (shot >= count || t < 2 + (shot * cycle) / count) return;
      const line = row * Math.ceil(count / 6) + Math.floor(shot / 6);
      sheet.cat(object, bones, (shot % 6) * w + w / 2 + 45, line * h + h - 22, w);
      shot++;
    } });
  });
  sheet.save(out);
} else if (mode === 'film') {
  const seconds = Number(rest[0] ?? 4);
  const slow = Number(rest[1] ?? 1);
  const picture = new Picture(640, 360);
  const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '640x360', '-r', String(60 / slow), '-i', '-', '-r', String(Math.min(60, 60 / slow)), '-pix_fmt', 'yuv420p', '-crf', '18', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const traces = ['hips', 'chest', 'head'].map((name) => ({ name, at: [] as THREE.Vector3[], worst: 0, when: 0 }));
  const each = (t: number, object: THREE.Object3D, _animator: Animator, bones: Map<string, THREE.Bone>) => {
    for (const trace of traces) {
      const { at } = trace;
      at.push(bones.get(trace.name)!.getWorldPosition(new THREE.Vector3()));
      if (at.length < 3) continue;
      const jerk = at[2]!.clone().addScaledVector(at[1]!, -2).add(at[0]!).length() * 1000;
      if (jerk > trace.worst) [trace.worst, trace.when] = [jerk, t];
      at.shift();
    }
    picture.clear();
    // Der Blick folgt der Katze, bei Wenden im Spiel bleibt er in der Welt stehen.
    let view = what === 'spiel' ? new THREE.Matrix4().makeTranslation(-object.position.x, -object.position.y, -object.position.z) : object.matrixWorld.clone().invert();
    if (rest[2] === 'hinten') view = new THREE.Matrix4().makeRotationY(Math.PI / 2 - 0.25).multiply(view);
    picture.cat(object, bones, 340, 320, 640, view);
    ffmpeg.stdin.write(Buffer.from(picture.data));
  };
  if (what === 'spiel') play(seconds, each);
  else run({ pose: trial(what).pose, seconds: seconds + 1, each: (t, ...others) => t >= 1 && each(t, ...others) });
  ffmpeg.stdin.end();
  await new Promise((done) => ffmpeg.on('close', done));
  for (const { name, worst, when } of traces) console.log(`${name}: größter Sprung ${worst.toFixed(1)} mm bei ${when.toFixed(2)} s`);
}
