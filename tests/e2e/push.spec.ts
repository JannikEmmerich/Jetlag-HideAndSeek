import type { BrowserContextOptions, Page } from '@playwright/test';
import type { PushMessage } from '@app/spiel';
import { expect, test, type RunningApp } from '../helpers/app.ts';
import { button, newGame, play, startRound } from '../helpers/phones.ts';
import type { PushDevice } from '../helpers/push.ts';
import { answer, choose, goTo, search } from '../helpers/round.ts';

/**
 * Benachrichtigungen vom Einschalten bis zum Antippen. Nur den Push-Dienst dazwischen spielt
 * der Test: Er gibt die Adresse heraus und reicht weiter, was der Server dorthin schickt.
 */

// Die abgespeckte Fassung, die sonst alle Tests nehmen, sperrt Benachrichtigungen immer.
test.use({ channel: 'chromium' });

const phone: BrowserContextOptions = { serviceWorkers: 'allow' };
const allowed: BrowserContextOptions = { ...phone, permissions: ['notifications'] };

/** Lässt den Browser glauben, er hätte sich beim Push-Dienst angemeldet. */
async function connectToService(page: Page, app: RunningApp): Promise<PushDevice> {
  const device = app.push.device();
  await page.addInitScript(({ endpoint, keys }) => {
    const STORED = 'test-anmeldung';
    const current = () => {
      const key = localStorage.getItem(STORED);
      return (key && {
        endpoint,
        options: { applicationServerKey: Uint8Array.from(key.split(',').map(Number)).buffer },
        toJSON: () => ({ endpoint, expirationTime: null, keys }),
        unsubscribe: () => Promise.resolve(localStorage.removeItem(STORED)),
      }) as unknown as PushSubscription | null;
    };
    PushManager.prototype.getSubscription = () => Promise.resolve(current());
    PushManager.prototype.subscribe = (options) => {
      if (Notification.permission !== 'granted') {
        return Promise.reject(new DOMException('Nicht erlaubt', 'NotAllowedError'));
      }
      localStorage.setItem(STORED, String(options!.applicationServerKey));
      return Promise.resolve(current()!);
    };
  }, device.target);
  return device;
}

/** Gibt weiter, was beim Push-Dienst liegt, und liefert, was das Handy danach anzeigt. */
async function deliver(page: Page, message: PushMessage): Promise<PushMessage[]> {
  await inWorker(page, 'push', message);
  const messages = await shown(page);
  expect(messages).toContainEqual(message);
  return messages;
}

const shown = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const notifications = await registration.getNotifications();
    return notifications.map(({ title, body, tag }) => ({ title, body, tag }));
  });

/** Tippt auf die Benachrichtigung. Zurück kommt, ob ein Fenster nach vorn kam oder ein neues aufging. */
const tap = (page: Page) => inWorker(page, 'notificationclick');

/** Was der Test vom Service Worker braucht. Dessen Typen passen nicht zu denen der Seite. */
interface WorkerScope extends EventTarget {
  registration: ServiceWorkerRegistration;
  clients: { openWindow: (url: string) => Promise<null> };
  WindowClient: { prototype: { focus: () => Promise<void> } };
  PushEvent: new (type: string, init: { data: string }) => Event;
  NotificationEvent: new (type: string, init: { notification: Notification }) => Event;
}

/**
 * Löst im Service Worker ein Ereignis aus und wartet, bis er damit fertig ist. Das Warten ist
 * wichtig: Wer nach Benachrichtigungen fragt, während Chromium gerade eine anzeigt, bringt es
 * dazu, sie zu vergessen.
 */
async function inWorker(page: Page, type: 'push' | 'notificationclick', message?: PushMessage) {
  const [worker] = page.context().serviceWorkers();
  return worker.evaluate(
    async ({ type, data }) => {
      const scope = self as unknown as WorkerScope;
      let result = '';
      // Beides erlaubt der Browser nur nach einem echten Antippen.
      scope.WindowClient.prototype.focus = async () => {
        result = 'nach vorn geholt';
      };
      scope.clients.openWindow = async (url) => {
        result = `neu geöffnet: ${url}`;
        return null;
      };
      const [notification] = await scope.registration.getNotifications();
      const event =
        type === 'push'
          ? new scope.PushEvent(type, { data })
          : new scope.NotificationEvent(type, { notification });
      let work: Promise<unknown> | null = null;
      Object.defineProperty(event, 'waitUntil', { value: (promise: Promise<unknown>) => (work = promise) });
      scope.dispatchEvent(event);
      await work;
      return result;
    },
    { type, data: JSON.stringify(message) },
  );
}

test('einschalten, ausprobieren, antippen und wieder ausschalten', async ({ app, person }) => {
  const anna = await person();
  const game = await newGame(anna.request, { testMode: true });
  const ben = await person(phone);
  const device = await connectToService(ben, app);
  await play(ben, await game.join('Ben', { name: 'Blau' }), 'Ben');

  await test.step('ohne Erlaubnis geht es nicht, mit Erlaubnis schon', async () => {
    await button(ben, 'Benachrichtigungen einschalten').click();
    await expect(ben.getByText(/^Ohne deine Erlaubnis geht es nicht\./)).toBeVisible();
    await ben.context().grantPermissions(['notifications']);
    await button(ben, 'Benachrichtigungen einschalten').click();
    await expect(ben.getByText('Benachrichtigungen sind eingeschaltet.')).toBeVisible();
  });

  await test.step('die Probe kommt an, und Antippen führt ins Spiel', async () => {
    await button(ben, 'Probe schicken').click();
    await expect(ben.getByText(/^Die Probe ist unterwegs\./)).toBeVisible();
    expect(device.titles).toEqual(['Es klappt']);
    expect(await deliver(ben, device.messages[0])).toEqual(device.messages);
    expect(await tap(ben)).toBe('nach vorn geholt');
    expect(await shown(ben)).toEqual([]);

    await ben.goto('/');
    await deliver(ben, device.messages[0]);
    expect(await tap(ben)).toBe('nach vorn geholt');
    await expect(ben).toHaveURL('/spiel');
  });

  await test.step('wer das Spiel öffnet, hat die alten Nachrichten vom Tisch', async () => {
    await ben.goto('/');
    await deliver(ben, device.messages[0]);
    await ben.goto('/spiel');
    await expect(ben.getByText('Benachrichtigungen sind eingeschaltet.')).toBeVisible();
    await expect.poll(() => shown(ben)).toEqual([]);
  });

  await test.step('ausgeschaltet ist ausgeschaltet', async () => {
    await play(anna, game.anna, 'Anna');
    await startRound(anna, 'Blau');
    await expect.poll(() => device.titles).toEqual(['Es klappt', 'Die Runde beginnt']);
    await button(ben, 'Menü').click();
    await button(ben, 'Benachrichtigungen').click();
    await button(ben, 'Ausschalten').click();
    await expect(button(ben, 'Benachrichtigungen einschalten')).toBeVisible();
    await button(ben, 'Schließen').click();
    await button(anna, 'Pause').click();
    await expect(ben.getByText('Pause von Anna. Alle Uhren stehen.')).toBeVisible();
    expect(device.titles).toHaveLength(2);
  });

  await test.step('ist die App zu, öffnet Antippen das Spiel', async () => {
    await deliver(ben, device.messages[1]);
    await ben.goto('about:blank');
    expect(await tap(ben)).toBe('neu geöffnet: /spiel');
  });
});

test('Frage, Antwort und Fluch melden sich bei der Gegenseite, ohne ihren Inhalt', async ({ app, person }) => {
  const { anna, ben } = await search(person, {
    station: 'Anger',
    phones: { anna: allowed, ben: allowed },
  });
  const [annas, bens] = [await connectToService(anna, app), await connectToService(ben, app)];
  for (const page of [anna, ben]) {
    await page.reload();
    await button(page, 'Menü').click();
    await button(page, 'Benachrichtigungen').click();
    await button(page, 'Benachrichtigungen einschalten').click();
    await expect(page.getByText('Benachrichtigungen sind eingeschaltet.')).toBeVisible();
    await button(page, 'Schließen').click();
  }

  await goTo(anna, 'Bahnhof');
  await choose(anna, ['Im Umkreis?', /^1\skm/]);
  await button(anna, 'Fragen').click();
  await expect.poll(() => bens.titles).toEqual(['Neue Frage']);
  await answer(ben);
  await expect.poll(() => annas.titles).toEqual(['Neue Antwort']);
  await button(ben, 'Fluch schicken').click();
  await ben.getByLabel('Was müssen die Suchenden tun?').fill('Zählt alle roten Autos');
  await button(ben, 'Abschicken').click();
  await expect.poll(() => annas.titles).toEqual(['Neue Antwort', 'Neuer Fluch']);
  expect(bens.titles).toHaveLength(1);

  for (const message of annas.messages) await deliver(anna, message);
  const screen = JSON.stringify([await shown(anna), app.push.delivered]);
  expect(screen).toContain('Neuer Fluch');
  expect(screen).not.toMatch(/Nein|Anger|Bahnhof|Umkreis|Autos/);

  // Bleibt die App offen, reicht der nächste Handgriff darin, und die Nachrichten sind weg.
  await button(anna, 'Menü').click();
  await expect.poll(() => shown(anna)).toEqual([]);
});
