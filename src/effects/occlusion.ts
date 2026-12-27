import * as THREE from 'three/webgpu';
import GTAONode from 'three/addons/tsl/display/GTAONode.js';
import {
  Fn, If, Loop, PI, abs, acos, clamp, context, cos, cross, dot, float, floor, fract, int, interleavedGradientNoise, ivec2, log2, max, min, mix,
  normalize, pow, rand, screenCoordinate, sin, textureSize, texture, uniform, uniformArray, uv, vec2, vec3, vec4,
} from 'three/tsl';

/**
 * Umgebungsverdeckung wie GTAONode aus three.js, aber mit eigenem Lesen der Tiefe. Dort springen 36 Proben je
 * Bildpunkt weit durch die volle Tiefe, und jede rechnet mit einer ganzen Matrix zurück in den Raum. Hier liegt die
 * Entfernung in Metern in immer gröberen Rastern bereit, und je weiter die Probe weg ist, desto gröber ist ihres.
 * Jedes Raster trägt echte Punkte des Bildes, nichts Gemitteltes: So entsteht keine Tiefe, die es nicht gibt.
 */
const RASTER = {
  /** Gröbste Stufe; jede halbiert die Kanten der vorigen */
  levels: 3,
  /** Bis zu diesem Abstand (Bildpunkte) wird die volle Tiefe gelesen, danach je Verdopplung eine Stufe gröber. */
  fine: 12,
};
const DIRECTIONS = 3;
/** Verschiebung der Raster von Bild zu Bild, damit auch dünne Dinge über die Zeit gleich oft getroffen werden */
const SHIFTS = [[0.375, 0.125], [0.875, 0.625], [0.125, 0.875], [0.625, 0.375]] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** Ohne die engen Typen von three, die hier nur vec2 annehmen */
const unit = normalize as unknown as (v: N) => N;

/** Was GTAONode nicht als öffentlich beschreibt */
interface Inside {
  depthNode: THREE.TextureNode;
  _noiseNode: THREE.TextureNode;
  _resolution: N;
  _temporalDirection: N;
  _temporalOffset: N;
  _camera: THREE.PerspectiveCamera;
  _currentSamples: number;
  _material: THREE.NodeMaterial;
  _textureNode: THREE.Node;
  updateBefore(frame: Frame): void;
  setup(builder: { getSharedContext(): object }): THREE.Node;
  dispose(): void;
}
type Frame = { renderer: THREE.WebGPURenderer; frameId: number };
const Base = GTAONode as unknown as new (depth: THREE.Node, normal: null, camera: THREE.Camera) => Omit<GTAONode, 'updateBefore' | 'setup' | 'depthNode' | 'dispose'> & Inside;

export class Occlusion extends Base {
  /** Dahinter zählt die Verdeckung nicht mehr, in Metern */
  readonly reach = uniform(Infinity);
  private readonly rasters: THREE.RenderTarget;
  private readonly rasterMaterial = new THREE.NodeMaterial();
  private readonly quad = new THREE.QuadMesh(this.rasterMaterial);
  /** Je Stufe Ecke und Größe im gemeinsamen Bild, Stufe 0 ist die volle Tiefe */
  private readonly places = Array.from({ length: RASTER.levels + 1 }, () => new THREE.Vector4());
  private readonly place = uniformArray(this.places, 'vec4') as N;
  /** Kantenlänge je Stufe. pow(2, n) wäre auf der Grafikkarte nicht genau und träfe Nachbarpunkte. */
  private readonly steps = uniformArray(this.places.map((_, level) => 2 ** level), 'float') as N;
  private readonly shift = uniform(new THREE.Vector2()) as N;
  /** Bildort zu Richtung: xy Faktor, zw Versatz; Tiefe zu 1 / Entfernung: x Faktor, y Versatz */
  private readonly lens = uniform(new THREE.Vector4()) as N;
  private readonly line = uniform(new THREE.Vector2()) as N;

  constructor(depth: THREE.TextureNode, camera: THREE.PerspectiveCamera) {
    super(depth, null, camera);
    this.rasters = new THREE.RenderTarget(1, 1, {
      depthBuffer: false, format: THREE.RedFormat, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    this.rasters.texture.name = 'Verdeckung / Entfernung';
    this.rasterMaterial.name = 'Verdeckung / Entfernung';
    this.rasterMaterial.fragmentNode = this.rasterNode();
  }

  override updateBefore(frame: Frame): void {
    const { renderer, frameId } = frame;
    const { width, height } = this.depthNode.value.image as { width: number; height: number };
    this.arrange(width, height);
    this.shift.value.fromArray(SHIFTS[frameId % SHIFTS.length]!);

    // Ohne Matrizen: Die Kamera ist bis auf die Verschiebung der zeitlichen Glättung symmetrisch.
    const p = this._camera.projectionMatrix.elements;
    this.lens.value.set(2 / p[0]!, -2 / p[5]!, (p[8]! - 1) / p[0]!, (p[9]! + 1) / p[5]!);
    const direct = renderer.reversedDepthBuffer || renderer.coordinateSystem === THREE.WebGPUCoordinateSystem;
    this.line.value.set((direct ? 1 : 2) / p[14]!, (p[10]! - (direct ? 0 : 1)) / p[14]!);

    const target = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.rasters);
    this.quad.render(renderer);
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
    super.updateBefore(frame);
  }

  /** Stufe 1 oben, die kleineren nebeneinander darunter */
  private arrange(width: number, height: number): void {
    if (this.places[0]!.z === width && this.places[0]!.w === height) return;
    this.places[0]!.set(0, 0, width, height);
    let x = 0;
    for (let level = 1; level <= RASTER.levels; level++) {
      const [w, h] = [Math.max(width >> level, 1), Math.max(height >> level, 1)];
      this.places[level]!.set(level === 1 ? 0 : x, level === 1 ? 0 : height >> 1, w, h);
      if (level > 1) x += w;
    }
    this.rasters.setSize(Math.max(width >> 1, x, 1), Math.max((height >> 1) + (height >> 2), 1));
  }

  private away(depth: N): N {
    return float(1).div(depth.mul(this.line.x).add(this.line.y));
  }

  /** Bildpunkt der vollen Tiefe, den ein Punkt eines Rasters trägt */
  private sourceOf(cell: N, step: N): N {
    return cell.mul(step).add(floor(this.shift.mul(step)));
  }

  private rasterNode(): THREE.Node {
    return Fn(() => {
      const at = floor(screenCoordinate.xy).toVar();
      const level = float(1).toVar();
      for (let i = 2; i <= RASTER.levels; i++) {
        const place = this.place.element(int(i));
        If(at.y.greaterThanEqual(place.y).and(at.x.greaterThanEqual(place.x)), () => { level.assign(i); });
      }
      const place = this.place.element(int(level)).toVar();
      const texel = this.sourceOf(at.sub(place.xy), this.steps.element(int(level))).clamp(vec2(0), this.place.element(int(0)).zw.sub(1));
      return vec4(this.away((this.depthNode as N).load(ivec2(texel)).r), 0, 0, 1);
    })() as unknown as THREE.Node;
  }

  override setup(builder: { getSharedContext(): object }): THREE.Node {
    this._currentSamples = this.samples.value;
    this._material.contextNode = context(builder.getSharedContext()) as never;
    this._material.fragmentNode = this.occlusionNode();
    this._material.needsUpdate = true;
    return this._textureNode;
  }

  /** Verfahren und Zahlen wie in GTAONode (r188) */
  private occlusionNode(): THREE.Node {
    const depth = this.depthNode as N;
    const rasters = texture(this.rasters.texture) as N;
    const point = (at: N, away: N): N => vec3(at.mul(this.lens.xy).add(this.lens.zw).mul(away), away.negate());
    const steps = Math.ceil(this.samples.value / DIRECTIONS);

    return Fn(() => {
      const size = vec2(textureSize(depth, int(0)) as N).toVar();
      // Der nächste der vier Bildpunkte, sonst gibt es Streifen, weil hier gröber gerechnet wird als das Bild.
      const corner = floor(uv().mul(size).sub(0.5)).clamp(vec2(0), size.sub(2)).toVar();
      const nearest = vec2(corner).toVar();
      const away = this.away(depth.load(ivec2(corner)).r).toVar();
      for (const [x, y] of [[1, 0], [0, 1], [1, 1]] as const) {
        const other = this.away(depth.load(ivec2(corner.add(vec2(x, y)))).r).toVar();
        If(other.lessThan(away), () => { away.assign(other); nearest.assign(corner.add(vec2(x, y))); });
      }
      away.greaterThan(this.reach).discard();

      const read = (x: number, y: number): N => this.away(depth.load(ivec2(nearest.add(vec2(x, y)).clamp(vec2(0), size.sub(1)))).r).toVar();
      const seen = (x: number, y: number, d: N): N => point(nearest.add(vec2(x + 0.5, y + 0.5)).div(size), d);
      const middle = seen(0, 0, away).toVar();
      /** Steigung zur glatteren Seite hin, damit die Normale an Kanten nicht kippt. Im Kehrwert ist eine Ebene gerade. */
      const slope = (x: number, y: number): N => {
        const [a1, a2, b1, b2] = [read(-x, -y), read(-2 * x, -2 * y), read(x, y), read(2 * x, 2 * y)];
        const bend = (one: N, two: N): N => abs(float(2).div(one).sub(float(1).div(two)).sub(float(1).div(away)));
        return bend(a1, a2).lessThan(bend(b1, b2)).select(middle.sub(seen(-x, -y, a1)), seen(x, y, b1).sub(middle));
      };
      const normal = unit(cross(slope(0, 1), slope(1, 0))).toVar();

      const place = nearest.add(0.5).div(size).toVar();
      const center = point(place, away).toVar();
      const toEye = unit(center.negate()).toVar();
      const lifted = center.add(toEye.mul(away.mul(0.0005))).toVar();
      // Umkreis in Bildanteilen
      const spread = vec2(1).div(this.lens.xy).mul(this.radius).div(away).toVar();

      const turn = (this._noiseNode as N).sample(vec2(uv().x, uv().y.oneMinus()).mul(this._resolution.div(vec2(textureSize(this._noiseNode as N, int(0)) as N)))).xy.mul(2).sub(1).normalize().toVar();
      const jitter = fract(interleavedGradientNoise(screenCoordinate.xy.add(this._temporalOffset)).add(rand((uv() as N).add(this._temporalDirection.mul(0.02))))).toVar();
      const total = float(0).toVar();

      const march = (offset: N, horizon: N): void => {
        const pixels = offset.mul(size).length();
        const level = floor(log2(max(pixels.div(RASTER.fine), 1)).add(pixels.greaterThan(RASTER.fine).select(float(1), float(0)))).min(RASTER.levels).toVar();
        const at = place.add(offset).toVar();
        const inside = at.x.greaterThan(0).and(at.x.lessThan(1)).and(at.y.greaterThan(0)).and(at.y.lessThan(1));
        If(inside, () => {
          const found = float(0).toVar();
          const texel = (floor(at.mul(size)) as N).toVar();
          If(level.lessThan(0.5), () => {
            // Der eigene Bildpunkt verdeckt sich nicht.
            If(texel.x.notEqual(nearest.x).or(texel.y.notEqual(nearest.y)), () => { found.assign(this.away(depth.load(ivec2(texel)).r)); });
          }).Else(() => {
            const raster = this.place.element(int(level)).toVar();
            const step = this.steps.element(int(level)).toVar();
            const cell = (floor(texel.div(step)) as N).min(raster.zw.sub(1)).toVar();
            found.assign(rasters.load(ivec2(cell.add(raster.xy))).r);
            texel.assign(this.sourceOf(cell, step));
          });
          const way = point(texel.add(0.5).div(size), found).sub(lifted).toVar();
          const long = way.length().toVar();
          // Was nicht über der eigenen Fläche liegt, verdeckt nichts. Ohne die Prüfung rauscht streifend gesehener Boden,
          // weil der gelesene Punkt dort weit neben der Suchrichtung liegen kann.
          const above = dot(way, normal).greaterThan(long.mul(0.01));
          If(found.greaterThan(0).and(abs(way.z).lessThan(this.thickness)).and(above), () => {
            const near = min(long.div(this.radius), 1);
            horizon.assign(mix(max(horizon, dot(toEye, way).div(max(long, 0.0001))), horizon, near.mul(near)));
          });
        });
      };

      Loop({ start: int(0), end: int(DIRECTIONS), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        const angle = float(i).add(this._temporalDirection).div(DIRECTIONS).mul(PI).toVar();
        const direction = vec3(
          turn.x.mul(cos(angle)).sub(turn.y.mul(sin(angle))),
          turn.y.mul(cos(angle)).add(turn.x.mul(sin(angle))), 0,
        ).toVar();
        const side = unit(cross(direction, toEye)).toVar();
        const along = cross(side, toEye).toVar();
        const flat = normal.sub(side.mul(dot(normal, side))).toVar();
        const weight = flat.length().toVar();
        const tilted = flat.div(max(weight, 0.0001)).toVar();
        const nSin = dot(tilted, along).toVar();
        const nCos = clamp(dot(tilted, toEye), 0, 1).toVar();
        const lean = nSin.greaterThanEqual(0).select(float(1), float(-1)).mul(acos(nCos)).toVar();
        const start = dot(toEye, cross(tilted, side)).toVar();
        const ahead = float(start).toVar();
        const behind = float(start.negate()).toVar();
        const screen = direction.xy.mul(spread).toVar();

        (Loop as N)({ start: int(0), end: int(steps), type: 'int', name: 'j', condition: '<' }, ({ j }: { j: N }) => {
          const t = float(j).add(jitter).div(steps).toVar();
          const offset = screen.mul(t.mul(t)).toVar();
          march(offset, ahead);
          march(offset.negate(), behind);
        });

        const open = acos(clamp(behind, -1, 1)).mul(2).toVar();
        const shut = acos(clamp(ahead, -1, 1)).mul(-2).toVar();
        const term = (h: N): N => nCos.sub(cos(h.sub(lean))).add(h.mul(nSin));
        total.addAssign(weight.mul(term(open).add(term(shut))).mul(0.25));
      });
      return pow(clamp(total.div(DIRECTIONS), 0, 1), this.scale);
    })() as unknown as THREE.Node;
  }

  override dispose(): void {
    super.dispose();
    this.rasters.dispose();
    this.rasterMaterial.dispose();
  }
}
