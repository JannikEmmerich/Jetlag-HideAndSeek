import { useState } from 'react';
import type { GameSummary, Phase } from '@app/spiel';
import { api } from '../lib/api.ts';
import { count, formatCode } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useAction, useLoad } from '../lib/use-async.ts';
import { Button, Loading, Notice } from '../ui/controls.tsx';
import { Dialog } from '../ui/dialog.tsx';

const PHASES: Record<Phase, string> = {
  hiding: 'Versteckzeit läuft',
  seeking: 'Suchzeit läuft',
  moving: 'Umzug läuft',
  endgame: 'Endphase läuft',
};

/** Alle Spiele auf dem Server, für den Host */
export function GamesSection() {
  const [state, reload] = useLoad(api.games);
  const [removing, setRemoving] = useState<GameSummary | null>(null);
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
      {state.status === 'ready' && state.data.length > 0 && (
        <ul className="stack">
          {state.data.map((game) => (
            <li key={game.id} className="card card--row">
              <Link href={`/b/${game.code}`} className="card__link">
                <strong>{game.region}</strong>
                <span>
                  Spiel {formatCode(game.code)}, {count(game.players, 'Person', 'Personen')}
                </span>
                <small>
                  Größe {game.size}, {game.phase ? PHASES[game.phase] : 'in der Lobby'}
                  {game.testMode && ', Testmodus'}
                </small>
              </Link>
              <button type="button" className="link-button" onClick={() => setRemoving(game)}>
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
      {removing && (
        <RemoveGame
          game={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function RemoveGame({
  game,
  onClose,
  onRemoved,
}: {
  game: GameSummary;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const { busy, error, run } = useAction();
  const remove = () =>
    void run(async () => {
      await api.deleteGame(game.id);
      onRemoved();
    });
  return (
    <Dialog title={`Spiel ${formatCode(game.code)} löschen?`} onClose={onClose}>
      <p>
        Für {count(game.players, 'Person', 'Personen')} endet das Spiel sofort. Standorte,
        Haltestellen, Fragen und Fotos werden gelöscht.
      </p>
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
