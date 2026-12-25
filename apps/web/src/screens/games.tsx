import { useState } from 'react';
import type { FinishedGame, GameSummary, Phase } from '@app/spiel';
import { api } from '../lib/api.ts';
import { count, formatCode, formatDate } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useAction, useLoad } from '../lib/use-async.ts';
import { Button, Loading, Notice } from '../ui/controls.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Ranking } from '../ui/ranking.tsx';

const PHASES: Record<Phase, string> = {
  hiding: 'Versteckzeit läuft',
  seeking: 'Suchzeit läuft',
  moving: 'Umzug läuft',
  endgame: 'Endphase läuft',
};

function stateOf({ phase, ended }: GameSummary): string {
  if (phase) return PHASES[phase];
  return ended ? 'beendet' : 'in der Lobby';
}

interface Removal {
  id: string;
  title: string;
  text: string;
}

/** Alle Spiele auf dem Server, für den Host */
export function GamesSection({ onRemoved }: { onRemoved: () => void }) {
  const [state, reload] = useLoad(api.games);
  const [removing, setRemoving] = useState<Removal | null>(null);
  const { games, finished } =
    state.status === 'ready' ? state.data : { games: [], finished: [] };
  const remove = (game: GameSummary) =>
    setRemoving({
      id: game.id,
      title: `Spiel ${formatCode(game.code)} löschen?`,
      text: `Für ${count(game.players, 'Person', 'Personen')} endet das Spiel sofort. Alle Daten werden gelöscht, auch die Ergebnisse.`,
    });

  return (
    <section className="stack">
      <h2>Spiele</h2>
      {state.status === 'loading' && <Loading />}
      {state.status === 'failed' && (
        <Notice kind="error">
          {state.message}
          <Button onClick={reload}>Noch einmal versuchen</Button>
        </Notice>
      )}
      {games.length > 0 && (
        <ul className="stack">
          {games.map((game) => (
            <li key={game.id} className="card card--row">
              <Link href={`/b/${game.code}`} className="card__link">
                <strong>{game.region}</strong>
                <span>
                  Spiel {formatCode(game.code)}, {count(game.players, 'Person', 'Personen')}
                </span>
                <small>
                  Größe {game.size}, {stateOf(game)}
                  {game.testMode && ', Testmodus'}
                </small>
              </Link>
              <button type="button" className="link-button" onClick={() => remove(game)}>
                Löschen
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <Link href="/spiele/neu" className="button button--main">
          Neues Spiel
        </Link>
      </div>
      {finished.length > 0 && <Finished games={finished} onRemove={setRemoving} />}
      {removing && (
        <RemoveDialog
          {...removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null);
            reload();
            onRemoved();
          }}
        />
      )}
    </section>
  );
}

/** Von früheren Spielen gibt es nur noch Teamnamen und Zeiten. */
function Finished({
  games,
  onRemove,
}: {
  games: FinishedGame[];
  onRemove: (removal: Removal) => void;
}) {
  return (
    <details>
      <summary>Frühere Spiele ({games.length})</summary>
      <ul className="stack">
        {games.map(({ id, region, endedAt, results }) => (
          <li key={id} className="card card--row">
            <div className="stack">
              <div>
                <strong>{region}</strong>
                <small>Beendet am {formatDate(endedAt)}</small>
              </div>
              {results.length > 0 ? <Ranking results={results} /> : <span>Ohne gespielte Runde</span>}
            </div>
            <button
              type="button"
              className="link-button"
              onClick={() =>
                onRemove({
                  id,
                  title: 'Ergebnis löschen?',
                  text: `Teamnamen und Zeiten vom ${formatDate(endedAt)} verschwinden endgültig.`,
                })
              }
            >
              Löschen
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function RemoveDialog({
  id,
  title,
  text,
  onClose,
  onRemoved,
}: Removal & { onClose: () => void; onRemoved: () => void }) {
  const { busy, error, run } = useAction();
  const remove = () =>
    void run(async () => {
      await api.deleteGame(id);
      onRemoved();
    });
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="actions">
        <Button onClick={onClose}>Behalten</Button>
        <Button variant="danger" busy={busy} onClick={remove}>
          Löschen
        </Button>
      </div>
    </Dialog>
  );
}
