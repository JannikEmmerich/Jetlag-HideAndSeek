import type { Page } from '@playwright/test';
import type { Region } from '@app/spiel';
import { expect, logIn, test } from '../helpers/app.ts';
import { tinyRegion } from '../helpers/region.ts';

/** Der Host bessert Haltestellen nach, die in OpenStreetMap falsch eingetragen sind. */

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name });
const dialog = (page: Page) => page.getByRole('dialog');
const rows = (page: Page) => page.getByRole('tabpanel').getByRole('listitem');
const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();

const line = tinyRegion().lines[0];
const stop = (id: string, lon: number, lat: number) => ({ id, lon, lat, lines: [line.id] });

/** So hat der Import früher gespeichert: ein Bahnsteig 21 km daneben, einer ohne Namen, einer doppelt. */
const faulty: Partial<Region> = {
  lines: [{ ...line, variants: [{ ...line.variants[0], stations: ['n1', 'n2', 'n3', 'n4'] }] }],
  stations: [
    { id: 'n1', name: 'Zizenhausen', stops: [stop('n1', 8.05, 49.01), stop('n11', 8.05, 49.2)] },
    { id: 'n2', name: 'Haltestelle ohne Namen', stops: [stop('n2', 8.05, 49.02)] },
    { id: 'n3', name: 'Stadtwerke', stops: [stop('n3', 8.05, 49.03), stop('n33', 8.0502, 49.03)] },
    { id: 'n4', name: 'Stadwerke', stops: [stop('n4', 8.0504, 49.03)] },
  ],
  notes: [
    { kind: 'warning', text: 'Sehr ausgedehnte Haltestellen, bitte prüfen: Zizenhausen (21100 m)' },
    {
      kind: 'warning',
      text: 'Eine Haltestelle hat in OSM keinen Namen. Du findest sie in der Liste unter „Haltestelle ohne Namen“.',
    },
    { kind: 'info', text: 'Stadtteil: Es zählen die kleineren Flächen.' },
  ],
};

async function open(page: Page, changes: Partial<Region>) {
  await logIn(page);
  await page.goto('/');
  await page.getByTestId('gebietsdatei').setInputFiles({
    name: 'gebiet-testdorf.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tinyRegion(changes))),
  });
  await expect(heading(page, 'Testdorf')).toBeVisible();
}

test('aufteilen, benennen, zusammenlegen, bis nichts mehr zu prüfen ist', async ({ page }) => {
  await open(page, faulty);

  await test.step('der Überblick sagt, was auffällt, und nicht mehr, was der Import einmal sagte', async () => {
    const panel = page.getByRole('tabpanel');
    await expect(panel).toContainText(
      'Schau dir diese Haltestellen an: 1 sehr ausgedehnte, 1 ohne Namen und 1 Paar dicht beieinander.',
    );
    await expect(panel).toContainText('Es zählen die kleineren Flächen');
    await expect(panel).not.toContainText('bitte prüfen');
    await expect(panel).not.toContainText('Du findest sie in der Liste');
    await button(page, 'Haltestellen prüfen').click();
    await expect(rows(page)).toHaveText([
      /^Zizenhausen.*21,1\skm ausgedehnt/,
      /^Haltestelle ohne Namen.*kein Name in OSM/,
      /^Stadwerke.*22\sm neben „Stadtwerke“/,
    ]);
  });

  await test.step('den falschen Bahnsteig abtrennen, auch über die Karte', async () => {
    await button(page, /^Zizenhausen/).click();
    await expect(page.getByText('Die Halte liegen bis zu 21,1 km auseinander')).toBeVisible();
    await button(page, 'Aufteilen').click();
    const near = page.getByRole('checkbox', { name: 'Halt 1' });
    const far = page.getByRole('checkbox', { name: 'Halt 2' });
    await expect(far).toBeChecked();
    await expect(near).not.toBeChecked();
    await expect(page.getByText('21,1 km nördlich')).toBeVisible();

    // Die Karte zeigt beide, den nördlichen ganz oben.
    await expect(page.locator('.map canvas')).toBeVisible();
    await page.waitForTimeout(1000);
    const box = (await page.locator('.map').boundingBox())!;
    const tap = async (y: number) => {
      await page.touchscreen.tap(box.x + box.width / 2, box.y + y);
      await page.waitForTimeout(350);
    };
    await tap(32);
    await expect(far).not.toBeChecked();
    await expect(button(page, '0 Halte abtrennen')).toBeDisabled();
    await tap(box.height - 32);
    await expect(near).toBeChecked();
    await button(page, 'Auswahl umkehren').click();
    await expect(far).toBeChecked();
    await expect(near).not.toBeChecked();

    await button(page, '1 Halt abtrennen').click();
    await dialog(page).getByLabel('Name der neuen Haltestelle').fill('Krauchenwies');
    await dialog(page).getByRole('button', { name: 'Abtrennen' }).click();
    await expect(heading(page, 'Krauchenwies geändert')).toBeVisible();
  });

  await test.step('der namenlosen einen Namen geben', async () => {
    await button(page, 'Nächste prüfen (2)').click();
    await expect(heading(page, 'Haltestelle ohne Namen')).toBeVisible();
    await expect(page.getByText('zwischen „Zizenhausen“ und „Stadtwerke“')).toBeVisible();
    await button(page, 'Umbenennen').click();
    await dialog(page).getByLabel('Name der Haltestelle').fill('Marktplatz');
    await dialog(page).getByRole('button', { name: 'Speichern' }).click();
    await expect(heading(page, 'Marktplatz geändert')).toBeVisible();
    await expect(page.getByText('kein Name')).toBeHidden();
  });

  await test.step('die doppelte zusammenlegen', async () => {
    await button(page, 'Nächste prüfen (1)').click();
    await expect(heading(page, 'Stadwerke')).toBeVisible();
    await button(page, 'Mit „Stadtwerke“ zusammenlegen').click();
    // Der Name der größeren ist vorausgewählt.
    await expect(dialog(page).getByRole('radio', { name: 'Stadtwerke' })).toBeChecked();
    await dialog(page).getByRole('button', { name: 'Zusammenlegen' }).click();
    await expect(heading(page, 'Stadtwerke geändert')).toBeVisible();
    await expect(page.getByText('Zusammengefasst aus 3 Bahnsteigen')).toBeVisible();
    await expect(button(page, /Nächste prüfen/)).toBeHidden();
    await button(page, '‹ Zu prüfende Haltestellen').click();
    await expect(page.getByText('Nichts mehr zu prüfen.')).toBeVisible();
  });

  await test.step('nach dem Neuladen ist alles noch so, auch auf der Linie', async () => {
    await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();
    await page.reload();
    await expect(heading(page, 'Haltestellen prüfen')).toBeHidden();
    await tab(page, 'Haltestellen');
    await expect(page.getByText('4 Haltestellen spielen mit.')).toBeVisible();
    await expect(rows(page)).toHaveText([/^Krauchenwies/, /^Marktplatz/, /^Stadtwerke/, /^Zizenhausen/]);
    await tab(page, 'Linien');
    await button(page, /^1/).click();
    await page.getByText('Ohne Angabe von Start und Ziel').click();
    await expect(rows(page)).toHaveText(['Zizenhausen', 'Marktplatz', 'Stadtwerke', 'Krauchenwies']);
  });
});

test('„Passt so“ und Änderungen zurücknehmen', async ({ page }) => {
  await open(page, faulty);
  await button(page, 'Haltestellen prüfen').click();

  await test.step('was der Host für richtig hält, fällt nicht mehr auf', async () => {
    await button(page, /^Zizenhausen/).click();
    await button(page, 'Passt so').click();
    await expect(page.getByText('Als geprüft markiert.')).toBeVisible();
    await expect(page.getByText('Die Halte liegen')).toBeHidden();
    await button(page, '‹ Zu prüfende Haltestellen').click();
    await expect(rows(page)).toHaveText([/^Haltestelle ohne Namen/, /^Stadwerke/]);
    await tab(page, 'Haltestellen');
    await button(page, /^Zizenhausen/).click();
    await button(page, 'Zurücknehmen').click();
    await expect(page.getByText('Die Halte liegen')).toBeVisible();
  });

  await test.step('zusammengelegt mit einer Haltestelle, die auf der Karte angetippt wurde', async () => {
    await button(page, '‹ Alle Haltestellen').click();
    await button(page, /^Stadwerke/).click();
    await button(page, 'Zusammenlegen').click();
    await expect(rows(page).first()).toHaveText(/^Stadtwerke.*22\sm entfernt/);
    await expect(page.locator('.map canvas')).toBeVisible();
    await page.waitForTimeout(1000);
    const box = (await page.locator('.map').boundingBox())!;
    // Die Karte ist auf die eigene Haltestelle gerichtet, die andere liegt gut 20 Pixel westlich.
    await page.touchscreen.tap(box.x + box.width / 2 - 20, box.y + box.height / 2);
    await expect(dialog(page)).toContainText('„Stadwerke“ und „Stadtwerke“, 22 m voneinander entfernt');
    await dialog(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(dialog(page)).toBeHidden();
    await rows(page).first().getByRole('button').click();
    await dialog(page).getByText('Stadwerke', { exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Zusammenlegen' }).click();
    await expect(heading(page, 'Stadwerke geändert')).toBeVisible();
  });

  await test.step('zurückgenommen ist alles wie beim Import', async () => {
    await button(page, 'Änderungen zurücknehmen').click();
    await expect(page.getByText('Nur 22 m entfernt liegt „Stadtwerke“')).toBeVisible();
    await expect(page.getByText('In OpenStreetMap ist hier ein einzelner Halt eingetragen.')).toBeVisible();
    await expect(page.getByText('geändert')).toBeHidden();
    await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('tabpanel')).toContainText(
      '1 sehr ausgedehnte, 1 ohne Namen und 1 Paar dicht beieinander',
    );
  });
});
