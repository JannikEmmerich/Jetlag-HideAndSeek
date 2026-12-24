import { useState } from 'react';
import { deletedAt, LIMITS, ranking, totalOf, type LobbyView, type Result } from '@app/spiel';
import { count, formatDuration, formatMoment } from '../../lib/format.ts';
import { Button, NumberField, TeamName } from '../../ui/controls.tsx';
import { Ranking } from '../../ui/ranking.tsx';
import { ActionDialog } from './play.tsx';

/** Wie die letzte Runde ausging, wer vorn liegt und wer am Ende gewonnen hat */
export function Results({ view }: { view: LobbyView }) {
  const { results, endedAt, me } = view;
  const [ending, setEnding] = useState(false);
  const last = results.at(-1);
  const earlier = results.slice(0, -1).reverse();
  return (
    <>
      {endedAt !== null && <GameOver view={view} />}
      {last && (
        <section className="stack">
          <h2>Ergebnis von Runde {last.round}</h2>
          <RoundResult view={view} result={last} />
        </section>
      )}
      {last && (
        <section className="stack">
          <h2>Rangliste</h2>
          <Ranking results={results} />
          <p className="muted">Von jedem Team zählt die längste Runde, Zeitboni eingerechnet.</p>
          {earlier.length > 0 && (
            <details>
              <summary>Frühere Runden ({earlier.length})</summary>
              <div className="stack">
                {earlier.map((result) => (
                  <RoundResult key={result.round} view={view} result={result} numbered />
                ))}
              </div>
            </details>
          )}
          {me.host && endedAt === null && (
            <div className="actions">
              <Button onClick={() => setEnding(true)}>Spiel beenden</Button>
            </div>
          )}
        </section>
      )}
      {ending && <EndGameDialog onClose={() => setEnding(false)} />}
    </>
  );
}

const andList = new Intl.ListFormat('de', { type: 'conjunction' });

function GameOver({ view }: { view: LobbyView }) {
  const winners = ranking(view.results).filter(({ place }) => place === 1);
  const bonusMissing = view.results.some((result) => result.bonusMinutes === null);
  return (
    <section className="stack">
      <h2>Das Spiel ist zu Ende</h2>
      {winners.length > 0 ? (
        <p className="winner">
          {andList.format(winners.map(({ best }) => best.team.name))}{' '}
          {winners.length === 1 ? 'gewinnt' : 'gewinnen'} mit{' '}
          {formatDuration(totalOf(winners[0].best))}.
        </p>
      ) : (
        <p>Keine Runde wurde zu Ende gespielt.</p>
      )}
      {bonusMissing && <p>Es fehlen noch Zeitboni. Damit kann sich das ändern.</p>}
      <p className="muted">
        Am {formatMoment(deletedAt(view)!)} löscht der Server alles bis auf Teamnamen und Zeiten.
      </p>
    </section>
  );
}

function RoundResult({
  view,
  result,
  numbered = false,
}: {
  view: LobbyView;
  result: Result;
  numbered?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const { round, team, timeMs, bonusMinutes, station } = result;
  const mayEdit = view.me.host || view.me.team === team.id;
  const missing = bonusMinutes === null;
  return (
    <div className="card">
      {numbered && <small>Runde {round}</small>}
      <strong>
        <TeamName team={team} />
      </strong>
      <p className="result">{formatDuration(totalOf(result))}</p>
      <p>
        Gefunden bei {station}
        {!missing && bonusMinutes > 0 && (
          <>
            {' '}
            nach {formatDuration(timeMs)}, dazu {count(bonusMinutes, 'Minute', 'Minuten')} Zeitboni
          </>
        )}
        .
      </p>
      {missing && !mayEdit && <p className="muted">{team.name} trägt noch die Zeitboni ein.</p>}
      {mayEdit && (
        <Button variant={missing ? 'main' : 'plain'} onClick={() => setEditing(true)}>
          {missing ? 'Zeitboni eintragen' : 'Zeitboni ändern'}
        </Button>
      )}
      {editing && <BonusDialog result={result} onClose={() => setEditing(false)} />}
    </div>
  );
}

function BonusDialog({ result, onClose }: { result: Result; onClose: () => void }) {
  const { round, bonusMinutes } = result;
  // Leer statt 0: Wer Karten auf der Hand hat, soll sie nicht aus Versehen verschenken.
  const [minutes, setMinutes] = useState(bonusMinutes ?? NaN);
  return (
    <ActionDialog
      title={`Zeitboni für Runde ${round}`}
      submit="Eintragen"
      action={() => ({ type: 'setBonus', round, minutes })}
      onClose={onClose}
    >
      <p>
        Zählt zusammen, was auf den Zeitbonus-Karten steht, die ihr am Ende noch auf der Hand
        hattet. Waren es keine, tragt 0 ein.
      </p>
      <NumberField
        label="Minuten zusammen"
        autoFocus
        {...LIMITS.bonusMinutes}
        value={minutes}
        onChange={setMinutes}
      />
    </ActionDialog>
  );
}

export function EndGameDialog({ onClose }: { onClose: () => void }) {
  return (
    <ActionDialog
      title="Spiel beenden?"
      submit="Spiel beenden"
      action={() => ({ type: 'endGame' })}
      onClose={onClose}
    >
      <p>
        Dann steht fest, wer gewonnen hat. 24 Stunden später löscht der Server alles bis auf
        Teamnamen und Zeiten.
      </p>
      <p>Bis dahin könnt ihr es euch anders überlegen und noch eine Runde starten.</p>
    </ActionDialog>
  );
}
