import { useRef, useState, type FormEvent } from 'react';
import {
  activeLineIds,
  activePlaces,
  activeStations,
  type Region,
  type RegionEdits,
  type RegionSummary,
} from '@app/spiel';
import { api } from '../../lib/api.ts';
import { describeSource, formatDate, formatKm, formatNumber } from '../../lib/format.ts';
import { navigate } from '../../lib/router.tsx';
import { useAction } from '../../lib/use-async.ts';
import { Button, Field, Notice } from '../../ui/controls.tsx';

interface OverviewProps {
  region: Region;
  edits: RegionEdits;
  summary: RegionSummary;
  onSummary: (summary: RegionSummary) => void;
}

export function Overview({ region, edits, summary, onSummary }: OverviewProps) {
  return (
    <div className="stack stack--wide">
      <p>
        Schau die Daten vor dem Spiel durch und schalte aus, was nicht stimmt. Tippe dafür auf die
        Karte oder geh die Listen durch.
      </p>
      <dl className="facts">
        <dt>Haltestellen</dt>
        <dd>{formatNumber(activeStations(region, edits).length)}</dd>
        <dt>Linien</dt>
        <dd>{formatNumber(activeLineIds(region, edits).size)}</dd>
        <dt>Orte</dt>
        <dd>{formatNumber(activePlaces(region, edits).length)}</dd>
        <dt>Fläche</dt>
        <dd>{formatKm(region.areaKm2, 'km²')}</dd>
        <dt>Quelle</dt>
        <dd>{describeSource(region.source)}</dd>
        <dt>Importiert</dt>
        <dd>{formatDate(region.createdAt)}</dd>
      </dl>
      {region.notes.length > 0 && (
        <section className="stack">
          <h2>Hinweise vom Import</h2>
          {region.notes.map((note, i) => (
            <Notice key={i} kind={note.kind}>
              {note.text}
            </Notice>
          ))}
        </section>
      )}
      <section className="stack">
        <h2>Gebiet verwalten</h2>
        <div className="actions">
          <Rename summary={summary} onSummary={onSummary} />
          <a className="button" href={`/api/regions/${summary.id}/file`} download>
            Gebietsdatei sichern
          </a>
          <Remove summary={summary} />
        </div>
      </section>
    </div>
  );
}

function Rename({ summary, onSummary }: Pick<OverviewProps, 'summary' | 'onSummary'>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(summary.name);
  const { busy, error, run } = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      onSummary(await api.renameRegion(summary.id, name));
      dialog.current?.close();
    });
  };

  return (
    <>
      <Button
        onClick={() => {
          setName(summary.name);
          dialog.current?.showModal();
        }}
      >
        Umbenennen
      </Button>
      <dialog ref={dialog}>
        <form className="stack" onSubmit={submit}>
          <Field
            label="Name des Gebiets"
            required
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          {error && <Notice kind="error">{error}</Notice>}
          <div className="actions">
            <Button onClick={() => dialog.current?.close()}>Abbrechen</Button>
            <Button type="submit" variant="main" busy={busy}>
              Umbenennen
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}

function Remove({ summary }: { summary: RegionSummary }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { busy, error, run } = useAction();
  return (
    <>
      <Button variant="danger" onClick={() => dialog.current?.showModal()}>
        Gebiet löschen
      </Button>
      <dialog ref={dialog} aria-labelledby="loeschen">
        <div className="stack">
          <h2 id="loeschen">{summary.name} löschen?</h2>
          <p>Die Daten und deine Änderungen daran sind dann weg. Ohne neuen Import oder gesicherte Gebietsdatei kommen sie nicht zurück.</p>
          {error && <Notice kind="error">{error}</Notice>}
          <div className="actions">
            <Button onClick={() => dialog.current?.close()}>Behalten</Button>
            <Button
              variant="danger"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await api.deleteRegion(summary.id);
                  navigate('/', { replace: true });
                })
              }
            >
              Löschen
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
