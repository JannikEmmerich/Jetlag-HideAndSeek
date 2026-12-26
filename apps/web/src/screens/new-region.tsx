import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  bboxOfArea,
  multiPolygonAreaM2,
  slug,
  type Bbox,
  type ImportRequest,
  type LonLat,
  type MultiPolygonCoords,
  type SearchHit,
  type SetupInfo,
} from '@app/spiel';
import { api, saveResponse } from '../lib/api.ts';
import {
  atPlace,
  clearDraft,
  countryPart,
  loadDraft,
  nameOf,
  saveDraft,
  type Draft,
} from '../lib/draft.ts';
import { formatKm } from '../lib/format.ts';
import { mergeParts } from '../lib/merge.ts';
import { joinNames, withDrawn, withPart, type AreaPart } from '../lib/parts.ts';
import { navigate } from '../lib/router.tsx';
import { useAction, useLoad } from '../lib/use-async.ts';
import { DrawArea } from '../map/draw-area.tsx';
import { FlyTo, MapView } from '../map/map-view.tsx';
import { Outline } from '../map/outline.tsx';
import { Button, Chip, Field, Loading, Notice, Switch } from '../ui/controls.tsx';
import { Header, Page } from '../ui/page.tsx';
import { Split } from '../ui/split.tsx';
import { UploadButton } from './regions.tsx';

/** Ausschnitt beim Öffnen: Deutschland */
const START: Bbox = [5.9, 47.3, 15, 55];
/** Ab dieser Größe des Rechtecks lohnt sich ein OSM-Auszug. */
const LARGE_KM2 = 5000;

export default function NewRegionScreen({ mapStyle }: { mapStyle: string }) {
  const [setup, reload] = useLoad(api.setup);
  if (setup.status === 'ready') return <NewRegion setup={setup.data} mapStyle={mapStyle} />;
  return (
    <Page>
      <Header title="Neues Gebiet" back="/" />
      {setup.status === 'loading' ? (
        <Loading />
      ) : (
        <Notice kind="error">
          {setup.message}
          <Button onClick={reload}>Noch einmal versuchen</Button>
        </Notice>
      )}
    </Page>
  );
}

function NewRegion({ setup, mapStyle }: { setup: SetupInfo; mapStyle: string }) {
  const [draft, setDraft] = useState(() => loadDraft(setup));
  const [drawing, setDrawing] = useState(false);
  const [drawn, setDrawn] = useState<MultiPolygonCoords | null>(null);
  const [focus, setFocus] = useState<Bbox | null>(null);
  useEffect(() => saveDraft(draft), [draft]);
  const change = useCallback((part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part })), []);

  const { parts } = draft;
  const { area, broken } = useMemo(() => {
    try {
      return { area: mergeParts(parts), broken: false };
    } catch (error) {
      console.error(error);
      return { area: null, broken: true };
    }
  }, [parts]);
  const areaKm2 = useMemo(() => (area ? multiPolygonAreaM2(area) / 1e6 : 0), [area]);

  /** Ändert die Teile. Ein geleerter Name richtet sich danach wieder nach ihnen. */
  const changeParts = (next: (parts: AreaPart[]) => AreaPart[]) => {
    setFocus(null);
    setDraft((d) => ({ ...d, name: d.name || null, parts: next(d.parts) }));
  };
  // Was schon fertig gezeichnet ist, geht auch dann nicht verloren, wenn es über die Suche weitergeht.
  const endDrawing = (keep: boolean) => {
    if (keep && drawn) changeParts((list) => withDrawn(list, drawn));
    setDrawn(null);
    setDrawing(false);
  };

  return (
    <Split
      mapOnly={drawing}
      map={
        <MapView styleUrl={mapStyle} bounds={START}>
          <Outline area={area} fit={!drawing} shade={!drawing} />
          {drawing && <DrawArea onChange={setDrawn} />}
          <FlyTo bbox={focus} />
        </MapView>
      }
    >
      <div className="panel__head">
        <Header title={drawing ? 'Fläche' : 'Neues Gebiet'} back={drawing ? undefined : '/'}>
          {drawing && (
            <>
              <Button onClick={() => endDrawing(false)}>Abbrechen</Button>
              <Button variant="main" disabled={!drawn} onClick={() => endDrawing(true)}>
                Fertig
              </Button>
            </>
          )}
        </Header>
      </div>
      <div className="panel__body">
          <ol className="numbered stack--wide">
            <li>
              <section className="stack">
                <h2>Wo spielt ihr?</h2>
                {parts.length > 0 && (
                  <PartList
                    parts={parts}
                    onRemove={(id) => changeParts((list) => list.filter((p) => p.id !== id))}
                  />
                )}
                <AreaPicker
                  setup={setup}
                  onChoose={(hit, area) => {
                    if (area) endDrawing(true);
                    setDraft((d) => atPlace(d, hit.country, setup));
                    if (area) changeParts((list) => withPart(list, area));
                    else setFocus(hit.bbox);
                  }}
                />
                <Button disabled={drawing} onClick={() => setDrawing(true)}>
                  {parts.length > 0 ? 'Noch eine Fläche zeichnen' : 'Fläche selbst zeichnen'}
                </Button>
                {broken && (
                  <Notice kind="error">
                    Diese Flächen lassen sich nicht zusammenfassen. Entferne eine davon und zeichne
                    sie stattdessen selbst.
                  </Notice>
                )}
                {area && !drawing && (
                  <>
                    <Field
                      label="Name des Gebiets"
                      value={nameOf(draft)}
                      maxLength={80}
                      onChange={(event) => change({ name: event.target.value })}
                      hint={`Die Fläche auf der Karte ist ${formatKm(areaKm2, 'km²')} groß.`}
                    />
                    <CountryPicker setup={setup} draft={draft} onChange={change} />
                  </>
                )}
              </section>
            </li>
            <li>
              <section className="stack">
                <h2>Womit fahrt ihr?</h2>
                <ModePicker setup={setup} draft={draft} onChange={change} />
                <details>
                  <summary>Ortstypen und Grenzen ändern</summary>
                  <Advanced setup={setup} draft={draft} onChange={change} />
                </details>
              </section>
            </li>
            <li>
              <section className="stack">
                <h2>Daten laden</h2>
                <Start setup={setup} draft={draft} area={area} onChange={change} />
              </section>
            </li>
          </ol>
      </div>
    </Split>
  );
}

/** Was zusammen das Gebiet ergibt */
function PartList({ parts, onRemove }: { parts: AreaPart[]; onRemove: (id: string) => void }) {
  return (
    <>
      <ul className="list" aria-label="Teile des Gebiets">
        {parts.map((part) => (
          <li key={part.id}>
            <span className="list__part">
              <span className="list__name">{part.name}</span>
              <small>{formatKm(multiPolygonAreaM2(part.area) / 1e6, 'km²')}</small>
            </span>
            <button
              type="button"
              className="link-button"
              aria-label={`${part.name} entfernen`}
              onClick={() => onRemove(part.id)}
            >
              Entfernen
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">
        Du kannst weitere Orte suchen oder Flächen zeichnen. Alles zusammen wird euer Gebiet.
      </p>
    </>
  );
}

/** Das Land bestimmt, wie die Verwaltungsgrenzen heißen und auf welchen Ebenen sie liegen. */
function CountryPicker({ setup, draft, onChange }: PartProps) {
  const levels = draft.adminLevels.filter((level) => level.on).map((level) => level.name);
  return (
    <label className="field">
      <span className="field__label">Land</span>
      <select
        className="input"
        value={draft.country}
        onChange={(event) =>
          onChange(countryPart(setup.countries.find((c) => c.id === event.target.value)!))
        }
      >
        {setup.countries.map((country) => (
          <option key={country.id} value={country.id}>
            {country.name}
          </option>
        ))}
      </select>
      {levels.length > 0 && <small>Grenzen für die Fragen: {joinNames(levels)}</small>}
    </label>
  );
}

/** Ortssuche. Sie fragt den Dienst nur auf Knopfdruck, das verlangen dessen Regeln. */
function AreaPicker({
  setup,
  onChoose,
}: {
  setup: SetupInfo;
  /** null: Zu diesem Treffer kennt OpenStreetMap keine Fläche. */
  onChoose: (hit: SearchHit, area: AreaPart | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  // Während der Umriss lädt, kann jemand auf der Karte weiterzeichnen.
  const chosen = useRef(onChoose);
  chosen.current = onChoose;

  if (!setup.search) {
    return (
      <p className="muted">
        Die Ortssuche ist auf diesem Server aus. Wie du sie einschaltest, steht in der Datei
        .env.example.
      </p>
    );
  }

  const search = (event: FormEvent) => {
    event.preventDefault();
    if (query.trim().length < 2) return;
    setMissing(null);
    void run(async () => setHits(await api.search(query)));
  };

  const choose = (hit: SearchHit) => {
    setMissing(null);
    void run(async () => {
      const outline = hit.mayHaveOutline ? await api.outline(hit.osm) : null;
      if (outline?.area) {
        chosen.current(hit, { id: hit.osm, name: outline.name || hit.name, area: outline.area });
        setHits(null);
        setQuery('');
      } else {
        chosen.current(hit, null);
        setMissing(hit.name);
      }
    });
  };

  return (
    <>
      <form onSubmit={search} role="search">
        <label className="field">
          <span className="field__label">Stadt, Landkreis oder Land</span>
          <span className="input-row">
            <input
              className="input"
              type="search"
              placeholder="z. B. Karlsruhe"
              enterKeyHint="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button type="submit" variant="main" busy={busy}>
              Suchen
            </Button>
          </span>
        </label>
      </form>
      {error && <Notice kind="error">{error}</Notice>}
      {missing && (
        <Notice kind="warning">
          Für „{missing}“ ist in OpenStreetMap keine Fläche eingetragen. Nimm einen anderen Treffer
          oder zeichne die Fläche selbst.
        </Notice>
      )}
      {hits?.length === 0 && <p className="muted">Dazu gibt es keinen Treffer.</p>}
      {hits && hits.length > 0 && (
        <div>
          <ul className="list" aria-label="Treffer">
            {hits.map((hit) => (
              <li key={hit.osm}>
                <button type="button" className="list__open" disabled={busy} onClick={() => choose(hit)}>
                  <span className="list__name">{hit.name}</span>
                  <small>{hit.detail}</small>
                </button>
              </li>
            ))}
          </ul>
          <small>
            Daten von{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap
            </a>
          </small>
        </div>
      )}
    </>
  );
}

interface PartProps {
  setup: SetupInfo;
  draft: Draft;
  onChange: (part: Partial<Draft>) => void;
}

function toggled(list: string[], id: string, on: boolean): string[] {
  return on ? [...list, id] : list.filter((other) => other !== id);
}

function ModePicker({ setup, draft, onChange }: PartProps) {
  const onDemand = setup.modes.filter((m) => !m.always).map((m) => m.name);
  return (
    <>
      <fieldset className="chips">
        <legend className="visually-hidden">Verkehrsmittel</legend>
        {setup.modes.map((mode) => (
          <Chip
            key={mode.id}
            checked={draft.selectedModes.includes(mode.id)}
            onChange={(on) => onChange({ selectedModes: toggled(draft.selectedModes, mode.id, on) })}
          >
            {mode.name}
          </Chip>
        ))}
      </fieldset>
      {onDemand.length > 0 && (
        <small>
          Nur auf Wunsch lädt die App: {joinNames(onDemand)}. Alles andere kommt immer mit, du kannst
          es später noch einschalten.
        </small>
      )}
    </>
  );
}

function Advanced({ setup, draft, onChange }: PartProps) {
  const changeLevel = (index: number, part: Partial<Draft['adminLevels'][number]>) =>
    onChange({
      adminLevels: draft.adminLevels.map((level, i) => (i === index ? { ...level, ...part } : level)),
    });
  return (
    <div className="stack stack--wide">
      <fieldset>
        <legend className="field__label">Ortstypen</legend>
        {setup.placeTypes.map((type) => (
          <Switch
            key={type.id}
            label={type.plural}
            checked={draft.placeTypes.includes(type.id)}
            onChange={(on) => onChange({ placeTypes: toggled(draft.placeTypes, type.id, on) })}
          />
        ))}
      </fieldset>
      <fieldset className="stack">
        <legend className="field__label">Verwaltungsgrenzen</legend>
        <ul className="levels">
          {draft.adminLevels.map((level, i) => (
            <li key={level.id}>
              <input
                className="input"
                aria-label="Bezeichnung"
                maxLength={60}
                value={level.name}
                onChange={(event) => changeLevel(i, { name: event.target.value })}
              />
              <LevelsInput
                key={draft.country}
                label={`OSM-Ebenen für ${level.name}`}
                levels={level.levels}
                onChange={(levels) => changeLevel(i, { levels })}
              />
              <Switch
                hideLabel
                label={`${level.name} laden`}
                checked={level.on}
                onChange={(on) => changeLevel(i, { on })}
              />
            </li>
          ))}
        </ul>
        <small>
          Die Zahlen sind die Werte von admin_level in OpenStreetMap. Mehrere trennst du mit Komma.
          Welche ein Land benutzt, steht im{' '}
          <a
            href="https://wiki.openstreetmap.org/wiki/Tag:boundary%3Dadministrative"
            target="_blank"
            rel="noreferrer"
          >
            OSM-Wiki
          </a>
          .
        </small>
      </fieldset>
    </div>
  );
}

function LevelsInput({
  label,
  levels,
  onChange,
}: {
  label: string;
  levels: number[];
  onChange: (levels: number[]) => void;
}) {
  const [text, setText] = useState(levels.join(', '));
  return (
    <input
      className="input"
      inputMode="numeric"
      aria-label={label}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        const parsed = event.target.value.split(/[^0-9]+/).filter(Boolean).map(Number);
        onChange([...new Set(parsed)]);
      }}
    />
  );
}

/** Prüft das Formular. Liefert den Auftrag oder sagt, was noch fehlt. */
function toRequest(draft: Draft, area: MultiPolygonCoords | null): ImportRequest | string {
  const name = nameOf(draft).trim();
  if (!area) return 'Wähle zuerst ein Gebiet: Such einen Ort oder zeichne die Fläche.';
  if (!name) return 'Gib dem Gebiet einen Namen.';
  if (draft.selectedModes.length === 0) return 'Wähle mindestens ein Verkehrsmittel.';
  const levels = draft.adminLevels.filter((level) => level.on);
  const broken = levels.find(
    (level) =>
      !level.name.trim() ||
      level.levels.length === 0 ||
      level.levels.length > 6 ||
      level.levels.some((n) => n < 2 || n > 12),
  );
  if (broken) {
    return `Die Verwaltungsgrenze „${broken.name}“ braucht einen Namen und OSM-Ebenen von 2 bis 12.`;
  }
  return {
    name,
    area,
    selectedModes: draft.selectedModes,
    placeTypes: draft.placeTypes,
    adminLevels: levels.map(({ on: _on, ...level }) => level),
  };
}

/** Größe des Rechtecks um das Gebiet. Danach fragt Overpass, auch wenn viel davon leer bleibt. */
function boxKm2(area: MultiPolygonCoords): number {
  const [west, south, east, north] = bboxOfArea(area);
  const ring: LonLat[] = [[west, south], [east, south], [east, north], [west, north], [west, south]];
  return multiPolygonAreaM2([[ring]]) / 1e6;
}

function Start({
  setup,
  draft,
  area,
  onChange,
}: PartProps & { area: MultiPolygonCoords | null }) {
  const { busy, error, run, setError } = useAction();
  const { source } = draft;
  const loadKm2 = useMemo(() => (area ? boxKm2(area) : 0), [area]);

  const withRequest = (action: (request: ImportRequest) => Promise<unknown>) => {
    const request = toRequest(draft, area);
    if (typeof request === 'string') setError(request);
    else void run(() => action(request));
  };

  return (
    <>
      {setup.extracts.length > 0 && (
        <label className="field">
          <span className="field__label">Quelle</span>
          <select
            className="input"
            value={source.kind === 'extract' ? source.file : ''}
            onChange={(event) =>
              onChange({
                source: event.target.value
                  ? { kind: 'extract', file: event.target.value }
                  : { kind: 'overpass' },
              })
            }
          >
            <option value="">Overpass ({setup.overpass})</option>
            {setup.extracts.map((extract) => (
              <option key={extract.file} value={extract.file}>
                {extract.file} ({formatKm(extract.sizeMb, 'MB')})
              </option>
            ))}
          </select>
        </label>
      )}
      {loadKm2 > LARGE_KM2 && source.kind === 'overpass' && (
        <Notice kind="warning">
          Overpass muss das ganze Rechteck um euer Gebiet laden, hier {formatKm(loadKm2, 'km²')}. Das
          sind viele Abfragen und kann je nach Server über eine Stunde dauern. Schneller geht es mit
          einem OSM-Auszug, zum Beispiel von Geofabrik, und dem Skript auf deinem Rechner.
        </Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <Button
        variant="main"
        className="button--wide"
        busy={busy}
        onClick={() =>
          withRequest(async (request) => {
            await api.startImport({ request, source });
            navigate('/import');
          })
        }
      >
        Import starten
      </Button>
      <small>
        {source.kind === 'overpass'
          ? 'Eine Großstadt dauert über Overpass einige Minuten.'
          : 'Der Auszug muss das ganze Gebiet samt Umland enthalten.'}
      </small>
      <details>
        <summary>Lieber auf meinem Rechner laden</summary>
        <OwnComputer
          fileName={`auftrag-${slug(nameOf(draft).trim())}.json`}
          busy={busy}
          onDownload={() =>
            withRequest(async (request) => {
              await saveResponse(await api.jobFile(request));
              saveDraft(draft);
            })
          }
        />
      </details>
    </>
  );
}

/** Anleitung für das Import-Skript */
function OwnComputer({
  fileName,
  busy,
  onDownload,
}: {
  fileName: string;
  busy: boolean;
  onDownload: () => void;
}) {
  const command = `node gebiet-import.mjs ${fileName}`;
  return (
    <div className="stack">
      <p>
        Das hilft, wenn Overpass deinen Server sperrt. Du brauchst{' '}
        <a href="https://nodejs.org/de/download" target="_blank" rel="noreferrer">
          Node.js
        </a>{' '}
        ab Version 22.
      </p>
      <ol className="numbered">
        <li>
          <div className="stack">
            <span>Lade Skript und Auftrag in denselben Ordner.</span>
            <div className="actions">
              <a className="button" href="/api/import-script" download="gebiet-import.mjs">
                Skript
              </a>
              <Button busy={busy} onClick={onDownload}>
                Auftrag
              </Button>
            </div>
          </div>
        </li>
        <li>
          <div className="stack">
            <span>Öffne dort ein Terminal und starte das Skript.</span>
            <Command text={command} />
            <details>
              <summary>Mit OSM-Auszug statt Overpass</summary>
              <div className="stack">
                <span>
                  Lade eine Datei mit der Endung .osm.pbf für eure Region, zum Beispiel von{' '}
                  <a href="https://download.geofabrik.de/europe/germany.html" target="_blank" rel="noreferrer">
                    Geofabrik
                  </a>
                  .
                </span>
                <Command text={`${command} --auszug DATEI.osm.pbf`} />
              </div>
            </details>
          </div>
        </li>
        <li>
          <div className="stack">
            <span>Lade die fertige Gebietsdatei hier hoch.</span>
            <UploadButton onDone={clearDraft} />
          </div>
        </li>
      </ol>
    </div>
  );
}

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="command">
      <code>{text}</code>
      <Button
        onClick={() => {
          // Ohne HTTPS gibt es keine Zwischenablage. Dann markiert man den Text von Hand.
          navigator.clipboard?.writeText(text).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        {copied ? 'Kopiert' : 'Kopieren'}
      </Button>
    </div>
  );
}
