import type { AccessInfo } from '@app/spiel';
import { api, ApiError } from '../lib/api.ts';
import { deviceStorage, readJson, windowStorage, writeJson } from '../lib/storage.ts';
import { forgetStored } from './connection.ts';

/**
 * Zugänge zu Spielen auf diesem Gerät. Ein Zugang ist ein geheimer Schlüssel. Wer ihn
 * hat, spielt als diese Person, ein Konto gibt es nicht. Name, Code und Gebiet stehen
 * dabei, damit sich mehrere Spiele unterscheiden lassen.
 */
export interface Access extends AccessInfo {
  key: string;
  /** Das Spiel ist weg. Der Eintrag bleibt, damit die Startadresse ihn nicht zurückholt. */
  gone?: boolean;
}

const LIST = 'zugaenge';
const CURRENT = 'zugang';
const LAST_NAME = 'name';
const MAX_ENTRIES = 20;

const readAll = () => readJson<Access[]>(deviceStorage, LIST, []);

function update(key: string, changes: Partial<Access>): void {
  const all = readAll();
  const known = all.find((a) => a.key === key) ?? { key, name: '', code: '', region: '' };
  const others = all.filter((a) => a.key !== key);
  writeJson(deviceStorage, LIST, [{ ...known, ...changes }, ...others].slice(0, MAX_ENTRIES));
}

export function listAccess(): Access[] {
  return readAll().filter((access) => !access.gone);
}

/** War dieser Schlüssel schon einmal auf diesem Gerät? */
export function isKnown(key: string): boolean {
  return readAll().some((access) => access.key === key);
}

/** Der Zugang dieses Fensters. Zwei Fenster können zwei verschiedene Personen sein. */
export function currentKey(): string | null {
  const key = windowStorage.getItem(CURRENT) ?? deviceStorage.getItem(CURRENT);
  return key !== null && listAccess().some((access) => access.key === key) ? key : null;
}

/** Spielt ab jetzt mit diesem Zugang. */
export function switchAccess(key: string): void {
  update(key, { gone: false });
  windowStorage.setItem(CURRENT, key);
  deviceStorage.setItem(CURRENT, key);
}

/**
 * Öffnet einen Schlüssel aus der Startadresse. Die App auf dem Home-Bildschirm beginnt
 * immer mit derselben Adresse. Ein Spiel, das später dazukam, geht deshalb vor.
 */
export function openStartKey(key: string): void {
  if (!isKnown(key) || currentKey() === null) switchAccess(key);
}

/**
 * Beginnt nach dem Beitritt zu spielen. Die Seite lädt dafür neu, denn auf dem iPhone
 * merkt sich „Zum Home-Bildschirm“ die Startadresse, die der Server ihr mitgibt.
 */
export function enterGame(key: string, details: AccessInfo): void {
  deviceStorage.setItem(LAST_NAME, details.name);
  describeAccess(key, details);
  switchAccess(key);
  // Die Zurück-Taste soll nicht noch einmal zum Beitritt führen.
  window.location.replace(`/start/${key}`);
}

/** Name aus dem letzten Spiel, als Vorschlag */
export function lastName(): string {
  return deviceStorage.getItem(LAST_NAME) ?? '';
}

export function describeAccess(key: string, details: AccessInfo): void {
  update(key, details);
}

export function forgetAccess(key: string): void {
  update(key, { gone: true });
  forgetStored(deviceStorage, key);
}

/** Vergisst die Spiele, die es auf dem Server nicht mehr gibt. Im Funkloch bleiben alle stehen. */
export async function forgetDeleted(): Promise<void> {
  const check = ({ key }: Access) =>
    api.access(key).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 403) forgetAccess(key);
    });
  await Promise.all(listAccess().map(check));
}
