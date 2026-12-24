import type { PushMessage } from '@app/spiel';
import { SHOW_GAME } from '../src/lib/show-game.ts';

/**
 * Startet die App auch im Funkloch und zeigt Push-Nachrichten an. Der Browser führt diese
 * Datei neben der Seite aus, aber nur über HTTPS oder auf „localhost“. Gespeichert werden nur
 * die Dateien der App. Um den Spielstand kümmert sich die Seite selbst.
 */

declare const self: ServiceWorkerGlobalScope;

// Beides trägt scripts/build.mjs ein. Die Version ändert sich mit jeder Datei.
declare const APP_FILES: string[];
declare const APP_VERSION: string;

const PREFIX = 'app-';
const CACHE = PREFIX + APP_VERSION;
const START_PAGE = '/';
/** Im Funkloch kommt oft minutenlang kein Fehler. So lange darf die Seite brauchen. */
const PAGE_TIMEOUT_MS = 3_000;

self.addEventListener('install', (event) => {
  event.waitUntil(install());
});

async function install(): Promise<void> {
  const cache = await caches.open(CACHE);
  await cache.addAll([START_PAGE, ...APP_FILES]);
  // Sonst bliebe die alte Fassung zuständig, bis alle Fenster der App zu sind. Mit neuen
  // Push-Nachrichten könnte sie womöglich nichts anfangen.
  await self.skipWaiting();
}

self.addEventListener('activate', (event) => {
  event.waitUntil(removeOldVersions());
});

/** Die vorige Fassung bleibt noch liegen, falls ein offenes Fenster Teile davon nachlädt. */
async function removeOldVersions(): Promise<void> {
  const names = await caches.keys();
  const old = names.filter((name) => name.startsWith(PREFIX) && name !== CACHE);
  await Promise.all(old.slice(0, -1).map((name) => caches.delete(name)));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (APP_FILES.includes(pathname) || pathname.startsWith('/assets/')) {
    event.respondWith(appFile(request));
  }
});

/**
 * Seiten kommen möglichst vom Server: So ist die App aktuell, und auf dem iPhone kennt
 * die Seite ihre persönliche Startadresse.
 */
async function page(request: Request): Promise<Response> {
  const fromServer = fetch(request);
  const inTime = await Promise.race([
    fromServer.catch(() => null),
    new Promise<null>((resolve) => setTimeout(resolve, PAGE_TIMEOUT_MS, null)),
  ]);
  // Ein Proxy ohne Server dahinter antwortet mit einem Fehler. Dann hilft der Speicher.
  if (inTime && inTime.status < 500) return inTime;
  return (await caches.match(START_PAGE, { cacheName: CACHE })) ?? fromServer;
}

async function appFile(request: Request): Promise<Response> {
  const own = await caches.match(request.url, { cacheName: CACHE });
  return own ?? (await caches.match(request.url)) ?? fetch(request);
}

self.addEventListener('push', (event) => {
  // Safari entzieht die Erlaubnis, wenn auf eine Nachricht einmal keine Anzeige folgt. Deshalb
  // erscheint immer eine, auch wenn die App gerade offen ist oder der Inhalt nicht lesbar war.
  const { title, body, tag } = read(event.data);
  const look = { body, tag, renotify: true, icon: '/icon-192.png', lang: 'de' };
  event.waitUntil(self.registration.showNotification(title, look));
});

function read(data: PushMessageData | null): PushMessage {
  try {
    return data!.json() as PushMessage;
  } catch {
    return { title: 'Neues im Spiel', body: 'Schau in die App.', tag: 'neu' };
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openGame());
});

async function openGame(): Promise<void> {
  // Das zuletzt benutzte Fenster kommt zuerst. Was es gerade zeigt, weiß nur die Seite selbst.
  const [recent] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  recent?.postMessage(SHOW_GAME);
  await (recent ? recent.focus() : self.clients.openWindow('/spiel'));
}
