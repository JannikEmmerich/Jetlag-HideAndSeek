import { useCallback, useEffect, useMemo, useState } from 'react';
import { lineColours } from '../../../lib/format.ts';
import { readJson, windowStorage, writeJson } from '../../../lib/storage.ts';
import { usePlay } from '../play.tsx';
import type { InRound, Terrain } from '../round-context.ts';
import { useBoard } from '../use-board.ts';
import {
  askedAbout,
  isSame,
  shortCodes,
  withColours,
  type MapItem,
  type Shown,
  type ShownItem,
} from './items.ts';

/** Was jemand auf der Karte eingeblendet hat. Nach dem Neuladen der Seite ist es noch da. */
export function useShown({ settings }: InRound, terrain: Terrain): Shown {
  const { accessKey } = usePlay();
  const { questions } = settings;
  const choices = useBoard('choices', [questions]);
  const storageKey = `karte-${accessKey.slice(0, 12)}`;
  const [chosen, setChosen] = useState<ShownItem[]>(() => readJson(windowStorage, storageKey, []));
  useEffect(() => writeJson(windowStorage, storageKey, chosen), [storageKey, chosen]);

  const lines = questions.match.on && questions.match.lines;
  const offered = useMemo(
    () => [
      ...askedAbout(choices ?? []),
      ...[...(lines ? terrain.lines.values() : [])].map((line): MapItem => ({
        kind: 'line',
        id: line.id,
        colour: lineColours(line).background,
      })),
    ],
    [choices, lines, terrain],
  );
  // Zwischen zwei Runden kann der Host Fragen abschalten.
  const items = useMemo(
    () => chosen.filter((item) => offered.some((other) => isSame(other, item))),
    [chosen, offered],
  );
  const show = useCallback(
    (wanted: MapItem[]) => setChosen((before) => withColours(wanted, before)),
    [],
  );
  const codes = useMemo(() => shortCodes([...terrain.placeTypes.values()]), [terrain]);
  return useMemo(() => ({ offered, items, show, codes }), [offered, items, show, codes]);
}
