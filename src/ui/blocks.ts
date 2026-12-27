import file from '../../data/bloecke.json' with { type: 'json' };

export type BlockStatus = 'basic' | 'progress' | 'done';

/** Ein Bauabschnitt aus data/bloecke.json. Was die Felder bedeuten, steht in docs/bloecke.md. */
export interface Block {
  nr: number;
  name: string;
  status: BlockStatus;
  done: string;
  open: string;
  /** Platz der Nummer auf der Karte, x und z */
  label: number[];
  /** Umriss aus x und z, ohne den ersten Punkt am Ende zu wiederholen */
  ring: number[][];
}

export const BLOCKS = file as Block[];

export const STATUS: Record<BlockStatus, { text: string; color: string }> = {
  basic: { text: 'Nur Grundfassung', color: '#5b6468' },
  progress: { text: 'In Arbeit', color: '#d96b00' },
  done: { text: 'Fertig', color: '#1f7a3d' },
};

export function blockAt(x: number, z: number, blocks: readonly Block[] = BLOCKS): Block | null {
  return blocks.find(({ ring }) => contains(ring, x, z)) ?? null;
}

export function summary(blocks: readonly Block[] = BLOCKS): string {
  const count = (status: BlockStatus) => blocks.filter((block) => block.status === status).length;
  return `${count('done')} von ${blocks.length} Blöcken fertig, ${count('progress')} in Arbeit`;
}

function contains(ring: readonly number[][], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i] as [number, number];
    const [bx, bz] = ring[j] as [number, number];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
