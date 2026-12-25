import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { COLOURS } from '../../apps/web/src/screens/play/shown/items.ts';
import { expect, LAN_HOST, test } from '../helpers/app.ts';
import { deadZone } from '../helpers/dead-zone.ts';
import { button, heading, onMap, testdorf } from '../helpers/phones.ts';
import { cameraPhoto } from '../helpers/photo.ts';
import {
  answer,
  choose,
  countdown,
  countedTime,
  dialog,
  goTo,
  historyEntry,
  lastResult,
  possible,
  readPreview,
  search,
} from '../helpers/round.ts';

/** Fragen, Antworten und Eingrenzung auf zwei Handys im Testmodus */

const KARLSRUHE = readFileSync(
  fileURLToPath(new URL('../daten/gebiet-karlsruhe.json.gz', import.meta.url)),
);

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

/** Wo auf der Karte etwas in genau dieser Farbe liegt. null: nirgends */
async function findOnMap(page: Page, colour: string): Promise<{ x: number; y: number } | null> {
  const map = page.locator('.map canvas');
  // Die Legende hat dieselben Farben.
  const file = await map.screenshot({ mask: [page.locator('.map__notes')], scale: 'css' });
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const wanted = Buffer.from(colour.slice(1), 'hex');
  const hits: number[] = [];
  for (let i = 0; i < data.length; i += 3) {
    if (wanted.equals(data.subarray(i, i + 3))) hits.push(i / 3);
  }
  if (hits.length === 0) return null;
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  return {
    x: mean(hits.map((i) => i % info.width)),
    y: mean(hits.map((i) => Math.floor(i / info.width))),
  };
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

test('jede Frageart hält, was die Vorschau verspricht, auch wenn Ben zwischendurch umherläuft', async ({ person }) => {
  test.slow();
  const { anna, ben, traffic } = await search(person, {
    region: KARLSRUHE,
    size: 'M',
    station: 'Europaplatz',
  });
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
    const all = traffic.anna.received.join('\n');
    expect(all).toContain('"answer":{"choice":"yes"}');
    expect(all).not.toContain('Europaplatz');
    expect(all).not.toContain('"station"');
    // Mit den Antworten verlässt auch kein Standort Bens Handy.
    const { sent } = traffic.ben;
    const answers = sent.filter((message) => message.includes('"answer"'));
    expect(answers).toHaveLength(kinds.length);
    expect(sent.join('\n')).not.toMatch(/position|49\.\d{3}/);
  });
});

test('stimmt die Vorauswahl nicht, nimmt Anna etwas anderes, und Ben sieht das', async ({ person }) => {
  const { anna, ben } = await search(person, { region: KARLSRUHE, station: 'Europaplatz' });
  await goTo(anna, 'Marktplatz');

  await test.step('Ort: Was näher liegt als die Wahl, zählt für beide nicht', async () => {
    await choose(anna, ['Gleich oder anders?', /^Museen/]);
    const before = await readPreview(anna);
    await expect(dialog(anna)).toContainText('Bei uns: „Museum beim Markt“');
    await button(anna, 'Stimmt das nicht? Ändern').click();
    const preselected = dialog(anna).getByRole('button', { name: /^Museum beim Markt\s*Vorauswahl/ });
    await expect(preselected).toBeVisible();
    await dialog(anna).getByRole('button', { name: /^Karl Drais Museum/ }).click();
    const preview = await readPreview(anna);
    expect(preview).not.toEqual(before);
    const ours = /„Karl Drais Museum“, 410\sm entfernt, von Hand gewählt/;
    const ignored =
      'Bei dieser Frage zählen „Museum beim Markt“ und „Staatliches Museum für Naturkunde“ nicht.';
    await expect(dialog(anna).getByText(ours)).toBeVisible();
    await expect(dialog(anna).getByText(ignored)).toBeVisible();
    await button(anna, 'Fragen').click();

    await expect(ben.getByText(ours)).toBeVisible();
    await expect(ben.getByText(ignored)).toBeVisible();
    const given = await answer(ben);
    await expect(possible(anna)).toHaveText(`${preview[given]} von 281 möglich`);
    await historyEntry(anna, 1).click();
    await expect(dialog(anna).getByText(ignored)).toBeVisible();
    await button(anna, 'Schließen').click();
  });

  await test.step('Stadtteil: Auch der Weg zurück zur Vorauswahl geht', async () => {
    await choose(anna, ['Gleich oder anders?', /^Stadtteil/]);
    for (const [district, byHand] of [['Innenstadt-Ost', true], ['Innenstadt-West', false]] as const) {
      await button(anna, 'Stimmt das nicht? Ändern').click();
      await dialog(anna).getByRole('button', { name: new RegExp(`^${district}`) }).click();
      await expect(dialog(anna).getByText(`Bei uns ist das „${district}“.`)).toBeVisible();
      await expect(dialog(anna).getByText('von Hand gewählt')).toBeVisible({ visible: byHand });
    }
  });
});

test('alles, wonach man fragen kann, lässt sich auf der Karte zeigen', async ({ person }) => {
  // Ohne die Linie 20 liegt der Bahnhof weit genug vom Dorfpark weg.
  const region = testdorf({ linesOff: ['r3/20'] });
  const { anna, ben } = await search(person, { region, station: 'Anger' });
  await goTo(anna, 'Anger');
  const [first] = COLOURS;
  const shown = (page: Page) => page.getByRole('list', { name: 'Eingeblendet' });

  await test.step('zur Wahl steht, was es im Gebiet gibt', async () => {
    await button(anna, 'Orte').click();
    await expect(dialog(anna).getByRole('checkbox')).toHaveCount(4);
    for (const name of ['Alle Orte', 'Parks', 'Gewässer', 'Stadtteil']) {
      await expect(dialog(anna).getByLabel(name, { exact: true })).not.toBeChecked();
    }
    await dialog(anna).getByText('Parks', { exact: true }).click();
    await button(anna, 'Schließen').click();
    await expect(shown(anna)).toHaveText('PParks');
    // Jedes Handy zeigt, was die Person daran sehen möchte.
    await expect(shown(ben)).toBeHidden();
  });

  await test.step('ein Ort sagt beim Antippen, was er ist und wo er liegt', async () => {
    await expect.poll(() => findOnMap(anna, first)).not.toBeNull();
    await anna.locator('.map canvas').tap({ position: (await findOnMap(anna, first))! });
    const card = anna.locator('.selection');
    await expect(card).toContainText('Dorfpark');
    await expect(card).toContainText(/Park, .* von dir entfernt/);
    await expect(card).toContainText('Stadtteil: Oberdorf');
    await button(anna, 'Auswahl schließen').click();
  });

  await test.step('Verläufe, Grenzen und Linien kommen dazu und überstehen das Neuladen', async () => {
    await button(anna, 'Orte').click();
    await dialog(anna).getByText('Alle Orte', { exact: true }).click();
    await dialog(anna).getByText('Stadtteil', { exact: true }).click();
    const line = dialog(anna).getByRole('button', { name: /^1\b/ });
    await line.click();
    await expect(line).toContainText('auf der Karte');
    await button(anna, 'Schließen').click();
    await anna.reload();
    await expect(shown(anna)).toHaveText('PParksGewässerStadtteil1');
    for (const colour of COLOURS.slice(0, 3)) {
      await expect.poll(() => findOnMap(anna, colour)).not.toBeNull();
    }
  });

  await test.step('ein Knopf räumt alles wieder ab', async () => {
    await button(anna, 'Alles wieder ausblenden').click();
    await expect(shown(anna)).toBeHidden();
    await expect.poll(() => findOnMap(anna, first)).toBeNull();
  });

  await test.step('das versteckte Team kann das auch', async () => {
    await button(ben, 'Orte').click();
    await dialog(ben).getByText('Gewässer', { exact: true }).click();
    await button(ben, 'Schließen').click();
    await expect(shown(ben)).toHaveText('Gewässer');
    await button(ben, 'Ganzes Gebiet').click();
    await expect.poll(() => findOnMap(ben, first)).not.toBeNull();
  });
});

test('ein Foto verlässt das Handy ohne Metadaten, danach schließt Anna von Hand aus', async ({ app, person }) => {
  // Auch im WLAN ohne HTTPS, wo dem Browser einiges fehlt
  const lan = app.url.replace('localhost', LAN_HOST);
  const { anna, ben } = await search(person, {
    station: 'Anger',
    phones: { ben: { baseURL: lan } },
  });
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
    phones: { ben: { baseURL: line.url, serviceWorkers: 'allow' } },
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
