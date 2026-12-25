import { useMemo } from 'react';
import {
  bboxOf,
  districtsAt,
  editedStationIds,
  extentM,
  markChecked,
  positionOf,
  renameStation,
  resetStation,
  suggestedSplit,
  WIDE_STATION_M,
  type ActiveStation,
  type Line,
  type Region,
  type RegionEdits,
  type StationProblem,
} from '@app/spiel';
import { count, formatDistance, osmUrl } from '../../lib/format.ts';
import { Button, Chip, LineBadge, LineBadges, Notice, Switch } from '../../ui/controls.tsx';
import { Districts } from '../../ui/districts.tsx';
import { BackButton, EntryList, type Entry } from './list.tsx';
import { MergeView, RenameStation, SplitView } from './station-edit.tsx';
import { withKey, type ReviewProps, type View } from './state.ts';

export interface StationsProps extends ReviewProps {
  view: Extract<View, { tab: 'stations' }>;
  /** Die Importdaten. Von ihnen gehen alle Änderungen aus. */
  imported: Region;
  replace: (next: RegionEdits) => void;
  /** Auch die gestrichenen Haltestellen */
  stations: ActiveStation[];
  lines: Map<string, Line>;
  problems: StationProblem[];
  /** Beim Aufteilen angehakte Halte */
  picked: string[];
  setPicked: (stops: string[]) => void;
  /** Haltestelle, mit der gerade zusammengelegt werden soll */
  mergeWith: string | null;
  setMergeWith: (id: string | null) => void;
}

/** Ein Hinweis in ein paar Wörtern, für die Liste */
function shortly(problem: StationProblem, names: Map<string, string>): string {
  if (problem.kind === 'wide') return `${formatDistance(problem.extentM)} ausgedehnt`;
  if (problem.kind === 'unnamed') return 'kein Name in OSM';
  return `${formatDistance(problem.distanceM)} neben „${names.get(problem.other)}“`;
}

/** Alle Hinweise zu einer Haltestelle, auch Paare, die unter der anderen stehen */
function concerning(problems: StationProblem[], id: string): StationProblem[] {
  return problems.flatMap((p): StationProblem[] => {
    if (p.station === id) return [p];
    return p.kind === 'close' && p.other === id ? [{ ...p, station: id, other: p.station }] : [];
  });
}

export function StationList({ stations, lines, problems, edits, view, update, go }: StationsProps) {
  const check = Boolean(view.check);
  const flagged = useMemo(() => [...new Set(problems.map((p) => p.station))], [problems]);
  const entries = useMemo(() => {
    const off = new Set(edits.stationsOff);
    const byId = new Map(stations.map((s) => [s.id, s]));
    const names = new Map(stations.map((s) => [s.id, s.name]));
    const listed = check ? flagged.map((id) => byId.get(id)!) : stations;
    return listed.map((station): Entry => {
      const reasons = check && problems.filter((p) => p.station === station.id);
      return {
        key: station.id,
        name: station.name,
        on: !off.has(station.id),
        content: (
          <>
            <span className="list__name">{station.name}</span>
            <LineBadges lines={station.lines.map((id) => lines.get(id)!)} />
            {reasons && <small>{reasons.map((p) => shortly(p, names)).join(', ')}</small>}
          </>
        ),
      };
    });
  }, [stations, lines, problems, flagged, check, edits.stationsOff]);

  const off = new Set(edits.stationsOff);
  return (
    <div className="stack">
      <p className="muted">
        {count(stations.filter((s) => !off.has(s.id)).length, 'Haltestelle spielt', 'Haltestellen spielen')}{' '}
        mit.
      </p>
      {(flagged.length > 0 || check) && (
        <div className="chips">
          <Chip checked={check} onChange={(on) => go({ tab: 'stations', check: on || undefined })}>
            Nur zu prüfende ({flagged.length})
          </Chip>
        </div>
      )}
      {check && flagged.length === 0 ? (
        <Notice>Nichts mehr zu prüfen.</Notice>
      ) : (
        <EntryList
          entries={entries}
          searchLabel="Haltestelle suchen"
          onOpen={(id) => go({ tab: 'stations', id, check: view.check }, { fly: true })}
          onToggle={(id, on) => update({ stationsOff: withKey(edits.stationsOff, id, !on) })}
        />
      )}
    </div>
  );
}

/** Zwischen welchen Haltestellen die Linien hier halten. Das hilft beim Benennen. */
function neighboursOf(region: Region, id: string, served: Line[]) {
  const names = new Map(region.stations.map((s) => [s.id, s.name]));
  const seen = new Set<string>();
  return served.flatMap((line) => {
    const key = `${line.ref} ${line.colour}`;
    if (seen.has(key)) return [];
    for (const { stations } of line.variants) {
      const i = stations.indexOf(id);
      const around = i < 0 ? [] : [stations[i - 1], stations[i + 1]].filter(Boolean);
      if (around.length === 0) continue;
      seen.add(key);
      return [{ line, names: around.map((s) => `„${names.get(s)}“`) }];
    }
    return [];
  });
}

export function StationDetail(props: StationsProps & { id: string }) {
  const { id, imported, region, stations, lines, problems, edits, view } = props;
  const { update, replace, go, setPicked, setMergeWith } = props;
  const station = stations.find((s) => s.id === id);
  const full = region.stations.find((s) => s.id === id);
  const locatedIn = useMemo(
    () => (station ? districtsAt(region.adminLevels, station.position) : []),
    [region.adminLevels, station],
  );
  const back = (
    <BackButton onClick={() => go({ tab: 'stations', check: view.check })}>
      {view.check ? 'Zu prüfende Haltestellen' : 'Alle Haltestellen'}
    </BackButton>
  );
  if (!station || !full) {
    return (
      <div className="stack">
        {back}
        <p>An dieser Haltestelle hält keine Linie, die mitspielt.</p>
      </div>
    );
  }
  if (view.action === 'merge') return <MergeView {...props} station={station} full={full} />;
  if (view.action === 'split') return <SplitView {...props} station={station} full={full} />;

  const names = new Map(stations.map((s) => [s.id, s.name]));
  const served = station.lines.map((lineId) => lines.get(lineId)!);
  const own = concerning(problems, id);
  const flagged = [...new Set(problems.map((p) => p.station))];
  const next = flagged[(flagged.indexOf(id) + 1) % flagged.length];
  const wide = extentM(full.stops.map(positionOf)) > WIDE_STATION_M;
  const checked = edits.stationsChecked?.includes(id);
  const edited = editedStationIds(imported, edits).has(id);
  // Selbst abgetrennte Haltestellen gibt es in OSM nicht, dort steht nur der Halt.
  const osmObject = id.startsWith('x') ? full.stops[0].id : id;

  const merge = (other: string | null) => {
    setMergeWith(other);
    go({ tab: 'stations', id, check: view.check, action: 'merge' });
  };
  const split = () => {
    setPicked(wide ? suggestedSplit(full) : []);
    go(
      { tab: 'stations', id, check: view.check, action: 'split' },
      { bbox: bboxOf(full.stops.map(positionOf)) },
    );
  };
  const reset = () => {
    replace(resetStation(imported, edits, id));
    // Eine selbst abgetrennte Haltestelle verschwindet dabei, ihre Halte gehen zurück.
    const home = imported.stations.find((s) => s.stops.some((p) => p.id === full.stops[0].id))!;
    if (!imported.stations.some((s) => s.id === id)) {
      go({ tab: 'stations', id: home.id, check: view.check }, { fly: true });
    }
  };

  return (
    <div className="stack">
      {back}
      <div>
        <h2>
          {station.name} {edited && <span className="tag">geändert</span>}
        </h2>
        <Districts of={locatedIn} />
      </div>
      {own.map((problem) => (
        <Notice key={problem.kind === 'close' ? problem.other : problem.kind} kind="warning">
          {problem.kind === 'wide' && (
            <p>
              Die Halte liegen bis zu {formatDistance(problem.extentM)} auseinander. Vermutlich
              gehören nicht alle dazu.
            </p>
          )}
          {problem.kind === 'unnamed' && (
            <>
              <p>In OpenStreetMap steht hier kein Name.</p>
              {neighboursOf(region, id, served).slice(0, 3).map(({ line, names: around }) => (
                <p key={line.id}>
                  <LineBadge line={line} /> {around.length === 2 ? 'zwischen ' : 'neben '}
                  {around.join(' und ')}
                </p>
              ))}
            </>
          )}
          {problem.kind === 'close' && (
            <>
              <p>
                Nur {formatDistance(problem.distanceM)} entfernt liegt „{names.get(problem.other)}“.
                Vielleicht ist es dieselbe Haltestelle.
              </p>
              <Button variant="main" onClick={() => merge(problem.other)}>
                Mit „{names.get(problem.other)}“ zusammenlegen
              </Button>
            </>
          )}
        </Notice>
      ))}
      {checked && (
        <p className="muted">
          Als geprüft markiert.{' '}
          <button type="button" className="link-button" onClick={() => replace(markChecked(edits, id, false))}>
            Zurücknehmen
          </button>
        </p>
      )}
      <Switch
        label="Spielt mit"
        checked={!edits.stationsOff.includes(id)}
        onChange={(on) => update({ stationsOff: withKey(edits.stationsOff, id, !on) })}
      />
      <div className="actions">
        <RenameStation
          key={id}
          name={station.name}
          onRename={(name) => replace(renameStation(imported, edits, id, name))}
        />
        <Button onClick={() => merge(null)}>Zusammenlegen</Button>
        {full.stops.length > 1 && (
          <Button variant={wide && own.length > 0 ? 'main' : 'plain'} onClick={split}>
            Aufteilen
          </Button>
        )}
        {own.length > 0 && <Button onClick={() => replace(markChecked(edits, id, true))}>Passt so</Button>}
        {edited && <Button onClick={reset}>Änderungen zurücknehmen</Button>}
      </div>
      {view.check && next && next !== id && (
        <Button
          variant={own.length === 0 ? 'main' : 'plain'}
          onClick={() => go({ tab: 'stations', id: next, check: true }, { fly: true })}
        >
          Nächste prüfen ({flagged.length})
        </Button>
      )}
      <h3>Linien</h3>
      <ul className="list">
        {served.map((line) => (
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
        {full.stops.length === 1
          ? 'In OpenStreetMap ist hier ein einzelner Halt eingetragen.'
          : `Zusammengefasst aus ${full.stops.length} Bahnsteigen und Haltepunkten. Auf der Karte sind es die kleinen Punkte.`}
      </p>
      <OsmLink id={osmObject} />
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
