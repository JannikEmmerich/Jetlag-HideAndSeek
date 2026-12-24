import {
  PROTOCOL_VERSION,
  type Action,
  type ClientMessage,
  type GameView,
  type PlayerPosition,
  type Position,
  type ServerMessage,
} from '@app/spiel';

/**
 * Verbindung eines Handys zu seinem Spiel. Sie hält den letzten Stand auch ohne Netz,
 * verbindet sich von selbst neu und schickt nach, was im Funkloch liegen geblieben ist.
 */

export interface GameSnapshot {
  /** null, bis zum ersten Mal ein Stand ankommt */
  view: GameView | null;
  positions: readonly PlayerPosition[];
  online: boolean;
  /** Haltestelle, die gewählt ist, von der der Server aber noch nichts weiß */
  unsentStation: string | null;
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
  /** Pausen zwischen den Versuchen, neu zu verbinden */
  retryMs: [500, 1_000, 2_000, 4_000, 8_000, 15_000],
};

interface Entry {
  id: string;
  madeAt: number;
  action: Action;
}

interface Waiting extends Entry {
  done: (success: boolean) => void;
  giveUp?: ReturnType<typeof setTimeout>;
}

/** Was das Handy für ein Neuladen ohne Netz aufhebt */
interface Stored {
  view: GameView | null;
  offset: number;
  /** Nur die Wahl der Haltestelle wartet beliebig lange. */
  station: Entry | null;
}

const NO_NETWORK = 'Keine Verbindung. Versuch es noch einmal, sobald du wieder Netz hast.';

const storageKey = (key: string) => `spiel-${key.slice(0, 12)}`;

/** Vergisst, was für diesen Zugang auf dem Handy liegt. */
export function forgetStored(storage: Storage, key: string): void {
  storage.removeItem(storageKey(key));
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
  private waiting: Waiting[] = [];
  private position: Position | null = null;
  /** Unterschied zwischen der Uhr des Servers und der des Handys */
  private offset: number;
  private samples: { delay: number; offset: number }[] = [];

  constructor(options: ConnectionOptions) {
    this.options = options;
    this.timing = { ...TIMING, ...options.timing };
    const stored = this.load();
    this.offset = stored.offset;
    if (stored.station) this.waiting.push({ ...stored.station, done: () => {} });
    this.snapshot = {
      view: stored.view,
      positions: [],
      online: false,
      unsentStation: unsentStation(this.waiting),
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
  readonly do = (action: Action): Promise<boolean> =>
    new Promise((done) => {
      const entry: Waiting = { id: newId(), madeAt: this.now(), action, done };
      if (action.type === 'chooseStation') {
        // Es zählt nur die letzte Wahl. Eine ältere muss nicht mehr ankommen.
        this.finish((other) => other.action.type === 'chooseStation', false);
      } else {
        entry.giveUp = setTimeout(() => {
          this.finish((other) => other === entry, false);
          this.change({ problem: NO_NETWORK });
        }, this.timing.actionMs);
      }
      this.waiting.push(entry);
      this.save();
      this.change({ unsentStation: unsentStation(this.waiting), problem: null });
      if (this.snapshot.online) this.send({ t: 'do', ...plain(entry) });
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
        this.save();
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
        this.finish((entry) => entry.id === message.id, message.error === null);
        this.save();
        this.change({
          unsentStation: unsentStation(this.waiting),
          ...(message.error !== null && { problem: message.error }),
        });
        break;
      case 'pong': {
        const delay = Date.now() - message.sent;
        this.samples = [
          ...this.samples.slice(-7),
          { delay, offset: message.now + delay / 2 - Date.now() },
        ];
        // Die schnellste Antwort verrät den Unterschied der Uhren am genauesten.
        this.offset = this.samples.reduce((a, b) => (b.delay <= a.delay ? b : a)).offset;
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
    for (const entry of this.waiting) this.send({ t: 'do', ...plain(entry) });
    if (this.position) this.sendPosition(this.position);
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
    this.waiting = this.waiting.filter((entry) => !finished.includes(entry));
    for (const entry of finished) {
      clearTimeout(entry.giveUp);
      entry.done(success);
    }
  }

  private change(changes: Partial<GameSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...changes };
    for (const listener of this.listeners) listener();
  }

  private load(): Stored {
    const empty: Stored = { view: null, offset: 0, station: null };
    try {
      const text = this.options.storage.getItem(storageKey(this.options.key));
      return text ? { ...empty, ...(JSON.parse(text) as Partial<Stored>) } : empty;
    } catch {
      return empty;
    }
  }

  private save(): void {
    const station = this.waiting.find((e) => e.action.type === 'chooseStation');
    const stored: Stored = {
      view: this.snapshot.view,
      offset: this.offset,
      station: station ? plain(station) : null,
    };
    try {
      this.options.storage.setItem(storageKey(this.options.key), JSON.stringify(stored));
    } catch {
      // Ohne Speicher geht nur das Neuladen im Funkloch nicht.
    }
  }
}

const plain = ({ id, madeAt, action }: Entry): Entry => ({ id, madeAt: Math.round(madeAt), action });

function unsentStation(waiting: Waiting[]): string | null {
  for (const { action } of waiting) if (action.type === 'chooseStation') return action.station;
  return null;
}

/** `crypto.randomUUID` gibt es nur über HTTPS, das hier auch im WLAN ohne. */
function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
