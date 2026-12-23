import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  multiPolygonAreaM2,
  slug,
  type Bbox,
  type ImportRequest,
  type MultiPolygonCoords,
  type SearchHit,
  type SetupInfo,
} from '@app/spiel';
import { api, saveResponse } from '../lib/api.ts';
import { clearDraft, loadDraft, saveDraft, type Draft } from '../lib/draft.ts';
import { formatKm } from '../lib/format.ts';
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
/** Darüber lädt Overpass erfahrungsgemäß sehr lange oder bricht ab. */
const LARGE_KM2 = 3000;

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
  const [focus, setFocus] = useState<Bbox | null>(null);
  useEffect(() => saveDraft(draft), [draft]);
  const change = useCallback((part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part })), []);
  const setDrawn = useCallback(
    (area: MultiPolygonCoords | null) => change({ area }),
    [change],
  );

  const areaKm2 = useMemo(() => (draft.area ? multiPolygonAreaM2(draft.area) / 1e6 : 0), [draft.area]);

  return (
    <Split
      mapOnly={drawing}
      map={
        <MapView styleUrl={mapStyle} bounds={START}>
          {drawing ? <DrawArea onChange={setDrawn} /> : <Outline area={draft.area} fit />}
          <FlyTo bbox={focus} />
        </MapView>
      }
    >
      <div className="panel__head">
        <Header title="Neues Gebiet" back="/">
          {drawing && (
            <Button variant="main" disabled={!draft.area} onClick={() => setDrawing(false)}>
              Fertig
            </Button>
          )}
        </Header>
      </div>
      <div className="panel__body">
          <ol className="numbered stack--wide">
            <li>
              <section className="stack">
                <h2>Wo spielt ihr?</h2>
                <AreaPicker
                  setup={setup}
                  onArea={(area, name) => {
                    setFocus(null);
                    setDraft((d) => ({ ...d, area, name: name || d.name }));
                  }}
                  onFocus={setFocus}
                />
                <Button
                  disabled={drawing}
                  onClick={() => {
                    change({ area: null });
                    setDrawing(true);
                  }}
                >
                  Fläche selbst zeichnen
                </Button>
                {draft.area && !drawing && (
                  <Field
                    label="Name des Gebiets"
                    value={draft.name}
                    maxLength={80}
                    onChange={(event) => change({ name: event.target.value })}
                    hint={`Die Fläche auf der Karte ist ${formatKm(areaKm2, 'km²')} groß.`}
                  />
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
                <Start setup={setup} draft={draft} areaKm2={areaKm2} onChange={change} />
              </section>
            </li>
          </ol>
      </div>
    </Split>
  );
}

/** Ortssuche. Sie fragt den Dienst nur auf Knopfdruck, das verlangen dessen Regeln. */
function AreaPicker({
  setup,
  onArea,
  onFocus,
}: {
  setup: SetupInfo;
  onArea: (area: MultiPolygonCoords, name: string) => void;
  onFocus: (bbox: Bbox) => void;
}) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const { busy, error, run } = useAction();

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
        onArea(outline.area, outline.name);
        setHits(null);
        setQuery('');
      } else {
        onFocus(hit.bbox);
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

function joinNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`;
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
          {joinNames(onDemand)} lädt die App nur, wenn du es hier auswählst. Alles andere kommt immer
          mit, du kannst es später noch einschalten.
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
        <label className="field">
          <span className="visually-hidden">Land</span>
          <select
            className="input"
            value={draft.country}
            onChange={(event) => {
              const country = setup.countries.find((c) => c.id === event.target.value)!;
              onChange({
                country: country.id,
                adminLevels: country.levels.map((level) => ({ ...level, on: true })),
              });
            }}
          >
            {setup.countries.map((country) => (
              <option key={country.id} value={country.id}>
                {country.name}
              </option>
            ))}
          </select>
        </label>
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
function toRequest(draft: Draft): ImportRequest | string {
  if (!draft.area) return 'Wähle zuerst ein Gebiet: Such einen Ort oder zeichne die Fläche.';
  if (!draft.name.trim()) return 'Gib dem Gebiet einen Namen.';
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
    name: draft.name.trim(),
    area: draft.area,
    selectedModes: draft.selectedModes,
    placeTypes: draft.placeTypes,
    adminLevels: levels.map(({ on: _on, ...level }) => level),
  };
}

function Start({ setup, draft, areaKm2, onChange }: PartProps & { areaKm2: number }) {
  const { busy, error, run, setError } = useAction();
  const { source } = draft;

  const withRequest = (action: (request: ImportRequest) => Promise<unknown>) => {
    const request = toRequest(draft);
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
      {areaKm2 > LARGE_KM2 && source.kind === 'overpass' && (
        <Notice kind="warning">
          Für so große Gebiete ist Overpass langsam und bricht oft ab. Nimm besser einen OSM-Auszug,
          zum Beispiel von Geofabrik, und das Skript auf deinem Rechner.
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
          fileName={`auftrag-${slug(draft.name.trim())}.json`}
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
