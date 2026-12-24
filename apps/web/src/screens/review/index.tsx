import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  activeStations,
  bboxOf,
  bboxOfArea,
  placeKey,
  type ActiveStation,
  type Bbox,
  type Region,
  type RegionEdits,
  type RegionSummary,
} from '@app/spiel';
import { api } from '../../lib/api.ts';
import { useLoad } from '../../lib/use-async.ts';
import { FlyTo, MapView } from '../../map/map-view.tsx';
import { Outline } from '../../map/outline.tsx';
import { Button, Loading, Notice } from '../../ui/controls.tsx';
import { Header, Page } from '../../ui/page.tsx';
import { Split } from '../../ui/split.tsx';
import { BorderDetail, BorderList } from './borders.tsx';
import { LineDetail, LineList, stationsOfLine } from './lines.tsx';
import { Overview } from './overview.tsx';
import { PlaceDetail, PlaceList, PlaceTypeList } from './places.tsx';
import { RegionLayers } from './region-layers.tsx';
import { StationDetail, StationList } from './stations.tsx';
import { useEdits, type SaveState, type View } from './state.ts';

const TABS: { id: View['tab']; name: string }[] = [
  { id: 'overview', name: 'Überblick' },
  { id: 'stations', name: 'Haltestellen' },
  { id: 'lines', name: 'Linien' },
  { id: 'places', name: 'Orte' },
  { id: 'borders', name: 'Grenzen' },
];

/** Prüfansicht: Der Host kontrolliert ein importiertes Gebiet und streicht falsche Einträge. */
export default function ReviewScreen({ id, mapStyle }: { id: string; mapStyle: string }) {
  const load = useCallback(() => Promise.all([api.region(id), api.regionData(id)]), [id]);
  const [state, reload] = useLoad(load);
  if (state.status === 'ready') {
    const [{ summary, edits }, region] = state.data;
    return <Review summary={summary} initialEdits={edits} region={region} mapStyle={mapStyle} />;
  }
  return (
    <Page>
      <Header title="Spielgebiet" back="/" />
      {state.status === 'loading' ? (
        <Loading />
      ) : (
        <Notice kind="error">
          {state.message}
          <Button onClick={reload}>Noch einmal versuchen</Button>
        </Notice>
      )}
    </Page>
  );
}

interface ReviewScreenProps {
  summary: RegionSummary;
  initialEdits: RegionEdits;
  region: Region;
  mapStyle: string;
}

function Review({ summary: initialSummary, initialEdits, region, mapStyle }: ReviewScreenProps) {
  const [summary, setSummary] = useState(initialSummary);
  const { edits, update, state, retry } = useEdits(summary.id, initialEdits, setSummary);
  const [view, setView] = useState<View>({ tab: 'overview' });
  const [camera, setCamera] = useState<Bbox | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const scrolls = useRef(new Map<string, number>());

  const stations = useMemo(() => activeStations(region, edits, true), [region, edits]);
  const lines = useMemo(() => new Map(region.lines.map((l) => [l.id, l])), [region]);
  const bounds = useMemo(() => bboxOfArea(region.area), [region]);

  const viewKey = JSON.stringify(view);
  const go = useCallback(
    (next: View, options: { fly?: boolean } = {}) => {
      if (body.current) scrolls.current.set(viewKey, body.current.scrollTop);
      setView(next);
      if (options.fly) setCamera(targetOf(next, region, stations));
    },
    [viewKey, region, stations],
  );
  // Zurück in der Liste geht es dort weiter, wo man war.
  useLayoutEffect(() => {
    body.current?.scrollTo(0, scrolls.current.get(viewKey) ?? 0);
  }, [viewKey]);

  const common = { region, edits, update, view, go };
  return (
    <Split
      map={
        <MapView styleUrl={mapStyle} bounds={bounds}>
          <Outline area={region.area} />
          <RegionLayers region={region} edits={edits} stations={stations} view={view} onPick={go} />
          <FlyTo bbox={camera} />
        </MapView>
      }
    >
      <div className="panel__head">
        <Header title={summary.name} back="/">
          <SaveStatus state={state} onRetry={retry} />
        </Header>
      </div>
      <div className="tabs" role="tablist" aria-label="Daten des Gebiets">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={view.tab === tab.id}
            onClick={() => go({ tab: tab.id })}
          >
            {tab.name}
          </button>
        ))}
      </div>
      <div className="panel__body" role="tabpanel" ref={body}>
        {view.tab === 'overview' && (
          <Overview region={region} edits={edits} summary={summary} onSummary={setSummary} />
        )}
        {view.tab === 'stations' && (
          <>
            <Keep hidden={Boolean(view.id)}>
              <StationList {...common} stations={stations} lines={lines} />
            </Keep>
            {view.id && <StationDetail {...common} id={view.id} stations={stations} lines={lines} />}
          </>
        )}
        {view.tab === 'lines' && (
          <>
            <Keep hidden={Boolean(view.id)}>
              <LineList {...common} />
            </Keep>
            {view.id && <LineDetail {...common} id={view.id} />}
          </>
        )}
        {view.tab === 'places' && (
          <>
            {!view.type && <PlaceTypeList {...common} />}
            {view.type && (
              <Keep hidden={Boolean(view.key)}>
                <PlaceList {...common} key={view.type} type={view.type} />
              </Keep>
            )}
            {view.key && <PlaceDetail {...common} placeKey={view.key} />}
          </>
        )}
        {view.tab === 'borders' &&
          (view.level ? <BorderDetail {...common} level={view.level} /> : <BorderList {...common} />)}
      </div>
    </Split>
  );
}

/** Versteckt eine Liste, statt sie abzubauen. So bleibt eine Suche darin erhalten. */
function Keep({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return <div hidden={hidden}>{children}</div>;
}

function SaveStatus({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === 'failed') {
    return (
      <Button variant="danger" onClick={onRetry}>
        Nicht gespeichert, noch einmal
      </Button>
    );
  }
  return (
    <span className="save-state" role="status">
      {state === 'saving' ? 'Speichert …' : state === 'saved' ? 'Gespeichert' : ''}
    </span>
  );
}

/** Kartenausschnitt, in dem der ausgewählte Eintrag gut zu sehen ist */
function targetOf(view: View, region: Region, stations: ActiveStation[]): Bbox | null {
  if (view.tab === 'stations') {
    const station = stations.find((s) => s.id === view.id);
    return station ? bboxOf([station.position]) : null;
  }
  if (view.tab === 'lines') {
    const line = region.lines.find((l) => l.id === view.id);
    const served = new Set(line && stationsOfLine(line));
    const points = stations.filter((s) => served.has(s.id)).map((s) => s.position);
    return points.length > 0 ? bboxOf(points) : null;
  }
  if (view.tab === 'places') {
    const place = region.places.find((p) => placeKey(p) === view.key);
    if (place) return bboxOf([[place.lon, place.lat]]);
    const course = region.courses.find((c) => placeKey(c) === view.key);
    return course ? bboxOf([...course.linesInside, ...course.linesOutside].flat()) : null;
  }
  if (view.tab === 'borders') {
    const area = region.adminLevels
      .find((l) => l.id === view.level)
      ?.areas.find((a) => a.id === view.area);
    return area ? bboxOfArea(area.area) : null;
  }
  return null;
}
