/** Ladebild beim Start mit einem Balken, der den wirklichen Fortschritt zeigt. */

const screen = document.querySelector<HTMLElement>('#message')!;
const text = document.querySelector<HTMLElement>('#message-text')!;
const bar = document.querySelector<HTMLProgressElement>('#message progress')!;

/** Abschnitte des Ladens mit ihrem ungefähren Anteil an der Zeit */
const STAGES = {
  parts: { from: 0, to: 0.2, text: 'Häuser, Gärten und Straßen werden geladen …' },
  world: { from: 0.2, to: 0.45, text: 'Das Dorf wird aufgebaut …' },
  shaders: { from: 0.45, to: 1, text: 'Licht und Oberflächen werden vorbereitet …' },
} as const;

export function showProgress(stage: keyof typeof STAGES, share: number): void {
  const { from, to, text: label } = STAGES[stage];
  if (text.textContent !== label) text.textContent = label;
  // Zurück geht der Balken nie, auch wenn unterwegs neue Arbeit dazukommt.
  bar.value = Math.max(bar.value, from + (to - from) * Math.min(share, 1));
}

export function hideLoading(): void {
  screen.hidden = true;
}

export function showFailure(message: string): void {
  screen.hidden = false;
  bar.hidden = true;
  text.textContent = message;
}
