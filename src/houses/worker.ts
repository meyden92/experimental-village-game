import type { Building, Road } from '../world/schema.ts';
import { frontOf, siteOf } from './context.ts';
import { buildHouse, type Detail } from './house.ts';
import { parseKit, type Kit } from './kit.ts';
import { MeshBuilder, type MeshData } from './mesh.ts';
import { planHouse, repaired, type Override } from './plan.ts';

export type Request =
  | { type: 'kit'; data: ArrayBuffer }
  | {
      type: 'build';
      job: number;
      detail: Detail;
      origin: [number, number];
      buildings: { building: Building; override?: Override }[];
      /** Gebäude und Straßen ringsum */
      around: Building[];
      roads: Road[];
    };

/** Bei solid ein Netz je Gebäude, sonst eines für die ganze Zelle, bei near dazu als zweites das einfachere, das den Schatten wirft. */
export type Response = { job: number; meshes: { id: string; data: MeshData }[] } | { job: number; error: string };

let kit: Kit = {};

self.onmessage = ({ data: request }: MessageEvent<Request>) => {
  if (request.type === 'kit') {
    kit = parseKit(request.data);
    return;
  }
  try {
    const meshes = build(request);
    if (request.detail === 'near') meshes.push(...build({ ...request, detail: 'shade' }));
    const buffers = meshes.flatMap(({ data }) => Object.values(data as unknown as Record<string, ArrayBufferView>).map((a) => a.buffer as ArrayBuffer));
    self.postMessage({ job: request.job, meshes } satisfies Response, { transfer: buffers });
  } catch (error) {
    self.postMessage({ job: request.job, error: error instanceof Error ? (error.stack ?? error.message) : String(error) } satisfies Response);
  }
};

function build({ detail, origin, buildings, around, roads }: Extract<Request, { type: 'build' }>): { id: string; data: MeshData }[] {
  const shared = new MeshBuilder(origin);
  const out: { id: string; data: MeshData }[] = [];
  for (const { building: raw, override } of buildings) {
    const building = repaired(raw, override);
    const site = siteOf(building, around, override?.front ?? frontOf(building, roads));
    const mesh = detail === 'solid' ? new MeshBuilder(origin) : shared;
    buildHouse(mesh, planHouse(building, site, override), site, kit, detail);
    if (detail === 'solid' && mesh.triangles > 0) out.push({ id: building.id, data: mesh.finish() });
  }
  if (detail !== 'solid' && shared.triangles > 0) out.push({ id: '', data: shared.finish() });
  return out;
}
