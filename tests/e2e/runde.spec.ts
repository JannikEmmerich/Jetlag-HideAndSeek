import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/app.ts';
import { deadZone } from '../helpers/dead-zone.ts';
import { button, heading, hideAt } from '../helpers/phones.ts';
import { cameraPhoto } from '../helpers/photo.ts';
import {
  answer,
  choose,
  countdown,
  countedTime,
  dialog,
  goTo,
  historyEntry,
  possible,
  readPreview,
  search,
  type Traffic,
} from '../helpers/round.ts';

/** Ganze Runden auf zwei Handys mit simuliertem GPS, von der Versteckzeit bis zur Rangliste */

/** „1:02:03“ oder „2:03“ in Sekunden */
const seconds = (text: string) => text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);

/** Alles, woran jemand ein Versteck erkennen könnte: Name und Nummer der Haltestelle */
const SECRETS = { Anger: /Anger|"n1"/, Friedhof: /Friedhof|"n3"/ };

function expectNoTraceOf(station: keyof typeof SECRETS, { received }: Traffic): void {
  expect(received.length).toBeGreaterThan(10);
  expect(received.join('\n')).not.toMatch(SECRETS[station]);
}

/** Lässt die Zeit laufen, bis `text` auf dem Handy steht. */
async function fastForward(page: Page, text: string): Promise<void> {
  await button(page, '60×').click();
  await expect(page.getByText(text, { exact: true })).toBeVisible({ timeout: 20_000 });
  await button(page, '1×').click();
}

/** Liest die angehaltene Uhr ab. Bis alle Handys den Endstand zeigen, dauert es einen Moment. */
async function stoppedTime(page: Page): Promise<string> {
  await page.waitForTimeout(600);
  return countedTime(page).innerText();
}

test('zwei Runden bis zum Sieg: Fluch, Endphase, Gefunden, Zeitboni, Rangliste', async ({ person }) => {
  test.slow();
  const { anna, ben, traffic } = await search(person, { station: 'Anger' });

  await test.step('Bens Antwort schließt eine Haltestelle aus', async () => {
    await goTo(anna, 'Bahnhof');
    await choose(anna, ['Im Umkreis?', /^1\skm/]);
    await button(anna, 'Fragen').click();
    expect(await answer(ben)).toBe('Nein');
    await expect(possible(anna)).toHaveText('2 von 3 möglich');
  });

  await test.step('Ben schickt einen Fluch mit Foto und Zeitlimit, Anna hakt ihn ab', async () => {
    await button(ben, 'Fluch schicken').click();
    await ben.getByLabel('Was müssen die Suchenden tun?').fill('Zählt alle roten Autos\nauf dem Platz');
    await ben.getByRole('switch', { name: /^Mit Zeitlimit/ }).click();
    await ben.getByLabel('Zeit in Minuten').fill('7');
    await dialog(ben).getByLabel('Aus der Galerie').setInputFiles({
      name: 'platz.jpg',
      mimeType: 'image/jpeg',
      buffer: await cameraPhoto([8.0101, 49.0102]),
    });
    await expect(ben.getByAltText('Dein Foto')).toBeVisible();
    await button(ben, 'Abschicken').click();

    const curse = anna.locator('.curse');
    await expect(curse).toContainText('Zählt alle roten Autos');
    await expect(curse.getByRole('timer', { name: 'Zeit für den Fluch' })).toHaveText(/^(7:00|6:\d\d)$/);
    await expect(curse.getByAltText('Foto zum Fluch')).toHaveJSProperty('naturalWidth', 800);
    await expect(ben.locator('.curse')).toContainText('Ben, gerade eben');
    // Oben steht, was gilt, auch wenn Anna gerade weiter unten liest. Antippen führt hin.
    const strip = anna.getByRole('button', { name: /^Fluch: Zählt alle roten Autos/ });
    await button(anna, 'Ich bin an einer Haltestelle').scrollIntoViewIfNeeded();
    await expect(curse).not.toBeInViewport();
    await expect(strip).toBeInViewport({ ratio: 1 });
    await strip.click();
    await expect(curse.locator('.curse__text')).toBeInViewport({ ratio: 1 });
    await button(anna, 'Abhaken').click();
    await expect(strip).toBeHidden();
    await ben.getByText('Abgehakt (1)').click();
    await expect(ben.locator('.curse')).toContainText('abgehakt von Anna');
  });

  await test.step('eine aus Versehen gestartete Endphase lässt sich zurücknehmen', async () => {
    await expect(ben.getByText(/^0 von 1 Suchenden sind in eurer Zone\./)).toBeVisible();
    await button(ben, 'Endphase starten').click();
    await expect(dialog(ben).locator('.notice--warning')).toHaveText(
      '0 von 1 Suchenden sind in eurer Zone. Startet nur, wenn ihr sie schon seht.',
    );
    await dialog(ben).getByRole('button', { name: 'Endphase starten' }).click();
    await expect(heading(anna, 'Ihr seid ganz nah')).toBeVisible();
    await button(ben, 'Doch keine Endphase').click();
    await button(ben, 'Zurück zur Suche').click();
    await expect(anna.getByText('Ihr sucht Blau', { exact: true })).toBeVisible();
  });

  await test.step('nur Ben erfährt, dass Anna zu Fuß in seiner Zone unterwegs ist', async () => {
    await goTo(anna, 'Anger');
    await expect(ben.getByText(/^1 von 1 Suchenden ist in eurer Zone\./)).toBeVisible();
    await expect(ben.getByText('Die Suchenden sind da')).toBeHidden();
    // Noch könnte Anna nur durchfahren. Das sagt die App, statt zu warnen.
    await button(ben, 'Endphase starten').click();
    await expect(dialog(ben)).toContainText('weiß die App erst nach 90 Sekunden');
    await expect(dialog(ben).locator('.notice--warning')).toBeHidden();
    await button(ben, 'Abbrechen').click();
    await fastForward(ben, 'Die Suchenden sind da');
    await button(ben, 'Endphase starten').click();
    await dialog(ben).getByRole('button', { name: 'Endphase starten' }).click();
    await expect(heading(ben, 'Bleibt jetzt, wo ihr seid')).toBeVisible();
    await expect(heading(anna, 'Ihr seid ganz nah')).toBeVisible();
    expect(traffic.ben.received.join()).toContain('"approach"');
    expect(traffic.anna.received.join()).not.toContain('"approach"');
  });

  await test.step('Antworten aus der Endphase gelten zusammen, ein Widerspruch fällt auf', async () => {
    const askWithin = async (km: string) => {
      await button(anna, 'Frage stellen').click();
      await dialog(anna).getByRole('button', { name: 'Im Umkreis?' }).click();
      await anna.getByLabel('Anderer Umkreis in km').fill(km);
      await button(anna, 'Weiter').click();
      await button(anna, 'Fragen').click();
    };
    await askWithin('0.2');
    expect(await answer(ben)).toBe('Ja');
    await expect(possible(anna)).toHaveText('1 von 3 möglich');
    await expect(anna.getByText('Hier passen alle Antworten aus der Endphase')).toBeVisible();

    // Beides für sich passt zu Bens Zone. Aber niemand steht zugleich drinnen und draußen.
    await askWithin('0.3');
    expect(await answer(ben, 'Nein')).toBe('Ja');
    await expect(anna.getByText('Die Antworten aus der Endphase widersprechen sich.')).toBeVisible();
    await expect(possible(anna)).toHaveText('1 von 3 möglich');
    // Eine von beiden ist falsch. Welche, kann die App nicht wissen.
    for (const number of [2, 3]) await expect(button(anna, `Frage ${number} ansehen`)).toBeVisible();
    await expect(button(anna, 'Frage 1 ansehen')).toBeHidden();
    await historyEntry(ben, 3).click();
    await button(ben, 'Antwort ändern').click();
    await dialog(ben).getByText('Ja', { exact: true }).click();
    await button(ben, 'Ändern').click();
    await button(ben, 'Schließen').click();
    await expect(anna.getByText('Die Antworten aus der Endphase widersprechen sich.')).toBeHidden();
    await expect(possible(anna)).toHaveText('1 von 3 möglich');

    // Auf der Karte steht immer nur eine Legende.
    const endgame = anna.getByText('Hier passen alle Antworten aus der Endphase');
    await button(anna, 'Ausschlüsse').click();
    await expect(anna.getByText('Hier ist keine Haltestelle mehr möglich')).toBeVisible();
    await expect(endgame).toBeHidden();
    await button(anna, 'Ausschlüsse ausblenden').click();
    await expect(endgame).toBeVisible();
  });

  let found = 0;
  await test.step('„Gefunden“ hält die Uhr an, und Ben muss zustimmen', async () => {
    await button(anna, 'Gefunden').click();
    await expect(ben.getByText('Anna meldet „Gefunden“. Stimmt das?')).toBeVisible();
    const stopped = await stoppedTime(ben);
    await ben.waitForTimeout(1500);
    for (const page of [anna, ben]) await expect(countedTime(page)).toHaveText(stopped);
    await button(ben, 'Stimmt nicht').click();
    // Die Zeit lief die ganze Zeit weiter.
    await expect
      .poll(async () => seconds(await countedTime(ben).innerText()) - seconds(stopped))
      .toBeGreaterThanOrEqual(2);

    await button(anna, 'Gefunden').click();
    await expect(ben.getByText('Anna meldet „Gefunden“. Stimmt das?')).toBeVisible();
    found = seconds(await stoppedTime(ben));
    expectNoTraceOf('Anger', traffic.anna);
    await button(ben, 'Stimmt').click();
  });

  await test.step('erst jetzt sieht Anna die Haltestelle, und Ben trägt die Zeitboni ein', async () => {
    await expect(heading(anna, 'Ergebnis von Runde 1')).toBeVisible();
    await expect(anna.getByText('Gefunden bei Anger.')).toBeVisible();
    await expect(anna.getByText('Blau trägt noch die Zeitboni ein.')).toBeHidden();
    expect(seconds(await anna.locator('.result').innerText())).toBe(found);
    await button(ben, 'Zeitboni eintragen').click();
    await ben.getByLabel('Minuten zusammen').fill('12');
    await button(ben, 'Eintragen').click();
    await expect(anna.getByText(/^Gefunden bei Anger nach .*, dazu 12 Minuten Zeitboni\.$/)).toBeVisible();
    expect(seconds(await anna.locator('.result').innerText())).toBe(found + 12 * 60);
  });

  await test.step('in der nächsten Runde sucht Ben, die Endphase darf ausfallen', async () => {
    await expect(anna.getByLabel('Es versteckt sich').locator('option:checked')).toHaveText('Rot');
    await button(anna, 'Runde starten').click();
    await expect(ben.getByText('Rot versteckt sich')).toBeVisible();
    await hideAt(anna, 'Friedhof');
    await fastForward(ben, 'Ihr sucht Rot');
    await button(anna, 'Gefunden').click();
    await expect(ben.getByText('Anna meldet „Gefunden“. Stimmt das?')).toBeVisible();
    expectNoTraceOf('Friedhof', traffic.ben);
    await button(ben, 'Stimmt').click();
    await expect(ben.getByText('Gefunden bei Friedhof.')).toBeVisible();
  });

  await test.step('Anna beendet das Spiel, Blau hat gewonnen', async () => {
    await expect(ben.locator('.ranking > li')).toHaveText([/^1\.\s*Blau/, /^2\.\s*Rot/]);
    await button(anna, 'Spiel beenden').click();
    await dialog(anna).getByRole('button', { name: 'Spiel beenden' }).click();
    for (const page of [anna, ben]) {
      await expect(heading(page, 'Das Spiel ist zu Ende')).toBeVisible();
      await expect(page.getByText(/^Blau gewinnt mit [\d:]+\.$/)).toBeVisible();
      await expect(page.getByText(/^Es fehlen noch Zeitboni\./)).toBeVisible();
    }
    await button(anna, 'Zeitboni eintragen').click();
    await anna.getByLabel('Minuten zusammen').fill('0');
    await button(anna, 'Eintragen').click();
    await expect(ben.getByText(/^Es fehlen noch Zeitboni\./)).toBeHidden();
    await expect(ben.getByText('Anna startet die Runde.')).toBeHidden();
  });
});

test('auf einem kleinen Handy rückt eine neue Frage ins Bild, auch wenn Ben weiter unten liest', async ({
  person,
}) => {
  const small = { viewport: { width: 375, height: 600 } };
  const { anna, ben } = await search(person, { station: 'Anger', phones: { ben: small } });
  const below = button(ben, 'Ich bin an einer Haltestelle');
  await goTo(anna, 'Bahnhof');
  await below.scrollIntoViewIfNeeded();
  await choose(anna, ['Im Umkreis?', /^1\skm/]);
  await button(anna, 'Fragen').click();
  for (const shown of [countdown(ben), button(ben, 'Antworten'), button(ben, 'Austauschen')]) {
    await expect(shown).toBeInViewport({ ratio: 1 });
  }
  // Wer trotzdem weiterliest, behält die Knöpfe.
  await below.scrollIntoViewIfNeeded();
  await expect(below).toBeInViewport({ ratio: 1 });
  await expect(button(ben, 'Austauschen')).toBeInViewport({ ratio: 1 });
});

test('ein Umzug deckt die alte Haltestelle auf, die neue bleibt geheim', async ({ person }) => {
  const { anna, ben, traffic } = await search(person, { station: 'Anger' });
  await goTo(anna, 'Bahnhof');
  await choose(anna, ['Im Umkreis?', /^1\skm/]);
  await button(anna, 'Fragen').click();
  await answer(ben);
  await expect(possible(anna)).toHaveText('2 von 3 möglich');
  await expect(button(anna, 'Ausschlüsse')).toBeVisible();
  expectNoTraceOf('Anger', traffic.anna);

  await button(ben, 'Umziehen').click();
  await expect(dialog(ben)).toContainText('Die Suchenden erfahren sofort, dass ihr bei Anger wart.');
  await dialog(ben).getByRole('button', { name: 'Umziehen' }).click();
  await expect(anna.getByText('Blau zieht um')).toBeVisible();
  await expect(anna.getByText(/^Blau war bei Anger/)).toBeVisible();
  await expect(button(anna, 'Frage stellen')).toBeHidden();
  for (const page of [anna, ben]) {
    await expect(page.getByRole('timer', { name: 'Restliche Umzugszeit' })).toHaveText(/^(10:00|9:\d\d)$/);
  }

  await ben.getByLabel('Haltestelle suchen').fill('Anger');
  await expect(ben.getByText('Keine Haltestelle gefunden.')).toBeVisible();
  await hideAt(ben, 'Friedhof');
  await fastForward(anna, 'Ihr sucht Blau');
  // Nach dem Umzug zählen die alten Antworten nicht mehr. Nur Anger scheidet aus.
  await expect(possible(anna)).toHaveText('2 von 3 möglich');
  await expect(historyEntry(anna, 1)).toContainText('vor dem Umzug');
  await expect(button(anna, 'Ausschlüsse')).toBeHidden();
  await choose(anna, ['Im Umkreis?', /^8\skm/]);
  expect(await readPreview(anna)).toEqual({ Ja: '2', Nein: '0' });
  await button(anna, 'Schließen').click();
  await expect(ben.locator('.station')).toContainText('Friedhof');
  expectNoTraceOf('Friedhof', traffic.anna);
  // Die zehn Minuten des Umzugs hat der Server nicht mitgezählt.
  expect(seconds(await countedTime(anna).innerText())).toBeLessThan(6 * 60);
});

test('„Gefunden“ aus dem Funkloch zählt ab dem Moment, in dem Anna getippt hat', async ({ app, person }) => {
  test.slow();
  const line = await deadZone(() => app.url);
  const { anna, ben } = await search(person, {
    station: 'Anger',
    phones: { anna: { baseURL: line.url } },
  });
  line.enter();
  await button(anna, 'Gefunden').click();
  const tapped = seconds(await countedTime(anna).innerText());
  await expect(anna.getByText(/^„Gefunden“ geht raus, sobald du wieder Netz hast\./)).toBeVisible({
    timeout: 30_000,
  });
  line.leave();
  await expect(ben.getByText('Anna meldet „Gefunden“. Stimmt das?')).toBeVisible({ timeout: 30_000 });
  expect(Math.abs(seconds(await stoppedTime(ben)) - tapped)).toBeLessThanOrEqual(2);
  await line.close();
});
