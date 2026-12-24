import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import type { PushMessage, PushTarget } from '@app/spiel';
import type { Post } from '../../apps/server/src/push.ts';
import { serve, type FakeService } from './services.ts';

/**
 * Nachgebaute Push-Dienste und Geräte. Entschlüsselt wird hier nach RFC 8291 von Hand, damit
 * die Tests nicht dieselbe Bibliothek befragen, mit der der Server verschlüsselt.
 */

const derive = (secret: Buffer, salt: Buffer, info: Buffer | string, size: number) =>
  Buffer.from(hkdfSync('sha256', secret, salt, info, size));

export class PushDevice {
  readonly target: PushTarget;
  /** Was auf dem Gerät ankam */
  readonly messages: PushMessage[] = [];
  private readonly curve = createECDH('prime256v1');
  private readonly publicKey: Buffer;
  private readonly auth = randomBytes(16);

  constructor(endpoint: string) {
    this.publicKey = this.curve.generateKeys();
    const keys = {
      p256dh: this.publicKey.toString('base64url'),
      auth: this.auth.toString('base64url'),
    };
    this.target = { endpoint, keys };
  }

  get titles(): string[] {
    return this.messages.map((m) => m.title);
  }

  receive(body: Uint8Array): void {
    const data = Buffer.from(body);
    const salt = data.subarray(0, 16);
    const keyEnd = 21 + data[20];
    const sender = data.subarray(21, keyEnd);
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), this.publicKey, sender]);
    const secret = derive(this.curve.computeSecret(sender), this.auth, info, 32);
    const key = derive(secret, salt, 'Content-Encoding: aes128gcm\0', 16);
    const nonce = derive(secret, salt, 'Content-Encoding: nonce\0', 12);
    const decipher = createDecipheriv('aes-128-gcm', key, nonce);
    decipher.setAuthTag(data.subarray(-16));
    const text = Buffer.concat([decipher.update(data.subarray(keyEnd, -16)), decipher.final()]);
    // Am Ende stehen eine 2 und beliebig viele Nullen zum Auffüllen.
    this.messages.push(JSON.parse(text.subarray(0, text.lastIndexOf(2)).toString()) as PushMessage);
  }
}

export interface Delivered {
  at: number;
  url: string;
  headers: Record<string, string>;
  message: PushMessage;
}

export class FakePushServices {
  /** Alles, was bei den Diensten ankam, der Reihe nach */
  readonly delivered: Delivered[] = [];
  /** Womit die Dienste antworten */
  status = 201;
  private readonly now: () => number;
  private readonly devices = new Map<string, PushDevice>();

  constructor(now: () => number) {
    this.now = now;
  }

  device(endpoint = `https://fcm.googleapis.com/fcm/send/geraet-${this.devices.size + 1}`): PushDevice {
    const device = new PushDevice(endpoint);
    this.devices.set(endpoint, device);
    return device;
  }

  readonly post: Post = async (url, { headers, body }) => {
    const device = this.devices.get(url);
    if (!device) throw new Error(`Eine Nachricht ging an ${url}.`);
    device.receive(body);
    this.delivered.push({ at: this.now(), url, headers, message: device.messages.at(-1)! });
    return this.status;
  };

  /** Nimmt über HTTP an, was push-relay.ts beim gebauten Server abfängt. */
  serve(): Promise<FakeService> {
    return serve(async (url, _body, raw) => {
      const body = new Uint8Array(raw);
      const { signal } = new AbortController();
      const status = await this.post(url.searchParams.get('an')!, { headers: {}, body, signal });
      return new Response(null, { status });
    });
  }
}
