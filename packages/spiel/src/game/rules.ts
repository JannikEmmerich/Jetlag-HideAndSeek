import type { World } from '../questions/world.ts';
import type { GameEvent } from './events.ts';
import type { Action, PhotoAction, TeamChoice } from './messages.ts';
import { decideQuestion } from './question-rules.ts';
import { decideRound } from './round-rules.ts';
import { RuleError } from './rule-error.ts';
import { LIMITS } from './settings.ts';
import {
  membersOf,
  roleOf,
  type GameState,
  type MapVersion,
  type Player,
  type Round,
} from './state.ts';
import { colourByName, freeColour } from './team-colours.ts';

export interface ActionContext {
  /** Wer die Aktion ausführt */
  player: string;
  /** Jetzt, auf der Uhr des Servers */
  at: number;
  /** Wann die Person getippt hat. Im Funkloch liegt das länger zurück. */
  madeAt: number;
  /** Das Gebiet, in dem diese Runde spielt. Es wird erst geladen, wenn es jemand braucht. */
  world: () => World;
  /** Gebietsdaten, mit denen die nächste Runde beginnt */
  nextMap: MapVersion;
  /** Eine zufällige ganze Zahl von 0 bis unter `count` */
  random: (count: number) => number;
}

/**
 * Prüft eine Aktion und liefert die Ereignisse, die sie auslöst. Eine leere Liste heißt:
 * Es ist schon so, wie die Person es wollte.
 */
export function decide(
  state: GameState,
  action: Action | PhotoAction,
  context: ActionContext,
): GameEvent[] {
  const me = state.players.find((p) => p.id === context.player);
  if (!me) throw new RuleError('Du bist in diesem Spiel nicht mehr dabei.');
  const { round } = state;

  switch (action.type) {
    case 'rename':
      if (action.name === me.name) return [];
      requireFreeName(state.players, action.name, me.id);
      return [{ type: 'playerRenamed', player: me.id, name: action.name }];

    case 'leave':
      requireOthersToHide(state, me);
      if (me.host && state.players.length > 1 && !state.players.some((p) => p.host && p !== me)) {
        throw new RuleError('Mach zuerst jemand anderen zum Host.');
      }
      return [{ type: 'playerLeft', player: me.id }];

    case 'newTeam': {
      requireFreeToMove(state, me);
      const team = newTeam(state, action.name);
      return [
        { type: 'teamAdded', team },
        { type: 'teamJoined', player: me.id, team: team.id },
      ];
    }

    case 'renameTeam': {
      const team = requireTeam(state, action.team);
      if (me.team !== team.id) requireHost(me);
      if (action.name === team.name) return [];
      requireFreeName(state.teams, action.name, team.id);
      const others = state.teams.filter((t) => t !== team);
      const colour = colourByName(action.name, others) ?? team.colour;
      return [{ type: 'teamRenamed', team: team.id, name: action.name, colour }];
    }

    case 'joinTeam': {
      const team = requireTeam(state, action.team);
      if (me.team === team.id && me.request === null) return [];
      requireFreeToMove(state, me);
      if (team.id === round?.hidingTeam) {
        return me.request === team.id ? [] : [{ type: 'teamRequested', player: me.id, team: team.id }];
      }
      return [{ type: 'teamJoined', player: me.id, team: team.id }];
    }

    case 'answerRequest': {
      if (roleOf(state, me) !== 'hider') {
        throw new RuleError('Das entscheidet das versteckte Team.');
      }
      const other = state.players.find((p) => p.id === action.player);
      // Vielleicht hat schon jemand aus dem Team geantwortet.
      if (other?.request !== round!.hidingTeam) return [];
      return [
        action.accept
          ? { type: 'teamJoined', player: other.id, team: round!.hidingTeam }
          : { type: 'requestRefused', player: other.id },
      ];
    }

    case 'makeHost': {
      requireHost(me);
      const other = state.players.find((p) => p.id === action.player);
      return other && !other.host ? [{ type: 'hostAdded', player: other.id }] : [];
    }

    case 'removePlayer': {
      requireHost(me);
      const other = state.players.find((p) => p.id === action.player);
      if (!other) return [];
      if (other === me) throw new RuleError('Dich selbst kannst du nicht entfernen.');
      requireOthersToHide(state, other);
      return [{ type: 'playerLeft', player: other.id }];
    }

    case 'changeSettings':
      requireHost(me);
      if (round) throw new RuleError('Die Einstellungen lassen sich erst nach der Runde ändern.');
      return [{ type: 'settingsChanged', size: action.size, settings: action.settings }];

    case 'startRound': {
      requireHost(me);
      if (round) throw new RuleError('Es läuft schon eine Runde.');
      const team = requireTeam(state, action.team);
      if (membersOf(state, team.id).length === 0) {
        throw new RuleError(`In „${team.name}“ ist niemand.`);
      }
      if (!state.players.some((p) => p.team !== null && p.team !== team.id)) {
        throw new RuleError('Es fehlt noch ein Team, das sucht.');
      }
      return [{ type: 'roundStarted', team: team.id, map: context.nextMap }];
    }

    case 'abortRound':
      requireHost(me);
      return round ? [{ type: 'roundAborted' }] : [];

    case 'setBonus': {
      const result = state.results.find((r) => r.round === action.round);
      if (!result) throw new RuleError('Zu dieser Runde gibt es kein Ergebnis.');
      if (me.team !== result.team.id && !me.host) {
        throw new RuleError(`Die Zeitboni trägt „${result.team.name}“ ein.`);
      }
      const { minutes } = action;
      if (result.bonusMinutes === minutes) return [];
      return [{ type: 'bonusSet', round: result.round, minutes, by: me.id }];
    }

    case 'endGame':
      requireHost(me);
      if (round) throw new RuleError('Bringt zuerst die Runde zu Ende.');
      return state.endedAt === null ? [{ type: 'gameEnded' }] : [];

    case 'chooseStation':
    case 'startMove':
    case 'startEndgame':
    case 'cancelEndgame':
    case 'claimFound':
    case 'answerClaim':
    case 'sendCurse':
    case 'markCurse':
      return decideRound(state, requireRound(state, action.round), me, action, context);

    case 'startTrip':
    case 'cancelTrip':
    case 'ask':
    case 'answer':
    case 'refuse':
    case 'swap':
    case 'correct':
    case 'markStations':
      return decideQuestion(state, requireRound(state, action.round), me, action, context);

    case 'pause':
      if (!round) throw new RuleError('Eine Pause gibt es nur während einer Runde.');
      return state.paused ? [] : [{ type: 'paused', by: me.id }];

    case 'resume':
      return state.paused ? [{ type: 'resumed' }] : [];

    case 'setSpeed':
      if (!state.testMode) throw new RuleError('Den Zeitraffer gibt es nur im Testmodus.');
      return state.speed === action.speed ? [] : [{ type: 'speedChanged', speed: action.speed }];
  }
}

/** Nimmt eine neue Person auf. Ins versteckte Team kommt sie erst, wenn dieses zustimmt. */
export function join(
  state: GameState,
  request: { name: string; team: TeamChoice; host: boolean },
): { player: string; events: GameEvent[] } {
  if (state.endedAt !== null) throw new RuleError('Dieses Spiel ist schon zu Ende.');
  if (state.players.length >= LIMITS.players) throw new RuleError('Das Spiel ist voll.');
  requireFreeName(state.players, request.name);
  const id = `p${state.playersEver + 1}`;
  const joined = { type: 'playerJoined' as const, id, name: request.name, host: request.host };
  if ('name' in request.team) {
    const team = newTeam(state, request.team.name);
    return {
      player: id,
      events: [
        { type: 'teamAdded', team },
        { ...joined, team: team.id, request: null },
      ],
    };
  }
  const team = requireTeam(state, request.team.id);
  const hiding = team.id === state.round?.hidingTeam;
  return {
    player: id,
    events: [{ ...joined, team: hiding ? null : team.id, request: hiding ? team.id : null }],
  };
}

/** Was im Funkloch liegen blieb, gilt nicht für eine spätere Runde. */
function requireRound({ round }: GameState, number: number): Round {
  if (round?.number !== number) throw new RuleError('Diese Runde ist schon vorbei.');
  return round;
}

function requireHost(player: Player): void {
  if (!player.host) throw new RuleError('Das kann nur der Host.');
}

function requireTeam(state: GameState, id: string) {
  const team = state.teams.find((t) => t.id === id);
  if (!team) throw new RuleError('Dieses Team gibt es nicht mehr.');
  return team;
}

/** Wer das Versteck kennt, darf in dieser Runde nicht mehr mitsuchen. */
function requireFreeToMove(state: GameState, player: Player): void {
  if (roleOf(state, player) === 'hider') {
    throw new RuleError('Du kennst das Versteck. Das Team wechseln kannst du nach der Runde.');
  }
}

function requireOthersToHide(state: GameState, player: Player): void {
  if (roleOf(state, player) === 'hider' && membersOf(state, player.team!).length === 1) {
    throw new RuleError('Dann wäre niemand mehr versteckt. Brecht zuerst die Runde ab.');
  }
}

const fold = (name: string) => name.normalize('NFKC').toLocaleLowerCase('de');

function requireFreeName(
  taken: readonly { id: string; name: string }[],
  name: string,
  own?: string,
): void {
  if (taken.some((t) => t.id !== own && fold(t.name) === fold(name))) {
    throw new RuleError(`„${name}“ gibt es schon. Nimm einen anderen Namen.`);
  }
}

function newTeam(state: GameState, name: string) {
  if (state.teams.length >= LIMITS.teams) throw new RuleError('Mehr Teams gehen nicht.');
  requireFreeName(state.teams, name);
  return {
    id: `t${state.teamsEver + 1}`,
    name,
    colour: colourByName(name, state.teams) ?? freeColour(state.teams),
  };
}
