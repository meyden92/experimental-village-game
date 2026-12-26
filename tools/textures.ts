/** Packt die Texturen für die Grafikkarte: npm run textures */
import { packTextures } from './lib/textures.ts';

console.log('Texturen: werden geprüft, das Packen dauert beim ersten Mal ein bis zwei Minuten');
const start = performance.now();
const packed = await packTextures(process.cwd(), undefined, (id) => console.log(`  ${id}`));
console.log(packed.length > 0 ? `${packed.length} Texturen gepackt in ${Math.round((performance.now() - start) / 1000)} s` : 'Texturen: waren aktuell');
export {};
