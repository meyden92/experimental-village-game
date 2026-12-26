import type { ReportClient } from './client.ts';
import type { Report } from './format.ts';

const WHEN = new Intl.DateTimeFormat('de', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Die Meldungen im Menü mit ihrem Stand */
export async function showReports(box: HTMLElement, client: ReportClient, onVisit: (report: Report) => void): Promise<void> {
  const say = (text: string) => box.replaceChildren(Object.assign(document.createElement('p'), { textContent: text }));
  if (client.reports.length === 0) say('Meldungen werden geladen …');
  try {
    await client.refresh();
  } catch (error) {
    return say(`Die Meldungen sind nicht lesbar: ${error instanceof Error ? error.message : String(error)}`);
  }
  const draw = (): void => {
    if (client.reports.length === 0) return say('Noch nichts gemeldet.');
    // Offene zuerst, darin die neuesten oben
    const sorted = client.reports.toSorted((a, b) => Number(a.status === 'fixed') - Number(b.status === 'fixed') || b.id.localeCompare(a.id));
    const list = document.createElement('ul');
    list.append(...sorted.map((report) => entry(report)));
    box.replaceChildren(list);
  };
  const entry = (report: Report): HTMLElement => {
    const fixed = report.status === 'fixed';
    const row = document.createElement('li');
    row.dataset.status = report.status;
    const text = document.createElement('div');
    const line = (tag: string, content: string, name = '') => text.append(Object.assign(document.createElement(tag), { textContent: content, className: name }));
    line('strong', report.note || 'Ohne Text');
    const labels = [...new Set(report.pins.map(({ label }) => label).filter(Boolean))].join(', ');
    line('p', [WHEN.format(new Date(report.createdAt)), report.game.street, labels].filter(Boolean).join(' · '));
    line('p', `${fixed ? 'Behoben' : 'Offen'}${report.answer ? `: ${report.answer}` : ''}`, 'report-status');
    const button = (label: string, run: () => void) => {
      const made = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      made.addEventListener('click', run);
      return made;
    };
    const buttons = document.createElement('div');
    buttons.append(
      button('Hingehen', () => onVisit(report)),
      button(fixed ? 'Ist noch da' : 'Hat sich erledigt', () => {
        client.setStatus(report.id, fixed ? 'open' : 'fixed').then(draw, (error: unknown) => say(`Nicht geändert: ${String(error)}`));
      }),
    );
    text.append(buttons);
    const view = report.views[0];
    if (view) row.append(Object.assign(document.createElement('img'), { src: client.imageUrl(report, view.marked ?? view.image), alt: '', loading: 'lazy' }));
    row.append(text);
    return row;
  };
  draw();
}
