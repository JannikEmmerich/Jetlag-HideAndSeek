import { ImportError } from './errors.ts';
import type { Tags } from './tagfilter.ts';

/**
 * Fragt einen Overpass-Server in kleinen Stücken ab, eins nach dem anderen. Ist er für
 * eines zu langsam, geht es mit kleineren weiter. Ist er überlastet, wartet der Import,
 * wie es die Betreiber verlangen.
 */

export interface OverpassOptions {
  endpoint: string;
  userAgent: string;
  signal?: AbortSignal;
  /**
   * Fortschritt des laufenden Schritts von 0 bis 1. `note` sagt, warum es gerade hakt,
   * zum Beispiel weil „der Server überlastet ist“.
   */
  onProgress?: (share: number, note?: string) => void;
  fetch?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** Ein Teil einer größeren Abfrage */
export interface Piece {
  query: string;
  /** Kleinere Stücke, die zusammen dasselbe liefern. Leer: Kleiner geht es nicht. */
  split: () => Piece[];
  /**
   * Teilen macht dem Server keine zusätzliche Arbeit. Ist eines dieser Stücke zu groß,
   * teilt der Import deshalb alle, statt mit jedem einzeln zu scheitern.
   */
  cheapToSplit?: boolean;
  /**
   * Braucht Flächendaten. Eigene Server haben sie oft nicht, neue erst nach Tagen. Ohne sie
   * fehlt wenig, deshalb geht der Import dann einfach weiter.
   */
  needsAreas?: boolean;
}

interface Coordinate {
  lat: number;
  lon: number;
}

export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Tags;
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number };
  /** null: Punkt außerhalb des abgefragten Rechtecks */
  geometry?: (Coordinate | null)[];
  members?: { type: 'node' | 'way' | 'relation'; ref: number; role: string }[];
}

interface OverpassResponse {
  elements?: OverpassElement[];
  remark?: string;
  osm3s?: { timestamp_osm_base?: string };
}

type Answer =
  | { kind: 'data'; elements: OverpassElement[] }
  /** Der Server hat zu lange gerechnet oder zu viel Speicher gebraucht. */
  | { kind: 'too-big' }
  /** Gerade geht es nicht. Dieselbe Abfrage kann später klappen. */
  | { kind: 'later'; problem: string };

/**
 * So lange darf der Server an einem Stück rechnen. Davor wartet Overpass bis zu 15 Sekunden
 * auf einen freien Platz. Beides zusammen muss unter 125 Sekunden bleiben: Dann gibt
 * Cloudflare auf, wenn es vor dem Server sitzt, und meldet HTTP 524.
 */
const QUERY_TIMEOUT_S = 90;
/** Bei Überlast lehnt Overpass schneller ab. Was so spät scheitert, war zu viel Arbeit. */
const TOO_BIG_AFTER_S = 30;
/** Wartezeiten nach einer Ablehnung wegen Überlast. Danach gibt der Import auf. */
const RETRY_AFTER_S = [30, 60, 120];

const TIMED_OUT = 524;
const OVERLOADED = [429, 502, 503, 504];
/** So meldet Cloudflare, dass der Server dahinter nicht antwortet. */
const UNREACHABLE = [520, 521, 522, 523, 530];

const ALTERNATIVES =
  'Versuch es später noch einmal, starte das Import-Skript auf deinem Rechner oder nimm einen OSM-Auszug.';

const TOO_BIG: Answer = { kind: 'too-big' };
const NO_AREAS: Answer = { kind: 'data', elements: [] };

interface Job {
  piece: Piece;
  /** Anteil am Fortschritt */
  weight: number;
}

export class OverpassClient {
  readonly name: string;
  /** Stand der Daten, bekannt nach der ersten Antwort */
  dataTime: string | null = null;
  private readonly options: OverpassOptions;
  /** Ein Stück war zu groß. Die folgenden Schritte fangen deshalb gleich kleiner an. */
  private isSlow = false;

  constructor(options: OverpassOptions) {
    this.options = options;
    this.name = new URL(options.endpoint).host;
  }

  /** Lädt alle Stücke. Der Fortschritt läuft dabei von `from` bis `to`. */
  async load(
    pieces: Piece[],
    take: (elements: OverpassElement[]) => void,
    [from, to]: [from: number, to: number] = [0, 1],
  ): Promise<void> {
    let share = from;
    let queue: Job[] = pieces.map((piece) => ({ piece, weight: (to - from) / pieces.length }));
    if (this.isSlow) queue = queue.flatMap(splitIfCheap);
    const report = (note?: string) =>
      this.options.onProgress?.(queue.length > 0 ? share : to, note);
    report();
    // Vor diesem Schritt hat der Import oft lange gerechnet, und der Server hat die Verbindung
    // geschlossen. Das merkt Node erst in einer Pause, sonst scheitert die nächste Abfrage daran.
    await defaultSleep(10);
    while (queue.length > 0) {
      const [job, ...rest] = queue;
      const elements = await this.request(job.piece, report);
      if (elements) {
        take(elements);
        share += job.weight;
        queue = rest;
        report();
        continue;
      }
      const parts = split(job);
      if (parts.length === 0) {
        throw new ImportError(
          `${this.name} ist selbst für kleine Abfragen zu langsam. ${ALTERNATIVES}`,
        );
      }
      this.isSlow = true;
      queue = [...parts, ...(job.piece.cheapToSplit ? rest.flatMap(splitIfCheap) : rest)];
      report(`${this.name} braucht zu lange, weiter mit kleineren Abfragen`);
    }
  }

  /** Lädt ein Stück und wartet dafür, wenn es sein muss. null: Es ist zu groß. */
  private async request(
    piece: Piece,
    report: (note: string) => void,
  ): Promise<OverpassElement[] | null> {
    const { signal, sleep = defaultSleep } = this.options;
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      const answer = await this.send(piece);
      if (answer.kind === 'data') return answer.elements;
      if (piece.needsAreas && (answer.kind === 'too-big' || attempt > 0)) return [];
      if (answer.kind === 'too-big') return null;
      const wait = RETRY_AFTER_S[attempt];
      if (wait === undefined) throw new ImportError(`${answer.problem}. ${ALTERNATIVES}`);
      report(`${answer.problem}, neuer Versuch in ${wait} s`);
      await sleep(wait * 1000, signal);
      report(`${attempt + 2}. Versuch`);
    }
  }

  private async send({ query, needsAreas = false }: Piece): Promise<Answer> {
    const { endpoint, userAgent, signal, fetch: post = fetch } = this.options;
    const timeout = AbortSignal.timeout((QUERY_TIMEOUT_S + 60) * 1000);
    const start = Date.now();
    /** 0: keine oder nur eine halbe Antwort */
    let status = 0;
    let text = '';
    try {
      const response = await post(endpoint, {
        method: 'POST',
        headers: { 'User-Agent': userAgent, Accept: 'application/json' },
        body: new URLSearchParams({ data: `[out:json][timeout:${QUERY_TIMEOUT_S}];\n${query}` }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      text = await response.text();
      status = response.status;
    } catch {
      signal?.throwIfAborted();
    }
    const isLate = Date.now() - start >= TOO_BIG_AFTER_S * 1000;

    if (status >= 200 && status < 300) return this.read(text, needsAreas);
    if (needsAreas && status === 504 && text.includes('turned off')) return NO_AREAS;
    if (status === TIMED_OUT || (isLate && (status === 0 || status >= 500))) return TOO_BIG;
    if (status === 0 || UNREACHABLE.includes(status)) return this.later('antwortet nicht');
    if (OVERLOADED.includes(status)) return this.later('ist überlastet');
    throw new ImportError(
      `${this.name} hat die Abfrage abgelehnt (HTTP ${status}). ${ALTERNATIVES}`,
    );
  }

  private read(text: string, needsAreas: boolean): Answer {
    let response: OverpassResponse | null = null;
    try {
      response = JSON.parse(text) as OverpassResponse | null;
    } catch {
      // Kommt dieselbe Abfrage kurz hintereinander, lehnt Overpass sie mit HTTP 200 ab.
      if (text.includes('duplicate_query')) return this.later('rechnet noch an dieser Abfrage');
    }
    // Bricht eine Abfrage ab, kommt trotzdem HTTP 200, nur mit unvollständigen Daten.
    const remark = response?.remark ?? '';
    if (/timed out|out of memory/i.test(remark)) return TOO_BIG;
    if (/error/i.test(remark)) {
      if (needsAreas) return NO_AREAS;
      throw new ImportError(`${this.name} meldet einen Fehler: ${remark} ${ALTERNATIVES}`);
    }
    if (!Array.isArray(response?.elements)) {
      throw new ImportError(
        `${this.name} hat keine lesbaren Daten geschickt. Stimmt die Adresse? ${ALTERNATIVES}`,
      );
    }
    this.dataTime ??= response.osm3s?.timestamp_osm_base ?? null;
    return { kind: 'data', elements: response.elements };
  }

  private later(problem: string): Answer {
    return { kind: 'later', problem: `${this.name} ${problem}` };
  }
}

function split({ piece, weight }: Job): Job[] {
  const parts = piece.split();
  return parts.map((part) => ({ piece: part, weight: weight / parts.length }));
}

function splitIfCheap(job: Job): Job[] {
  const parts = job.piece.cheapToSplit ? split(job) : [];
  return parts.length > 0 ? parts : [job];
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}
