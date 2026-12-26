/** Bringt den Ordner auf den Stand von main: npm run update */
import { existsSync } from 'node:fs';
import { update, WORLD_ARCHIVE } from './lib/update.ts';

const { code, dependencies, world } = update(process.cwd());
console.log(`Code: ${code ? 'aktualisiert' : 'war aktuell'}`);
console.log(`Pakete: ${dependencies ? 'installiert' : 'waren aktuell'}`);
if (world) console.log('Kacheln: entpackt');
else console.log(existsSync(WORLD_ARCHIVE) ? 'Kacheln: waren aktuell' : `Kacheln: ${WORLD_ARCHIVE} fehlt noch`);
// Erst jetzt laden: Die Pakete dafür kommen mit dem Update.
await import('./textures.ts');
