import { useState } from 'react';
import {
  distance,
  openQuestion,
  type ActiveStation,
  type HiderView,
  type LonLat,
} from '@app/spiel';
import { count, formatDistance } from '../../lib/format.ts';
import { Button, LineBadges, Notice } from '../../ui/controls.tsx';
import { Curses } from './curses.tsx';
import { HiderEndgame } from './endgame.tsx';
import { ActionButton, ActionDialog, nameOf, usePlay } from './play.tsx';
import { History } from './questions/history.tsx';
import { revealedIn, useRound } from './round-context.ts';
import { Seekers } from './seekers.tsx';
import { StationPicker } from './station-picker.tsx';

/** Bedienfeld des versteckten Teams */
export function HiderPanel({ view }: { view: HiderView }) {
  const { phase, station } = view.round;
  return (
    <>
      {view.requests.map((player) => (
        <Request key={player} player={player} name={nameOf(view, player)} />
      ))}
      {phase === 'endgame' && <HiderEndgame view={view} />}
      <OwnStation view={view} />
      {phase === 'seeking' && station && <HiderEndgame view={view} />}
      <Curses view={view} />
      <History view={view} />
      {view.settings.seekersVisible ? (
        <Seekers view={view} />
      ) : (
        <p className="muted">
          Wo die Suchenden sind, seht ihr in diesem Spiel nur, wenn sie etwas fragen. Das steht so
          in den Einstellungen.
        </p>
      )}
    </>
  );
}

function Request({ player, name }: { player: string; name: string }) {
  return (
    <Notice>
      {name} möchte in euer Team und sieht dann euer Versteck.
      <div className="actions">
        <ActionButton action={{ type: 'answerRequest', player, accept: false }}>Ablehnen</ActionButton>
        <ActionButton variant="main" action={{ type: 'answerRequest', player, accept: true }}>
          Aufnehmen
        </ActionButton>
      </div>
    </Notice>
  );
}

function OwnStation({ view }: { view: HiderView }) {
  const { game, own, snapshot } = usePlay();
  const { terrain, chosen, showStation } = useRound();
  const [changing, setChanging] = useState(false);
  const { round } = view;
  const from = own.position?.position;
  const revealed = revealedIn(view);
  const moved = revealed.length > 0;
  /** Bis die Uhr abgelaufen ist, darf das Team es sich noch anders überlegen. */
  const free = round.phase === 'hiding' || round.phase === 'moving';
  const picker = (
    <StationPicker
      from={from}
      label="Haltestelle suchen"
      without={revealed}
      onPick={(station) => {
        setChanging(false);
        showStation(station);
      }}
    />
  );

  if (!chosen && !round.station) {
    const nearest = from && nearestTo(terrain.stations.values(), from, revealed);
    return (
      <section className="stack">
        <h2>{moved ? 'Wählt eure neue Haltestelle' : 'Wählt eure Haltestelle'}</h2>
        {round.phase === 'moving' && (
          <p>
            Die Suchenden wissen jetzt, dass ihr bei {round.revealed.at(-1)?.name} wart. Bis ihr da
            seid, bleiben sie stehen.
          </p>
        )}
        {round.stationMissing ? (
          <Notice kind="warning">
            Die {moved ? 'Umzugszeit' : 'Versteckzeit'} ist um, aber ihr habt noch keine
            Haltestelle. Eure Zeit zählt erst, wenn ihr eine wählt.
            {nearest && (
              <Button
                variant="main"
                onClick={() =>
                  void game.do({
                    type: 'chooseStation',
                    round: round.number,
                    station: nearest.id,
                  })
                }
              >
                {nearest.name} wählen ({formatDistance(distance(from, nearest.position))})
              </Button>
            )}
          </Notice>
        ) : (
          <p className="muted">
            Tippe auf die Karte oder nimm eine aus der Liste. Bis die{' '}
            {moved ? 'Umzugszeit' : 'Versteckzeit'} um ist, könnt ihr noch wechseln.
          </p>
        )}
        {picker}
      </section>
    );
  }

  return (
    <section className="stack">
      <h2>Eure Haltestelle</h2>
      <div className="station">
        <strong>{chosen?.name ?? round.station?.name}</strong>
        {chosen && <LineBadges lines={chosen.lines.map((id) => terrain.lines.get(id)!)} />}
      </div>
      {snapshot.unsentStation && !snapshot.online && (
        <p role="status">Deine Wahl wird verschickt, sobald du wieder Netz hast.</p>
      )}
      <ZoneStatus centre={chosen?.position ?? round.station!.position} radiusM={view.settings.zoneRadiusM} />
      {free && (
        <div className="actions">
          <Button aria-expanded={changing} onClick={() => setChanging(!changing)}>
            Andere Haltestelle wählen
          </Button>
        </div>
      )}
      {changing && free && picker}
      {round.phase === 'seeking' && view.settings.move && <Move view={view} />}
    </section>
  );
}

function Move({ view }: { view: HiderView }) {
  const [asking, setAsking] = useState(false);
  const { round, paused, settings } = view;
  // Was fehlt, steht jeweils schon oben: die Pause, die offene Frage oder „Gefunden“.
  const blocked = paused !== null || round.claim !== null || openQuestion(round) !== undefined;
  return (
    <div className="actions">
      <Button disabled={blocked} onClick={() => setAsking(true)}>
        Umziehen
      </Button>
      {asking && (
        <ActionDialog
          title="Umziehen?"
          submit="Umziehen"
          action={() => ({ type: 'startMove', round: round.number })}
          onClose={() => setAsking(false)}
        >
          <p>Das geht nur mit der passenden Karte. Eure übrigen Handkarten legt ihr ab.</p>
          <p>
            Ihr habt {count(settings.moveMinutes, 'Minute', 'Minuten')} für den Weg zu einer neuen
            Haltestelle. So lange bleiben die Suchenden stehen, und eure gezählte Zeit steht auch.
          </p>
          <Notice kind="warning">
            Die Suchenden erfahren sofort, dass ihr bei {round.station?.name} wart. Zurücknehmen
            lässt sich das nicht.
          </Notice>
        </ActionDialog>
      )}
    </div>
  );
}

function ZoneStatus({ centre, radiusM }: { centre: LonLat; radiusM: number }) {
  const { own } = usePlay();
  if (!own.position) return null;
  const left = radiusM - distance(centre, own.position.position);
  return left >= 0 ? (
    <p>Du bist in eurer Zone, bis zum Rand sind es {formatDistance(left)}.</p>
  ) : (
    <Notice kind="warning">Du bist {formatDistance(-left)} außerhalb eurer Zone.</Notice>
  );
}

function nearestTo(
  stations: Iterable<ActiveStation>,
  from: LonLat,
  without: string[],
): ActiveStation | null {
  let best: ActiveStation | null = null;
  let bestDistance = Infinity;
  for (const station of stations) {
    if (without.includes(station.id)) continue;
    const d = distance(from, station.position);
    if (d < bestDistance) {
      best = station;
      bestDistance = d;
    }
  }
  return best;
}
