import { useCallback, useEffect, useRef, useState } from 'react';
import { gameTimeIn, type LonLat, type Position } from '@app/spiel';
import { readJson, windowStorage, writeJson } from '../lib/storage.ts';
import type { GameConnection, GameSnapshot } from './connection.ts';
import { positionOn, type Walk } from './walk.ts';

/** Der eigene Standort: vom GPS, von Hand gesetzt oder im Testmodus simuliert. */

export type GpsProblem = 'insecure' | 'denied' | 'unavailable';

export interface OwnPosition {
  position: Position | null;
  source: Position['source'];
  /** Warum gerade kein GPS da ist */
  problem: GpsProblem | null;
  useGps: () => void;
  /** Steht ab jetzt hier. Im Testmodus geht die Figur dorthin. */
  setByHand: (position: LonLat) => void;
  /** Tempo der Figur im Testmodus in km/h. null: springt sofort. */
  walkSpeed: number | null;
  setWalkSpeed: (speed: number | null) => void;
}

/** So oft geht der Standort an die anderen. */
const SEND_EVERY_MS = 10_000;
const SIMULATE_EVERY_MS = 1_000;

interface Stored {
  source: Position['source'];
  manual: Position | null;
  walk: Walk | null;
  walkSpeed: number | null;
}

export function useOwnPosition(
  game: GameConnection,
  { view }: GameSnapshot,
  accessKey: string,
): OwnPosition {
  const storageKey = `standort-${accessKey.slice(0, 12)}`;
  const testMode = view?.testMode ?? false;
  const active = view !== null && view.role !== 'lobby';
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

  const clock = view?.clock;
  const latest = useRef(position);
  latest.current = position;
  const setByHand = useCallback(
    (to: LonLat) => {
      if (!testMode || !clock) {
        const manual: Position = { at: Math.round(game.now()), position: to, accuracyM: null, source: 'manual' };
        change({ source: 'manual', manual });
        return;
      }
      const from = latest.current?.position ?? to;
      const since = gameTimeIn(clock, game.now());
      setState((s) => ({ ...s, source: 'simulated', walk: { from, to, since, speedKmh: s.walkSpeed } }));
    },
    [game, testMode, clock, change],
  );

  return {
    position,
    source: state.source,
    problem: state.source === 'gps' ? gps.problem : null,
    useGps: useCallback(() => change({ source: 'gps' }), [change]),
    setByHand,
    walkSpeed: state.walkSpeed,
    setWalkSpeed: useCallback((walkSpeed: number | null) => change({ walkSpeed }), [change]),
  };
}

/** Ortet, solange die App offen ist. Ohne Bewegung meldet sich das GPS nicht von selbst. */
function useGps(game: GameConnection, active: boolean) {
  const [position, setPosition] = useState<Position | null>(null);
  const [problem, setProblem] = useState<GpsProblem | null>(null);

  useEffect(() => {
    if (!active) return;
    if (!window.isSecureContext) {
      setProblem('insecure');
      return;
    }
    const { geolocation } = navigator;
    if (!geolocation) {
      setProblem('unavailable');
      return;
    }
    const onFix = ({ coords, timestamp }: GeolocationPosition) => {
      const age = Date.now() - timestamp;
      setProblem(null);
      setPosition({
        // Unglaubwürdige Zeitangaben zählen als „gerade eben“.
        at: Math.round(game.now() - (age > 0 && age < 60_000 ? age : 0)),
        position: [coords.longitude, coords.latitude],
        accuracyM: Math.round(coords.accuracy),
        source: 'gps',
      });
    };
    const onError = ({ code }: GeolocationPositionError) =>
      setProblem(code === 1 ? 'denied' : 'unavailable');
    const locate = () =>
      geolocation.getCurrentPosition(onFix, onError, {
        enableHighAccuracy: true,
        maximumAge: SEND_EVERY_MS / 2,
        timeout: 15_000,
      });
    const watch = geolocation.watchPosition(onFix, () => {}, { enableHighAccuracy: true });
    locate();
    const timer = setInterval(locate, SEND_EVERY_MS);
    return () => {
      geolocation.clearWatch(watch);
      clearInterval(timer);
    };
  }, [game, active]);
  return { position, problem };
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
    const timer = setInterval(update, SIMULATE_EVERY_MS);
    return () => clearInterval(timer);
  }, [game, walk]);
  return walk ? position : null;
}

/** Schickt einen neuen Standort sofort, danach höchstens alle paar Sekunden. */
function useSending(game: GameConnection, position: Position | null): void {
  const sent = useRef<Position | null>(null);
  useEffect(() => {
    if (!position) return;
    const last = sent.current;
    const interval = position.source === 'simulated' ? 2 * SIMULATE_EVERY_MS : SEND_EVERY_MS;
    if (last?.source === position.source && position.source !== 'manual') {
      // Etwas Spielraum, sonst fiele jede zweite Ortung knapp durch.
      if (position.at - last.at < interval - 500) return;
    }
    sent.current = position;
    game.sendPosition(position);
  }, [game, position]);
}
