/** Arten von Faltern in der Reihenfolge ihrer Felder in public/insects/fluegel.webp, siehe tools/airlife/wings.ts */
export interface Kind {
  readonly name: string;
  /** Spannweite in m */
  readonly span: number;
  readonly night: boolean;
  /** Wo man sie findet und wie oft */
  readonly on: { readonly lawn: number; readonly meadow: number; readonly bed: number };
}

export const KINDS = [
  { name: 'kohlweissling', span: 0.056, night: false, on: { lawn: 5, meadow: 3, bed: 5 } },
  { name: 'zitronenfalter', span: 0.054, night: false, on: { lawn: 1, meadow: 1, bed: 2 } },
  { name: 'tagpfauenauge', span: 0.055, night: false, on: { lawn: 1, meadow: 1, bed: 3 } },
  { name: 'fuchs', span: 0.046, night: false, on: { lawn: 1, meadow: 1, bed: 3 } },
  { name: 'blaeuling', span: 0.031, night: false, on: { lawn: 2, meadow: 3, bed: 1 } },
  { name: 'ochsenauge', span: 0.046, night: false, on: { lawn: 0, meadow: 5, bed: 0 } },
  { name: 'eulenfalter', span: 0.056, night: true, on: { lawn: 0, meadow: 0, bed: 0 } },
  { name: 'spanner', span: 0.042, night: true, on: { lawn: 0, meadow: 0, bed: 0 } },
] as const satisfies readonly Kind[];
