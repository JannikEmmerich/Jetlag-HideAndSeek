import { useMemo } from 'react';
import { placeKey, touchesArea, type Course, type Place, type Region } from '@app/spiel';
import { formatKm } from '../../lib/format.ts';
import { Notice, Switch } from '../../ui/controls.tsx';
import { BackButton, EntryList, type Entry } from './list.tsx';
import { OsmLink } from './stations.tsx';
import { withKey, type ReviewProps } from './state.ts';

const nameOf = (place: Place | Course) => place.name ?? 'Ohne Namen';

/** Alle Orte oder Verläufe eines Typs, auf Wunsch ohne die im Umland */
function entriesOf(region: Region, type: string, outside: boolean): (Place | Course)[] {
  return [...region.places, ...region.courses].filter(
    (p) => p.type === type && (outside || touchesArea(p)),
  );
}

export function PlaceTypeList({ region, edits, update, go }: ReviewProps) {
  return (
    <div className="stack">
      <Switch
        label="Orte im Umland zählen mit"
        hint="Aus heißt: Was außerhalb des Spielgebiets liegt, gibt es für die Fragen nicht."
        checked={edits.placesOutside}
        onChange={(on) => update({ placesOutside: on })}
      />
      <ul className="list">
        {region.placeTypes.map((type) => {
          const inside = entriesOf(region, type.id, false).length;
          const outside = entriesOf(region, type.id, true).length - inside;
          const on = !edits.placeTypesOff.includes(type.id);
          return (
            <li key={type.id} className={on ? undefined : 'is-off'}>
              <button
                type="button"
                className="list__open"
                onClick={() => go({ tab: 'places', type: type.id })}
              >
                <span className="list__name">{type.plural}</span>
                <small>
                  {inside} im Gebiet{edits.placesOutside && `, ${outside} im Umland`}
                </small>
              </button>
              <Switch
                hideLabel
                label={`${type.plural} spielen mit`}
                checked={on}
                onChange={(next) =>
                  update({ placeTypesOff: withKey(edits.placeTypesOff, type.id, !next) })
                }
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PlaceList({ type: typeId, region, edits, update, go }: ReviewProps & { type: string }) {
  const type = region.placeTypes.find((t) => t.id === typeId);
  const { placesOutside } = edits;
  const entries = useMemo(() => {
    const off = new Set(edits.placesOff);
    return entriesOf(region, typeId, placesOutside).map((place): Entry => {
      const key = placeKey(place);
      return {
        key,
        name: nameOf(place),
        on: !off.has(key),
        content: (
          <span className="list__name">
            {nameOf(place)}
            {!touchesArea(place) && <span className="tag">Umland</span>}
          </span>
        ),
      };
    });
  }, [region, typeId, edits.placesOff, placesOutside]);

  if (!type) return null;
  return (
    <div className="stack">
      <BackButton onClick={() => go({ tab: 'places' })}>Alle Ortstypen</BackButton>
      <h2>{type.plural}</h2>
      {entries.length === 0 ? (
        <Notice>
          {placesOutside ? `Im Umkreis von ${formatKm(type.bufferKm)}` : 'Im Spielgebiet'} gibt es in
          OpenStreetMap keinen Eintrag. Fragen nach diesem Ortstyp entfallen.
        </Notice>
      ) : (
        <>
          {placesOutside && type.maxDistanceKm !== null && (
            <p className="muted">
              Der nächste Eintrag ist von keinem Punkt im Gebiet weiter als{' '}
              {formatKm(type.maxDistanceKm)} entfernt, mit Umland gerechnet.
            </p>
          )}
          {placesOutside && !type.complete && (
            <Notice kind="warning">
              Außerhalb des geladenen Bereichs könnte ein näherer Ort fehlen. Am Rand des Gebiets
              können Antworten deshalb falsch sein.
            </Notice>
          )}
          <EntryList
            entries={entries}
            searchLabel={`${type.name} suchen`}
            onOpen={(key) => go({ tab: 'places', type: typeId, key }, { fly: true })}
            onToggle={(key, on) => update({ placesOff: withKey(edits.placesOff, key, !on) })}
          />
        </>
      )}
    </div>
  );
}

export function PlaceDetail({ placeKey: key, region, edits, update, go }: ReviewProps & { placeKey: string }) {
  const place: Place | Course | undefined =
    region.places.find((p) => placeKey(p) === key) ?? region.courses.find((c) => placeKey(c) === key);
  if (!place) return null;
  const type = region.placeTypes.find((t) => t.id === place.type)!;
  return (
    <div className="stack">
      <BackButton onClick={() => go({ tab: 'places', type: place.type })}>{type.plural}</BackButton>
      <h2>{nameOf(place)}</h2>
      <p className="muted">
        {type.name}
        {touchesArea(place) ? ' im Spielgebiet' : ' im Umland'}
      </p>
      {edits.placesOutside || touchesArea(place) ? (
        <Switch
          label="Spielt mit"
          checked={!edits.placesOff.includes(key)}
          onChange={(on) => update({ placesOff: withKey(edits.placesOff, key, !on) })}
        />
      ) : (
        <Notice>Orte im Umland zählen nicht mit. Das stellst du unter „Orte“ ein.</Notice>
      )}
      <OsmLink id={place.id} />
    </div>
  );
}
