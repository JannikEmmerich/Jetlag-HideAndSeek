import { useCallback, useRef } from 'react';
import type { RegionSummary } from '@app/spiel';
import { api } from '../lib/api.ts';
import { count, describeSource, formatKm } from '../lib/format.ts';
import { Link, navigate } from '../lib/router.tsx';
import { useAction, useLoad } from '../lib/use-async.ts';
import { Button, Loading, Notice } from '../ui/controls.tsx';
import { Logo, Page } from '../ui/page.tsx';

export function RegionsScreen({ name, onLogout }: { name: string; onLogout: () => void }) {
  const load = useCallback(() => Promise.all([api.regions(), api.importState()]), []);
  const [state, reload] = useLoad(load);
  const { error, run } = useAction();

  return (
    <Page>
      <header className="header">
        <Logo size={36} />
        <h1>{name}</h1>
        <button
          type="button"
          className="link-button"
          onClick={() => void run(async () => {
            await api.logout();
            onLogout();
          })}
        >
          Abmelden
        </button>
      </header>
      {error && <Notice kind="error">{error}</Notice>}

      <h2>Spielgebiete</h2>
      {state.status === 'loading' && <Loading />}
      {state.status === 'failed' && (
        <Notice kind="error">
          {state.message}
          <Button onClick={reload}>Noch einmal versuchen</Button>
        </Notice>
      )}
      {state.status === 'ready' && <RegionList regions={state.data[0]} importState={state.data[1]} />}

      <div className="actions">
        <Link href="/gebiete/neu" className="button button--main">
          Neues Gebiet
        </Link>
        <UploadButton />
      </div>
    </Page>
  );
}

function RegionList({
  regions,
  importState,
}: {
  regions: RegionSummary[];
  importState: Awaited<ReturnType<typeof api.importState>>;
}) {
  return (
    <>
      {importState.status !== 'idle' && (
        <Link href="/import" className="card">
          <strong>{importState.name}</strong>
          <span className="muted">
            {importState.status === 'running'
              ? 'Import läuft'
              : importState.status === 'failed'
                ? 'Import ist gescheitert'
                : 'Import ist fertig'}
          </span>
        </Link>
      )}
      {regions.length === 0 && importState.status === 'idle' && (
        <p className="muted">
          Noch ist keins da. Leg ein neues an, oder lade eine Gebietsdatei hoch, die das
          Import-Skript auf deinem Rechner erzeugt hat.
        </p>
      )}
      {regions.length > 0 && (
        <ul className="stack">
          {regions.map((region) => (
            <li key={region.id}>
              <Link href={`/gebiete/${region.id}`} className="card">
                <strong>{region.name}</strong>
                <span>
                  {count(region.stations, 'Haltestelle', 'Haltestellen')},{' '}
                  {count(region.lines, 'Linie', 'Linien')}, {count(region.places, 'Ort', 'Orte')}
                </span>
                <small>
                  {formatKm(region.areaKm2, 'km²')}, {describeSource(region.source)}
                </small>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Lädt eine Gebietsdatei hoch und öffnet das Gebiet. */
export function UploadButton({ onDone }: { onDone?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useAction();

  const upload = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      const region = await api.uploadRegion(file);
      onDone?.();
      navigate(`/gebiete/${region.id}`);
    });
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".json,.gz,application/json,application/gzip"
        hidden
        data-testid="gebietsdatei"
        onChange={(event) => {
          upload(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <Button busy={busy} onClick={() => input.current?.click()}>
        Gebietsdatei hochladen
      </Button>
      {error && <Notice kind="error">{error}</Notice>}
    </>
  );
}
