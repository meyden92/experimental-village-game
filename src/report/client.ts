import { ENDPOINT, type Report, type Upload } from './format.ts';

/** Verbindung zum Entwicklungsserver, der die Meldungen ablegt (tools/lib/reports.ts) */
export class ReportClient {
  /** Stand, mit dem diese Seite geladen wurde. null, solange es keine Ablage gibt. */
  commit: string | null = null;
  reports: Report[] = [];

  /** Holt die Meldungen neu. Wirft, wenn es keine Ablage gibt. */
  async refresh(): Promise<Report[]> {
    const { commit, reports } = await ask<{ commit: string; reports: Report[] }>('');
    this.commit ??= commit;
    return (this.reports = reports);
  }

  async send(upload: Upload): Promise<Report> {
    const report = await ask<Report>('', upload);
    this.reports = [report, ...this.reports];
    return report;
  }

  async setStatus(id: string, status: Report['status']): Promise<void> {
    const changed = await ask<Report>(`/${id}`, { status });
    this.reports = this.reports.map((r) => (r.id === id ? changed : r));
  }

  imageUrl({ id }: Report, image: string): string {
    return `${ENDPOINT}/${id}/${image}`;
  }
}

async function ask<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(ENDPOINT + path, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) });
  if (!response.ok) throw new Error((await response.text()) || `Server antwortet mit ${response.status}`);
  if (!response.headers.get('content-type')?.includes('json')) throw new Error('Hier gibt es keine Ablage für Meldungen');
  return (await response.json()) as T;
}
