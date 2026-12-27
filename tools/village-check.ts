/** Prüft das ganze Dorf auf unsichtbare Wände, schwebende Hecken und Zäune: npm run dorf:check */
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { checkVillage, type Finding } from './lib/village-check.ts';

if (!isMainThread) {
  const { share, shares } = workerData as { share: number; shares: number };
  parentPort!.postMessage(await checkVillage('public', share, shares));
} else await main();


async function main(): Promise<void> {
  const TITLES = { unsichtbar: 'Feste Flächen, die man nicht sieht (Abstand zum nächsten sichtbaren Teil)', hecke: 'Schwebende Hecken', zaun: 'Schwebende Zäune' } as const;
  const SHOWN = 40;

  const shares = Math.min(availableParallelism(), 8);
  const parts = Array.from({ length: shares }, (_, share) => new Promise<Finding[]>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { share, shares } });
    worker.once('message', resolve);
    worker.once('error', reject);
  }));
  const all = (await Promise.all(parts)).flat();
  for (const [kind, title] of Object.entries(TITLES)) {
    const found = all.filter((f) => f.kind === kind).sort((a, b) => b.amount - a.amount);
    console.log(`${title}: ${found.length || 'keine'}`);
    for (const { id, where, x, y, z, amount } of found.slice(0, SHOWN)) console.log(`  ${amount.toFixed(2)} m  ${id}  ${x.toFixed(1)}, ${z.toFixed(1)}${y === undefined ? '' : `, Höhe ${y.toFixed(1)}`}  ${where}`);
    if (found.length > SHOWN) console.log(`  … und ${found.length - SHOWN} weitere`);
  }
  if (all.length > 0) process.exitCode = 1;
}
