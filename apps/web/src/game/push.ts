import { pushTargetSchema, type PushTarget } from '@app/spiel';
import { api } from '../lib/api.ts';
import { serviceWorker } from '../lib/service-worker.ts';

/** Push-Nachrichten auf diesem Gerät */

export type PushStatus =
  /** Ohne HTTPS gibt der Browser nichts davon heraus. */
  | 'insecure'
  /** Auf dem iPhone geht es erst ab iOS 16.4 und nur in der App auf dem Home-Bildschirm. */
  | 'unsupported'
  /** Der Teil der App, der im Hintergrund läuft, ist nicht angesprungen. */
  | 'broken'
  | 'denied'
  | 'off'
  | 'on';

export interface PushDevice {
  status: PushStatus;
  /** null, wenn Push hier nicht geht */
  manager: PushManager | null;
  /** Die Anmeldung beim Push-Dienst des Browsers */
  subscription: PushSubscription | null;
}

/** So lange darf der Browser brauchen, um alles für das Funkloch zu laden. */
const START_MS = 20_000;

/** Was auf diesem Gerät gerade gilt. `serverKey` ist der öffentliche Schlüssel des Servers. */
export async function findDevice(serverKey: string): Promise<PushDevice> {
  const without = (status: PushStatus) => ({ status, manager: null, subscription: null });
  if (!window.isSecureContext) return without('insecure');
  if (!('PushManager' in window && 'Notification' in window)) return without('unsupported');
  const registration = await Promise.race([
    serviceWorker,
    new Promise<null>((resolve) => setTimeout(resolve, START_MS, null)),
  ]);
  if (!registration) return without('broken');
  const manager = registration.pushManager;
  const subscription = await currentSubscription(manager, serverKey);
  const status = subscription ? 'on' : Notification.permission === 'denied' ? 'denied' : 'off';
  return { status, manager, subscription };
}

async function currentSubscription(
  manager: PushManager,
  serverKey: string,
): Promise<PushSubscription | null> {
  const found = await manager.getSubscription();
  if (!found || belongsTo(found, serverKey)) return found;
  // Der Server hat einen neuen Schlüssel, zum Beispiel nach einem Neuanfang ohne Datensicherung.
  await found.unsubscribe();
  return subscribe(manager, serverKey).catch(() => null);
}

function belongsTo({ options }: PushSubscription, serverKey: string): boolean {
  const key = new Uint8Array(options.applicationServerKey ?? new ArrayBuffer(0));
  return key.join() === bytesOf(serverKey).join();
}

/**
 * Meldet das Gerät beim Push-Dienst an und fragt dabei um Erlaubnis. Safari macht das nur, wenn
 * der Aufruf direkt aus dem Antippen kommt, davor darf also nichts anderes abgewartet werden.
 */
export function subscribe(manager: PushManager, serverKey: string): Promise<PushSubscription> {
  return manager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(serverKey) });
}

export function targetOf(subscription: PushSubscription): PushTarget {
  return pushTargetSchema.parse(subscription.toJSON());
}

/** Sagt dem Server bei jedem Start Bescheid: Das Gerät gehört zum zuletzt geöffneten Spiel. */
export async function renewPush(serverKey: string, accessKey: string): Promise<void> {
  const { subscription } = await findDevice(serverKey);
  if (subscription) await api.startPush(targetOf(subscription), accessKey);
}

/** Wer die App vor sich hat, braucht die alten Nachrichten nicht mehr. */
export async function clearNotifications(): Promise<void> {
  const registration = await serviceWorker;
  for (const notification of (await registration?.getNotifications()) ?? []) notification.close();
}

/** Der Schlüssel des Servers kommt als Base64 für Adressen, also mit „-“ und „_“. */
function bytesOf(key: string): Uint8Array<ArrayBuffer> {
  const text = atob(key.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}
