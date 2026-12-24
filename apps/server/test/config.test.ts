import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { DEFAULT_USER_AGENT } from '@app/spiel';
import { config, CONFIG_DIR } from '../../../tests/helpers/job.ts';
import { loadConfig } from '../src/config.ts';
import { readEnv } from '../src/env.ts';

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
    loadConfig(fileURLToPath(new URL('../../../config', import.meta.url)));
  });

  test('werden vollständig gelesen', () => {
    expect(config.modes.map((m) => m.id)).toEqual(['ubahn', 'sbahn', 'tram', 'bus', 'regionalzug']);
    expect(config.placeTypes).toHaveLength(17);
    expect(config.countries[0].id).toBe('deutschland');
    expect(config.sameNameRadiusM).toBe(250);
    expect(config.sizes).toEqual({
      S: { hidingMinutes: 30, zoneRadiusM: 400, seekersVisible: true },
      M: { hidingMinutes: 60, zoneRadiusM: 400, seekersVisible: true },
      L: { hidingMinutes: 180, zoneRadiusM: 800, seekersVisible: true },
    });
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
      'kaputter regulärer Ausdruck',
      'verkehrsmittel.yaml',
      (t) => t.replace("ref: '~^S ?[0-9]'", "ref: '~^S ?[0-9'"),
      /„~\^S \?\[0-9“ ist kein gültiger regulärer Ausdruck/,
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
    });
  });

  test('leere Einträge zählen als nicht gesetzt', () => {
    expect(readEnv({ ...password, NOMINATIM_URL: '', PORT: '' })).toMatchObject({
      port: 3000,
      nominatimUrl: null,
    });
  });

  test.each([
    ['ohne Passwort', {}, /HOST_PASSWORT fehlt\. Kopiere \.env\.example nach \.env/],
    ['kurzes Passwort', { HOST_PASSWORT: 'kurz' }, /HOST_PASSWORT braucht mindestens 8 Zeichen/],
    ['falsche Adresse', { ...password, OVERPASS_URL: 'overpass-api.de' }, /OVERPASS_URL muss mit http/],
    ['gefährliche Adresse', { ...password, NOMINATIM_URL: 'file:///etc/passwd' }, /NOMINATIM_URL muss mit http/],
    ['Umlaut im User-Agent', { ...password, USER_AGENT: 'Versteckspiel für uns' }, /USER_AGENT darf keine Umlaute/],
  ])('%s', (_name, source, message) => {
    expect(() => readEnv(source)).toThrow(message);
  });
});
