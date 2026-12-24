import type { WaitingView } from '@app/spiel';
import { Loading } from '../../ui/controls.tsx';
import { Page } from '../../ui/page.tsx';
import { Menu } from './menu.tsx';
import { teamOf } from './play.tsx';
import { Strips } from './strips.tsx';
import { Teams } from './teams.tsx';

/** Mitten in der Runde ohne Team, zum Beispiel weil das versteckte erst zustimmen muss */
export function Waiting({ view }: { view: WaitingView }) {
  const asked = teamOf(view, view.me.request);
  return (
    <>
      <Strips view={view} />
      <Page>
        <header className="header">
          <h1>{view.map.name}</h1>
          <Menu view={view} />
        </header>
        {asked ? (
          <div className="stack">
            <Loading label={`Warte auf „${asked.name}“`} />
            <p>
              Das Team versteckt sich gerade und muss dich erst aufnehmen. Mitsuchen kannst du
              sofort, tritt dafür unten einem anderen Team bei.
            </p>
          </div>
        ) : (
          <p>Die Runde läuft schon. Such dir ein Team aus, dann bist du dabei.</p>
        )}
        <Teams view={view} />
      </Page>
    </>
  );
}
