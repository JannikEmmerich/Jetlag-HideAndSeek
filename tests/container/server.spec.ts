import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, request, test, type Browser } from '@playwright/test';
import { logIn, PASSWORD } from '../helpers/app.ts';
import { button, gps, heading, hideAt, newGame, onMap, play, startRound } from '../helpers/phones.ts';
import { BLANK_MAP } from '../helpers/services.ts';

/** Der Server, wie er nach docs/etappe-5.md läuft: Image, Compose und Caddy mit HTTPS */

const root = fileURLToPath(new URL('../..', import.meta.url));

/** Läuft unter eigenem Namen und ohne `.env`, damit ein echtes Spiel daneben unberührt bleibt. */
function compose(
  args: string[],
  { input, env, stderr }: { input?: Buffer; env?: Record<string, string>; stderr?: boolean } = {},
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'docker',
      ['compose', '--project-name', 'spiel-test', '--env-file', '/dev/null', ...args],
      {
        cwd: root,
        env: {
          ...process.env,
          HOST_PASSWORT: PASSWORD,
          HTTPS_WEG: 'caddy',
          DOMAIN: 'localhost',
          ...env,
        },
        encoding: 'buffer',
        maxBuffer: 100 * 1024 * 1024,
      },
      (error, out, messages) => {
        if (error) reject(new Error(`docker compose ${args.join(' ')}:\n${messages.toString()}`));
        else resolve(stderr ? Buffer.concat([out, messages]) : out);
      },
    );
    child.stdin!.end(input);
  });
}

/** Compose wartet nur, bis die App antwortet. Caddy davor braucht manchmal etwas länger. */
async function start(...options: string[]): Promise<void> {
  await compose(['up', '--detach', '--wait', ...options]);
  const visitor = await request.newContext({ ignoreHTTPSErrors: true });
  await expect(async () => {
    expect((await visitor.get('https://localhost/api/info')).ok()).toBe(true);
  }).toPass({ timeout: 20_000 });
  await visitor.dispose();
  // Mit neuen Containern bekommt auch dieser Rechner IPv6-Adressen. Sie gelten erst nach ein bis
  // zwei Sekunden, und in dem Moment bricht Chromium alles ab, was es gerade lädt.
  await new Promise((resolve) => setTimeout(resolve, 3_000));
}

async function phone(browser: Browser, options = {}) {
  const context = await browser.newContext(options);
  await context.route(
    ({ hostname }) => hostname !== 'localhost',
    (route) => route.fulfill({ json: BLANK_MAP }),
  );
  return context.newPage();
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(10 * 60_000);
  await compose(['down', '--volumes']);
  await start('--build');
});
test.afterEach(async () => {
  const { status, expectedStatus } = test.info();
  // Caddy schreibt sein Protokoll in die Fehlerausgabe.
  if (status !== expectedStatus) console.log((await compose(['logs'], { stderr: true })).toString());
});
test.afterAll(async () => {
  await compose(['down', '--volumes']);
});

test('zwei Handys spielen über HTTPS mit GPS, auch wenn der Server neu startet', async ({ browser }) => {
  const anna = await phone(browser, gps([8.41, 49.0]));
  const ben = await phone(browser);
  const { anna: annasKey, join } = await newGame(anna.request);
  await play(anna, annasKey, 'Anna');
  await play(ben, await join('Ben', { name: 'Blau' }), 'Ben');
  await startRound(anna, 'Blau');
  await hideAt(ben, 'Anger');
  await expect(onMap(anna, 'Du')).toBeVisible();
  await expect(onMap(ben, 'Anna')).toBeVisible();

  // Danach sind beide Container neu, wie nach einem Update.
  await compose(['down']);
  await expect(ben.getByText('Keine Verbindung.')).toBeVisible({ timeout: 30_000 });
  await start();
  for (const page of [anna, ben]) {
    await expect(page.getByText('Keine Verbindung.')).toBeHidden({ timeout: 20_000 });
  }
  await expect(ben.locator('.station')).toContainText('Anger');
  await button(anna, 'Pause').click();
  await expect(ben.getByText('Pause von Anna. Alle Uhren stehen.')).toBeVisible();
});

test('ohne HTTPS geht es gleich zur richtigen Adresse', async ({ request }) => {
  const response = await request.get('http://localhost/b/123456', { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(response.headers().location).toBe('https://localhost/b/123456');
});

test('die Dateien der App kommen gepackt an', async ({ request }) => {
  const headers = (await request.get('/sw.js')).headers();
  expect(headers['content-encoding']).toMatch(/gzip|zstd/);
});

test('eine Sicherung bringt die Gebiete auf einen leeren Server, aber kein Spiel', async ({ browser }) => {
  const file = await compose(['exec', '-T', 'app', 'npm', 'run', '-s', 'sichern']);
  await compose(['down', '--volumes']);
  await start();

  const host = await phone(browser);
  await logIn(host);
  await host.goto('/');
  await expect(heading(host, 'Spielgebiete')).toBeVisible();
  await expect(host.getByText('Testdorf')).toBeHidden();
  await compose(['exec', '-T', 'app', 'npm', 'run', '-s', 'wiederherstellen'], { input: file });
  await host.reload();
  await expect(host.getByText('Testdorf')).toHaveCount(1);
});

test('im Image steckt nur, was der Server braucht, und er läuft ohne besondere Rechte', async () => {
  const run = ['run', '--rm', '-T', '--no-deps', '--entrypoint', 'sh', 'app', '-c', 'id -u; ls -A'];
  expect((await compose(run)).toString().trim().split('\n')).toEqual([
    '1000',
    'apps',
    'config',
    'daten',
    'node_modules',
    'package.json',
  ]);
});

// Danach ist das Anmelden gesperrt, bis der nächste Test den Container neu anlegt.
test('nach zehn falschen Passwörtern hilft auch eine erfundene Adresse nicht', async ({ request }) => {
  const attempt = async (i: number) => {
    const headers = { 'X-Forwarded-For': `203.0.113.${i}` };
    return (await request.post('/api/login', { headers, data: { password: `falsch-${i}` } })).status();
  };
  for (let i = 0; i < 10; i++) expect(await attempt(i)).toBe(401);
  expect(await attempt(10)).toBe(429);
});

test('ein eigener Proxy auf dem Server erreicht die App, und sie vertraut ihm', async ({ request }) => {
  const env = { HTTPS_WEG: 'selbst', PORT: '3999' };
  await compose(['up', '--detach', '--wait', '--remove-orphans'], { env });
  const login = async (visitor: string, password: string) => {
    const options = { headers: { 'X-Forwarded-For': visitor }, data: { password } };
    return (await request.post('http://localhost:3999/api/login', options)).status();
  };
  for (let i = 0; i < 10; i++) expect(await login('203.0.113.7', `falsch-${i}`)).toBe(401);
  expect(await login('203.0.113.7', PASSWORD)).toBe(429);
  expect(await login('203.0.113.8', PASSWORD)).toBe(200);
});

/** Welche Container jeder Weg startet und welche Ports sie öffnen */
const WAYS: Record<string, Record<string, string[]>> = {
  caddy: { app: [], caddy: ['80', '443', '443'] },
  cloudflare: { app: [], cloudflared: [] },
  selbst: { app: ['127.0.0.1:3000'] },
};

interface Service {
  ports?: { host_ip?: string; published: string }[];
}

for (const file of readdirSync(`${root}/https`)) {
  test(`https/${file} öffnet nur, was der Weg braucht`, async () => {
    const way = file.replace('.yaml', '');
    const env = { HTTPS_WEG: way, TUNNEL_TOKEN: 'geheim', PORT: '', BIND_ADRESSE: '' };
    const config = await compose(['config', '--format', 'json'], { env });
    const { services } = JSON.parse(config.toString()) as { services: Record<string, Service> };
    const open = Object.entries(services).map(([name, { ports = [] }]) => [
      name,
      ports.map((port) => [port.host_ip, port.published].filter(Boolean).join(':')),
    ]);
    expect(Object.fromEntries(open)).toEqual(WAYS[way]);
  });
}
