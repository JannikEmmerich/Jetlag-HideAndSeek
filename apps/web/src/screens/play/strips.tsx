import type { GameView } from '@app/spiel';
import { usePlay } from './play.tsx';

/** Hinweise, die jeder die ganze Zeit sehen soll */
export function Strips({ view }: { view: GameView }) {
  const { snapshot } = usePlay();
  return (
    <>
      {view.testMode && (
        <p className="strip strip--test">
          Testmodus{view.speed > 1 ? `, Zeitraffer ${view.speed}×` : ', Standorte sind simuliert'}
        </p>
      )}
      {!snapshot.online && (
        <p className="strip strip--offline" role="status">
          Keine Verbindung. Die Timer laufen weiter, du siehst den letzten Stand.
        </p>
      )}
    </>
  );
}
