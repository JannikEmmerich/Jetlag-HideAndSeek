import { useEffect, useState } from 'react';
import type { Board } from '../../game/board.ts';
import type { Method } from '../../game/remote-board.ts';
import { usePlay } from './play.tsx';

/**
 * Lässt das Spielbrett im Worker rechnen. Bis das neue Ergebnis da ist, bleibt das alte
 * stehen. `args: null` heißt, dass es gerade nichts zu rechnen gibt.
 */
export function useBoard<M extends Method>(
  method: M,
  args: Parameters<Board[M]> | null,
): ReturnType<Board[M]> | null {
  const { board } = usePlay();
  const [result, setResult] = useState<ReturnType<Board[M]> | null>(null);
  // Jede Nachricht vom Server bringt neue Objekte mit. Neu gerechnet wird nur bei neuem Inhalt.
  const request = args && JSON.stringify(args);
  useEffect(() => {
    if (request === null) {
      setResult(null);
      return;
    }
    let current = true;
    board.ask(method, ...(JSON.parse(request) as Parameters<Board[M]>)).then(
      // Als Funktion übergeben, sonst hielte React ein Ergebnis für eine.
      (found) => current && setResult(() => found),
      (error: unknown) => console.error(error),
    );
    return () => {
      current = false;
    };
  }, [board, method, request]);
  return result;
}
