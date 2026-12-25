import { useMemo, useState } from 'react';
import { distance, type Line, type LonLat, type Topic } from '@app/spiel';
import { count, formatDistance } from '../../../lib/format.ts';
import { fold, matches } from '../../../lib/search.ts';
import { LineBadge } from '../../../ui/controls.tsx';
import { usePlay } from '../play.tsx';
import { useRound, type Terrain } from '../round-context.ts';

const MAX_SHOWN = 30;

/** Fragt, in welcher Linie die Suchenden sitzen und wohin sie fährt. */
export function LineChoice({ onPick }: { onPick: (topic: Topic) => void }) {
  const { terrain } = useRound();
  const [picked, setPicked] = useState<Line | null>(null);
  if (!picked) {
    return (
      <div className="stack">
        <h3>In welcher Linie sitzt ihr?</h3>
        <LineSearch onPick={(id) => setPicked(terrain.lines.get(id)!)} />
      </div>
    );
  }
  return (
    <div className="stack">
      <h3>Wohin fährt die Linie {picked.ref}?</h3>
      <ul className="list">
        {waysOf(picked, terrain).map(({ id, ends, stations }) => (
          <li key={id}>
            <button
              type="button"
              className="list__open"
              onClick={() => onPick({ kind: 'match', line: picked.id, variant: id })}
            >
              <span className="list__name">{ends.join(' → ')}</span>
              <small>{count(stations, 'Haltestelle', 'Haltestellen')} im Gebiet</small>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Die Linien in der Nähe und eine Suche über alle */
export function LineSearch({
  max = MAX_SHOWN,
  marked,
  onPick,
}: {
  max?: number;
  /** Linien, bei denen dieser Text dabeisteht */
  marked?: { ids: string[]; text: string };
  onPick: (line: string) => void;
}) {
  const { own } = usePlay();
  const { terrain } = useRound();
  const [query, setQuery] = useState('');
  const from = own.position?.position;
  const entries = useMemo(() => entriesOf(terrain, from), [terrain, from]);
  const hits = search(entries, query);
  return (
    <div className="stack">
      <input
        className="input"
        type="search"
        aria-label="Linie oder Ziel suchen"
        placeholder="Linie oder Ziel suchen"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {hits.length === 0 && <p className="muted">Keine Linie gefunden.</p>}
      <ul className="list">
        {hits.slice(0, max).map(({ line, ways, away }) => {
          const isMarked = marked?.ids.includes(line.id);
          return (
            <li key={line.id}>
              <button
                type="button"
                className="list__open"
                aria-pressed={isMarked}
                onClick={() => onPick(line.id)}
              >
                <span className="list__name">
                  <LineBadge line={line} /> {ways[0].ends.join(' – ')}
                  {isMarked && <span className="tag">{marked?.text}</span>}
                </span>
                {Number.isFinite(away) && (
                  <small>nächster Halt {formatDistance(away)} von dir</small>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {hits.length > max && (
        <p className="muted">Und {hits.length - max} weitere, such nach Nummer oder Ziel.</p>
      )}
    </div>
  );
}

interface Entry {
  line: Line;
  /** Laufwege mit Start und Ziel, der übliche zuerst */
  ways: { id: string; ends: string[]; stations: number }[];
  /** Meter bis zur nächsten Haltestelle dieser Linie */
  away: number;
  text: string;
}

/** Alle Linien, vorn die mit einer Haltestelle ganz in der Nähe */
function entriesOf(terrain: Terrain, from: LonLat | undefined): Entry[] {
  const away = new Map<string, number>();
  if (from) {
    for (const station of terrain.stations.values()) {
      const meters = distance(from, station.position);
      for (const id of station.lines) away.set(id, Math.min(away.get(id) ?? Infinity, meters));
    }
  }
  const entries = [...terrain.lines.values()].flatMap((line): Entry[] => {
    const ways = waysOf(line, terrain);
    if (ways.length === 0) return [];
    const text = fold([line.label, ...ways.flatMap((way) => way.ends)].join(' '));
    return [{ line, ways, away: away.get(line.id) ?? Infinity, text }];
  });
  return entries.sort(
    (a, b) =>
      (a.away === b.away ? 0 : a.away - b.away) ||
      a.line.ref.localeCompare(b.line.ref, 'de', { numeric: true }),
  );
}

/** Wer „2“ eingibt, meint die Linie 2 und erst danach die S2 oder die 12. */
function search(entries: Entry[], query: string): Entry[] {
  const wanted = fold(query.trim());
  if (!wanted) return entries;
  const hits = entries.filter(({ text }) => matches(text, wanted));
  const isExact = ({ line }: Entry) => fold(line.ref).replace(/\s/g, '') === wanted.replace(/\s/g, '');
  return [...hits.filter(isExact), ...hits.filter((entry) => !isExact(entry))];
}

function waysOf({ variants }: Line, { stations }: Terrain): Entry['ways'] {
  const nameOf = (id: string | undefined) => stations.get(id ?? '')?.name ?? '?';
  // Oft gibt es denselben Laufweg in OSM mehrfach.
  const ways = new Map<string, Entry['ways'][0]>();
  for (const { id, from, to, stations: stops } of variants) {
    const ends = [from ?? nameOf(stops[0]), to ?? nameOf(stops.at(-1))];
    const key = [...ends, ...stops].join();
    if (stops.length > 0 && !ways.has(key)) ways.set(key, { id, ends, stations: stops.length });
  }
  return [...ways.values()].sort((a, b) => b.stations - a.stations);
}
