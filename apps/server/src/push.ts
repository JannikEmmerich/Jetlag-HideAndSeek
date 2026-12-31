import { createECDH } from 'node:crypto';
import { generateRequestDetails, getVapidHeaders } from 'web-push';
import type { PushMessage, PushTarget } from '@app/spiel';
import type { Db } from './db.ts';
import type { Time } from './time.ts';

/**
 * Schickt Push-Nachrichten. Sie gehen an den Dienst, den der Browser vorgibt, zum Beispiel
 * an Google oder Apple. Der weckt damit das Handy. Lesen kann er sie nicht, denn sie sind
 * für den Browser verschlüsselt.
 */

/** Die Dienste von Chrome, Firefox, Edge und Safari. An andere Rechner schickt der Server nichts. */
const SERVICES = [
  /^fcm\.googleapis\.com$/,
  /^jmt17\.google\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[\w.-]+\.notify\.windows\.com$/,
  /^[\w.-]+\.push\.apple\.com$/,
];

/** So lange versucht es der Dienst, wenn ein Handy kein Netz hat. Danach ist sie veraltet. */
const TTL_S = 30 * 60;
const TIMEOUT_MS = 10_000;
/** Ein Ausweis gilt zwölf Stunden. Apple will ihn nicht öfter als jede Stunde neu sehen. */
const PASS_MS = 6 * 60 * 60_000;
/** So viele Ausweise merkt sich der Server. Mit erfundenen Adressen gäbe es endlos viele. */
const MAX_PASSES = 100;

export function isPushService(endpoint: string): boolean {
  const { protocol, hostname, port } = new URL(endpoint);
  return protocol === 'https:' && port === '' && SERVICES.some((s) => s.test(hostname));
}

export interface Recipient extends PushTarget {
  /** Adresse der App. Darüber erreicht der Dienst den Betreiber, wenn etwas nicht stimmt. */
  contact: string;
}

/** `gone`: Unter dieser Adresse nimmt der Browser nichts mehr an. */
export type Delivery = 'sent' | 'gone' | { failed: string };

export interface PushRequest {
  headers: Record<string, string>;
  body: Uint8Array<ArrayBuffer>;
  signal: AbortSignal;
}

/** Schickt eine fertige Anfrage ab und liefert den Status der Antwort. */
export type Post = (url: string, request: PushRequest) => Promise<number>;

export const post: Post = async (url, request) => {
  const response = await fetch(url, { ...request, method: 'POST', redirect: 'error' });
  await response.body?.cancel();
  return response.status;
};

export interface PushOptions {
  db: Db;
  time: Time;
  random: (size: number) => Buffer;
  post: Post;
}

export class PushSender {
  /** Den braucht ein Browser, damit er nur Nachrichten dieses Servers annimmt. */
  readonly publicKey: string;
  private readonly privateKey: string;
  private readonly options: PushOptions;
  private readonly passes = new Map<string, { value: string; until: number }>();
  private readonly closing = new AbortController();

  constructor(options: PushOptions) {
    this.options = options;
    this.privateKey = loadKey(options);
    const curve = createECDH('prime256v1');
    curve.setPrivateKey(this.privateKey, 'base64url');
    this.publicKey = curve.getPublicKey('base64url');
  }

  async send({ contact, ...target }: Recipient, message: PushMessage): Promise<Delivery> {
    const { origin, host } = new URL(target.endpoint);
    try {
      const { headers, body } = generateRequestDetails(target, JSON.stringify(message), {
        TTL: TTL_S,
        urgency: 'high',
        headers: { Authorization: this.passFor(origin, contact) },
      });
      const status = await this.options.post(target.endpoint, {
        headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)])),
        body: new Uint8Array(body),
        signal: AbortSignal.any([this.closing.signal, AbortSignal.timeout(TIMEOUT_MS)]),
      });
      if (status >= 200 && status < 300) return 'sent';
      return status === 404 || status === 410 ? 'gone' : { failed: `${host} meldet ${status}.` };
    } catch (error) {
      // Die Adresse eines Geräts gehört nicht ins Protokoll, der Name des Dienstes reicht.
      const { message: text, cause } = error as Error;
      return { failed: `${host}: ${(cause as { code?: string } | undefined)?.code ?? text}` };
    }
  }

  get isClosed(): boolean {
    return this.closing.signal.aborted;
  }

  /** Bricht ab, was noch unterwegs ist. */
  close(): void {
    this.closing.abort();
  }

  /** Damit weist sich dieser Server beim Dienst aus. */
  private passFor(service: string, contact: string): string {
    const now = this.options.time.now();
    const key = `${service} ${contact}`;
    const known = this.passes.get(key);
    if (known && known.until > now) return known.value;
    if (this.passes.size >= MAX_PASSES) this.passes.clear();
    const { Authorization: value } = getVapidHeaders(
      service,
      contact,
      this.publicKey,
      this.privateKey,
      'aes128gcm',
    );
    this.passes.set(key, { value, until: now + PASS_MS });
    return value;
  }
}

/** Mit einem neuen Schlüssel gälte keine Anmeldung mehr. Deshalb steht er in der Datenbank. */
function loadKey({ db, random }: PushOptions): string {
  const known = db.prepare("SELECT value FROM server_values WHERE key = 'pushKey'").pluck().get();
  if (known !== undefined) return known as string;
  const key = random(32).toString('base64url');
  db.prepare("INSERT INTO server_values (key, value) VALUES ('pushKey', ?)").run(key);
  return key;
}
