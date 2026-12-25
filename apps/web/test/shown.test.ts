import { describe, expect, test } from 'vitest';
import type { Topic } from '@app/spiel';
import { config } from '../../../tests/helpers/job.ts';
import {
  askedAbout,
  COLOURS,
  shortCodes,
  withColours,
  type MapItem,
} from '../src/screens/play/shown/items.ts';

/** Was sich auf der Karte einblenden lässt */

const places = (...ids: string[]): MapItem[] => ids.map((id) => ({ kind: 'place', id }));

describe('Auswahl', () => {
  test('jeder Ortstyp und jede Ebene steht einmal da, auch wenn mehrere Fragen danach fragen', () => {
    const choices: Topic[] = [
      { kind: 'match', place: 'park' },
      { kind: 'match', level: 'gemeinde' },
      { kind: 'radar', radiusM: 1000 },
      { kind: 'measure', place: 'park' },
      { kind: 'measure', level: 'gemeinde' },
      { kind: 'tentacle', place: 'museum', radiusM: 2000 },
    ];
    expect(askedAbout(choices)).toEqual([
      { kind: 'place', id: 'park' },
      { kind: 'level', id: 'gemeinde' },
      { kind: 'place', id: 'museum' },
    ]);
  });
});

describe('Farben', () => {
  const coloursOf = (items: MapItem[]) => items.map(({ id, colour }) => [id, colour]);

  test('was schon auf der Karte liegt, behält seine, und eine frei gewordene ist als Nächste dran', () => {
    const three = withColours(places('park', 'museum', 'kino'), []);
    expect(coloursOf(three)).toEqual([
      ['park', COLOURS[0]],
      ['museum', COLOURS[1]],
      ['kino', COLOURS[2]],
    ]);
    const two = withColours(places('park', 'kino'), three);
    expect(two).toEqual([three[0], three[2]]);
    expect(coloursOf(withColours(places('park', 'zoo', 'kino'), two))).toEqual([
      ['park', COLOURS[0]],
      ['kino', COLOURS[2]],
      ['zoo', COLOURS[1]],
    ]);
  });

  test('gibt es mehr als Farben, wiederholt sich jede gleich oft', () => {
    const many = withColours(places(...Array.from({ length: 2 * COLOURS.length }, (_, i) => `ort${i}`)), []);
    expect(many.map((item) => item.colour)).toEqual([...COLOURS, ...COLOURS]);
  });

  test('Linien bringen ihre eigene mit', () => {
    const line: MapItem = { kind: 'line', id: 'S1', colour: '#00a651' };
    expect(withColours([line, ...places('park')], [])).toEqual([
      line,
      { kind: 'place', id: 'park', colour: COLOURS[0] },
    ]);
  });
});

describe('Kürzel', () => {
  const codesOf = (...names: string[]) => [
    ...shortCodes(names.map((name, i) => ({ id: String(i), name }))).values(),
  ];

  test('ein Buchstabe genügt, wenn ihn kein anderer Ort hat', () => {
    expect(codesOf('Park', 'Museum', 'Zoo')).toEqual(['P', 'M', 'Z']);
  });

  test('sonst kommt der Buchstabe dazu, an dem sich die Namen unterscheiden', () => {
    expect(codesOf('Kirche', 'Kino', 'Krankenhaus')).toEqual(['Kc', 'Kn', 'Kr']);
    expect(codesOf('Bad', 'Bar', 'Bus')).toEqual(['Bd', 'Br', 'Bu']);
    expect(codesOf('Schwimmbad', 'Schloss', 'Park')).toEqual(['Sw', 'Sl', 'P']);
    expect(codesOf('U-Boot', 'Ufer')).toEqual(['Ub', 'Uf']);
  });

  test('in der mitgelieferten Liste hat jeder Ortstyp ein eigenes', () => {
    const codes = [...shortCodes(config.placeTypes).values()];
    expect(codes).toHaveLength(config.placeTypes.length);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
