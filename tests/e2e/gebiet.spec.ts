import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { APP_NAME, type Region } from '@app/spiel';
import { expect, logIn, PASSWORD, test } from '../helpers/app.ts';
import { EXTRACT } from '../helpers/job.ts';
import { tinyRegion } from '../helpers/region.ts';

/** Der Host legt ein Spielgebiet an und prüft es. Alles über das, was auf dem Bildschirm steht. */

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();
const saved = (page: Page) => expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();

/** Sucht einen Ort und tippt den ersten passenden Treffer an. */
async function search(page: Page, query: string, hit: RegExp) {
  await page.getByLabel('Stadt, Landkreis oder Land').fill(query);
  await button(page, 'Suchen').click();
  await page.getByRole('list', { name: 'Treffer' }).getByRole('button', { name: hit }).click();
}

/** Sucht „Karlsruhe“, nimmt den Treffer mit Fläche und wählt Tram und Bus. */
async function chooseCentre(page: Page) {
  await page.goto('/gebiete/neu');
  await search(page, 'Karlsruhe', /Karlsruhe Mitte/);
  await expect(page.getByLabel('Name des Gebiets')).toHaveValue('Karlsruhe Mitte');
  await page.getByText('Tram und Stadtbahn', { exact: true }).click();
  await page.getByText('Bus', { exact: true }).click();
}

async function importExtract(page: Page) {
  await page.getByRole('combobox', { name: /^Quelle/ }).selectOption('karlsruhe.osm.pbf');
  await button(page, 'Import starten').click();
  await expect(page.getByRole('tab', { name: 'Überblick' })).toBeVisible({ timeout: 20_000 });
}

/** Lädt eine kleine erfundene Gebietsdatei hoch und öffnet sie. */
async function openTinyRegion(page: Page, changes: Partial<Region> = {}) {
  await page.goto('/');
  await page.getByTestId('gebietsdatei').setInputFiles({
    name: 'gebiet-testdorf.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tinyRegion(changes))),
  });
  await expect(page.getByRole('heading', { name: 'Testdorf' })).toBeVisible();
}

test('vom Passwort bis zum geprüften Gebiet', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: APP_NAME })).toBeVisible();
  await page.getByRole('link', { name: 'Als Host anmelden' }).click();
  await page.getByLabel('Passwort').fill('falsch');
  await button(page, 'Anmelden').click();
  await expect(page.getByRole('alert')).toHaveText('Das Passwort stimmt nicht.');
  await page.getByLabel('Passwort').fill(PASSWORD);
  await button(page, 'Anmelden').click();
  await page.getByRole('link', { name: 'Neues Gebiet' }).click();

  await test.step('ein Treffer ohne Fläche reicht nicht', async () => {
    await page.getByLabel('Stadt, Landkreis oder Land').fill('Karlsruhe');
    await button(page, 'Suchen').click();
    await page.getByRole('button', { name: /Punkt ohne Fläche/ }).click();
    await expect(page.getByText('Für „Karlsruhe“ ist in OpenStreetMap keine Fläche')).toBeVisible();
    await button(page, 'Import starten').click();
    await expect(page.getByRole('alert')).toContainText('Wähle zuerst ein Gebiet');
  });

  await test.step('bei einem zu großen Treffer steht da, woran es liegt', async () => {
    await search(page, 'Frankreich', /Frankreich/);
    await expect(
      page.getByText(/„Frankreich“ geht nicht als Spielgebiet\. .* höchstens 400\.000 km²\./),
    ).toBeVisible();
    await expect(page.getByText('keine Fläche eingetragen')).toBeHidden();
  });

  await chooseCentre(page);
  await expect(page.getByText('Die Fläche auf der Karte ist 8,1 km² groß.')).toBeVisible();
  await importExtract(page);
  await expect(page.locator('dd').first()).toHaveText('38');

  await test.step('Name, Stadtteil und Linien einer Haltestelle', async () => {
    await tab(page, 'Haltestellen');
    await page.getByLabel('Haltestelle suchen').fill('kronenpl');
    await page.getByRole('button', { name: /^Kronenplatz/ }).click();
    await expect(page.getByRole('heading', { name: 'Kronenplatz' })).toBeVisible();
    await expect(page.getByText('Stadtteil: Innenstadt-Ost')).toBeVisible();
    await expect(page.getByText(/Zusammengefasst aus \d+ Bahnsteigen/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'S2' })).toBeVisible();
  });

  await test.step('ein Tipp auf die Karte öffnet dieselbe Haltestelle', async () => {
    // Die Karte ist noch auf sie zentriert.
    await button(page, '‹ Alle Haltestellen').click();
    await expect(page.getByRole('heading', { name: 'Kronenplatz' })).toBeHidden();
    await page.waitForTimeout(800);
    await page.locator('.map canvas').tap();
    await expect(page.getByRole('heading', { name: 'Kronenplatz' })).toBeVisible();
  });

  await test.step('eine Haltestelle und einen Ort streichen', async () => {
    await page.getByRole('switch', { name: 'Spielt mit' }).click();
    await saved(page);
    await tab(page, 'Orte');
    await page.getByRole('button', { name: /^Museen/ }).click();
    await page.getByRole('switch').first().click();
    await saved(page);
    await tab(page, 'Überblick');
    await expect(page.locator('dd').first()).toHaveText('37');
  });

  await test.step('nach dem Neuladen ist alles noch da', async () => {
    await page.reload();
    await expect(page.locator('dd').first()).toHaveText('37');
    await tab(page, 'Haltestellen');
    await expect(page.getByRole('switch', { name: 'Kronenplatz spielt mit' })).not.toBeChecked();
    await tab(page, 'Orte');
    await page.getByRole('button', { name: /^Museen/ }).click();
    await expect(page.getByRole('switch').first()).not.toBeChecked();
  });

  await page.getByRole('link', { name: 'Zurück' }).click();
  await expect(page.getByRole('link', { name: /Karlsruhe Mitte 37 Haltestellen/ })).toBeVisible();
});

test('über Overpass, mit eigener Auswahl an Ortstypen und Grenzen', async ({ page, app }) => {
  await logIn(page);
  await chooseCentre(page);
  await page.getByText('Ortstypen und Grenzen ändern').click();
  const types = page.getByRole('group', { name: 'Ortstypen' }).getByRole('switch');
  const wanted = ['Parks', 'Bibliotheken', 'Museen', 'Golfplätze', 'Aquarien', 'Gewässer'];
  for (const type of await types.all()) {
    const label = await type.locator('xpath=..').innerText();
    if (!wanted.includes(label)) await type.click();
  }
  for (const level of ['Bundesland', 'Regierungsbezirk']) {
    await page.getByRole('switch', { name: `${level} laden` }).click();
  }
  await button(page, 'Import starten').click();

  await expect(page.locator('dd').first()).toHaveText('38', { timeout: 20_000 });
  expect(app.overpass.requests).not.toEqual([]);
  await tab(page, 'Grenzen');
  await expect(page.getByText('Stadtteil', { exact: true })).toBeVisible();
  await expect(page.getByText('Bundesland', { exact: true })).toBeHidden();
  await tab(page, 'Orte');
  await page.getByRole('button', { name: /^Aquarien 0 im Gebiet/ }).click();
  await expect(page.getByText(/von keinem Punkt im Gebiet weiter als \d+/)).toBeVisible();
});

test('mit dem Skript auf dem eigenen Rechner', async ({ page, app }, info) => {
  await logIn(page);
  await chooseCentre(page);
  await page.getByText('Lieber auf meinem Rechner laden').click();
  const download = async (action: () => Promise<void>) => {
    const [file] = await Promise.all([page.waitForEvent('download'), action()]);
    await file.saveAs(info.outputPath(file.suggestedFilename()));
    return file.suggestedFilename();
  };
  const script = await download(() => page.getByRole('link', { name: 'Skript' }).click());
  const job = await download(() => button(page, 'Auftrag').click());

  // Der Befehl steht so auf der Seite.
  const command = `node ${script} ${job}`;
  await expect(page.getByText(command, { exact: true })).toBeVisible();
  await page.getByText('Mit OSM-Auszug statt Overpass').click();
  await expect(page.getByText(`${command} --auszug DATEI.osm.pbf`)).toBeVisible();
  const output = execFileSync(process.execPath, [script, job, '--auszug', EXTRACT], {
    cwd: info.outputDir,
    encoding: 'utf8',
  });
  const result = /hoch: (\S+)/.exec(output)![1];

  await page.getByTestId('gebietsdatei').setInputFiles(info.outputPath(result));
  await expect(page.getByRole('heading', { name: 'Karlsruhe Mitte' })).toBeVisible();
  await expect(page.locator('dd').first()).toHaveText('38');
  expect(app.overpass.requests).toEqual([]);
});

test('sichern, umbenennen, löschen und wieder hochladen', async ({ page }) => {
  await logIn(page);
  await openTinyRegion(page);
  await tab(page, 'Linien');
  // Der Bus ist hier anfangs aus.
  await page.getByRole('switch', { name: /^Bus/ }).click();
  await saved(page);
  await tab(page, 'Überblick');

  await button(page, 'Umbenennen').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name des Gebiets').fill('Übungsdorf');
  await dialog.getByRole('button', { name: 'Umbenennen' }).click();
  await expect(page.getByRole('heading', { name: 'Übungsdorf' })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Gebietsdatei sichern' }).click(),
  ]);
  const name = download.suggestedFilename();
  expect(name).toBe('gebiet-uebungsdorf.json.gz');
  const buffer = readFileSync(await download.path());
  const region = JSON.parse(gunzipSync(buffer).toString('utf8')) as Region;
  expect(region.name).toBe('Übungsdorf');
  expect(region.edits!.modes).toEqual(['tram', 'bus']);

  await button(page, 'Gebiet löschen').click();
  await dialog.getByRole('button', { name: 'Behalten' }).click();
  await button(page, 'Gebiet löschen').click();
  await dialog.getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('Noch ist keins da.')).toBeVisible();

  await page.getByTestId('gebietsdatei').setInputFiles({ name, mimeType: 'application/gzip', buffer });
  await expect(page.getByRole('heading', { name: 'Übungsdorf' })).toBeVisible();
  await tab(page, 'Linien');
  await expect(page.getByRole('switch', { name: /^Bus/ })).toBeChecked();
});

test('Orte im Umland lassen sich für alle Fragen abschalten', async ({ page }) => {
  // So sieht ein Auszug aus, der genau am Rand des Gebiets endet.
  const placeTypes = tinyRegion().placeTypes.map((type) => ({ ...type, complete: false }));
  await logIn(page);
  await openTinyRegion(page, { placeTypes });
  const incomplete = page.getByText('könnte ein näherer Ort fehlen');
  const entry = (name: string) => page.getByRole('switch', { name: `${name} spielt mit` });
  const open = async (type: string) => {
    await tab(page, 'Orte');
    await page.getByRole('button', { name: new RegExp(`^${type}`) }).click();
    await expect(page.getByRole('heading', { name: type })).toBeVisible();
  };

  await tab(page, 'Orte');
  await expect(page.getByRole('button', { name: 'Parks 1 im Gebiet, 1 im Umland' })).toBeVisible();
  await open('Parks');
  await expect(incomplete).toBeVisible();
  await expect(entry('Waldpark')).toBeVisible();
  await open('Gewässer');
  await expect(entry('Fluss')).toBeVisible();

  await tab(page, 'Orte');
  await page.getByRole('switch', { name: 'Orte im Umland zählen mit' }).click();
  await saved(page);
  await expect(page.getByRole('button', { name: 'Parks 1 im Gebiet', exact: true })).toBeVisible();
  for (const [type, inside, outside] of [
    ['Parks', 'Dorfpark', 'Waldpark'],
    ['Gewässer', 'Bach', 'Fluss'],
  ]) {
    await open(type);
    await expect(entry(inside)).toBeVisible();
    await expect(entry(outside)).toBeHidden();
    await expect(incomplete).toBeHidden();
  }
});

test('eine falsche Datei wird erklärt', async ({ page }) => {
  await logIn(page);
  await page.goto('/');
  await page.getByTestId('gebietsdatei').setInputFiles({
    name: 'urlaub.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  });
  await expect(page.getByRole('alert')).toContainText('Das ist keine Gebietsdatei.');
});

test('mehrere Orte ergeben zusammen ein Gebiet', async ({ page }) => {
  await logIn(page);
  await chooseCentre(page);
  const parts = page.getByRole('list', { name: 'Teile des Gebiets' }).getByRole('listitem');
  const name = page.getByLabel('Name des Gebiets');
  await expect(parts).toHaveText(/Karlsruhe Mitte8,1\skm²/);

  await test.step('der Name nennt alle Orte, bis man ihn selbst ändert', async () => {
    await search(page, 'Pforzheim', /Pforzheim/);
    await expect(parts).toHaveText([/Karlsruhe Mitte8,1\skm²/, /Pforzheim0,8\skm²/]);
    await expect(name).toHaveValue('Karlsruhe Mitte und Pforzheim');
    await expect(page.getByText('Die Fläche auf der Karte ist 8,9 km² groß.')).toBeVisible();
    await button(page, 'Karlsruhe Mitte entfernen').click();
    await expect(name).toHaveValue('Pforzheim');
    await name.fill('Zwei Städte');
    await search(page, 'Karlsruhe', /Karlsruhe Mitte/);
    await expect(parts).toHaveCount(2);
    await expect(name).toHaveValue('Zwei Städte');
  });

  await test.step('nach dem Neuladen ist alles noch da', async () => {
    await page.reload();
    await expect(parts).toHaveCount(2);
    await expect(name).toHaveValue('Zwei Städte');
  });

  await importExtract(page);
  await expect(page.getByRole('heading', { name: 'Zwei Städte' })).toBeVisible();
  await tab(page, 'Haltestellen');
  for (const station of ['Kronenplatz', 'Pforzheim Hauptbahnhof']) {
    await page.getByLabel('Haltestelle suchen').fill(station);
    await expect(page.getByRole('button', { name: new RegExp(`^${station}`) }).first()).toBeVisible();
  }
});

test('das Land des ersten Orts bestimmt die Grenzen', async ({ page }) => {
  await logIn(page);
  await page.goto('/gebiete/neu');
  const country = page.getByRole('combobox', { name: /^Land/ });
  const levels = page.getByText(/^Grenzen für die Fragen: /);
  await search(page, 'Colmar', /Colmar/);
  await expect(country).toHaveValue('fr');
  await expect(levels).toHaveText('Grenzen für die Fragen: Region / région und Gemeinde / commune');

  await test.step('ein Ort jenseits der Grenze ändert daran nichts, der Host schon', async () => {
    await search(page, 'Pforzheim', /Pforzheim/);
    await expect(country).toHaveValue('fr');
    await country.selectOption('Deutschland');
    await page.getByText('Ortstypen und Grenzen ändern').click();
    await page.getByRole('switch', { name: 'Regierungsbezirk laden' }).click();
    await expect(levels).toHaveText(
      'Grenzen für die Fragen: Bundesland, Stadt- oder Landkreis, Gemeinde und Stadtteil',
    );
  });
});

test.describe('Fläche zeichnen', () => {
  const corners: [number, number][] = [[0.3, 0.35], [0.7, 0.35], [0.7, 0.65], [0.3, 0.65]];
  const start = (page: Page) => page.getByRole('button', { name: /Fläche (selbst )?zeichnen/ });
  const parts = (page: Page) =>
    page.getByRole('list', { name: 'Teile des Gebiets' }).getByRole('listitem');

  for (const pointer of ['Finger', 'Maus'] as const) {
    test.describe(pointer, () => {
      if (pointer === 'Maus') {
        test.use({ viewport: { width: 1200, height: 800 }, isMobile: false, hasTouch: false });
      }

      /** Beginnt eine Zeichnung und liefert, was man dafür braucht. */
      async function draw(page: Page) {
        await start(page).click();
        const hint = page.locator('.map__message');
        await expect(hint).toContainText('tippe seine Ecken der Reihe nach an');
        const box = (await page.locator('.map').boundingBox())!;
        const at = ([x, y]: [number, number]) => [box.x + box.width * x, box.y + box.height * y] as const;
        const press = async (corner: [number, number]) => {
          const [x, y] = at(corner);
          if (pointer === 'Finger') await page.touchscreen.tap(x, y);
          else await page.mouse.click(x, y);
          // Zwei schnelle Klicks hintereinander gelten der Karte als Doppelklick.
          await page.waitForTimeout(350);
        };
        const close = async () => {
          for (const corner of [...corners, corners[0]]) await press(corner);
          await expect(hint).toContainText('Zieh an den Punkten');
        };
        return { hint, at, press, close };
      }

      test('Ecken setzen, zurücknehmen, schließen und verschieben', async ({ page }) => {
        await logIn(page);
        await page.goto('/gebiete/neu');
        const { hint, at, press, close } = await draw(page);

        // Eine Schleife: Der Rand kreuzt sich selbst.
        for (const i of [0, 1, 3, 2]) await press(corners[i]);
        await expect(hint).toContainText('mit einem grünen Punkt schließen');
        await press(corners[0]);
        await expect(hint).toContainText('So kreuzt sich der Rand selbst');
        await expect(button(page, 'Fertig')).toBeDisabled();
        await button(page, 'Punkt zurück').click();
        await expect(hint).toContainText('mit einem grünen Punkt schließen');
        await button(page, 'Neu zeichnen').click();
        await expect(hint).toContainText('tippe seine Ecken der Reihe nach an');

        await close();
        const km2 = async () =>
          Number(/Sie ist ([\d.]+)\skm² groß/.exec((await hint.textContent())!)![1].replaceAll('.', ''));
        const before = await km2();
        expect(before).toBeGreaterThan(0);

        // Schnell gezogen: Schon die erste Bewegung ist weit von der Ecke entfernt.
        const [from, to] = [at(corners[1]), at([0.9, 0.2])];
        const steps = [0.4, 0.7, 1].map((t) => ({
          x: from[0] + (to[0] - from[0]) * t,
          y: from[1] + (to[1] - from[1]) * t,
        }));
        if (pointer === 'Finger') {
          const cdp = await page.context().newCDPSession(page);
          const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: object[]) =>
            cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points as never });
          await touch('touchStart', [{ x: from[0], y: from[1] }]);
          for (const step of steps) await touch('touchMove', [step]);
          await touch('touchEnd', []);
        } else {
          await page.mouse.move(...from);
          await page.mouse.down();
          for (const { x, y } of steps) await page.mouse.move(x, y);
          await page.mouse.up();
        }
        await expect.poll(km2).toBeGreaterThan(before * 1.3);

        await button(page, 'Fertig').click();
        await page.getByLabel('Name des Gebiets').fill('Gezeichnet');
        await button(page, 'Import starten').click();
        await expect(page.getByRole('alert')).toHaveText('Wähle mindestens ein Verkehrsmittel.');
      });

      test('danach geht die Suche weiter, und beides zählt zusammen', async ({ page }) => {
        await logIn(page);
        await page.goto('/gebiete/neu');
        const name = page.getByLabel('Name des Gebiets');

        await test.step('Abbrechen führt zurück, ohne etwas zu ändern', async () => {
          const { press } = await draw(page);
          await press(corners[0]);
          await button(page, 'Abbrechen').click();
          await expect(page.locator('.map__message')).toBeHidden();
          await expect(parts(page)).toHaveCount(0);
          await search(page, 'Karlsruhe', /Karlsruhe Mitte/);
          await expect(name).toHaveValue('Karlsruhe Mitte');
        });

        await test.step('eine zweite Fläche kommt dazu', async () => {
          // Die Karte fliegt erst noch zum Treffer.
          await page.waitForTimeout(1500);
          const { close } = await draw(page);
          await close();
          await button(page, 'Fertig').click();
          await expect(parts(page)).toHaveText([/^Karlsruhe Mitte/, /^Gezeichnete Fläche/]);
          await search(page, 'Pforzheim', /Pforzheim/);
          await expect(parts(page)).toHaveCount(3);
          await expect(name).toHaveValue('Karlsruhe Mitte und Pforzheim');
        });
      });

      if (pointer === 'Maus') {
        test('auch mitten im Zeichnen führt ein Treffer weiter', async ({ page }) => {
          await logIn(page);
          await page.goto('/gebiete/neu');
          const { press } = await draw(page);
          await press(corners[0]);
          await search(page, 'Pforzheim', /Pforzheim/);
          await expect(page.getByLabel('Name des Gebiets')).toHaveValue('Pforzheim');
          await expect(page.locator('.map__message')).toBeHidden();
          await expect(parts(page)).toHaveCount(1);

          // Eine schon geschlossene Fläche bleibt erhalten, auch ohne „Fertig“.
          await page.waitForTimeout(1500);
          const { close } = await draw(page);
          await close();
          await search(page, 'Karlsruhe', /Karlsruhe Mitte/);
          await expect(parts(page)).toHaveText([/^Pforzheim/, /^Gezeichnete Fläche/, /^Karlsruhe Mitte/]);
        });
      }
    });
  }
});

test.describe('Störungen', () => {
  test('ein gescheiterter Import führt zurück zum ausgefüllten Formular', async ({ page, app }) => {
    app.overpass.answer = () => new Response('', { status: 403 });
    await logIn(page);
    await chooseCentre(page);
    await button(page, 'Import starten').click();
    await expect(page.getByRole('alert')).toContainText('hat die Abfrage abgelehnt (HTTP 403)');
    await button(page, 'Zurück zu den Einstellungen').click();
    await expect(page.getByLabel('Name des Gebiets')).toHaveValue('Karlsruhe Mitte');
    await expect(page.getByRole('checkbox', { name: 'Tram und Stadtbahn' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'S-Bahn' })).not.toBeChecked();
    // Von hier geht es mit einer anderen Quelle weiter.
    await importExtract(page);
  });

  test('ist Overpass überlastet, sagt der Import, worauf er wartet', async ({ page, app }) => {
    app.overpass.answer = () => new Response('', { status: 504 });
    await logIn(page);
    await chooseCentre(page);
    await button(page, 'Import starten').click();
    const step = page.getByRole('listitem').filter({ hasText: 'Linien und Haltestellen laden' });
    await expect(step).toContainText('ist überlastet, neuer Versuch in 30 s');
    await button(page, 'Abbrechen').click();
    await expect(page.getByLabel('Name des Gebiets')).toHaveValue('Karlsruhe Mitte');
  });

  test('ein laufender Import lässt sich abbrechen und übersteht das Neuladen', async ({ page, app }) => {
    app.overpass.answer = () => new Promise(() => {});
    await logIn(page);
    await chooseCentre(page);
    await button(page, 'Import starten').click();
    await expect(page.getByText('Linien und Haltestellen laden')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Linien und Haltestellen laden')).toBeVisible();
    await page.getByRole('link', { name: 'Zurück' }).click();
    await page.getByRole('link', { name: /Karlsruhe Mitte Import läuft/ }).click();
    await button(page, 'Abbrechen').click();
    await expect(page.getByLabel('Name des Gebiets')).toHaveValue('Karlsruhe Mitte');
    expect(await (await page.request.get('/api/import')).json()).toEqual({ status: 'idle' });
  });

  test('ohne Hintergrundkarte bleibt alles bedienbar, und sie kommt von selbst zurück', async ({ page, app }) => {
    const { answer } = app.map;
    app.map.answer = () => new Response('', { status: 503 });
    await page.clock.install();
    await logIn(page);
    await openTinyRegion(page);
    const problem = page.getByText('Die Hintergrundkarte ist nicht erreichbar.');
    await expect(problem).toBeVisible();
    await expect(page.locator('.map')).toContainText('OpenStreetMap');
    await tab(page, 'Haltestellen');
    await page.getByRole('switch').first().click();
    await saved(page);

    app.map.answer = answer;
    await page.clock.runFor(16_000);
    await expect(problem).toBeHidden();
  });

  test('Kacheln, die nicht ankamen, holt die Karte nach', async ({ page, app }) => {
    app.map.answer = (url) =>
      url.pathname === '/stil.json'
        ? Response.json({
            version: 8,
            sources: { bild: { type: 'raster', tiles: [`${app.map.url}/kachel/{z}/{x}/{y}`] } },
            layers: [{ id: 'bild', type: 'raster', source: 'bild' }],
          })
        : new Response('', { status: 503 });
    const asked = () => app.map.requests.filter((r) => r.url.pathname.startsWith('/kachel/')).length;
    await page.clock.install();
    await logIn(page);
    await openTinyRegion(page);
    await expect.poll(asked).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    const before = asked();
    await page.clock.runFor(16_000);
    await expect.poll(asked).toBeGreaterThan(before);
  });

  test('scheitert das Speichern, sagt die App es und versucht es auf Wunsch noch einmal', async ({ page }) => {
    await logIn(page);
    await openTinyRegion(page);
    await tab(page, 'Haltestellen');
    await page.route('**/edits', (route) => route.abort());
    await page.getByRole('switch').first().click();
    await page.getByRole('switch').nth(1).click();
    const retry = button(page, 'Nicht gespeichert, noch einmal');
    await expect(retry).toBeVisible();
    await page.unroute('**/edits');
    await retry.click();
    await saved(page);
    await page.reload();
    await tab(page, 'Haltestellen');
    await expect(page.getByRole('switch').first()).not.toBeChecked();
    await expect(page.getByRole('switch').nth(1)).not.toBeChecked();
  });

  test('läuft die Anmeldung ab, geht es nach dem Passwort an derselben Stelle weiter', async ({ page, context }) => {
    await logIn(page);
    await openTinyRegion(page);
    const address = page.url();
    await context.clearCookies();
    await page.reload();
    await page.getByLabel('Passwort').fill(PASSWORD);
    await button(page, 'Anmelden').click();
    await expect(page.getByRole('heading', { name: 'Testdorf' })).toBeVisible();
    expect(page.url()).toBe(address);
  });
});
