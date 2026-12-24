import { distance, type LonLat, type SeekerView, type Trip } from '@app/spiel';
import { FRESH_MS } from '../../../game/own-position.ts';
import { formatDistance } from '../../../lib/format.ts';
import { useAction } from '../../../lib/use-async.ts';
import { Button, Notice } from '../../../ui/controls.tsx';
import { ActionButton, nameOf, usePlay } from '../play.tsx';
import { KINDS } from './wording.ts';

const orList = new Intl.ListFormat('de', { type: 'disjunction' });

/** Strecken, nach denen auf dieser Fahrt gefragt werden darf, die kürzeste zuerst */
export function tripDistances({ settings }: SeekerView, trip: Trip | undefined): number[] {
  if (trip && trip.onlyM !== null) return [trip.onlyM];
  return [...settings.questions.thermometer.distancesM].sort((a, b) => a - b);
}

/** Fahrten für „Wärmer oder kälter?“, die gerade laufen */
export function Trips({ view }: { view: SeekerView }) {
  const { own, snapshot } = usePlay();
  const { trips } = view.round;
  if (trips.length === 0) return null;
  const positionOf = (player: string): LonLat | undefined =>
    player === view.me.id
      ? own.position?.position
      : snapshot.positions.find((p) => p.player === player)?.position;
  return (
    <section className="stack">
      <h2>{KINDS.thermometer.name}</h2>
      {trips.map((trip) => {
        const mine = trip.player === view.me.id;
        const position = positionOf(trip.player);
        return (
          <p key={trip.player}>
            {position ? (
              <>
                {mine ? 'Du bist' : `${nameOf(view, trip.player)} ist`}{' '}
                <strong>{formatDistance(distance(trip.from, position))}</strong> vom Startpunkt weg.
              </>
            ) : (
              `${mine ? 'Du hast' : `${nameOf(view, trip.player)} hat`} einen Startpunkt gesetzt.`
            )}{' '}
            Fragen {mine ? 'kannst du' : 'geht'} ab{' '}
            {orList.format(tripDistances(view, trip).map(formatDistance))}.
          </p>
        );
      })}
    </section>
  );
}

/** Setzt den Startpunkt dort, wo die fragende Person gerade ist. */
export function StartTrip({ view, trip }: { view: SeekerView; trip: Trip | undefined }) {
  const { own, game } = usePlay();
  const { busy, error, run, setError } = useAction();
  const { number } = view.round;
  const start = () =>
    run(async () => {
      const place = await own.locate(FRESH_MS);
      if (place) await game.do({ type: 'startTrip', round: number, position: place.position });
      else setError('Dein Standort fehlt noch. Setz ihn von Hand, dann geht es weiter.');
    });
  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="actions">
        {trip && (
          <ActionButton action={{ type: 'cancelTrip', round: number }}>
            Startpunkt löschen
          </ActionButton>
        )}
        {trip?.onlyM == null && (
          <Button variant={trip ? 'plain' : 'main'} busy={busy} onClick={() => void start()}>
            {trip ? 'Startpunkt hierher verlegen' : 'Startpunkt hier setzen'}
          </Button>
        )}
      </div>
    </>
  );
}
