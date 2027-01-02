/** Wozu der Erzähler etwas sagt. Die Sätze stehen in lines.json. */
export interface TopicRule {
  /** So lange (s) kommt danach nichts mehr zum selben Anlass. */
  pause: number;
  /** So lange (s) lohnt sich ein Kommentar noch, wenn gerade keine Zeit dafür ist. */
  wait: number;
  /** 0 beiläufig bis 3 sofort: Wichtigeres kommt zuerst und braucht weniger Ruhe davor. */
  rank: 0 | 1 | 2 | 3;
}

const place: TopicRule = { pause: 420, wait: 6, rank: 2 };
const view: TopicRule = { pause: 300, wait: 3, rank: 1 };
const state: TopicRule = { pause: 600, wait: 3, rank: 1 };
const deed: TopicRule = { pause: 20, wait: 4, rank: 3 };

export const TOPICS = {
  rueckkehr: { pause: 600, wait: 30, rank: 3 },
  rathaus: place, ludwig: place, christuskirche: place, schule: place, maibaum: place, moos: place, sportplatz: place,
  laden: place, tankstelle: place, wirtshaus: place, bank: place, storch: place, schafe: place,
  feld: view, wald: view, wasserrand: view, strasse: view,
  hupe: { ...deed, pause: 40 },
  auto: { ...view, pause: 180 },
  rennen: { ...view, pause: 240 }, schleichen: { ...view, pause: 200 }, klettern: { ...view, pause: 120 }, oben: { ...view, pause: 180 },
  sturz: { ...deed, pause: 45 }, schwimmen: { ...deed, pause: 90 },
  umwerfen: deed, zerbrechen: { ...deed, pause: 15 }, klauen: deed, fressen: deed, tor: deed,
  gefangen: deed, verfehlt: deed, mausgefressen: deed, mitgebracht: deed,
  voegel: { ...deed, pause: 90, rank: 2 }, markieren: { ...deed, pause: 45 }, kratzen: { ...deed, pause: 90, rank: 2 },
  liegen: { ...deed, pause: 120, rank: 2 }, sonnenplatz: deed, aussicht: deed, unterdach: deed,
  muede: { ...deed, pause: 90 }, hungrig: { ...deed, pause: 300 }, verhungert: { ...deed, pause: 300 },
  miauen: { ...deed, pause: 30, wait: 3, rank: 2 },
  regen: state, gewitter: { ...state, rank: 2 }, nebel: state, schnee: state, aufklaren: { ...state, wait: 20 },
  morgen: { ...state, pause: 1500 }, mittag: { ...state, pause: 1500 }, abend: { ...state, pause: 1500 }, nacht: state, mitternacht: { ...state, pause: 1500 },
  reise: { pause: 30, wait: 8, rank: 3 }, rundflug: { pause: 60, wait: 8, rank: 3 },
  warten: { pause: 90, wait: 2, rank: 1 },
  gedanken: { pause: 0, wait: 1, rank: 0 },
} as const satisfies Record<string, TopicRule>;

export type Topic = keyof typeof TOPICS;
