import { SHOW_GAME } from './show-game.ts';

/**
 * Meldet worker/sw.ts an. Damit startet die App auch im Funkloch und bekommt Push-Nachrichten.
 * Das geht nur über HTTPS oder auf „localhost“. null: Hier gibt es ihn nicht.
 */
export const serviceWorker: Promise<ServiceWorkerRegistration | null> =
  import.meta.env.PROD && 'serviceWorker' in navigator
    ? register()
    : Promise.resolve(null);

async function register(): Promise<ServiceWorkerRegistration | null> {
  try {
    await navigator.serviceWorker.register('/sw.js');
    return await navigator.serviceWorker.ready;
  } catch (error) {
    console.error(error);
    return null;
  }
}

/** Ruft `show`, wenn eine angetippte Benachrichtigung dieses Fenster nach vorn holt. */
export function onNotificationTap(show: () => void): () => void {
  if (!('serviceWorker' in navigator)) return () => {};
  const { serviceWorker: container } = navigator;
  const listen = ({ data }: MessageEvent) => {
    if (data === SHOW_GAME) show();
  };
  container.addEventListener('message', listen);
  return () => container.removeEventListener('message', listen);
}
