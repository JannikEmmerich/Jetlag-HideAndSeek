import { distance, type LonLat, type Position } from '@app/spiel';
import { useServerTime } from '../../game/use-server-time.ts';
import { formatAge, formatDistance, teamColour } from '../../lib/format.ts';
import { teamOf, usePlay } from './play.tsx';
import type { InRound } from './round.tsx';
import { OLD_POSITION_MS } from './round-map.tsx';

/** Alle Suchenden mit dem Alter ihres Standorts. Ein Tipp zeigt sie auf der Karte. */
export function Seekers({ view, onFlyTo }: { view: InRound; onFlyTo: (position: LonLat) => void }) {
  const { game, snapshot, own } = usePlay();
  const now = useServerTime(game);
  const from = own.position?.position;
  const seekers = view.players.filter((p) => p.team !== null && p.team !== view.round.hidingTeam);
  const others = new Map(snapshot.positions.map((p) => [p.player, p]));

  return (
    <section className="stack">
      <h2>Suchende</h2>
      <ul className="list">
        {seekers.map((person) => {
          const isMe = person.id === view.me.id;
          const position = isMe ? own.position : (others.get(person.id) ?? null);
          const team = teamOf(view, person.team);
          return (
            <li key={person.id}>
              <button
                type="button"
                className="list__open list__open--inline"
                disabled={!position}
                onClick={() => position && onFlyTo(position.position)}
              >
                <span
                  className="dot"
                  style={{ background: team && teamColour(team) }}
                  aria-hidden="true"
                />
                <span>
                  <span className="list__name">
                    {person.name}
                    {isMe && <span className="muted"> (du)</span>}
                  </span>
                  <small>
                    {team?.name}
                    {', '}
                    <PositionAge position={position} now={now} />
                    {position && from && !isMe && `, ${formatDistance(distance(from, position.position))} von dir`}
                  </small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PositionAge({ position, now }: { position: Position | null; now: number }) {
  if (!position) return <>noch kein Standort</>;
  const age = now - position.at;
  return <span className={age > OLD_POSITION_MS ? 'is-old' : undefined}>{formatAge(age)}</span>;
}
