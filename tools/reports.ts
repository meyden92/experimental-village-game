/**
 * Meldungen aus dem Spiel auflisten und abhaken, siehe docs/meldungen.md:
 * npm run meldungen                               offene Meldungen
 * npm run meldungen -- --alle                     auch behobene
 * npm run meldungen -- fertig <id> [--pr 51] "Antwort für Dennis"
 * npm run meldungen -- offen <id>                 wieder öffnen
 */
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Report } from '../src/report/format.ts';
import { ReportStore, REPORTS } from './lib/reports.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { alle: { type: 'boolean', default: false }, pr: { type: 'string' }, ordner: { type: 'string', default: process.env.MELDUNGEN ?? REPORTS } },
});
const store = new ReportStore(values.ordner);
const [command = 'liste', id = '', ...words] = positionals;

if (command === 'liste') {
  const found = store.list().filter((r) => values.alle || r.status === 'open');
  console.log(found.length > 0 ? found.map(describe).join('\n\n') : 'Keine offenen Meldungen');
} else if (command === 'fertig') {
  const pr = values.pr === undefined ? undefined : Number(values.pr);
  if (pr !== undefined && !Number.isInteger(pr)) throw new Error('--pr erwartet eine Nummer');
  const answer = words.join(' ');
  store.change(id, { status: 'fixed', ...(answer && { answer }), ...(pr !== undefined && { pr }) });
  console.log(`${id} ist behoben`);
} else if (command === 'offen') {
  store.change(id, { status: 'open' });
  console.log(`${id} ist wieder offen`);
} else throw new Error(`Unbekannter Befehl "${command}"`);

function describe({ id, status, note, answer, pr, game, views, pins }: Report): string {
  const lines = [`${id}  ${status === 'open' ? 'OFFEN' : 'behoben'}  Stand ${game.commit}, ${game.mood}`, `  ${note || '(ohne Text)'}`];
  if (answer) lines.push(`  Antwort: ${answer}${pr ? ` (PR ${pr})` : ''}`);
  for (const [i, pin] of pins.entries()) {
    const at = pin.position ? pin.position.join(', ') : 'Himmel';
    lines.push(`  Pin ${i + 1}: ${pin.label ?? 'nichts erkannt'}  [${at}]  Kachel ${pin.tile ?? '-'}`);
    for (const n of pin.nearby.slice(0, 3)) lines.push(`    ${n.distance} m  ${n.kind} ${n.id}${n.source ? `  ${n.source}` : ''}`);
  }
  for (const view of views) lines.push(`  ${join(store.folder, id, view.marked ?? view.image)}`);
  return lines.join('\n');
}
