import { useMemo } from 'react';
import type { Line, Region } from '@app/spiel';
import { count } from '../../lib/format.ts';
import { LineBadge, Switch } from '../../ui/controls.tsx';
import { BackButton, EntryList, type Entry } from './list.tsx';
import { OsmLink } from './stations.tsx';
import { withKey, type ReviewProps } from './state.ts';

export function stationsOfLine(line: Line): string[] {
  return [...new Set(line.variants.flatMap((v) => v.stations))];
}

function modeNames(region: Region, line: Line): string {
  return region.modes
    .filter((m) => line.modes.includes(m.id))
    .map((m) => m.name)
    .join(', ');
}

export function LineList({ region, edits, update, go }: ReviewProps) {
  const entries = useMemo(
    () =>
      region.lines
        .filter((line) => line.modes.some((m) => edits.modes.includes(m)))
        .map(
          (line): Entry => ({
            key: line.id,
            name: line.label,
            search: line.variants.map((v) => `${v.from} ${v.to}`).join(' '),
            on: !edits.linesOff.includes(line.id),
            content: (
              <span className="list__open--inline list__line">
                <LineBadge line={line} />
                <span>
                  <span className="list__name">{line.label}</span>
                  <small>{count(stationsOfLine(line).length, 'Haltestelle', 'Haltestellen')} im Gebiet</small>
                </span>
              </span>
            ),
          }),
        ),
    [region, edits.modes, edits.linesOff],
  );

  return (
    <div className="stack">
      <fieldset>
        <legend className="field__label">Verkehrsmittel</legend>
        {region.modes.map((mode) => {
          const lines = region.lines.filter((l) => l.modes.includes(mode.id)).length;
          return lines > 0 ? (
            <Switch
              key={mode.id}
              label={mode.name}
              hint={count(lines, 'Linie', 'Linien')}
              checked={edits.modes.includes(mode.id)}
              onChange={(on) => update({ modes: withKey(edits.modes, mode.id, on) })}
            />
          ) : null;
        })}
      </fieldset>
      <EntryList
        entries={entries}
        searchLabel="Linie oder Endhaltestelle suchen"
        onOpen={(id) => go({ tab: 'lines', id }, { fly: true })}
        onToggle={(id, on) => update({ linesOff: withKey(edits.linesOff, id, !on) })}
      />
    </div>
  );
}

export function LineDetail({ id, region, edits, update, go }: ReviewProps & { id: string }) {
  const line = region.lines.find((l) => l.id === id);
  const names = useMemo(() => new Map(region.stations.map((s) => [s.id, s.name])), [region]);
  if (!line) return null;
  return (
    <div className="stack">
      <BackButton onClick={() => go({ tab: 'lines' })}>Alle Linien</BackButton>
      <h2>
        <LineBadge line={line} /> {line.label}
      </h2>
      <p className="muted">{modeNames(region, line)}</p>
      <Switch
        label="Spielt mit"
        checked={!edits.linesOff.includes(id)}
        onChange={(on) => update({ linesOff: withKey(edits.linesOff, id, !on) })}
      />
      <h3>Fahrten</h3>
      {line.variants.map((variant) => (
        <details key={variant.id}>
          <summary>
            {variant.from && variant.to ? `${variant.from} → ${variant.to}` : 'Ohne Angabe von Start und Ziel'}
            <small>{count(variant.stations.length, 'Haltestelle', 'Haltestellen')} im Gebiet</small>
          </summary>
          <ol className="list">
            {variant.stations.map((stationId, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="list__open"
                  onClick={() => go({ tab: 'stations', id: stationId }, { fly: true })}
                >
                  {names.get(stationId)}
                </button>
              </li>
            ))}
          </ol>
          <OsmLink id={variant.id} />
        </details>
      ))}
    </div>
  );
}
