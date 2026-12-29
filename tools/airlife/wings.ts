/**
 * Malt die Flügel der Schmetterlinge und Nachtfalter: node tools/airlife/wings.ts → public/insects/fluegel.webp
 * Je Art ein Feld mit den beiden rechten Flügeln, der Rumpf liegt am linken Rand, vorn ist oben.
 * Die obere Hälfte zeigt die Oberseiten, die untere die Unterseiten. Die Reihenfolge steht in src/airlife/kinds.ts.
 */
import sharp from 'sharp';
import { KINDS } from '../../src/airlife/kinds.ts';

const CELL = 256;
const COLUMNS = 4;

interface Shape { fore: string; hind: string }
const SHAPES: Record<'round' | 'pointed' | 'jagged' | 'moth', Shape> = {
  round: {
    fore: 'M0 104 C40 62 130 22 206 22 C236 26 244 48 232 76 C224 104 206 126 176 138 C110 146 50 142 0 134 Z',
    hind: 'M0 122 C50 118 120 124 164 138 C186 156 184 194 158 216 C126 240 74 232 44 204 C22 184 6 164 0 150 Z',
  },
  pointed: {
    fore: 'M0 106 C44 66 120 26 214 12 C230 22 222 44 228 66 C232 92 212 118 184 136 C116 144 50 142 0 134 Z',
    hind: 'M0 122 C50 118 124 124 168 136 C182 158 178 182 186 204 C160 214 146 236 116 232 C76 226 20 184 0 150 Z',
  },
  jagged: {
    fore: 'M0 104 C44 58 128 22 210 24 C232 30 226 44 216 58 C222 74 214 82 214 96 C214 114 200 124 184 140 C116 146 50 142 0 134 Z',
    hind: 'M0 122 C50 118 124 124 170 138 C184 152 176 164 184 178 C188 190 174 194 172 212 C158 214 152 222 136 226 C96 232 22 186 0 150 Z',
  },
  moth: {
    fore: 'M0 100 C50 74 140 56 226 58 C240 70 232 100 212 122 C160 140 60 142 0 130 Z',
    hind: 'M0 122 C50 116 120 124 150 142 C166 168 144 204 108 208 C62 206 14 172 0 146 Z',
  },
};

interface Look { shape: Shape; fore: string; hind: string; marks: string; under: { fore: string; hind: string; marks: string }; veins?: string }
const dot = (x: number, y: number, r: number, fill: string, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const eye = (x: number, y: number, r: number, rings: readonly string[]) => rings.map((fill, i) => dot(x, y, r * (1 - i / rings.length), fill)).join('');
const row = (points: readonly [number, number][], r: number, fill: string) => points.map(([x, y]) => dot(x, y, r, fill)).join('');
const edge = (d: string, stroke: string, width: number) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" />`;
const FORE_EDGE = 'M206 22 C236 26 244 48 232 76 C224 104 206 126 176 138';
const HIND_EDGE = 'M164 138 C186 156 184 194 158 216 C126 240 74 232 44 204';
const ROW_FORE: [number, number][] = [[212, 52], [208, 72], [200, 92], [188, 110], [172, 124]];
const ROW_HIND: [number, number][] = [[160, 156], [162, 176], [152, 196], [132, 210], [108, 214], [84, 206]];

const LOOKS: Record<(typeof KINDS)[number]['name'], Look> = {
  kohlweissling: {
    shape: SHAPES.round, fore: '#f1efe2', hind: '#f3f0df', veins: '#d8d4c2',
    marks: `<path d="M178 14 C240 14 250 50 236 84 C228 66 210 44 178 14 Z" fill="#3a3734"/>${dot(150, 78, 11, '#403c38')}${dot(138, 118, 10, '#403c38')}${dot(120, 134, 7, '#4a4640')}<path d="M0 100 L40 78 L46 140 L0 150 Z" fill="#8f8c80" opacity="0.5"/>`,
    under: { fore: '#f0eedd', hind: '#e9e2a8', marks: `${dot(150, 78, 11, '#57524a')}${dot(138, 118, 10, '#57524a')}<path d="M196 14 L250 20 L236 90 Z" fill="#e6dc9a"/>` },
  },
  zitronenfalter: {
    shape: SHAPES.pointed, fore: '#e8dc3a', hind: '#e2d742', veins: '#c9bd35',
    marks: `${dot(136, 84, 7, '#d98a26')}${dot(100, 176, 8, '#d98a26')}`,
    under: { fore: '#d3d47c', hind: '#c9cf86', marks: `${dot(136, 84, 5, '#a06a34')}${dot(100, 176, 6, '#a06a34')}` },
  },
  tagpfauenauge: {
    shape: SHAPES.jagged, fore: '#a43a1d', hind: '#8c3a22', veins: '#7c2a16',
    marks: `<path d="M60 50 L96 42 L90 76 L62 80 Z" fill="#221a18"/><path d="M112 34 L146 26 L140 74 L118 72 Z" fill="#221a18"/><path d="M96 42 L112 36 L118 72 L92 76 Z" fill="#d9a94a"/>`
      + `${eye(186, 62, 34, ['#1d1a1c', '#d8b25a', '#7f3a5c', '#5b78b8'])}${eye(146, 176, 31, ['#cdbfa4', '#17161c', '#4468b4', '#17161c'])}`
      + edge('M210 24 C232 30 226 44 216 58 C222 74 214 82 214 96 C214 114 200 124 184 140', '#4e4038', 14) + edge('M170 138 C184 152 176 164 184 178 C188 190 174 194 172 212 C158 214 152 222 136 226', '#54463c', 14),
    under: { fore: '#2b2522', hind: '#241f1d', marks: edge('M150 30 C140 70 150 100 130 140', '#171413', 9) + edge('M120 130 C130 170 110 200 90 214', '#151211', 8) },
  },
  fuchs: {
    shape: SHAPES.jagged, fore: '#d5662a', hind: '#c65d28', veins: '#a84a1e',
    marks: `<path d="M56 54 L88 42 L84 78 L58 82 Z" fill="#231b17"/><path d="M116 32 L142 26 L138 66 L118 66 Z" fill="#231b17"/><path d="M168 24 L190 22 L184 58 L168 56 Z" fill="#231b17"/><path d="M90 42 L114 34 L116 66 L88 74 Z" fill="#e6bd57"/>`
      + `${dot(128, 98, 9, '#231b17')}${dot(152, 92, 7, '#231b17')}<path d="M0 118 L104 122 L92 176 L36 196 Z" fill="#33251d"/>${dot(202, 34, 6, '#eee6d2')}`
      + edge('M210 24 C232 30 226 44 216 58 C222 74 214 82 214 96 C214 114 200 124 184 140', '#241c1a', 20) + edge('M170 138 C184 152 176 164 184 178 C188 190 174 194 172 212 C158 214 152 222 136 226 C96 232 60 214 40 194', '#241c1a', 20)
      + row([[206, 68], [204, 88], [196, 108], [182, 124]], 5, '#5d86c9') + row([[164, 154], [166, 174], [160, 194], [142, 208], [118, 212]], 5, '#5d86c9'),
    under: { fore: '#8d7350', hind: '#4b3d2f', marks: `<path d="M116 32 L142 26 L138 66 L118 66 Z" fill="#3a2d22"/>${edge('M170 24 C160 70 170 100 150 140', '#4a3a2b', 10)}` },
  },
  blaeuling: {
    shape: SHAPES.round, fore: '#6d8fd8', hind: '#6a8bd4', veins: '#5b7cc4',
    marks: edge(FORE_EDGE, '#f1efe8', 7) + edge(HIND_EDGE, '#f1efe8', 7) + edge(FORE_EDGE, '#39405c', 2.5) + `<path d="M0 96 L34 78 L40 150 L0 160 Z" fill="#9db4e2" opacity="0.6"/>`,
    under: { fore: '#b9aa93', hind: '#b0a088', marks: row([...ROW_FORE.map(([x, y]): [number, number] => [x - 26, y]), [120, 80], [96, 178], [70, 160]], 7, '#efe9da') + row([...ROW_FORE.map(([x, y]): [number, number] => [x - 26, y]), [120, 80], [96, 178], [70, 160]], 4, '#2c2620') + row(ROW_HIND, 6, '#d9822f') },
  },
  ochsenauge: {
    shape: SHAPES.round, fore: '#7a5636', hind: '#6d4c30', veins: '#604028',
    marks: `<path d="M130 50 C176 46 206 70 194 104 C176 122 146 118 124 104 Z" fill="#c9843c" opacity="0.9"/>${eye(192, 52, 13, ['#1e1915', '#1e1915', '#f3efe2'])}${edge(FORE_EDGE, '#4e3826', 8)}${edge(HIND_EDGE, '#4e3826', 7)}`,
    under: { fore: '#c98a45', hind: '#94794f', marks: `${eye(192, 52, 13, ['#e4c27a', '#1e1915', '#f3efe2'])}${edge('M176 142 C150 170 130 190 70 204', '#b59a6b', 22)}` },
  },
  eulenfalter: {
    shape: SHAPES.moth, fore: '#8a6f50', hind: '#c79a55', veins: '#76603f',
    marks: `${edge('M70 72 C80 90 66 110 74 134', '#5b4630', 5)}${edge('M160 58 C148 84 168 108 146 136', '#5b4630', 5)}${edge('M204 60 C196 82 204 104 188 128', '#b89b72', 6)}${eye(112, 92, 12, ['#c9ad80', '#6b533a'])}${edge('M144 140 C158 168 140 196 106 200', '#4a3724', 13)}`,
    under: { fore: '#a98e69', hind: '#c3a676', marks: edge('M160 58 C148 84 168 108 146 136', '#80694a', 5) },
  },
  spanner: {
    shape: SHAPES.moth, fore: '#ded3b4', hind: '#e2d8bd', veins: '#cfc3a2',
    marks: `${edge('M84 68 C92 92 78 112 86 136', '#a99a76', 4)}${edge('M150 58 C142 84 158 108 140 138', '#a99a76', 4)}${edge('M196 58 C188 82 198 106 178 132', '#b8aa88', 3)}${dot(118, 92, 4, '#5e523d')}${edge('M20 164 C60 176 100 172 148 158', '#a99a76', 4)}`,
    under: { fore: '#d8ccae', hind: '#ddd2b6', marks: edge('M150 58 C142 84 158 108 140 138', '#b4a684', 4) },
  },
};

/** Adern laufen vom Rumpf fächerförmig zum Rand. */
const veins = (color: string, opacity: number) => Array.from({ length: 13 }, (_, i) => {
  const angle = -0.72 + i * 0.145;
  return `<path d="M6 122 Q ${120 * Math.cos(angle)} ${122 + 100 * Math.sin(angle) - 8} ${250 * Math.cos(angle)} ${122 + 230 * Math.sin(angle)}" stroke="${color}" stroke-width="2" fill="none" opacity="${opacity}"/>`;
}).join('');

function cell(look: Look, under: boolean, index: number): string {
  const side = under ? look.under : look;
  const [x, y] = [(index % COLUMNS) * CELL, Math.floor(index / COLUMNS) * CELL + (under ? 2 * CELL : 0)];
  const id = `${under ? 'u' : 'o'}${index}`;
  return `<clipPath id="${id}"><path d="${look.shape.fore}"/><path d="${look.shape.hind}"/></clipPath>
  <svg x="${x}" y="${y}" width="${CELL}" height="${CELL}" viewBox="0 0 256 256"><g clip-path="url(#${id})">
    <path d="${look.shape.hind}" fill="${side.hind}"/><path d="${look.shape.fore}" fill="${side.fore}"/>
    ${look.veins ? veins(under ? '#5a4a38' : look.veins, under ? 0.3 : 0.75) : ''}${side.marks}
    <path d="${look.shape.fore}" fill="none" stroke="#000" stroke-opacity="0.18" stroke-width="5"/>
    <rect width="256" height="256" fill="url(#base)"/><rect width="256" height="256" filter="url(#scales)" opacity="0.16"/>
  </g></svg>`;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL * COLUMNS}" height="${CELL * 4}">
<defs><linearGradient id="base"><stop offset="0" stop-color="#1c1510" stop-opacity="0.55"/><stop offset="0.22" stop-color="#1c1510" stop-opacity="0"/></linearGradient>
<filter id="scales"><feTurbulence type="fractalNoise" baseFrequency="0.22" numOctaves="3" seed="4"/><feColorMatrix type="saturate" values="0"/></filter></defs>
${KINDS.map(({ name }, i) => cell(LOOKS[name], false, i) + cell(LOOKS[name], true, i)).join('\n')}</svg>`;

const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
// Die Farbe reicht über den Umriss hinaus, sonst säumt Schwarz die Flügel in den kleineren Fassungen.
const [w, h] = [info.width, info.height];
for (let pass = 0; pass < 24; pass++) {
  const before = Uint8Array.from(data);
  for (let i = 0; i < w * h; i++) {
    if (before[i * 4 + 3]! > 0 || before[i * 4]! + before[i * 4 + 1]! + before[i * 4 + 2]! > 0) continue;
    const [x, y] = [i % w, Math.floor(i / w)];
    const from = [x > 0 && i - 1, x < w - 1 && i + 1, y > 0 && i - w, y < h - 1 && i + w].find((k): k is number => k !== false && before[k * 4]! + before[k * 4 + 1]! + before[k * 4 + 2]! > 0);
    if (from !== undefined) for (let c = 0; c < 3; c++) data[i * 4 + c] = before[from * 4 + c]!;
  }
}
await sharp(data, { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 88, alphaQuality: 95, exact: true }).toFile('public/insects/fluegel.webp');
