import { gameTime } from './clock.ts';
import type { GameEvent } from './events.ts';
import type { Action, PhotoAction } from './messages.ts';
import { openQuestion } from './questions.ts';
import {
  requireHider,
  requireNoClaim,
  requireNoPause,
  requireSearch,
  requireStation,
} from './require.ts';
import { RuleError } from './rule-error.ts';
import type { ActionContext } from './rules.ts';
import { LIMITS } from './settings.ts';
import { roleOf, type GameState, type Player, type Round } from './state.ts';

/** Alle Aktionen, die den Verlauf der Runde bestimmen, ohne die Fragen */
export type RoundAction = Extract<
  Action | PhotoAction,
  {
    type:
      | 'chooseStation'
      | 'startMove'
      | 'startEndgame'
      | 'cancelEndgame'
      | 'claimFound'
      | 'answerClaim'
      | 'sendCurse'
      | 'markCurse';
  }
>;

export function decideRound(
  state: GameState,
  round: Round,
  me: Player,
  action: RoundAction,
  context: ActionContext,
): GameEvent[] {
  switch (action.type) {
    case 'chooseStation':
      return chooseStation(state, round, me, action, context);

    case 'startMove':
      requireHider(state, me, 'Umziehen kann nur das versteckte Team.');
      if (!state.settings.move) throw new RuleError('Umziehen ist in diesem Spiel ausgeschaltet.');
      if (round.phase === 'moving') return [];
      if (round.phase === 'endgame') {
        throw new RuleError('In der Endphase könnt ihr nicht mehr umziehen.');
      }
      requireSearch(round);
      requireNoPause(state);
      requireNoClaim(round);
      requireStation(round);
      if (openQuestion(round)) throw new RuleError('Beantwortet zuerst die offene Frage.');
      return [{ type: 'moveStarted', by: me.id }];

    case 'startEndgame':
      requireHider(state, me, 'Die Endphase startet nur das versteckte Team.');
      if (round.phase === 'endgame') return [];
      requireSearch(round);
      requireNoClaim(round);
      requireStation(round);
      return [{ type: 'endgameStarted', by: me.id }];

    case 'cancelEndgame':
      requireHider(state, me, 'Das kann nur das versteckte Team zurücknehmen.');
      return round.phase === 'endgame' ? [{ type: 'endgameCancelled', by: me.id }] : [];

    case 'claimFound':
      return claimFound(state, round, me, context);

    case 'answerClaim': {
      const { claim } = round;
      if (!claim) return [];
      const role = roleOf(state, me);
      if (action.accept) {
        // Der Host springt ein, wenn auf der Gegenseite kein Handy mehr geht.
        if (!me.host && (role === 'waiting' || role === claim.side)) {
          throw new RuleError('Das muss die Gegenseite bestätigen.');
        }
        return [{ type: 'foundConfirmed', by: me.id }];
      }
      if (!me.host && role === 'waiting') throw new RuleError('Tritt zuerst einem Team bei.');
      return [{ type: 'foundRejected', by: me.id }];
    }

    case 'sendCurse': {
      requireHider(state, me, 'Flüche schickt nur das versteckte Team.');
      requireSearch(round);
      requireNoPause(state);
      requireNoClaim(round);
      if (round.curses.length >= LIMITS.curses) {
        throw new RuleError(`Mehr als ${LIMITS.curses} Flüche gehen in einer Runde nicht.`);
      }
      const { text, minutes } = action;
      const photo = 'photo' in action ? action.photo : null;
      return [{ type: 'curseSent', by: me.id, text, photo, minutes }];
    }

    case 'markCurse': {
      if (roleOf(state, me) === 'waiting') throw new RuleError('Tritt zuerst einem Team bei.');
      const curse = round.curses.find((c) => c.id === action.curse);
      if (!curse) throw new RuleError('Diesen Fluch gibt es nicht.');
      const { done } = action;
      if (done === (curse.doneBy !== null)) return [];
      return [{ type: 'curseMarked', curse: curse.id, by: me.id, done }];
    }
  }
}

function chooseStation(
  state: GameState,
  round: Round,
  me: Player,
  action: Extract<RoundAction, { type: 'chooseStation' }>,
  context: ActionContext,
): GameEvent[] {
  requireHider(state, me, 'Die Haltestelle wählt das versteckte Team.');
  const found = context.world().station(action.station);
  if (!found) throw new RuleError('Diese Haltestelle spielt nicht mit.');
  const { id, name, position } = found;
  const station = { id, name, position };
  const madeAt = Math.min(context.madeAt, context.at);
  // Aus dem Funkloch kommt manchmal eine Wahl an, die längst überholt ist.
  if (madeAt < round.stationMadeAt || round.station?.id === station.id) return [];
  if (round.revealed.some((s) => s.id === station.id)) {
    throw new RuleError('Von dort seid ihr weggezogen. Wählt eine andere Haltestelle.');
  }
  if (round.station && isFixed(state, round, madeAt)) {
    throw new RuleError('Die Versteckzeit war schon um. Eure Haltestelle steht fest.');
  }
  return [{ type: 'stationChosen', station, madeAt }];
}

/** Sobald gesucht wird, lässt sich die Haltestelle nicht mehr wechseln. */
function isFixed(state: GameState, { phase, hidingEndsAt }: Round, madeAt: number): boolean {
  const searching = phase === 'seeking' || phase === 'endgame';
  return searching && gameTime(state.clock, madeAt) >= hidingEndsAt;
}

/** Drücken dürfen beide Seiten. Drückt auch die andere, ist es damit bestätigt. */
function claimFound(
  state: GameState,
  round: Round,
  me: Player,
  context: ActionContext,
): GameEvent[] {
  const role = roleOf(state, me);
  if (role === 'waiting') throw new RuleError('Tritt zuerst einem Team bei.');
  requireSearch(round);
  requireStation(round);
  if (round.claim) return round.claim.side === role ? [] : [{ type: 'foundConfirmed', by: me.id }];
  return [{ type: 'foundClaimed', by: me.id, madeAt: Math.min(context.madeAt, context.at) }];
}
