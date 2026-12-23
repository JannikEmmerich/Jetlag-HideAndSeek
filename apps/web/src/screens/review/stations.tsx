import { useMemo } from 'react';
import type { ActiveStation, Line } from '@app/spiel';
import { count, osmUrl } from '../../lib/format.ts';
import { LineBadge, Switch } from '../../ui/controls.tsx';
import { BackButton, EntryList, type Entry } from './list.tsx';
import { withKey, type ReviewProps } from './state.ts';

export function Badges({ lines }: { lines: Line[] }) {
  // Mehrere OSM-Linien mit gleicher Nummer und Farbe sehen gleich aus, eine reicht.
  const unique = new Map(lines.map((line) => [`${line.ref} ${line.colour}`, line]));
  return (
    <span className="badges">
      {[...unique.values()].map((line) => (
        <LineBadge key={line.id} line={line} />
      ))}
    </span>
  );
}

interface StationsProps extends ReviewProps {
  /** Auch die gestrichenen Haltestellen */
  stations: ActiveStation[];
  lines: Map<string, Line>;
}

export function StationList({ stations, lines, edits, update, go }: StationsProps) {
  const entries = useMemo(() => {
    const off = new Set(edits.stationsOff);
    return stations.map((station): Entry => {
      const served = station.lines.map((id) => lines.get(id)!);
      return {
        key: station.id,
        name: station.name,
        on: !off.has(station.id),
        content: (
          <>
            <span className="list__name">{station.name}</span>
            <Badges lines={served} />
          </>
        ),
      };
    });
  }, [stations, lines, edits.stationsOff]);

  return (
    <div className="stack">
      <p className="muted">
        {count(entries.filter((e) => e.on).length, 'Haltestelle spielt', 'Haltestellen spielen')} mit.
      </p>
      <EntryList
        entries={entries}
        searchLabel="Haltestelle suchen"
        onOpen={(id) => go({ tab: 'stations', id }, { fly: true })}
        onToggle={(id, on) => update({ stationsOff: withKey(edits.stationsOff, id, !on) })}
      />
    </div>
  );
}

export function StationDetail({ id, region, stations, lines, edits, update, go }: StationsProps & { id: string }) {
  const station = stations.find((s) => s.id === id);
  const stops = region.stations.find((s) => s.id === id)?.stops.length ?? 0;
  if (!station) {
    return (
      <div className="stack">
        <BackButton onClick={() => go({ tab: 'stations' })}>Alle Haltestellen</BackButton>
        <p>An dieser Haltestelle hält keine Linie, die mitspielt.</p>
      </div>
    );
  }
  return (
    <div className="stack">
      <BackButton onClick={() => go({ tab: 'stations' })}>Alle Haltestellen</BackButton>
      <h2>{station.name}</h2>
      <Switch
        label="Spielt mit"
        checked={!edits.stationsOff.includes(id)}
        onChange={(on) => update({ stationsOff: withKey(edits.stationsOff, id, !on) })}
      />
      <h3>Linien</h3>
      <ul className="list">
        {station.lines
          .map((lineId) => lines.get(lineId)!)
          .map((line) => (
            <li key={line.id}>
              <button
                type="button"
                className="list__open list__open--inline"
                onClick={() => go({ tab: 'lines', id: line.id }, { fly: true })}
              >
                <LineBadge line={line} />
                <span>{line.label}</span>
              </button>
            </li>
          ))}
      </ul>
      <p className="muted">
        {stops === 1
          ? 'In OpenStreetMap ist hier ein einzelner Halt eingetragen.'
          : `Zusammengefasst aus ${stops} Bahnsteigen und Haltepunkten. Auf der Karte sind es die kleinen Punkte.`}
      </p>
      <OsmLink id={id} />
    </div>
  );
}

export function OsmLink({ id }: { id: string }) {
  return (
    <a href={osmUrl(id)} target="_blank" rel="noreferrer">
      In OpenStreetMap ansehen
    </a>
  );
}
