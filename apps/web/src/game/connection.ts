import {
  PROTOCOL_VERSION,
  type Action,
  type Answer,
  type ClientMessage,
  type GameView,
  type PhotoAction,
  type PhotoRequest,
  type PlayerPosition,
  type Position,
  type ServerMessage,
} from '@app/spiel';
import { ApiError } from '../lib/api.ts';

/**
 * Verbindung eines Handys zu seinem Spiel. Sie hält den letzten Stand auch ohne Netz,
 * verbindet sich von selbst neu und schickt nach, was im Funkloch liegen geblieben ist.
 */

/** Bei einem Foto steht hier das Bild selbst, als Data-URL. */
export type PhoneAction = Action | PhotoAction;

export interface GameSnapshot {
  /** null, bis zum ersten Mal ein Stand ankommt */
  view: GameView | null;
  positions: readonly PlayerPosition[];
  online: boolean;
  /** Haltestelle, die gewählt ist, von der der Server aber noch nichts weiß */
  unsentStation: string | null;
  /** Antwort, die auf dem Weg zum Server ist oder auf Netz wartet */
  unsentAnswer: { question: string; answer: Answer } | null;
  /** „Gefunden“ ist getippt, aber noch nicht angekommen. */
  unsentClaim: boolean;
  /** Texte der Flüche, die noch nicht angekommen sind */
  unsentCurses: string[];
  /** Warum die letzte Aktion nicht geklappt hat */
  problem: string | null;
  /** Das Spiel ist weg oder die Oberfläche zu alt. Dann hilft kein neuer Versuch. */
  ended: 'unknown' | 'outdated' | null;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface ConnectionOptions {
  /** Persönlicher Schlüssel */
  key: string;
  /** Adresse des WebSockets */
  url: string;
  storage: Storage;
  /** Schickt ein Foto und liefert null oder die Meldung, warum es nicht zählt. */
  sendPhoto: (request: PhotoRequest, photo: string) => Promise<string | null>;
  timing?: Partial<typeof TIMING>;
}

const TIMING = {
  /** Abstand der Lebenszeichen. Der Server trennt nach 45 Sekunden Stille. */
  pingMs: 15_000,
  /** So lange darf eine Antwort dauern, bevor die Verbindung als tot gilt. */
  answerMs: 8_000,
  /** Dasselbe, wenn das Handy gerade erst wieder an ist und jemand darauf wartet */
  checkMs: 4_000,
  /** So lange wartet eine Aktion auf das Netz. */
  actionMs: 20_000,
  /** Pause, bevor ein Foto noch einmal losgeschickt wird */
  photoMs: 5_000,
  /** Pausen zwischen den Versuchen, neu zu verbinden */
  retryMs: [500, 1_000, 2_000, 4_000, 8_000, 15_000],
};

interface Entry {
  id: string;
  madeAt: number;
  action: PhoneAction;
}

interface Waiting extends Entry {
  done: (success: boolean) => void;
  giveUp?: ReturnType<typeof setTimeout>;
  /** Das Foto ist gerade unterwegs. */
  uploading?: boolean;
  /** Seit wann der Server das Foto hat. Sein neuer Stand fehlt dann vielleicht noch. */
  arrivedAt?: number;
}

/** Was das Handy für ein Neuladen ohne Netz aufhebt */
interface Stored {
  view: GameView | null;
  offset: number;
}

const NO_NETWORK = 'Keine Verbindung. Versuch es noch einmal, sobald du wieder Netz hast.';

const storageKey = (key: string) => `spiel-${key.slice(0, 12)}`;
const waitingKey = (key: string) => `${storageKey(key)}-offen`;

/** Vergisst, was für diesen Zugang auf dem Handy liegt. */
export function forgetStored(storage: Storage, key: string): void {
  storage.removeItem(storageKey(key));
  storage.removeItem(waitingKey(key));
}

export class GameConnection {
  private readonly options: ConnectionOptions;
  private readonly timing: typeof TIMING;
  private snapshot: GameSnapshot;
  private readonly listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private closed = false;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private answerTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bis dahin muss irgendetwas vom Server kommen. null: Es ist nichts offen. */
  private answerBy: number | null = null;
  /** Aktionen ohne Antwort, in der Reihenfolge des Antippens */
  private waiting: Waiting[];
  private position: Position | null = null;
  /** Unterschied zwischen der Uhr des Servers und der des Handys */
  private offset: number;
  private samples: { delay: number; offset: number }[] = [];

  constructor(options: ConnectionOptions) {
    this.options = options;
    this.timing = { ...TIMING, ...options.timing };
    const { view, offset } = this.read<Stored>(storageKey(options.key)) ?? { view: null, offset: 0 };
    const waiting = this.read<Entry[]>(waitingKey(options.key)) ?? [];
    this.offset = offset;
    this.waiting = waiting.map((entry) => ({ ...entry, done: () => {} }));
    this.snapshot = {
      view,
      positions: [],
      online: false,
      ...unsent(this.waiting),
      problem: null,
      ended: null,
    };
    this.connect();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): GameSnapshot => this.snapshot;

  /** Die Zeit auf der Uhr des Servers */
  readonly now = (): number => Date.now() + this.offset;

  /** Führt eine Aktion aus. true: Der Server hat sie angenommen. */
  readonly do = (action: PhoneAction): Promise<boolean> =>
    new Promise((done) => {
      const entry: Waiting = { id: newId(), madeAt: this.now(), action, done };
      if (isPatient(action)) {
        this.finish((other) => replaces(action, other.action), false);
      } else {
        entry.giveUp = setTimeout(() => {
          this.finish((other) => other === entry, false);
          this.change({ problem: NO_NETWORK });
        }, this.timing.actionMs);
      }
      this.waiting.push(entry);
      this.saveWaiting();
      this.change({ ...unsent(this.waiting), problem: null });
      if (this.snapshot.online) this.transmit(entry);
      else this.check();
    });

  /** Meldet den eigenen Standort. Aus dem versteckten Team verlässt er nie das Handy. */
  readonly sendPosition = (position: Position): void => {
    if (this.snapshot.view?.role !== 'seeker') return;
    this.position = position;
    if (this.snapshot.online) this.send({ t: 'position', position });
  };

  readonly dismissProblem = (): void => this.change({ problem: null });

  /** Prüft sofort, ob die Verbindung noch lebt, und stellt sie sonst wieder her. */
  readonly check = (): void => {
    if (this.closed || this.snapshot.ended) return;
    if (this.socket) {
      if (this.snapshot.online) this.ping(this.timing.checkMs);
      return;
    }
    this.attempts = 0;
    this.connect();
  };

  close(): void {
    this.closed = true;
    this.disconnect();
    for (const entry of this.waiting) clearTimeout(entry.giveUp);
    this.listeners.clear();
  }

  private connect(): void {
    clearTimeout(this.retryTimer);
    const socket = new WebSocket(this.options.url);
    this.socket = socket;
    this.expectAnswer();
    socket.onopen = () => {
      if (socket !== this.socket) return;
      this.send({ t: 'hello', version: PROTOCOL_VERSION, key: this.options.key });
    };
    socket.onmessage = (event) => {
      if (socket === this.socket) this.receive(JSON.parse(String(event.data)) as ServerMessage);
    };
    socket.onclose = () => {
      if (socket === this.socket) this.lost();
    };
  }

  private receive(message: ServerMessage): void {
    this.stopWaiting();
    switch (message.t) {
      case 'view': {
        const first = !this.snapshot.online;
        // Bis zur ersten genauen Messung reicht der Zeitpunkt der Nachricht.
        if (this.samples.length === 0) this.offset = message.now - Date.now();
        this.change({ view: message.view, online: true });
        this.saveView();
        if (first) this.resume();
        break;
      }
      case 'positions': {
        const known = new Map(message.all ? [] : this.snapshot.positions.map((p) => [p.player, p]));
        for (const entry of message.list) known.set(entry.player, entry);
        this.change({ positions: [...known.values()] });
        break;
      }
      case 'result':
        this.settle(message.id, message.error);
        break;
      case 'pong': {
        const delay = Date.now() - message.sent;
        this.samples = [
          ...this.samples.slice(-7),
          { delay, offset: message.now + delay / 2 - Date.now() },
        ];
        // Die schnellste Antwort verrät den Unterschied der Uhren am genauesten.
        this.offset = this.samples.reduce((a, b) => (b.delay <= a.delay ? b : a)).offset;
        for (const { id, arrivedAt = Infinity } of this.waiting) {
          if (arrivedAt <= message.sent) this.settle(id, null);
        }
        break;
      }
      case 'bye':
        // Auf „Spiel verlassen“ kommt keine andere Antwort mehr.
        this.finish((entry) => entry.action.type === 'leave', true);
        this.finish(() => true, false);
        this.change({ ended: message.reason, online: false });
        this.disconnect();
        break;
    }
  }

  /** Nach dem Verbinden: Uhr abgleichen und nachholen, was liegen geblieben ist */
  private resume(): void {
    this.attempts = 0;
    this.samples = [];
    this.ping();
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => this.ping(), this.timing.pingMs);
    for (const entry of this.waiting) this.transmit(entry);
    if (this.position) this.sendPosition(this.position);
  }

  private transmit(entry: Waiting): void {
    const { id, action } = entry;
    const madeAt = Math.round(entry.madeAt);
    if (isPhoto(action)) void this.upload(entry, action);
    else this.send({ t: 'do', id, madeAt, action });
  }

  /**
   * Fotos sind zu groß für den WebSocket: Auf einer langsamen Leitung käme sonst minutenlang
   * kein Lebenszeichen durch. Sie gehen deshalb einzeln an den Server, notfalls mehrmals.
   */
  private async upload(entry: Waiting, action: PhotoAction): Promise<void> {
    if (entry.uploading) return;
    entry.uploading = true;
    let error: string | null;
    try {
      const { request, photo } = photoRequest(entry, action);
      error = await this.options.sendPhoto(request, photo);
    } catch (failure) {
      const final = failure instanceof ApiError && failure.status >= 400 && failure.status < 500;
      if (!final) {
        // Der Server war nicht zu erreichen, oder es kam keine Antwort an.
        setTimeout(() => {
          entry.uploading = false;
          const wanted = !this.closed && this.waiting.includes(entry);
          if (wanted && this.snapshot.online) this.transmit(entry);
        }, this.timing.photoMs);
        return;
      }
      error = failure.message;
    }
    if (this.closed) return;
    if (error !== null) {
      this.settle(entry.id, error);
      return;
    }
    // Der neue Stand kommt über den WebSocket und manchmal später als diese Bestätigung. Die
    // Frage sähe bis dahin wieder offen aus. Auf ein Lebenszeichen antwortet der Server erst
    // nach dem Stand.
    entry.arrivedAt = Date.now();
    this.ping(this.timing.checkMs);
  }

  private settle(id: string, error: string | null): void {
    this.finish((entry) => entry.id === id, error === null);
    this.change({ ...unsent(this.waiting), ...(error !== null && { problem: error }) });
  }

  private ping(answerMs?: number): void {
    this.send({ t: 'ping', sent: Date.now() }, answerMs);
  }

  private send(message: ClientMessage, answerMs?: number): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify(message));
    // Standorte bestätigt der Server nicht.
    if (message.t !== 'position') this.expectAnswer(answerMs);
  }

  /** Im Funkloch meldet der Browser oft minutenlang keinen Fehler. */
  private expectAnswer(withinMs = this.timing.answerMs): void {
    const by = Date.now() + withinMs;
    // Weitere Nachrichten verlängern eine laufende Frist nicht.
    if (this.answerBy !== null && this.answerBy <= by) return;
    this.stopWaiting();
    this.answerBy = by;
    this.answerTimer = setTimeout(() => this.lost(), withinMs);
  }

  private stopWaiting(): void {
    clearTimeout(this.answerTimer);
    this.answerBy = null;
  }

  private lost(): void {
    this.disconnect();
    if (this.snapshot.online) this.change({ online: false });
    if (this.closed || this.snapshot.ended) return;
    const { retryMs } = this.timing;
    const pause = retryMs[Math.min(this.attempts++, retryMs.length - 1)];
    this.retryTimer = setTimeout(() => this.connect(), pause);
  }

  private disconnect(): void {
    clearTimeout(this.retryTimer);
    this.stopWaiting();
    clearInterval(this.pingTimer);
    const { socket } = this;
    this.socket = null;
    socket?.close();
  }

  private finish(matches: (entry: Waiting) => boolean, success: boolean): void {
    const finished = this.waiting.filter(matches);
    if (finished.length === 0) return;
    this.waiting = this.waiting.filter((entry) => !finished.includes(entry));
    this.saveWaiting();
    for (const entry of finished) {
      clearTimeout(entry.giveUp);
      entry.done(success);
    }
  }

  private change(changes: Partial<GameSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...changes };
    for (const listener of this.listeners) listener();
  }

  private read<T>(key: string): T | null {
    try {
      return JSON.parse(this.options.storage.getItem(key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  }

  private saveView(): void {
    const stored: Stored = { view: this.snapshot.view, offset: this.offset };
    this.write(storageKey(this.options.key), stored);
  }

  private saveWaiting(): void {
    const key = waitingKey(this.options.key);
    const patient = this.waiting
      .filter(({ action }) => isPatient(action))
      .map(({ id, madeAt, action }): Entry => ({ id, madeAt, action }));
    // Ist ein Foto zu groß für den Speicher, soll wenigstens der Rest ein Neuladen überstehen.
    if (!this.write(key, patient)) this.write(key, patient.filter((e) => !isPhoto(e.action)));
  }

  /** false: Der Speicher ist voll oder gesperrt. Dann geht nur das Neuladen im Funkloch nicht. */
  private write(key: string, value: unknown): boolean {
    try {
      this.options.storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
}

const PATIENT = new Set<PhoneAction['type']>(['chooseStation', 'answer', 'claimFound', 'sendCurse']);

/**
 * Das wartet beliebig lange auf Netz. Alles andere würde später nur noch überraschen.
 * Fotos brauchen auf einer langsamen Leitung ihre Zeit, auch wenn sie nur ein anderes ersetzen.
 */
function isPatient(action: PhoneAction): boolean {
  return PATIENT.has(action.type) || isPhoto(action);
}

/**
 * Bei Haltestelle und Antwort zählt nur die letzte Wahl, eine ältere muss nicht mehr ankommen.
 * Flüche kommen alle an, und bei „Gefunden“ zählt der Moment, in dem jemand zuerst getippt hat.
 */
function replaces(newer: PhoneAction, older: PhoneAction): boolean {
  if (newer.type !== older.type) return false;
  if (newer.type === 'chooseStation') return true;
  return 'question' in newer && 'question' in older && newer.question === older.question;
}

function isPhoto(action: PhoneAction): action is PhotoAction {
  if (action.type === 'sendCurse') return 'photo' in action;
  return 'answer' in action && 'photo' in action.answer && action.answer.photo !== null;
}

/** Trennt die Angaben, die in die Adresse kommen, vom Bild. */
function photoRequest(
  entry: Pick<Entry, 'id' | 'madeAt'>,
  action: PhotoAction,
): { request: PhotoRequest; photo: string } {
  const common = { id: entry.id, madeAt: Math.round(entry.madeAt), round: action.round };
  if (action.type === 'sendCurse') {
    const { type, text, minutes, photo } = action;
    return { request: { ...common, type, text, ...(minutes !== null && { minutes }) }, photo };
  }
  const { type, question, answer } = action;
  return { request: { ...common, type, question }, photo: answer.photo };
}

type Unsent = Pick<
  GameSnapshot,
  'unsentStation' | 'unsentAnswer' | 'unsentClaim' | 'unsentCurses'
>;

function unsent(waiting: Waiting[]): Unsent {
  const actions = waiting.map((entry) => entry.action);
  const [answer] = actions.flatMap((a) => (a.type === 'answer' ? [a] : []));
  return {
    unsentStation: actions.find((a) => a.type === 'chooseStation')?.station ?? null,
    unsentAnswer: answer ? { question: answer.question, answer: answer.answer } : null,
    unsentClaim: actions.some((a) => a.type === 'claimFound'),
    unsentCurses: actions.flatMap((a) => (a.type === 'sendCurse' ? [a.text] : [])),
  };
}

/** `crypto.randomUUID` gibt es nur über HTTPS, das hier auch im WLAN ohne. */
function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
