import { useCallback, useEffect, useRef, useState } from 'react';
import { gameTimeIn, type GameView, type LonLat, type Position } from '@app/spiel';
import { readJson, windowStorage, writeJson } from '../lib/storage.ts';
import type { GameConnection } from './connection.ts';
import TickWorker from './tick-worker.ts?worker&inline';
import { positionOn, type Walk } from './walk.ts';

/** Der eigene Standort: vom GPS, von Hand gesetzt oder im Testmodus simuliert. */

export type GpsProblem = 'insecure' | 'denied' | 'unavailable';

export interface OwnPosition {
  position: Position | null;
  source: Position['source'];
  /** Warum gerade kein GPS da ist */
  problem: GpsProblem | null;
  /**
   * Ortet neu und liefert das Ergebnis. Klappt das nicht, bleibt es beim letzten Standort.
   * Ist der noch nicht älter als `maxAgeMs`, reicht er.
   */
  locate: (maxAgeMs?: number) => Promise<Position | null>;
  backToGps: () => void;
  /** Steht ab jetzt hier. Im Testmodus geht die Figur dorthin. */
  setByHand: (position: LonLat) => void;
  /** Tempo der Figur im Testmodus in km/h. null: springt sofort. */
  walkSpeed: number | null;
  setWalkSpeed: (speed: number | null) => void;
}

/** Jünger muss ein Standort für eine Frage oder Antwort nicht sein. */
export const FRESH_MS = 15_000;
/** So oft geht der Standort an die anderen. */
const SEND_EVERY_MS = 10_000;
/** Simulierte Standorte kommen öfter, damit sich im Zeitraffer etwas bewegt. */
const SEND_SIMULATED_EVERY_MS = 2_000;

interface Stored {
  source: Position['source'];
  manual: Position | null;
  walk: Walk | null;
  walkSpeed: number | null;
}

export function useOwnPosition(
  game: GameConnection,
  { testMode, role, clock }: GameView,
  accessKey: string,
): OwnPosition {
  const storageKey = `standort-${accessKey.slice(0, 12)}`;
  const active = role === 'hider' || role === 'seeker';
  const [state, setState] = useState<Stored>(() =>
    readJson<Stored>(windowStorage, storageKey, {
      source: testMode ? 'simulated' : 'gps',
      manual: null,
      walk: null,
      walkSpeed: 5,
    }),
  );
  const change = useCallback((next: Partial<Stored>) => setState((s) => ({ ...s, ...next })), []);
  useEffect(() => writeJson(windowStorage, storageKey, state), [storageKey, state]);

  const gps = useGps(game, active && state.source === 'gps');
  const simulated = useSimulation(game, active && state.source === 'simulated' ? state.walk : null);
  const position = { gps: gps.position, manual: state.manual, simulated }[state.source];
  useSending(game, active ? position : null);
  const latest = useRef(position);
  latest.current = position;
  const { source } = state;
  const { fix } = gps;
  const locate = useCallback(
    async (maxAgeMs = 0) => {
      const known = latest.current;
      const fresh = known && game.now() - known.at <= maxAgeMs;
      return (source === 'gps' && !fresh ? await fix() : null) ?? latest.current;
    },
    [game, source, fix],
  );

  /** Geht von der Stelle, an der die Figur gerade ist, zum Ziel. */
  const walkTo = (to: LonLat, speedKmh: number | null): Walk => ({
    from: position?.position ?? to,
    to,
    since: gameTimeIn(clock, game.now()),
    speedKmh,
  });

  return {
    position,
    source: state.source,
    problem: state.source === 'gps' ? gps.problem : null,
    locate,
    backToGps: () => change({ source: 'gps' }),
    setByHand: (to) => {
      if (testMode) change({ source: 'simulated', walk: walkTo(to, state.walkSpeed) });
      else {
        const at = Math.round(game.now());
        change({ source: 'manual', manual: { at, position: to, accuracyM: null, source: 'manual' } });
      }
    },
    walkSpeed: state.walkSpeed,
    setWalkSpeed: (walkSpeed) =>
      change({ walkSpeed, walk: state.walk && walkTo(state.walk.to, walkSpeed) }),
  };
}

/** Ortet, solange die App offen ist. Ohne Bewegung meldet sich das GPS nicht von selbst. */
function useGps(game: GameConnection, active: boolean) {
  const [position, setPosition] = useState<Position | null>(null);
  const [problem, setProblem] = useState<GpsProblem | null>(null);

  const accept = useCallback(
    ({ coords, timestamp }: GeolocationPosition): Position => {
      const age = Date.now() - timestamp;
      const found: Position = {
        // Unglaubwürdige Zeitangaben zählen als „gerade eben“.
        at: Math.round(game.now() - (age > 0 && age < 60_000 ? age : 0)),
        position: [coords.longitude, coords.latitude],
        accuracyM: Math.round(coords.accuracy),
        source: 'gps',
      };
      setProblem(null);
      setPosition(found);
      return found;
    },
    [game],
  );

  /** Ortet einmal. null: Es kam kein Standort. */
  const locate = useCallback(
    (maximumAge: number): Promise<Position | null> => {
      const { geolocation } = navigator;
      if (!window.isSecureContext || !geolocation) {
        setProblem(window.isSecureContext ? 'unavailable' : 'insecure');
        return Promise.resolve(null);
      }
      return new Promise((resolve) => {
        geolocation.getCurrentPosition(
          (found) => resolve(accept(found)),
          ({ code }) => {
            setProblem(code === 1 ? 'denied' : 'unavailable');
            resolve(null);
          },
          { enableHighAccuracy: true, maximumAge, timeout: 15_000 },
        );
      });
    },
    [accept],
  );

  useEffect(() => {
    if (!active) return;
    void locate(SEND_EVERY_MS / 2);
    if (!window.isSecureContext || !navigator.geolocation) return;
    const { geolocation } = navigator;
    const watch = geolocation.watchPosition(accept, () => {}, { enableHighAccuracy: true });
    const timer = setInterval(() => void locate(SEND_EVERY_MS / 2), SEND_EVERY_MS);
    return () => {
      geolocation.clearWatch(watch);
      clearInterval(timer);
    };
  }, [active, accept, locate]);

  const fix = useCallback(() => locate(0), [locate]);
  return { position, problem, fix };
}

function useSimulation(game: GameConnection, walk: Walk | null): Position | null {
  const [position, setPosition] = useState<Position | null>(null);
  useEffect(() => {
    if (!walk) return;
    const update = () => {
      const { view } = game.getSnapshot();
      if (!view) return;
      const now = game.now();
      setPosition({
        at: Math.round(now),
        position: positionOn(walk, gameTimeIn(view.clock, now)),
        accuracyM: null,
        source: 'simulated',
      });
    };
    update();
    // Am Rechner verdeckt oft ein Fenster das andere. Die Figur darin soll trotzdem weitergehen.
    const ticks = new TickWorker();
    ticks.onmessage = update;
    return () => ticks.terminate();
  }, [game, walk]);
  return walk ? position : null;
}

/** Schickt einen neuen Standort sofort, danach höchstens alle paar Sekunden. */
function useSending(game: GameConnection, position: Position | null): void {
  const sent = useRef<Position | null>(null);
  useEffect(() => {
    if (!position) return;
    const last = sent.current;
    const interval = position.source === 'simulated' ? SEND_SIMULATED_EVERY_MS : SEND_EVERY_MS;
    if (last?.source === position.source && position.source !== 'manual') {
      // Etwas Spielraum, sonst fiele jede zweite Ortung knapp durch.
      if (position.at - last.at < interval - 500) return;
    }
    sent.current = position;
    game.sendPosition(position);
  }, [game, position]);
}
