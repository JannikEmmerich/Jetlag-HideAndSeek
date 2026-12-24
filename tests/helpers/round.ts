import type { BrowserContextOptions, Page } from '@playwright/test';
import type { GameSize } from '@app/spiel';
import { expect } from './app.ts';
import { button, heading, hideAt, newGame, play, startRound, testdorf } from './phones.ts';

/** Handgriffe in einer laufenden Runde im Testmodus. Anna sucht, Ben versteckt sich. */

export const dialog = (page: Page) => page.getByRole('dialog');
export const countdown = (page: Page) => page.getByRole('timer', { name: 'Zeit für die Antwort' });
export const countedTime = (page: Page) => page.getByRole('timer', { name: 'Gezählte Zeit' });
/** „37 von 281 möglich“ */
export const possible = (page: Page) => page.getByRole('button', { name: /möglich$/ });
/** Karte mit dem Ergebnis der letzten Frage */
export const lastResult = (page: Page) => page.locator('.question-card');
/** Eintrag im Fragenverlauf */
export const historyEntry = (page: Page, number: number) =>
  page.getByRole('listitem').getByRole('button', { name: new RegExp(`^Frage ${number},`) });

export interface Setup {
  region?: Buffer;
  size?: GameSize;
  station: string;
  /** Was der Host im Fenster mit den Einstellungen noch ändert */
  settings?: (anna: Page) => Promise<void>;
  /** Besonderheiten der beiden Handys, zum Beispiel ein Funkloch */
  phones?: { anna?: BrowserContextOptions; ben?: BrowserContextOptions };
}

/** Was über die offene Verbindung eines Handys ging, von Anfang an */
export interface Traffic {
  received: string[];
  sent: string[];
}

/** Bringt beide mitten in die Suchzeit. Anna sucht, Ben hat sich an `station` versteckt. */
export async function search(
  person: (options?: BrowserContextOptions) => Promise<Page>,
  { region = testdorf(), size, station, settings, phones }: Setup,
): Promise<{ anna: Page; ben: Page; traffic: { anna: Traffic; ben: Traffic } }> {
  const anna = await person(phones?.anna);
  const ben = await person(phones?.ben);
  const traffic = { anna: listen(anna), ben: listen(ben) };
  const game = await newGame(anna.request, { testMode: true, region, size });
  await play(anna, game.anna, 'Anna');
  await play(ben, await game.join('Ben', { name: 'Blau' }), 'Ben');
  await button(anna, 'Einstellungen ändern').click();
  await anna.getByLabel('Versteckzeit in Minuten').fill('1');
  await settings?.(anna);
  await button(anna, 'Übernehmen').click();
  await expect(anna.getByText('1 min', { exact: true })).toBeVisible();
  // Der Knopf darf nicht aus dem Bild rutschen, auch nicht bei einem langen Gebietsnamen.
  await expect(button(anna, 'Runde starten')).toBeInViewport({ ratio: 1 });
  await startRound(anna, 'Blau');
  await hideAt(ben, station);
  for (const page of [anna, ben]) await page.getByText('sofort', { exact: true }).click();
  await button(anna, '60×').click();
  await expect(anna.getByText('Ihr sucht Blau')).toBeVisible();
  await button(anna, '1×').click();
  await expect(countedTime(ben)).toBeVisible();
  await goTo(ben, station);
  return { anna, ben, traffic };
}

function listen(page: Page): Traffic {
  const traffic: Traffic = { received: [], sent: [] };
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => traffic.received.push(String(payload)));
    socket.on('framesent', ({ payload }) => traffic.sent.push(String(payload)));
  });
  return traffic;
}

export async function goTo(page: Page, station: string): Promise<void> {
  await button(page, 'Ich bin an einer Haltestelle').click();
  await page.getByLabel('An welcher Haltestelle?').fill(station);
  await page.getByRole('button', { name: new RegExp(`^${station}`) }).first().click();
  await expect(page.getByText('Simuliert, gerade eben.')).toBeVisible();
}

/** Sucht die Frage aus, bis zur Bestätigung. `path` sind die Knöpfe, die dahin führen. */
export async function choose(anna: Page, path: (string | RegExp)[]): Promise<void> {
  await button(anna, 'Frage stellen').click();
  for (const name of path) await dialog(anna).getByRole('button', { name }).first().click();
  await expect(button(anna, 'Fragen')).toBeEnabled();
}

/** Wie viele Haltestellen die Vorschau je Antwort verspricht */
export async function readPreview(anna: Page): Promise<Record<string, string>> {
  await expect(heading(anna, 'So viele Haltestellen blieben möglich')).toBeVisible();
  const rows = await dialog(anna).locator('.facts--numbers > div').all();
  const pairs = rows.map((row) =>
    Promise.all([row.locator('dt').innerText(), row.locator('dd').innerText()]),
  );
  return Object.fromEntries(await Promise.all(pairs));
}

/** Beantwortet die offene Frage und liefert den Vorschlag der App. Ohne `choice` gilt er. */
export async function answer(ben: Page, choice?: string): Promise<string> {
  await button(ben, 'Antworten').click();
  const advice = dialog(ben).getByText(/^Vorschlag der App/).locator('strong');
  const suggested = (await advice.innerText()).replace(/[„“]/g, '');
  if (choice) await dialog(ben).getByText(choice, { exact: true }).click();
  await button(ben, 'Antwort abschicken').click();
  await expect(dialog(ben)).toBeHidden();
  return suggested;
}
