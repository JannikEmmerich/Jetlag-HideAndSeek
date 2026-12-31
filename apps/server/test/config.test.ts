import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { DEFAULT_USER_AGENT } from '@app/spiel';
import { config, CONFIG_DIR } from '../../../tests/helpers/job.ts';
import { loadConfig } from '../src/config.ts';
import { readEnv } from '../src/env.ts';

const REAL_CONFIG = fileURLToPath(new URL('../../../config', import.meta.url));
const directory = mkdtempSync(join(tmpdir(), 'config-'));
afterAll(() => rmSync(directory, { recursive: true }));

/** Lädt eine Kopie der Dateien mit einer Änderung und liefert die Meldung. */
function errorAfter(file: string, change: (text: string) => string | null): string {
  cpSync(CONFIG_DIR, directory, { recursive: true });
  const path = join(directory, file);
  const before = readFileSync(path, 'utf8');
  const text = change(before);
  expect(text).not.toBe(before);
  if (text === null) rmSync(path);
  else writeFileSync(path, text);
  try {
    loadConfig(directory);
  } catch (error) {
    return (error as Error).message.replaceAll(directory, '');
  }
  throw new Error('Der Fehler ist nicht aufgefallen.');
}

describe('Konfigurationsdateien', () => {
  test('die Dateien in config/ sind gültig', () => {
    loadConfig(REAL_CONFIG);
  });

  test('jedes Land steht unter seinem Ländercode, Deutschland zuerst', () => {
    const [first, ...others] = loadConfig(REAL_CONFIG).countries;
    expect(first.id).toBe('de');
    expect(others.pop()?.id).toBe('anderes');
    const nameOf = new Intl.DisplayNames('de', { type: 'region' });
    for (const { id, name } of others) {
      expect(id).toMatch(/^[a-z]{2}$/);
      expect(nameOf.of(id.toUpperCase())).toContain(name);
    }
    const names = others.map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'de')));
  });

  test('werden vollständig gelesen', () => {
    expect(config.modes.map((m) => m.id)).toEqual(['ubahn', 'sbahn', 'tram', 'bus', 'regionalzug']);
    expect(config.placeTypes).toHaveLength(17);
    expect(config.countries.map((c) => c.id)).toEqual(['de', 'fr', 'anderes']);
    expect(config.sameNameRadiusM).toBe(250);
    const { S, M, L } = config.sizes;
    expect(S).toEqual({
      hidingMinutes: 30,
      zoneRadiusM: 400,
      seekersVisible: true,
      answerMinutes: 5,
      photoMinutes: 10,
      preview: true,
      repeat: 'more',
      refuse: true,
      swap: true,
      move: true,
      moveMinutes: 10,
      questions: {
        match: { on: true, draw: 3, keep: 1, placesOff: [], levelsOff: [], lines: true },
        measure: { on: true, draw: 3, keep: 1, placesOff: [], levelsOff: [] },
        radar: {
          on: true,
          draw: 2,
          keep: 1,
          radiiM: [500, 1000, 2000, 5000, 8000, 15_000, 40_000, 80_000, 160_000],
          anyRadius: true,
        },
        thermometer: { on: true, draw: 2, keep: 1, distancesM: [1000, 5000] },
        tentacle: { on: true, draw: 4, keep: 2, circles: [] },
        photo: { on: true, draw: 1, keep: 1 },
        free: { on: true, draw: 3, keep: 1 },
      },
    });
    expect(M).toMatchObject({
      hidingMinutes: 60,
      zoneRadiusM: 400,
      photoMinutes: 10,
      moveMinutes: 20,
    });
    expect(L).toMatchObject({
      hidingMinutes: 180,
      zoneRadiusM: 800,
      photoMinutes: 20,
      moveMinutes: 60,
    });
    expect(L.questions.thermometer.distancesM).toEqual([1000, 5000, 15_000, 80_000]);
    expect(L.questions.tentacle.circles).toEqual([
      { radiusM: 2000, places: ['museum', 'bibliothek', 'kino', 'krankenhaus'] },
      { radiusM: 25_000, places: ['zoo', 'aquarium', 'freizeitpark'] },
    ]);
  });

  test('ein falscher Wert wird mit Datei, Eintrag und Feld gemeldet', () => {
    const message = errorAfter('orte.yaml', (t) => t.replace('puffer_km: 20', 'puffer_km: viel'));
    expect(message).toMatch(/orte\.yaml enthält Fehler:/);
    expect(message).toMatch(/ortstypen, Eintrag 8 \(golfplatz\), puffer_km: Ungültige Eingabe/);
  });

  test.each<[string, string, (text: string) => string | null, RegExp]>([
    ['Datei fehlt', 'orte.yaml', () => null, /orte\.yaml fehlt oder ist nicht lesbar/],
    ['kein YAML', 'orte.yaml', () => 'ortstypen: [', /ist kein gültiges YAML/],
    ['Tippfehler im Schlüssel', 'orte.yaml', (t) => t.replace('puffer_km:', 'pufer_km:'), /pufer_km/],
    ['Spielgröße fehlt', 'startwerte.yaml', (t) => t.replace('  M:', '  XL:'), /spielgroessen, M/],
    ['doppelte Kennung', 'orte.yaml', (t) => t.replace('id: kino', 'id: museum'), /„museum“ kommt doppelt vor/],
    [
      'unbekannter Ortstyp in den Fragen',
      'fragen.yaml',
      (t) => t.replace('[zoo, aquarium, freizeitpark]', '[zoo, burg]'),
      /fragen\.yaml enthält Fehler:\n {2}„burg“ steht nicht in orte\.yaml$/,
    ],
    [
      'unbekannte Grenze in den Fragen',
      'fragen.yaml',
      (t) => t.replace('ohne_grenzen: []', 'ohne_grenzen: [kanton]'),
      /„kanton“ steht nicht in verwaltung\.yaml/,
    ],
    [
      'unmögliche Entfernung',
      'fragen.yaml',
      (t) => t.replace('radien_km: [0.5,', 'radien_km: [0,'),
      /im_umkreis, radien_km, Eintrag 1/,
    ],
    [
      'kaputter regulärer Ausdruck',
      'verkehrsmittel.yaml',
      (t) => t.replace("ref: '~^R?S ?[0-9]'", "ref: '~^R?S ?[0-9'"),
      /„~\^R\?S \?\[0-9“ ist kein gültiger regulärer Ausdruck/,
    ],
    [
      'Regel, die auf alles zuträfe',
      'verkehrsmittel.yaml',
      (t) => t.replace('- route: subway', "- route: '-'"),
      /verkehrsmittel, Eintrag 1 \(ubahn\), osm, Eintrag 1: braucht neben '-' einen Schlüssel/,
    ],
  ])('%s', (_name, file, change, expected) => {
    expect(errorAfter(file, change)).toMatch(expected);
  });
});

describe('Umgebungsvariablen', () => {
  const password = { HOST_PASSWORT: 'lang genug' };

  test('Vorgaben: Ortssuche aus, eigener User-Agent', () => {
    const env = readEnv(password);
    expect(env).toMatchObject({
      port: 3000,
      nominatimUrl: null,
      userAgent: DEFAULT_USER_AGENT,
      overpassUrl: 'https://overpass-api.de/api/interpreter',
      mapStyle: 'https://tiles.openfreemap.org/styles/liberty',
      proxies: [],
    });
  });

  test('mehrere Proxys, einzeln oder als ganzes Netz', () => {
    const { proxies } = readEnv({ ...password, PROXY_ADRESSE: 'eigenes-netz, 10.0.0.7,fd00::/8' });
    expect(proxies).toEqual(['eigenes-netz', '10.0.0.7', 'fd00::/8']);
  });

  test('leere Einträge zählen als nicht gesetzt', () => {
    expect(readEnv({ ...password, NOMINATIM_URL: '', PORT: '' })).toMatchObject({
      port: 3000,
      nominatimUrl: null,
    });
  });

  test('alle sind erklärt und kommen auch im Container an', () => {
    const read = (path: string) =>
      readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
    const names = (path: string, pattern: RegExp) =>
      [...read(path).matchAll(pattern)].map(([, name]) => name);
    const known = names('apps/server/src/env.ts', /^ {2}([A-Z_]+):/gm);
    const onlyDocker = ['HTTPS_WEG', 'DOMAIN', 'BIND_ADRESSE', 'TUNNEL_TOKEN'];
    const explained = names('.env.example', /^#?([A-Z_]+)=/gm);
    expect(explained.sort()).toEqual([...known, ...onlyDocker].sort());

    const fixedInImage = ['PORT', 'DATEN_ORDNER', 'CONFIG_ORDNER'];
    const { services } = parse(read('compose.app.yaml')) as {
      services: { app: { environment: object } };
    };
    const passedOn = Object.keys(services.app.environment);
    expect([...passedOn, ...fixedInImage].sort()).toEqual(known.sort());
  });

  test.each([
    ['ohne Passwort', {}, /HOST_PASSWORT fehlt\. Kopiere \.env\.example nach \.env/],
    ['kurzes Passwort', { HOST_PASSWORT: 'kurz' }, /HOST_PASSWORT braucht mindestens 8 Zeichen/],
    ['falsche Adresse', { ...password, OVERPASS_URL: 'overpass-api.de' }, /OVERPASS_URL muss mit http/],
    ['gefährliche Adresse', { ...password, NOMINATIM_URL: 'file:///etc/passwd' }, /NOMINATIM_URL muss mit http/],
    ['Umlaut im User-Agent', { ...password, USER_AGENT: 'Versteckspiel für uns' }, /USER_AGENT darf keine Umlaute/],
    ['Name statt Adresse', { ...password, PROXY_ADRESSE: 'proxy.local' }, /^PROXY_ADRESSE braucht Adressen wie 192\.168\.1\.10/],
  ])('%s', (_name, source, message) => {
    expect(() => readEnv(source)).toThrow(message);
  });
});
