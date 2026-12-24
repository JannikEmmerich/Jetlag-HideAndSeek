import { useMemo, useState } from 'react';
import type { ActiveStation, SeekerView } from '@app/spiel';
import { count, formatNumber } from '../../../lib/format.ts';
import { fold, matches } from '../../../lib/search.ts';
import { Choice, LineBadges } from '../../../ui/controls.tsx';
import { Dialog } from '../../../ui/dialog.tsx';
import { ActionButton, teamOf } from '../play.tsx';
import { useRound } from '../round-context.ts';

const MAX_SHOWN = 100;
const andList = new Intl.ListFormat('de', { type: 'conjunction' });

type Tab = 'possible' | 'answers' | 'hand';

/** Alle Haltestellen: was noch möglich ist, was die Antworten und was ihr ausgeschlossen habt */
export function RemainingDialog({ view, onClose }: { view: SeekerView; onClose: () => void }) {
  const { terrain, overview, showStation } = useRound();
  const [tab, setTab] = useState<Tab>('possible');
  const [query, setQuery] = useState('');
  const { number, crossedOut, revealed, hidingTeam } = view.round;
  const possible = overview.remaining?.stations;

  const groups = useMemo(() => {
    const left = new Set(possible);
    const byHand = new Set(crossedOut);
    const sorted: Record<Tab, { station: ActiveStation; text: string }[]> = {
      possible: [],
      answers: [],
      hand: [],
    };
    const gone = new Set(revealed.map((station) => station.id));
    for (const station of terrain.stations.values()) {
      if (gone.has(station.id)) continue;
      const lines = station.lines.map((id) => terrain.lines.get(id)?.ref ?? '');
      const group = byHand.has(station.id) ? 'hand' : left.has(station.id) ? 'possible' : 'answers';
      sorted[group].push({ station, text: fold(`${station.name} ${lines.join(' ')}`) });
    }
    for (const group of Object.values(sorted)) {
      group.sort((a, b) => a.station.name.localeCompare(b.station.name, 'de'));
    }
    return sorted;
  }, [terrain, possible, crossedOut, revealed]);

  // Die Zahlen gelten für die Suche. So ist zu sehen, wo die gesuchte Haltestelle steckt.
  const hitsIn = (group: Tab) =>
    query.trim() ? groups[group].filter(({ text }) => matches(text, query)) : groups[group];
  const hits = hitsIn(tab);
  const label = (text: string, group: Tab) => `${text} (${formatNumber(hitsIn(group).length)})`;
  const mark = (stations: ActiveStation[]) => ({
    type: 'markStations' as const,
    round: number,
    stations: stations.map((s) => s.id),
    excluded: tab === 'possible',
  });
  const button = tab === 'possible' ? 'Ausschließen' : 'Zurückholen';

  return (
    <Dialog title="Haltestellen" onClose={onClose}>
      <Choice
        label="Welche?"
        hideLabel
        value={tab}
        options={[
          { value: 'possible', text: label('Möglich', 'possible') },
          { value: 'answers', text: label('Durch Antworten raus', 'answers') },
          { value: 'hand', text: label('Von Hand raus', 'hand') },
        ]}
        onChange={setTab}
      />
      {revealed.length > 0 && (
        <p className="muted">
          {teamOf(view, hidingTeam)?.name} ist weggezogen von{' '}
          {andList.format(revealed.map((station) => station.name))}. Dorthin kommt es nicht zurück.
        </p>
      )}
      <input
        className="input"
        type="search"
        aria-label="Name oder Linie suchen"
        placeholder="Name oder Linie suchen"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {tab !== 'answers' && hits.length > 1 && (query.trim() || tab === 'hand') && (
        <ActionButton action={mark(hits.map((hit) => hit.station))}>
          Alle {count(hits.length, 'Treffer', 'Treffer')} {button.toLowerCase()}
        </ActionButton>
      )}
      {hits.length === 0 && <p className="muted">Keine Haltestelle gefunden.</p>}
      <ul className="list">
        {hits.slice(0, MAX_SHOWN).map(({ station }) => (
          <li key={station.id}>
            <button
              type="button"
              className="list__open"
              onClick={() => {
                showStation(station);
                onClose();
              }}
            >
              <span className="list__name">{station.name}</span>
              <LineBadges lines={station.lines.map((id) => terrain.lines.get(id)!)} />
            </button>
            {tab !== 'answers' && (
              <ActionButton className="button--small" action={mark([station])}>
                {button}
              </ActionButton>
            )}
          </li>
        ))}
      </ul>
      {hits.length > MAX_SHOWN && (
        <p className="muted">
          Und {formatNumber(hits.length - MAX_SHOWN)} weitere. Such nach einem Namen oder einer Linie.
        </p>
      )}
    </Dialog>
  );
}
