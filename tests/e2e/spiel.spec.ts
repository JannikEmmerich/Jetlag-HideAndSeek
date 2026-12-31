import { devices, type Page, type Route } from '@playwright/test';
import { expect, LAN_HOST, logIn, test } from '../helpers/app.ts';
import { deadZone } from '../helpers/dead-zone.ts';
import {
  addRegion,
  button,
  gps,
  heading,
  hideAt,
  newGame,
  onMap,
  play,
  startRound,
  testdorf,
} from '../helpers/phones.ts';

/** Vom Beitritt bis zum Ende einer Runde, auch bei Funkloch und Neustart */

const clock = (page: Page) => page.getByRole('timer');

test('zwei Handys spielen im Testmodus, vom neuen Spiel bis zum Ende der Runde', async ({ person }) => {
  const anna = await person();
  const ben = await person();

  await test.step('Anna legt das Spiel an', async () => {
    await logIn(anna);
    await addRegion(anna.request);
    await anna.goto('/');
    await anna.getByRole('link', { name: 'Neues Spiel' }).click();
    await anna.getByLabel('Dein Name').fill('Anna');
    await anna.getByLabel('Name deines Teams').fill('Rot');
    await anna.getByRole('switch', { name: /^Testmodus/ }).click();
    await button(anna, 'Spiel anlegen').click();
    await expect(anna.getByText('Zum Starten fehlt noch ein zweites Team.')).toBeVisible();
    // Der persönliche Schlüssel bleibt nicht in der Adresszeile stehen.
    await expect(anna).toHaveURL('/spiel');
  });

  await test.step('Ben tritt mit dem Spielcode bei', async () => {
    const code = await anna.locator('.invite__code strong').innerText();
    await expect(anna.locator('.link-card__url')).toHaveText(new RegExp(`/b/${code.replace(' ', '')}$`));
    await ben.goto('/');
    await ben.getByLabel('Spielcode').fill(code);
    await button(ben, 'Beitreten').click();
    await expect(ben.getByText('Dieses Spiel läuft im Testmodus.')).toBeVisible();
    await ben.getByLabel('Dein Name').fill('Ben');
    await ben.getByText('Neues Team').click();
    await ben.getByLabel('Name des Teams').fill('Blau');
    await button(ben, 'Beitreten').click();
    await expect(ben.getByText('Anna startet die Runde.')).toBeVisible();
    await expect(anna.locator('.team', { hasText: 'Blau' })).toContainText('Ben');
  });

  await test.step('Anna ändert die Versteckzeit und startet', async () => {
    await button(anna, 'Einstellungen ändern').click();
    await anna.getByLabel('Versteckzeit in Minuten').fill('2');
    await button(anna, 'Übernehmen').click();
    await expect(ben.getByText('2 min', { exact: true })).toBeVisible();
    await expect(button(ben, 'Einstellungen ändern')).toBeHidden();
    await startRound(anna, 'Blau');
    await expect(ben.getByText('Ihr versteckt euch')).toBeVisible();
    await expect(clock(ben)).toHaveText(/^(2:00|1:5\d)$/);
  });

  await test.step('Ben wählt eine Haltestelle, erst aus der Liste, dann auf der Karte', async () => {
    await hideAt(ben, 'Anger');
    await button(ben, 'Andere Haltestelle wählen').click();
    await ben.getByLabel('Haltestelle suchen').fill('fried');
    await ben.getByRole('button', { name: /^Friedhof/ }).click();
    await button(ben, 'Auswahl schließen').click();
    // Die Karte ist noch auf den Friedhof zentriert.
    await ben.waitForTimeout(800);
    await ben.locator('.map canvas').tap();
    await expect(ben.locator('.selection')).toContainText('Friedhof');
    await expect(ben.locator('.selection')).toContainText('Stadtteil: Oberdorf');
    await button(ben, 'Hier verstecken').click();
    await expect(ben.locator('.station')).toContainText('Friedhof');
  });

  await test.step('eine Pause hält beide Uhren an', async () => {
    await button(ben, 'Pause').click();
    await expect(anna.getByText('Pause von Ben. Alle Uhren stehen.')).toBeVisible();
    const before = await clock(anna).innerText();
    await anna.waitForTimeout(1500);
    await expect(clock(anna)).toHaveText(before);
    await expect(clock(ben)).toHaveText(before);
    await button(anna, 'Weiter').click();
    await expect(button(ben, 'Pause')).toBeVisible();
  });

  await test.step('Anna geht zu einem Punkt, Ben sieht sie auf seiner Karte', async () => {
    await expect(anna.getByText('Anna (du)')).toBeVisible();
    await anna.getByText('sofort', { exact: true }).click();
    await anna.locator('.map canvas').tap({ position: { x: 150, y: 120 } });
    await button(anna, 'Hierhin gehen').click();
    await expect(onMap(anna, 'Du')).toBeVisible();
    await expect(onMap(ben, 'Anna')).toBeVisible();
    await expect(ben.locator('.list')).toContainText('Rot, gerade eben');
    // Ben ist für Anna weder auf der Karte noch in der Liste.
    await expect(onMap(anna, 'Ben')).toBeHidden();
    await expect(anna.locator('.list')).not.toContainText('Ben');
  });

  await test.step('im Zeitraffer beginnt die Suchzeit', async () => {
    await button(anna, '60×').click();
    await expect(ben.getByText('Testmodus, Zeitraffer 60×')).toBeVisible();
    await expect(anna.getByText('Ihr sucht Blau')).toBeVisible();
    await expect(ben.getByText('Ihr werdet gesucht')).toBeVisible();
    await button(ben, '1×').click();
    await expect(ben.getByRole('timer', { name: 'Gezählte Zeit' })).toBeVisible();
    await expect(button(ben, 'Andere Haltestelle wählen')).toBeHidden();
  });

  await test.step('Anna bricht ab, danach wäre Rot dran', async () => {
    await button(anna, 'Menü').click();
    await button(anna, 'Runde abbrechen').click();
    await anna.getByRole('dialog').getByRole('button', { name: 'Runde abbrechen' }).click();
    await expect(ben.getByText('Anna startet die Runde.')).toBeVisible();
    await expect(anna.getByLabel('Es versteckt sich').locator('option:checked')).toHaveText('Rot');
  });
});

test('was der Host an den Haltestellen geändert hat, gilt auch im Spiel', async ({ person }) => {
  const anna = await person();
  const ben = await person();
  // Der Bus hält jetzt an einer eigenen Haltestelle, und der Friedhof gehört zum Anger.
  const { anna: annasKey, join } = await newGame(anna.request, {
    region: testdorf({
      stationNames: { n1: 'Dorfanger', x1: 'Busbahnhof' },
      stopsMoved: { n22: 'x1', n3: 'n1' },
    }),
  });
  await play(anna, annasKey, 'Anna');
  await play(ben, await join('Ben', { name: 'Blau' }), 'Ben');
  await startRound(anna, 'Blau');

  await hideAt(ben, 'Dorfanger');
  await expect(ben.locator('.station .badge')).toHaveText(['1', '20']);
  await button(ben, 'Andere Haltestelle wählen').click();
  await hideAt(ben, 'Busbahnhof');
  await expect(ben.locator('.station .badge')).toHaveText(['20']);
  await button(ben, 'Andere Haltestelle wählen').click();
  await ben.getByLabel('Haltestelle suchen').fill('Friedhof');
  await expect(ben.getByText('Keine Haltestelle gefunden.')).toBeVisible();
});

test('mit GPS sehen sich die Suchenden, vom versteckten Team verrät der Server nichts', async ({ person, request }) => {
  const game = await newGame(request);
  const keys = {
    ben: await game.join('Ben', { name: 'Blau' }),
    cem: await game.join('Cem', { id: 't1' }),
  };
  const anna = await person(gps([8.03, 49.03]));
  const ben = await person(gps([8.0101, 49.0102]));
  const cem = await person(gps([8.06, 49.06]));

  // Alles, was auf Annas Handy ankommt und was Bens Handy verschickt
  const received: string[] = [];
  const sent: string[] = [];
  anna.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => received.push(String(payload))),
  );
  anna.on('response', (response) => {
    // Das Gebiet mit allen Haltestellen lädt jedes Handy schon in der Lobby.
    if (!response.url().includes('/api/') || response.url().includes('/region/')) return;
    response.text().then((body) => received.push(body), () => {});
  });
  ben.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => sent.push(String(payload))),
  );

  await play(anna, game.anna, 'Anna');
  await play(ben, keys.ben, 'Ben');
  await play(cem, keys.cem, 'Cem');
  await expect(ben.getByText('Dein Standort ist freigegeben.')).toBeVisible();
  await startRound(anna, 'Blau');

  await expect(onMap(anna, 'Cem')).toBeVisible();
  await expect(onMap(cem, 'Anna')).toBeVisible();
  for (const name of ['Anna', 'Cem']) await expect(onMap(ben, name)).toBeVisible();
  await expect(anna.getByRole('button', { name: /^Cem/ })).toContainText('km von dir');

  await hideAt(ben, 'Anger');
  await expect(ben.getByText(/^Du bist in eurer Zone/)).toBeVisible();
  await ben.context().setGeolocation({ longitude: 8.0303, latitude: 49.0102, accuracy: 20 });
  await expect(ben.getByText(/außerhalb eurer Zone/)).toBeVisible({ timeout: 12_000 });
  await anna.reload();
  await expect(onMap(anna, 'Cem')).toBeVisible();

  const all = received.join('\n');
  expect(all).toContain('"role":"seeker"');
  expect(all).toContain('"positions"');
  // Haltestelle mit Name und Kennung, dazu beide Standorte von Ben
  for (const secret of ['Anger', '"n1"', '49.01', '8.0101', '8.0303', '"station"']) {
    expect(all).not.toContain(secret);
  }
  expect(await anna.content()).not.toContain('Anger');
  await expect(onMap(anna, 'Ben')).toBeHidden();
  // Bens Standort verlässt nicht einmal sein Handy.
  expect(sent.join('\n')).toContain('chooseStation');
  expect(sent.join('\n')).not.toMatch(/"t":"position"|8\.0101|8\.0303/);
});

test('ohne GPS lässt sich der Standort von Hand setzen', async ({ person, request }) => {
  const game = await newGame(request);
  const ben = await game.join('Ben', { name: 'Blau' });
  const anna = await person();
  await play(anna, game.anna, 'Anna');
  await startRound(anna, 'Blau');
  await expect(anna.getByText(/^Der Standort ist für diese Seite gesperrt/)).toBeVisible();

  await button(anna, 'Ich bin an einer Haltestelle').click();
  await anna.getByLabel('An welcher Haltestelle?').fill('bahnhof');
  await anna.getByRole('button', { name: /^Bahnhof/ }).click();
  await expect(anna.getByText('Von Hand gesetzt gerade eben.')).toBeVisible();
  await expect(onMap(anna, 'Du')).toContainText('von Hand gesetzt');
  const other = await play(await person(), ben, 'Ben');
  await expect(onMap(other, 'Anna')).toBeVisible();

  await anna.context().grantPermissions(['geolocation']);
  await anna.context().setGeolocation({ longitude: 8.05, latitude: 49.05, accuracy: 20 });
  await button(anna, 'GPS benutzen').click();
  await expect(anna.getByText('GPS, gerade eben, auf 20 m genau.')).toBeVisible();
});

test('im WLAN ohne HTTPS geht alles außer GPS', async ({ app, person, request }) => {
  const game = await newGame(request);
  const lan = app.url.replace('localhost', LAN_HOST);
  const anna = await play(await person({ baseURL: lan }), game.anna, 'Anna');
  await expect(anna.getByText(/^Diese Adresse beginnt mit „http“/)).toBeVisible();
  await expect(anna.getByText(/^Hier kann die App das Display nicht wach halten/)).toBeVisible();
  await button(anna, 'Link teilen').click();
  await expect(anna.getByText('Link kopiert.')).toBeVisible();

  const ben = await person({ baseURL: lan });
  await ben.goto(await anna.locator('.link-card__url').innerText());
  await ben.getByLabel('Dein Name').fill('Ben');
  await ben.getByText('Neues Team').click();
  await ben.getByLabel('Name des Teams').fill('Blau');
  await button(ben, 'Beitreten').click();
  await startRound(anna, 'Blau');
  await hideAt(ben, 'Anger');
  await expect(anna.getByText(/^Ohne HTTPS gibt der Browser keinen Standort heraus/)).toBeVisible();
  await anna.locator('.map canvas').tap({ position: { x: 150, y: 120 } });
  await button(anna, 'Ich bin hier').click();
  await expect(onMap(ben, 'Anna')).toBeVisible();
  await expect(button(anna, 'GPS benutzen')).toBeHidden();
});

test('ein Handy startet im Funkloch neu und schickt die Haltestelle nach', async ({ app, person, request }) => {
  test.slow();
  const line = await deadZone(() => app.url);
  const game = await newGame(request);
  const ben = await person({ baseURL: line.url, serviceWorkers: 'allow', ...gps([8.02, 49.02]) });
  await play(ben, await game.join('Ben', { name: 'Blau' }), 'Ben');
  const dora = await play(await person(), await game.join('Dora', { id: 't2' }), 'Dora');
  const anna = await play(await person(), game.anna, 'Anna');
  await startRound(anna, 'Blau');
  await expect(ben.getByText('Ihr versteckt euch')).toBeVisible();
  await expect(ben.locator('.map canvas')).toBeVisible();
  await ben.evaluate(() => navigator.serviceWorker.ready.then(() => true));

  line.enter();
  const { answer } = app.map;
  app.map.answer = () => new Promise(() => {});
  // Im Funkloch endet das Laden nie von selbst, deshalb warten wir nicht darauf.
  ben.reload().catch(() => {});
  await expect(ben.getByText('Keine Verbindung.')).toBeVisible();
  await expect(clock(ben)).toHaveText(/^29:\d\d$/);
  await hideAt(ben, 'Anger');
  await expect(ben.getByText('Deine Wahl wird verschickt, sobald du wieder Netz hast.')).toBeVisible();
  await expect(ben.locator('.map canvas')).toBeVisible();
  await expect(heading(dora, 'Wählt eure Haltestelle')).toBeVisible();

  line.leave();
  app.map.answer = answer;
  await expect(dora.locator('.station')).toContainText('Anger', { timeout: 30_000 });
  await expect(ben.getByText('Keine Verbindung.')).toBeHidden();
  await expect(ben.getByText('Deine Wahl wird verschickt')).toBeHidden();
  await line.close();
});

test('ein Neustart des Servers unterbricht die Runde nicht', async ({ app, person, request }) => {
  const game = await newGame(request);
  const anna = await play(await person(gps([8.03, 49.03])), game.anna, 'Anna');
  const ben = await play(await person(), await game.join('Ben', { name: 'Blau' }), 'Ben');
  await startRound(anna, 'Blau');
  await hideAt(ben, 'Anger');
  await expect(onMap(ben, 'Anna')).toBeVisible();

  await app.restart();
  for (const page of [anna, ben]) {
    await expect(page.getByText('Keine Verbindung.')).toBeHidden({ timeout: 15_000 });
    await expect(clock(page)).toHaveText(/^29:\d\d$/);
  }
  await expect(ben.locator('.station')).toContainText('Anger');
  await button(ben, 'Pause').click();
  await expect(anna.getByText('Pause von Ben.')).toBeVisible();
  await expect(onMap(ben, 'Anna')).toBeVisible();
});

test('reißt die Verbindung ab, während die Karte lädt, geht es danach von selbst weiter', async ({ person, request }) => {
  const game = await newGame(request);
  const anna = await play(await person(), game.anna, 'Anna');
  const ben = await person();
  const net = { gone: false };
  const breakdown = Promise.withResolvers<void>();
  await ben.route('**/api/info', (route) => (net.gone ? route.abort() : route.continue()));
  const lost: string[] = [];
  for (const part of ['round', 'maplibre-gl-worker']) {
    const lose = async (route: Route) => {
      await breakdown.promise;
      lost.push(part);
      await route.abort();
    };
    await ben.route(`**/assets/${part}-*`, lose, { times: 1 });
  }
  await play(ben, await game.join('Ben', { name: 'Blau' }), 'Ben');
  await startRound(anna, 'Blau');
  const loading = ben.getByText('Karte wird geladen');
  await expect(loading).toBeVisible();

  net.gone = true;
  breakdown.resolve();
  await expect.poll(() => lost).toEqual(['round']);
  await ben.waitForTimeout(500);
  await expect(loading).toBeVisible();

  net.gone = false;
  await hideAt(ben, 'Anger');
  expect(lost).toEqual(['round', 'maplibre-gl-worker']);
  // Antippen lässt sich eine Haltestelle nur, wenn die Karte sie auch zeichnet.
  await expect(async () => {
    await ben.locator('.map canvas').tap();
    await expect(ben.locator('.selection')).toContainText('Anger', { timeout: 500 });
  }).toPass();
});

test('fehlt nach einem Update ein Teil der App, hilft neu laden', async ({ person, request }) => {
  const game = await newGame(request);
  const ben = await play(await person(), await game.join('Ben', { name: 'Blau' }), 'Ben');
  const anna = await person();
  await anna.route('**/assets/round-*.js', (route) => route.fulfill({ status: 404 }));
  await play(anna, game.anna, 'Anna');
  await anna.getByLabel('Es versteckt sich').selectOption({ label: 'Blau' });
  await button(anna, 'Runde starten').click();
  await expect(anna.getByText(/^Da ist etwas schiefgegangen/)).toBeVisible();
  await expect(ben.getByText('Ihr versteckt euch')).toBeVisible();

  await anna.unroute('**/assets/round-*.js');
  await button(anna, 'Neu laden').click();
  await expect(anna.getByText('Blau versteckt sich')).toBeVisible();
});

test('wer mitten in der Runde ins versteckte Team will, wird erst aufgenommen', async ({ person, request }) => {
  const game = await newGame(request, { testMode: true });
  const anna = await play(await person(), game.anna, 'Anna');
  const ben = await play(await person(), await game.join('Ben', { name: 'Blau' }), 'Ben');
  await startRound(anna, 'Blau');
  await hideAt(ben, 'Anger');

  const dora = await person();
  await dora.goto(`/b/${game.code}`);
  await expect(dora.getByText('Versteckt sich gerade und muss dich erst aufnehmen.')).toBeVisible();
  await dora.getByLabel('Dein Name').fill('Dora');
  await dora.getByText('Blau', { exact: true }).click();
  await button(dora, 'Beitreten').click();
  await expect(dora.getByText('Warte auf „Blau“')).toBeVisible();
  expect(await dora.content()).not.toContain('Anger');

  await expect(ben.getByText('Dora möchte in euer Team und sieht dann euer Versteck.')).toBeVisible();
  await button(ben, 'Aufnehmen').click();
  await expect(dora.getByText('Ihr versteckt euch')).toBeVisible();
  await expect(dora.locator('.station')).toContainText('Anger');
});

test('ein persönlicher Link fragt auf einem fremden Gerät erst nach', async ({ person, request }) => {
  const game = await newGame(request);
  const other = await person();
  await other.goto(`/start/${game.anna}`);
  await expect(heading(other, 'Bist du Anna?')).toBeVisible();
  await button(other, 'Nein, als jemand anderes mitspielen').click();
  await expect(other).toHaveURL(`/b/${game.code}`);
  await expect(other.getByLabel('Dein Name')).toHaveValue('');

  // Wer verlassen hat, ist raus. Der alte Link führt nicht zurück.
  const anna = await play(await person(), await game.join('Cem', { id: 't1' }), 'Cem');
  await button(anna, 'Menü').click();
  await button(anna, 'Spiel verlassen').click();
  await button(anna, 'Verlassen').click();
  await expect(anna).toHaveURL('/');
  await expect(heading(anna, 'Mitspielen')).toBeVisible();
  await expect(heading(anna, 'Weiterspielen')).toBeHidden();
});

test('ein gelöschtes Spiel verschwindet von allein aus „Weiterspielen“', async ({ person, request }) => {
  const game = await newGame(request);
  const anna = await play(await person(), game.anna, 'Anna');
  const ben = await play(await person(), await game.join('Ben', { name: 'Blau' }), 'Ben');
  await logIn(anna);
  for (const page of [anna, ben]) {
    const checked = page.waitForResponse('**/api/play/access');
    await page.goto('/');
    expect((await checked).status()).toBe(200);
    await expect(heading(page, 'Weiterspielen')).toBeVisible();
  }

  await button(anna, 'Löschen').click();
  await anna.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
  await expect(heading(anna, 'Weiterspielen')).toBeHidden();
  // Ben holt seine App wieder nach vorn, ohne sie neu zu laden.
  await expect(heading(ben, 'Weiterspielen')).toBeVisible();
  await ben.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(heading(ben, 'Weiterspielen')).toBeHidden();
});

test.describe('iPhone', () => {
  const { userAgent, viewport, isMobile, hasTouch } = devices['iPhone 15'];
  const iphone = { userAgent, viewport, isMobile, hasTouch };

  test('nach dem Beitritt führt das Symbol auf dem Home-Bildschirm direkt ins Spiel', async ({ person, request }) => {
    const game = await newGame(request);
    const safari = await person(iphone);
    await safari.goto(`/b/${game.code}`);
    await safari.getByLabel('Dein Name').fill('Ben');
    await safari.getByText('Neues Team').click();
    await safari.getByLabel('Name des Teams').fill('Blau');
    await button(safari, 'Beitreten').click();
    await expect(safari.getByText('Leg das Spiel auf den Home-Bildschirm')).toBeVisible();
    // Safari braucht die Adresse fürs Hinzufügen, deshalb bleibt sie hier stehen.
    await expect(safari).toHaveURL(/\/start\/[\w-]+$/);

    const manifest = await safari.locator('link[rel=manifest]').getAttribute('href');
    const { start_url } = (await (await request.get(manifest!)).json()) as { start_url: string };
    expect(new URL(safari.url()).pathname).toBe(start_url);

    // Die App auf dem Home-Bildschirm hat einen eigenen, noch leeren Speicher.
    const app = await person(iphone);
    await app.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await app.goto(start_url);
    await expect(app.locator('.team', { hasText: 'Blau' })).toContainText('Ben (du)');
    await expect(app.getByText('Leg das Spiel auf den Home-Bildschirm')).toBeHidden();
    await expect(app).toHaveURL('/spiel');
  });
});
