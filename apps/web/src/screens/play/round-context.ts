import { createContext, useContext } from 'react';
import type {
  ActiveStation,
  HiderView,
  KnownQuestion,
  Line,
  LonLat,
  PlaceTypeInfo,
  Question,
  SeekerView,
} from '@app/spiel';
import type { BoardInfo, Overview } from '../../game/board.ts';
import type { Shown } from './shown/items.ts';

/** Was alle Ansichten einer laufenden Runde brauchen, ob Karte oder Bedienfeld */

export type InRound = HiderView | SeekerView;

/** Was vom Gebiet in dieser Runde mitspielt, zum Nachschlagen */
export interface Terrain {
  stations: Map<string, ActiveStation>;
  lines: Map<string, Line>;
  placeTypes: Map<string, PlaceTypeInfo>;
  adminLevels: Map<string, BoardInfo['adminLevels'][0]>;
}

export interface RoundTools {
  /** Leer, bis das Gebiet geladen ist */
  terrain: Terrain;
  overview: Overview;
  /** Haltestelle des eigenen Teams, nur bei Versteckten */
  chosen: ActiveStation | null;
  /** Zeigt eine Haltestelle oder einen Ort auf der Karte. */
  showStation: (station: ActiveStation) => void;
  flyTo: (position: LonLat) => void;
  /** Frage, deren Fläche gerade auf der Karte liegt */
  shownQuestion: string | null;
  showQuestion: (id: string | null) => void;
  /** Liegen gerade alle Ausschlüsse zusammen auf der Karte? */
  exclusionsShown: boolean;
  showExclusions: (on: boolean) => void;
  /** Eingeblendete Orte, Grenzen und Linien */
  shown: Shown;
}

export const RoundContext = createContext<RoundTools | null>(null);

export function useRound(): RoundTools {
  const tools = useContext(RoundContext);
  if (!tools) throw new Error('useRound braucht eine laufende Runde');
  return tools;
}

const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((item) => [item.id, item]));

export function terrainOf({ stations, lines, placeTypes, adminLevels }: BoardInfo): Terrain {
  return {
    stations: byId(stations),
    lines: byId(lines),
    placeTypes: byId(placeTypes),
    adminLevels: byId(adminLevels),
  };
}

export const NO_TERRAIN: Terrain = {
  stations: new Map(),
  lines: new Map(),
  placeTypes: new Map(),
  adminLevels: new Map(),
};

export const NO_OVERVIEW: Overview = { facts: {}, remaining: null };

/** Haltestellen, von denen das versteckte Team weggezogen ist */
export function revealedIn({ round }: InRound): string[] {
  return round.revealed.map((station) => station.id);
}

/** Haltestellen, die auch ohne eine Antwort nicht mehr infrage kommen */
export function excludedIn(view: InRound): string[] {
  // Was die Suchenden von Hand ausschließen, erfährt das versteckte Team nicht.
  return [...revealedIn(view), ...(view.role === 'seeker' ? view.round.crossedOut : [])];
}

/** Der Teil einer Frage, mit dem das Spielbrett rechnet */
export function known(question: Question): KnownQuestion {
  const { id, topic, at, from, answer, endgame, outdated } = question;
  return { id, topic, at, from, answer, endgame, outdated };
}
