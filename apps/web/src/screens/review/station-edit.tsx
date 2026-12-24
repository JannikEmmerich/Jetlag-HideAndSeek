import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  bboxOf,
  centreOf,
  CLOSE_STATIONS_M,
  distance,
  mergeStations,
  moveStops,
  positionOf,
  suggestedSplit,
  UNNAMED_STATION,
  type ActiveStation,
  type Line,
  type LonLat,
  type Station,
} from '@app/spiel';
import { count, formatDirection, formatDistance } from '../../lib/format.ts';
import { Button, Choice, Field, LineBadges, Notice } from '../../ui/controls.tsx';
import { BackButton } from './list.tsx';
import type { StationsProps } from './stations.tsx';

/** Haltestellen umbenennen, zusammenlegen und aufteilen */

type ViewProps = StationsProps & { station: ActiveStation; full: Station };

/** Andere Haltestellen in der Nähe, die nächste zuerst */
function nearby(stations: ActiveStation[], from: LonLat, except: string, maxMeters: number) {
  return stations
    .filter((s) => s.id !== except)
    .map((s) => ({ station: s, meters: distance(from, s.position) }))
    .filter((n) => n.meters <= maxMeters)
    .sort((a, b) => a.meters - b.meters);
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby={titleId} onClose={onClose}>
      <div className="stack">
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function RenameStation({
  name,
  onRename,
}: {
  name: string;
  onRename: (name: string) => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  const unnamed = name === UNNAMED_STATION;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onRename(value!);
    setValue(null);
  };
  return (
    <>
      <Button variant={unnamed ? 'main' : 'plain'} onClick={() => setValue(unnamed ? '' : name)}>
        Umbenennen
      </Button>
      {value !== null && (
        <Modal title="Haltestelle umbenennen" onClose={() => setValue(null)}>
          <form className="stack" onSubmit={submit}>
            <Field
              label="Name der Haltestelle"
              required
              pattern=".*\S.*"
              maxLength={120}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            <div className="actions">
              <Button onClick={() => setValue(null)}>Abbrechen</Button>
              <Button type="submit" variant="main">
                Speichern
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function MergeView(props: ViewProps) {
  const { station, stations, lines, view, go, mergeWith, setMergeWith } = props;
  const near = nearby(stations, station.position, station.id, 1000).slice(0, 8);
  const other = stations.find((s) => s.id === mergeWith);
  return (
    <div className="stack">
      <BackButton onClick={() => go({ tab: 'stations', id: station.id, check: view.check })}>
        {station.name}
      </BackButton>
      <h2>Zusammenlegen</h2>
      <p>
        Welche Haltestelle ist dieselbe wie „{station.name}“? Wähle sie in der Liste oder tippe
        sie auf der Karte an.
      </p>
      {near.length === 0 && <p className="muted">Im Umkreis von 1 km liegt keine andere.</p>}
      <ul className="list">
        {near.map(({ station: candidate, meters }) => (
          <li key={candidate.id}>
            <button type="button" className="list__open" onClick={() => setMergeWith(candidate.id)}>
              <span className="list__name">{candidate.name}</span>
              <LineBadges lines={candidate.lines.map((id) => lines.get(id)!)} />
              <small>{formatDistance(meters)} entfernt</small>
            </button>
          </li>
        ))}
      </ul>
      {other && <MergeDialog {...props} other={other} />}
    </div>
  );
}

function MergeDialog({
  station,
  full,
  other,
  region,
  imported,
  edits,
  replace,
  view,
  go,
  setMergeWith,
}: ViewProps & { other: ActiveStation }) {
  const named = [station, other].filter((s) => s.name !== UNNAMED_STATION);
  // Vorausgewählt ist der Name der größeren, sie ist meist die richtige.
  const otherStops = region.stations.find((s) => s.id === other.id)!.stops.length;
  const larger = named.length === 2 && otherStops > full.stops.length ? other : named[0];
  const [keep, setKeep] = useState((larger ?? station).id);
  const meters = distance(station.position, other.position);
  const merge = () => {
    const given = keep === station.id ? other.id : station.id;
    replace(mergeStations(imported, edits, given, keep));
    setMergeWith(null);
    go(
      { tab: 'stations', id: keep, check: view.check },
      { bbox: bboxOf([station.position, other.position]) },
    );
  };
  return (
    <Modal title="Zusammenlegen?" onClose={() => setMergeWith(null)}>
      <p>
        „{station.name}“ und „{other.name}“, {formatDistance(meters)} voneinander entfernt, werden
        eine Haltestelle.
      </p>
      {named.length === 2 && station.name !== other.name && (
        <Choice
          label="So heißt sie danach"
          value={keep}
          options={named.map((s) => ({ value: s.id, text: s.name }))}
          onChange={setKeep}
        />
      )}
      {meters > 500 && (
        <Notice kind="warning">
          Die beiden liegen weit auseinander. Ist wirklich dieselbe Haltestelle gemeint?
        </Notice>
      )}
      <div className="actions">
        <Button onClick={() => setMergeWith(null)}>Abbrechen</Button>
        <Button variant="main" onClick={merge}>
          Zusammenlegen
        </Button>
      </div>
    </Modal>
  );
}

/** Der häufigste Name, den einzelne Halte in OSM tragen */
function commonOwnName(stops: Station['stops']): string {
  const counts = new Map<string, number>();
  for (const { name } of stops) if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

export function SplitView(props: ViewProps) {
  const { station, full, lines, view, go, picked, setPicked } = props;
  const [open, setOpen] = useState(false);
  const { stops } = full;
  const chosen = stops.filter((s) => picked.includes(s.id));
  // Entfernungen zählen von dem Teil aus, der vermutlich richtig ist.
  const odd = new Set(suggestedSplit(full));
  const reference = centreOf(stops.filter((s) => !odd.has(s.id)));

  const toggle = (id: string) =>
    setPicked(picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id]);
  return (
    <div className="stack">
      <BackButton onClick={() => go({ tab: 'stations', id: station.id, check: view.check })}>
        {station.name}
      </BackButton>
      <h2>Aufteilen</h2>
      <p>Hake an, was nicht zu „{station.name}“ gehört, in der Liste oder auf der Karte.</p>
      <ul className="list">
        {stops.map((stop, i) => {
          const meters = distance(reference, positionOf(stop));
          const served = stop.lines.map((id) => lines.get(id)).filter((l): l is Line => Boolean(l));
          return (
            <li key={stop.id}>
              <label className="list__pick">
                <input
                  type="checkbox"
                  checked={picked.includes(stop.id)}
                  onChange={() => toggle(stop.id)}
                />
                <span className="list__name">
                  Halt {i + 1}
                  {stop.name && ` „${stop.name}“`}
                </span>
                <LineBadges lines={served} />
                {meters >= 20 && (
                  <small>
                    {formatDistance(meters)} {formatDirection(reference, positionOf(stop))}
                  </small>
                )}
              </label>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="link-button"
        onClick={() => setPicked(stops.filter((s) => !picked.includes(s.id)).map((s) => s.id))}
      >
        Auswahl umkehren
      </button>
      {chosen.length === stops.length && (
        <p className="muted">Mindestens ein Halt muss bei „{station.name}“ bleiben.</p>
      )}
      <div className="actions actions--sticky">
        <Button onClick={() => go({ tab: 'stations', id: station.id, check: view.check })}>
          Abbrechen
        </Button>
        <Button
          variant="main"
          disabled={chosen.length === 0 || chosen.length === stops.length}
          onClick={() => setOpen(true)}
        >
          {count(chosen.length, 'Halt abtrennen', 'Halte abtrennen')}
        </Button>
      </div>
      {open && <SplitDialog {...props} chosen={chosen} onClose={() => setOpen(false)} />}
    </div>
  );
}

function SplitDialog({
  station,
  stations,
  imported,
  edits,
  replace,
  view,
  go,
  chosen,
  onClose,
}: ViewProps & { chosen: Station['stops']; onClose: () => void }) {
  const near = nearby(stations, centreOf(chosen), station.id, 300).slice(0, 3);
  const [target, setTarget] = useState(
    near[0] && near[0].meters < CLOSE_STATIONS_M ? near[0].station.id : 'new',
  );
  const [name, setName] = useState(commonOwnName(chosen));
  const fresh = target === 'new';
  const split = (event: FormEvent) => {
    event.preventDefault();
    const ids = chosen.map((s) => s.id);
    const result = moveStops(imported, edits, ids, fresh ? null : target, fresh ? name : undefined);
    replace(result.edits);
    go(
      { tab: 'stations', id: result.station, check: view.check },
      { bbox: bboxOf(chosen.map(positionOf)) },
    );
  };
  return (
    <Modal title={count(chosen.length, 'Halt abtrennen', 'Halte abtrennen')} onClose={onClose}>
      <form className="stack" onSubmit={split}>
        {near.length > 0 && (
          <Choice
            label="Wohin damit?"
            value={target}
            options={[
              { value: 'new', text: 'Neue Haltestelle' },
              ...near.map((n) => ({
                value: n.station.id,
                text: `Zu „${n.station.name}“ (${formatDistance(n.meters)})`,
              })),
            ]}
            onChange={setTarget}
          />
        )}
        {fresh && (
          <Field
            label="Name der neuen Haltestelle"
            required
            pattern=".*\S.*"
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
        <div className="actions">
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="main">
            Abtrennen
          </Button>
        </div>
      </form>
    </Modal>
  );
}
