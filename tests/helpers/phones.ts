import type { APIRequestContext, Page } from '@playwright/test';
import {
  defaultEdits,
  type GameSize,
  type JoinResult,
  type LonLat,
  type Region,
  type RegionEdits,
  type RegionSummary,
  type TeamChoice,
} from '@app/spiel';
import { expect, PASSWORD } from './app.ts';
import { tinyRegion } from './region.ts';

/** Handgriffe für Spiele mit mehreren Handys. Jedes ist ein eigener Browser mit eigenem Speicher. */

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true });
/** Name einer anderen Person auf der Karte */
export const onMap = (page: Page, name: string) =>
  page.locator('.marker__name', { hasText: name });

async function post<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(path, { data });
  if (!response.ok()) throw new Error(`${path}: ${await response.text()}`);
  return (await response.json()) as T;
}

/** Testdorf mit den Haltestellen Anger, Bahnhof und Friedhof, `edits` ändert der Host daran. */
export function testdorf(edits: Partial<RegionEdits> = {}): Buffer {
  const region: Region = tinyRegion({ selectedModes: ['tram', 'bus'] });
  region.edits = { ...defaultEdits(region), ...edits };
  return Buffer.from(JSON.stringify(region));
}

export async function addRegion(request: APIRequestContext, file = testdorf()): Promise<string> {
  const response = await request.post('/api/regions', {
    headers: { 'Content-Type': 'application/octet-stream' },
    data: file,
  });
  return ((await response.json()) as RegionSummary).id;
}

/** Legt ohne Oberfläche ein Spiel an. Anna ist Host und im Team Rot. */
export async function newGame(
  request: APIRequestContext,
  { testMode = false, region = testdorf(), size = 'S' as GameSize } = {},
) {
  await post(request, '/api/login', { password: PASSWORD });
  const { code, key } = await post<JoinResult & { code: string }>(request, '/api/games', {
    region: await addRegion(request, region),
    size,
    testMode,
    name: 'Anna',
    team: 'Rot',
  });
  await post(request, '/api/logout', {});
  const join = async (name: string, team: TeamChoice) =>
    (await post<JoinResult>(request, '/api/join', { code, name, team })).key;
  return { code, anna: key, join };
}

/** Öffnet einen persönlichen Link auf einem Gerät, das ihn noch nicht kennt. */
export async function play(page: Page, key: string, name: string): Promise<Page> {
  await page.goto(`/start/${key}`);
  await button(page, `Ja, als ${name} weiterspielen`).click();
  await expect(button(page, 'Menü')).toBeVisible();
  return page;
}

export async function startRound(anna: Page, team: string): Promise<void> {
  await anna.getByLabel('Es versteckt sich').selectOption({ label: team });
  await button(anna, 'Runde starten').click();
  await expect(anna.getByText(`${team} versteckt sich`)).toBeVisible();
}

export async function hideAt(page: Page, station: string): Promise<void> {
  await page.getByLabel('Haltestelle suchen').fill(station);
  await page.getByRole('button', { name: new RegExp(`^${station}`) }).click();
  await button(page, 'Hier verstecken').click();
  await expect(heading(page, 'Eure Haltestelle')).toBeVisible();
  await expect(page.locator('.station')).toContainText(station);
}

export const gps = ([longitude, latitude]: LonLat) => ({
  permissions: ['geolocation'],
  geolocation: { longitude, latitude, accuracy: 20 },
});
