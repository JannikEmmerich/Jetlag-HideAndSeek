import { useEffect, useState } from 'react';
import type { GameConnection } from './connection.ts';

/** Die Uhrzeit des Servers. Wer sie anzeigt, wird im angegebenen Abstand neu gezeichnet. */
export function useServerTime(game: GameConnection, everyMs = 1_000): number {
  const [now, setNow] = useState(game.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(game.now()), everyMs);
    return () => clearInterval(timer);
  }, [game, everyMs]);
  return now;
}
