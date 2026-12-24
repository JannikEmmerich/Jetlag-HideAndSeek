import { useMemo, useState } from 'react';
import { distance, type ActiveStation, type LonLat } from '@app/spiel';
import { formatDistance } from '../../lib/format.ts';
import { fold, matches } from '../../lib/search.ts';
import { LineBadges } from '../../ui/controls.tsx';
import { useRound } from './round-context.ts';

const NEAREST = 5;
const MAX_HITS = 30;

/** Haltestellen in der Nähe und eine Suche über alle */
export function StationPicker({
  from,
  label,
  without,
  onPick,
}: {
  /** Ohne Standort bleibt nur die Suche. */
  from: LonLat | undefined;
  label: string;
  /** Haltestellen, die nicht zur Wahl stehen */
  without?: readonly string[];
  onPick: (station: ActiveStation) => void;
}) {
  const { terrain } = useRound();
  const [query, setQuery] = useState('');
  const entries = useMemo(() => {
    const all = [...terrain.stations.values()].map((station) => ({
      station,
      text: fold(station.name),
      away: from ? distance(from, station.position) : 0,
    }));
    return all.sort((a, b) => a.away - b.away || a.station.name.localeCompare(b.station.name, 'de'));
  }, [terrain, from]);
  const open = entries.filter(({ station }) => !without?.includes(station.id));
  const hits = query.trim()
    ? open.filter(({ text }) => matches(text, query)).slice(0, MAX_HITS)
    : from
      ? open.slice(0, NEAREST)
      : [];

  return (
    <div className="stack">
      <input
        className="input"
        type="search"
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {query.trim() && hits.length === 0 && <p className="muted">Keine Haltestelle gefunden.</p>}
      <ul className="list">
        {hits.map(({ station, away }) => (
          <li key={station.id}>
            <button type="button" className="list__open" onClick={() => onPick(station)}>
              <span className="list__name">
                {station.name}
                {from && <span className="tag">{formatDistance(away)}</span>}
              </span>
              <LineBadges lines={station.lines.map((id) => terrain.lines.get(id)!)} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
