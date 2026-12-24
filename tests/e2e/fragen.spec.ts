import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BrowserContextOptions, Page } from '@playwright/test';
import sharp from 'sharp';
import type { GameSize } from '@app/spiel';
import { expect, LAN_HOST, test } from '../helpers/app.ts';
import { deadZone } from '../helpers/dead-zone.ts';
import {
  button,
  heading,
  hideAt,
  newGame,
  onMap,
  play,
  startRound,
  testdorf,
} from '../helpers/phones.ts';
import { cameraPhoto } from '../helpers/photo.ts';

/** Fragen, Antworten und Eingrenzung auf zwei Handys im Testmodus */

const KARLSRUHE = readFileSync(
  fileURLToPath(new URL('../daten/gebiet-karlsruhe.json.gz', import.meta.url)),
);

const dialog = (page: Page) => page.getByRole('dialog');
const countdown = (page: Page) => page.getByRole('timer', { name: 'Zeit für die Antwort' });
const countedTime = (page: Page) => page.getByRole('timer', { name: 'Gezählte Zeit' });
/** „37 von 281 möglich“ */
const possible = (page: Page) => page.getByRole('button', { name: /möglich$/ });
/** Karte mit dem Ergebnis der letzten Frage */
const lastResult = (page: Page) => page.locator('.question-card');
/** Eintrag im Fragenverlauf */
const historyEntry = (page: Page, number: number) =>
  page.getByRole('listitem').getByRole('button', { name: new RegExp(`^Frage ${number},`) });

/** Anteil der Karte, der rosa getönt ist. Ohne Fläche ist die Testkarte leicht grün. */
async function tinted(page: Page): Promise<number> {
  const picture = sharp(await page.locator('.map canvas').screenshot()).removeAlpha().raw();
  const { data, info } = await picture.toBuffer({ resolveWithObject: true });
  let count = 0;
  for (let i = 0; i < data.length; i += 3) {
    if (data[i] > data[i + 1] + 10 && data[i + 2] > data[i + 1]) count++;
  }
  return count / (info.width * info.height);
}

interface Setup {
  region?: Buffer;
  size?: GameSize;
  station: string;
  /** Was der Host im Fenster mit den Einstellungen noch ändert */
  settings?: (anna: Page) => Promise<void>;
  phone?: BrowserContextOptions;
}

/** Bringt beide mitten in die Suchzeit. Anna sucht, Ben hat sich an `station` versteckt. */
async function search(
  person: (options?: BrowserContextOptions) => Promise<Page>,
  { region = testdorf(), size, station, settings, phone }: Setup,
): Promise<{ anna: Page; ben: Page }> {
  const anna = await person();
  const ben = await person(phone);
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
  return { anna, ben };
}

async function goTo(page: Page, station: string): Promise<void> {
  await button(page, 'Ich bin an einer Haltestelle').click();
  await page.getByLabel('An welcher Haltestelle?').fill(station);
  await page.getByRole('button', { name: new RegExp(`^${station}`) }).first().click();
  await expect(page.getByText('Simuliert, gerade eben.')).toBeVisible();
}

/** Läuft in der eigenen Zone woandershin, `x` und `y` in Pixeln ab der Mitte der Karte. */
async function wander(ben: Page, [x, y]: [number, number]): Promise<void> {
  await button(ben, 'Zone').click();
  await ben.waitForTimeout(800);
  const map = ben.locator('.map canvas');
  const { width, height } = (await map.boundingBox())!;
  await map.tap({ position: { x: width / 2 + x, y: height / 2 + y } });
  await button(ben, 'Hierhin gehen').click();
  await expect(ben.getByText(/^Du bist in eurer Zone/)).toBeVisible();
}

/** Sucht die Frage aus, bis zur Bestätigung. `path` sind die Knöpfe, die dahin führen. */
async function choose(anna: Page, path: (string | RegExp)[]): Promise<void> {
  await button(anna, 'Frage stellen').click();
  for (const name of path) await dialog(anna).getByRole('button', { name }).first().click();
  await expect(button(anna, 'Fragen')).toBeEnabled();
}

/** Wie viele Haltestellen die Vorschau je Antwort verspricht */
async function readPreview(anna: Page): Promise<Record<string, string>> {
  await expect(heading(anna, 'So viele Haltestellen blieben möglich')).toBeVisible();
  const rows = await dialog(anna).locator('.facts--numbers > div').all();
  const pairs = rows.map((row) =>
    Promise.all([row.locator('dt').innerText(), row.locator('dd').innerText()]),
  );
  return Object.fromEntries(await Promise.all(pairs));
}

/** Beantwortet die offene Frage und liefert den Vorschlag der App. Ohne `choice` gilt er. */
async function answer(ben: Page, choice?: string): Promise<string> {
  await button(ben, 'Antworten').click();
  const advice = dialog(ben).getByText(/^Vorschlag der App/).locator('strong');
  const suggested = (await advice.innerText()).replace(/[„“]/g, '');
  if (choice) await dialog(ben).getByText(choice, { exact: true }).click();
  await button(ben, 'Antwort abschicken').click();
  await expect(dialog(ben)).toBeHidden();
  return suggested;
}

test('jede Frageart hält, was die Vorschau verspricht, auch wenn Ben zwischendurch umherläuft', async ({ person }) => {
  test.slow();
  const { anna, ben } = await search(person, {
    region: KARLSRUHE,
    size: 'M',
    station: 'Europaplatz',
  });
  const received: string[] = [];
  const sent: string[] = [];
  // Erst nach dem Neuladen hört der Test die Verbindung von Anfang an mit.
  anna.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => received.push(String(payload))),
  );
  ben.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => sent.push(String(payload))),
  );
  for (const page of [anna, ben]) await page.reload();
  await goTo(anna, 'Karlsruhe Hauptbahnhof');
  await expect(onMap(ben, 'Anna')).toBeVisible();
  await expect(possible(anna)).toHaveText('281 von 281 möglich');

  const kinds: { path: (string | RegExp)[]; before?: () => Promise<void> }[] = [
    { path: ['Im Umkreis?', /^2\skm/] },
    { path: ['Gleich oder anders?', /^Linie, in der ihr sitzt/, /^2 /, /→/] },
    { path: ['Gleich oder anders?', /^Krankenhäuser/] },
    { path: ['Gleich oder anders?', /^Stadtteil/] },
    { path: ['Näher dran?', /^Gewässer/] },
    { path: ['Näher dran?', /^Grenze \(Gemeinde\)/] },
    { path: ['Welcher Ort?', /^Museen/] },
    {
      path: ['Wärmer oder kälter?', /^1\skm/],
      async before() {
        await button(anna, 'Frage stellen').click();
        await dialog(anna).getByRole('button', { name: 'Wärmer oder kälter?' }).click();
        await button(anna, 'Startpunkt hier setzen').click();
        await expect(dialog(anna).getByText(/^Noch 1\skm$/)).toBeVisible();
        await button(anna, 'Schließen').click();
        await goTo(anna, 'Tullastraße');
        await expect(onMap(ben, 'Start von Anna')).toBeVisible();
      },
    },
  ];
  const places: [number, number][] = [[50, 30], [-60, 10], [10, -60], [-20, 50]];
  for (const [i, { path, before }] of kinds.entries()) {
    await test.step(path.join(' '), async () => {
      await before?.();
      await choose(anna, path);
      const preview = await readPreview(anna);
      expect(Object.keys(preview).length).toBeGreaterThan(1);
      await button(anna, 'Fragen').click();
      await expect(countdown(anna)).toHaveText(/^[45]:\d\d$/);

      await wander(ben, places[i % places.length]);
      const given = await answer(ben);
      await expect(lastResult(anna)).toContainText(given);
      expect(Object.keys(preview)).toContain(given);
      await expect(possible(anna)).toHaveText(`${preview[given]} von 281 möglich`);
      // Bei einer Frage, die nichts einbringt, stimmt etwas mit der Rechnung nicht.
      await expect(lastResult(ben)).toContainText(/^Eure Antwort: .*Zieht \d Karten und behaltet \d\./);
    });
  }

  await test.step('Bens Haltestelle ist die ganze Zeit möglich geblieben', async () => {
    await possible(anna).click();
    await anna.getByLabel('Name oder Linie suchen').fill('Europaplatz');
    await expect(dialog(anna).getByText('Durch Antworten raus (0)')).toBeVisible();
    await dialog(anna).getByRole('button', { name: /^Europaplatz/ }).first().click();
    await expect(anna.locator('.selection')).toContainText('Europaplatz');
    await expect(anna.locator('.selection')).not.toContainText('Ausgeschlossen');
    await button(anna, 'Auswahl schließen').click();
  });

  await test.step('Verlauf und Fläche auf der Karte', async () => {
    await button(anna, 'Alle 8 Fragen zeigen').click();
    await historyEntry(anna, 5).click();
    await expect(heading(anna, 'Frage 5')).toBeVisible();
    await button(anna, 'Auf der Karte zeigen').click();
    await expect(anna.getByText('Frage 5 schließt das aus')).toBeVisible();
    await expect(onMap(anna, 'Gefragt von hier')).toBeVisible();
    await button(anna, 'Frage 5 ausblenden').click();
    await expect(onMap(anna, 'Gefragt von hier')).toBeHidden();
    await expect.poll(() => tinted(anna)).toBeLessThan(0.01);
  });

  await test.step('Alle Ausschlüsse zusammen auf der Karte, für beide Seiten', async () => {
    for (const page of [anna, ben]) {
      await button(page, 'Ausschlüsse').click();
      await expect(page.getByText('Hier ist keine Haltestelle mehr möglich')).toBeVisible();
      await expect.poll(() => tinted(page)).toBeGreaterThan(0.1);
    }
    // Eine einzelne Frage geht vor, danach ist alles wieder da.
    await historyEntry(anna, 5).click();
    await button(anna, 'Auf der Karte zeigen').click();
    await expect(anna.getByText('Frage 5 schließt das aus')).toBeVisible();
    await expect(button(anna, 'Ausschlüsse')).toHaveAttribute('aria-pressed', 'false');
    await button(anna, 'Frage 5 ausblenden').click();
    await expect(anna.getByText('Hier ist keine Haltestelle mehr möglich')).toBeVisible();
    await button(anna, 'Ausschlüsse ausblenden').click();
    await expect.poll(() => tinted(anna)).toBeLessThan(0.01);
  });

  await test.step('Anna hat nur die Antworten bekommen, nie Haltestelle oder Standort', () => {
    const all = received.join('\n');
    expect(all).toContain('"answer":{"choice":"yes"}');
    expect(all).not.toContain('Europaplatz');
    expect(all).not.toContain('"station"');
    // Mit den Antworten verlässt auch kein Standort Bens Handy.
    const answers = sent.filter((message) => message.includes('"answer"'));
    expect(answers).toHaveLength(kinds.length);
    expect(sent.join('\n')).not.toMatch(/position|49\.\d{3}/);
  });
});

test('ein Foto verlässt das Handy ohne Metadaten, danach schließt Anna von Hand aus', async ({ app, person }) => {
  // Auch im WLAN ohne HTTPS, wo dem Browser einiges fehlt
  const lan = app.url.replace('localhost', LAN_HOST);
  const { anna, ben } = await search(person, { station: 'Anger', phone: { baseURL: lan } });
  await goTo(anna, 'Friedhof');
  await button(anna, 'Frage stellen').click();
  await dialog(anna).getByRole('button', { name: /^Foto/ }).click();
  await anna.getByLabel('Was sollen sie fotografieren?').fill('Der höchste Baum in eurer Nähe');
  await button(anna, 'Weiter').click();
  await button(anna, 'Fragen').click();
  // Für Fotos gibt es mehr Zeit.
  await expect(countdown(ben)).toHaveText(/^(10:00|9:\d\d)$/);

  await button(ben, 'Antworten').click();
  await expect(button(ben, 'Antwort abschicken')).toBeDisabled();
  const upload = ben.waitForRequest(/\/api\/play\/photos\?/);
  await dialog(ben).getByLabel('Aus der Galerie').setInputFiles({
    name: 'IMG_0815.jpg',
    mimeType: 'image/jpeg',
    buffer: await cameraPhoto([8.0101, 49.0102]),
  });
  await expect(ben.getByAltText('Dein Foto')).toBeVisible();
  await button(ben, 'Antwort abschicken').click();
  const onTheWay = await sharp((await upload).postDataBuffer()!).metadata();
  expect(onTheWay.exif).toBeUndefined();
  await expect(lastResult(ben)).toContainText('Zieht 1 Karte.');

  const download = anna.waitForRequest(/\/api\/play\/photos\//);
  await expect(lastResult(anna)).toContainText('Was das ausschließt, entscheidet ihr.');
  await historyEntry(anna, 1).click();
  // Hochkant wie aufgenommen, obwohl die Drehung nur in den Metadaten stand
  const photo = anna.getByAltText('Foto als Antwort');
  await expect(photo).toHaveJSProperty('naturalWidth', 800);
  await expect(photo).toHaveJSProperty('naturalHeight', 1600);
  // Noch einmal geholt, denn Playwright liefert den Inhalt eines `fetch` manchmal leer.
  const request = await download;
  const file = await anna.request.get(request.url(), { headers: await request.allHeaders() });
  expect((await sharp(await file.body()).metadata()).exif).toBeUndefined();
  await button(anna, 'Schließen').click();

  await possible(anna).click();
  await anna.getByLabel('Name oder Linie suchen').fill('20');
  await button(anna, 'Alle 2 Treffer ausschließen').click();
  await expect(dialog(anna).getByText('Von Hand raus (2)')).toBeVisible();
  await anna.getByLabel('Name oder Linie suchen').fill('');
  await dialog(anna).getByText('Von Hand raus (2)').click();
  await dialog(anna).getByRole('listitem').filter({ hasText: 'Bahnhof' }).getByRole('button', { name: 'Zurückholen' }).click();
  await expect(dialog(anna).getByText('Möglich (2)')).toBeVisible();
  await button(anna, 'Schließen').click();
  await expect(possible(anna)).toHaveText('2 von 3 möglich');
});

test('ablehnen, austauschen, falsche Antwort ändern', async ({ person }) => {
  const { anna, ben } = await search(person, { station: 'Anger' });
  await goTo(anna, 'Friedhof');

  await test.step('Abgelehnt: keine Antwort, keine Karten', async () => {
    await choose(anna, ['Im Umkreis?', /^1\skm/]);
    await button(anna, 'Fragen').click();
    await button(ben, 'Ablehnen').click();
    await dialog(ben).getByRole('button', { name: 'Ablehnen' }).click();
    await expect(lastResult(ben)).toContainText('Dafür zieht ihr keine Karten.');
    await expect(lastResult(anna)).toContainText('Abgelehnt');
    await expect(possible(anna)).toHaveText('3 von 3 möglich');
  });

  await test.step('Ausgetauscht: Die App lost eine andere Frage derselben Art aus', async () => {
    await choose(anna, ['Im Umkreis?', /^1\skm Schon gefragt, bringt jetzt 2-mal Karten/]);
    await expect(dialog(anna)).toContainText('Das versteckte Team zieht zweimal 2 Karten und behält jeweils 1.');
    await button(anna, 'Fragen').click();
    await button(ben, 'Austauschen').click();
    await dialog(ben).getByRole('button', { name: 'Austauschen' }).click();
    for (const page of [anna, ben]) {
      await expect(page.getByText(/^Ausgelost anstelle von „1\skm“$/)).toBeVisible();
      await expect(countdown(page)).toHaveText(/^(5:00|4:5\d)$/);
    }
    await expect(historyEntry(anna, 2)).toContainText('Ausgetauscht');
    await answer(ben);
    await expect(countdown(anna)).toBeHidden();
  });

  await test.step('Falsch geantwortet: Beide sehen, was geändert wurde', async () => {
    // Alle Haltestellen liegen im Umkreis. Mit „Nein“ bleibt keine übrig.
    await choose(anna, ['Im Umkreis?', /^80\skm/]);
    await button(anna, 'Fragen').click();
    expect(await answer(ben, 'Nein')).toBe('Ja');
    await expect(possible(anna)).toHaveText('0 von 3 möglich');
    await expect(anna.getByText('Keine Haltestelle passt mehr.')).toBeVisible();
    await button(anna, 'Frage 4 ansehen').click();
    await button(anna, 'Antwort ändern').click();
    await dialog(anna).getByText('Ja', { exact: true }).click();
    await button(anna, 'Ändern').click();
    await expect(dialog(anna)).toContainText('Anna hat „Nein“ in „Ja“ geändert');
    await button(anna, 'Schließen').click();
    await expect(anna.getByText('Keine Haltestelle passt mehr.')).toBeHidden();
    await expect(possible(anna)).not.toHaveText('0 von 3 möglich');
    await expect(historyEntry(ben, 4)).toContainText('geändert');
  });
});

test('eine Antwort aus dem Funkloch geht nicht verloren', async ({ app, person }) => {
  test.slow();
  const line = await deadZone(() => app.url);
  const { anna, ben } = await search(person, {
    station: 'Anger',
    phone: { baseURL: line.url, serviceWorkers: 'allow' },
  });
  await ben.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await goTo(anna, 'Bahnhof');
  await choose(anna, ['Im Umkreis?', /^1\skm/]);
  await button(anna, 'Fragen').click();
  await expect(countdown(ben)).toBeVisible();

  line.enter();
  const { answer: map } = app.map;
  app.map.answer = () => new Promise(() => {});
  expect(await answer(ben)).toBe('Nein');
  const waiting = ben.getByText('Eure Antwort „Nein“ wird verschickt, sobald du wieder Netz hast.');
  await expect(waiting).toBeVisible({ timeout: 30_000 });
  // Die App startet neu, ohne den Server zu erreichen.
  ben.reload().catch(() => {});
  await expect(ben.getByText('Keine Verbindung.')).toBeVisible();
  await expect(waiting).toBeVisible();
  await expect(countdown(anna)).toBeVisible();

  line.leave();
  app.map.answer = map;
  await expect(lastResult(anna)).toContainText('Nein', { timeout: 30_000 });
  await expect(lastResult(ben)).toContainText('Zieht 2 Karten und behaltet 1.');
  await line.close();
});

test('kommt die Antwort zu spät, steht die gezählte Zeit und es gibt keine Karten', async ({ person }) => {
  const { anna, ben } = await search(person, { station: 'Anger' });
  await goTo(anna, 'Bahnhof');
  await choose(anna, ['Im Umkreis?', /^1\skm/]);
  await button(anna, 'Fragen').click();
  await expect(countdown(ben)).toBeVisible();
  await button(anna, '60×').click();
  await expect(countdown(ben)).toHaveText('Zeit um', { timeout: 15_000 });
  await expect(anna.getByText('Die gezählte Zeit steht, bis die Antwort da ist.')).toBeVisible();
  const stopped = await countedTime(anna).innerText();
  await anna.waitForTimeout(1500);
  await expect(countedTime(anna)).toHaveText(stopped);
  await expect(countedTime(ben)).toHaveText(stopped);

  await answer(ben);
  await expect(lastResult(ben)).toContainText('Die Antwort kam zu spät, dafür zieht ihr keine Karten.');
  await expect(countedTime(anna)).not.toHaveText(stopped);
});

test('der Host bestimmt, welche Fragen es gibt und was sie kosten', async ({ person }) => {
  const { anna, ben } = await search(person, {
    station: 'Anger',
    async settings(host) {
      await host.getByRole('switch', { name: /^Vorschau vor jeder Frage/ }).click();
      await host.getByText('verboten', { exact: true }).click();
      await host.getByRole('switch', { name: /^Fragen ablehnen/ }).click();
      await host.locator('summary', { hasText: 'Foto' }).click();
      await host.getByRole('switch', { name: '„Foto“ im Spiel' }).click();
      await host.locator('summary', { hasText: 'Im Umkreis?' }).click();
      const radar = host.locator('.kind', { hasText: '„Im Umkreis?“ im Spiel' });
      await radar.getByLabel('Karten ziehen').fill('7');
      await radar.getByRole('button', { name: /^1\skm/ }).click();
      await radar.getByLabel('Neu, in km').fill('1.5');
      await radar.getByRole('button', { name: 'Hinzufügen' }).click();
      await expect(radar.getByRole('button', { name: /^1,5\skm/ })).toBeVisible();
    },
  });
  await goTo(anna, 'Bahnhof');
  await button(anna, 'Frage stellen').click();
  await expect(dialog(anna).getByRole('button', { name: /^Freie Frage/ })).toBeVisible();
  await expect(dialog(anna).getByRole('button', { name: /^Foto/ })).toBeHidden();
  await dialog(anna).getByRole('button', { name: /^Im Umkreis\?\s*7 ziehen, 1 behalten/ }).click();
  await expect(dialog(anna).getByRole('button', { name: /^1\skm/ })).toBeHidden();
  await dialog(anna).getByRole('button', { name: /^1,5\skm/ }).click();
  await expect(dialog(anna)).toContainText('Das versteckte Team zieht 7 Karten und behält 1.');
  await expect(heading(anna, 'So viele Haltestellen blieben möglich')).toBeHidden();
  await button(anna, 'Fragen').click();

  await expect(button(ben, 'Austauschen')).toBeVisible();
  await expect(button(ben, 'Ablehnen')).toBeHidden();
  await answer(ben);
  await expect(lastResult(ben)).toContainText('Zieht 7 Karten und behaltet 1.');
  await button(anna, 'Frage stellen').click();
  await dialog(anna).getByRole('button', { name: 'Im Umkreis?' }).click();
  await expect(dialog(anna).getByRole('button', { name: /^1,5\skm\s*Schon gefragt$/ })).toBeDisabled();
});
