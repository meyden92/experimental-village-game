import type { Pad } from '../cat/gamepad.ts';

/** Belegung für die Hilfeseite: Tasten, dann Gamepad. `{a}` wird zum Namen des Knopfs auf dem Gerät. */
export const BINDINGS: [action: string, keyboard: string, pad: string][] = [
  ['Laufen', '[W] [A] [S] [D] oder Pfeile', 'linker Stick'],
  ['Umsehen', 'Maus', 'rechter Stick'],
  ['Rennen', '[Umschalt]', '{rt} oder linken Stick drücken'],
  ['Schleichen', '[C]', '{b}'],
  ['Springen, festkrallen, abspringen', '[Leertaste]', '{a}'],
  ['Hoch und weit springen', '[Leertaste] halten, zielen, loslassen', '{a} halten, zielen, loslassen'],
  ['Klettern', '[W] und [S] an Holz und Rinde', 'linker Stick'],
  ['Miauen, Maus fressen, ablegen und aufnehmen', '[E]', '{x}'],
  ['Umwerfen, klauen, fressen', '[E] am Gegenstand', '{x} am Gegenstand'],
  ['Szene überspringen', '[Leertaste]', '{a}'],
  ['Revier markieren', '[E] an Pfosten und Bäumen', '{x} an Pfosten und Bäumen'],
  ['Hinlegen und aufstehen', '[R]', 'Steuerkreuz links'],
  ['Auf eine Maus springen', 'anschleichen, dann [Leertaste]', 'anschleichen, dann {a}'],
  ['Kameraabstand', 'Mausrad', 'Steuerkreuz hoch und runter'],
  ['Mit den Augen der Katze sehen', '[P] oder Mausrad ganz heran', 'rechten Stick drücken'],
  ['Eine Stunde weiter', '[N]', 'in den Einstellungen'],
  ['Anderes Wetter', '[V]', 'in den Einstellungen'],
  ['Karte', '[M]', '{view}'],
  ['Zum gesetzten Ziel teleportieren', '[T]', '{y}'],
  // Meldungen legt der Entwicklungsserver ab, im fertigen Build gibt es sie nicht.
  ...(import.meta.env.DEV ? [['Fehler melden', '[B]', 'im Menü'] as [string, string, string]] : []),
  ['Rundflug über das Dorf', '[L]', 'im Menü'],
  ['Im Rundflug: schneller, anhalten, zurück', '[Umschalt], [Leertaste], [Esc]', '{rt}, {a}, {b}'],
  ['Menü', '[Esc]', '{menu}'],
  ['Hinweise auf die Tasten ein und aus', '[H]', 'in den Einstellungen'],
  ['Bildrate, Uhrzeit und Wetter ein und aus', '[F]', 'in den Einstellungen'],
];

const NAMES = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', rt: 'RT', lt: 'LT', view: 'Ansicht', menu: 'Menü' },
  playstation: { a: '✕', b: '○', x: '□', y: '△', rt: 'R2', lt: 'L2', view: 'Create', menu: 'Options' },
  // Nintendo vertauscht die Beschriftung, die Lage der Knöpfe bleibt gleich.
  nintendo: { a: 'B', b: 'A', x: 'Y', y: 'X', rt: 'ZR', lt: 'ZL', view: '−', menu: '+' },
};

export function padFamily(id: string): keyof typeof NAMES {
  if (/054c|playstation|dualsense|dualshock/i.test(id)) return 'playstation';
  if (/057e|nintendo|pro controller|joy-con/i.test(id)) return 'nintendo';
  return 'xbox';
}

/** Setzt `[W]` und `{a}` als Tasten. Der Text stammt nur aus dem Spiel selbst. */
export function keycaps(text: string, pad: Pad): DocumentFragment {
  const names = NAMES[padFamily(pad.id)];
  const fragment = document.createDocumentFragment();
  for (const part of text.split(/(\[[^\]]+\]|\{\w+\})/)) {
    if (!/^[[{]/.test(part)) {
      fragment.append(part);
      continue;
    }
    const key = document.createElement('kbd');
    const name = part.slice(1, -1);
    key.textContent = part.startsWith('{') ? names[name as keyof typeof names] : name;
    fragment.append(key);
  }
  return fragment;
}
