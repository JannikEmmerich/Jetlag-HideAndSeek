import { distance } from '../geo.ts';
import { evaluate } from '../questions/evaluate.ts';
import type { Topic } from '../questions/topic.ts';
import type { World } from '../questions/world.ts';
import { choicesOf, isOffered, sameTopic } from './catalogue.ts';
import type { GameEvent } from './events.ts';
import type { Action, PhotoAction } from './messages.ts';
import { openQuestion, sameAnswer, timesAsked, type Answer, type Question } from './questions.ts';
import { RuleError } from './rule-error.ts';
import type { ActionContext } from './rules.ts';
import { roleOf, type GameState, type Player, type Round } from './state.ts';

/** Alle Aktionen rund um Fragen. Sie gelten nur für die Runde, in der jemand getippt hat. */
export type QuestionAction = Exclude<Extract<Action, { round: number }>, { type: 'chooseStation' }>;

/** Prüft eine Aktion rund um Fragen und liefert die Ereignisse, die sie auslöst. */
export function decideQuestion(
  state: GameState,
  round: Round,
  me: Player,
  action: QuestionAction | PhotoAction,
  context: ActionContext,
): GameEvent[] {
  switch (action.type) {
    case 'startTrip':
      requireSeeker(state, me);
      requireSearch(round);
      if (!state.settings.questions.thermometer.on) throw notOffered();
      return [{ type: 'tripStarted', player: me.id, position: action.position }];

    case 'cancelTrip':
      return round.trips.some((t) => t.player === me.id)
        ? [{ type: 'tripCancelled', player: me.id }]
        : [];

    case 'ask':
      requireSeeker(state, me);
      return [ask(state, round, me, action, context.world())];

    case 'answer': {
      requireHider(state, me, 'Antworten kann nur das versteckte Team.');
      const question = requireQuestion(round, action.question);
      const { answer } = action;
      // Vielleicht hat jemand aus dem Team schon dasselbe geantwortet.
      if (question.status === 'answered' && sameAnswer(question.answer, answer)) return [];
      requireOpen(question);
      requireFitting(question, answer, context);
      const madeAt = Math.min(context.madeAt, context.at);
      return [{ type: 'questionAnswered', question: question.id, by: me.id, answer, madeAt }];
    }

    case 'refuse': {
      requireHider(state, me, 'Ablehnen kann nur das versteckte Team.');
      if (!state.settings.refuse) throw new RuleError('Ablehnen ist in diesem Spiel ausgeschaltet.');
      const question = requireQuestion(round, action.question);
      if (question.status === 'refused') return [];
      requireOpen(question);
      return [{ type: 'questionRefused', question: question.id, by: me.id }];
    }

    case 'swap': {
      requireHider(state, me, 'Austauschen kann nur das versteckte Team.');
      if (!state.settings.swap) throw new RuleError('Austauschen ist in diesem Spiel ausgeschaltet.');
      const question = requireQuestion(round, action.question);
      if (question.status === 'swapped') return [];
      requireOpen(question);
      const topic = drawOther(state, round, question, context);
      return [{ type: 'questionSwapped', question: question.id, by: me.id, topic }];
    }

    case 'correct': {
      const question = requireQuestion(round, action.question);
      const { answer } = action;
      if (roleOf(state, me) === 'waiting') throw new RuleError('Tritt zuerst einem Team bei.');
      if (question.status !== 'answered' || (question.answer && 'none' in question.answer)) {
        throw new RuleError('An dieser Frage gibt es nichts zu ändern.');
      }
      if (sameAnswer(question.answer, answer)) return [];
      if (question.topic.kind === 'photo') {
        requireHider(state, me, 'Ein Foto kann nur das versteckte Team ersetzen.');
      }
      requireFitting(question, answer, context);
      return [{ type: 'answerCorrected', question: question.id, by: me.id, answer }];
    }

    case 'markStations': {
      requireSeeker(state, me);
      const { excluded } = action;
      const world = context.world();
      const stations = [...new Set(action.stations)].filter(
        (id) => world.station(id) && round.crossedOut.includes(id) !== excluded,
      );
      return stations.length > 0 ? [{ type: 'stationsMarked', stations, excluded }] : [];
    }
  }
}

function ask(
  state: GameState,
  round: Round,
  me: Player,
  { topic, position }: Extract<QuestionAction, { type: 'ask' }>,
  world: World,
): GameEvent {
  requireSearch(round);
  if (state.paused) throw new RuleError('Gerade ist Pause. Fragen könnt ihr erst danach wieder.');
  if (!round.station) {
    throw new RuleError('Das versteckte Team muss zuerst seine Haltestelle wählen.');
  }
  const open = openQuestion(round);
  if (open) {
    const name = state.players.find((p) => p.id === open.by)?.name ?? 'Jemand';
    throw new RuleError(`${name} hat schon gefragt. Wartet zuerst diese Antwort ab.`);
  }
  const { questions, repeat } = state.settings;
  if (!isOffered(topic, questions, world)) throw notOffered();
  if (repeat === 'forbidden' && timesAsked(round, topic) > 0) {
    throw new RuleError('Das habt ihr in dieser Runde schon gefragt.');
  }

  let from = null;
  if (topic.kind === 'thermometer') {
    const trip = round.trips.find((t) => t.player === me.id);
    if (!trip) throw new RuleError('Dafür brauchst du zuerst einen Startpunkt.');
    if (trip.onlyM !== null && trip.onlyM !== topic.distanceM) {
      throw new RuleError('Für diese Fahrt ist eine andere Strecke ausgelost.');
    }
    if (distance(trip.from, position) < topic.distanceM) {
      throw new RuleError('Du bist noch nicht weit genug vom Startpunkt weg.');
    }
    ({ from } = trip);
  }
  const { outcomes } = evaluate(world, { topic, at: position, from });
  const byHand = topic.kind === 'photo' || topic.kind === 'free';
  return {
    type: 'questionAsked',
    topic,
    by: me.id,
    position,
    from,
    noPlace: !byHand && outcomes.length === 0,
  };
}

/** Lost eine Frage derselben Art aus, die in dieser Runde noch nicht dran war. */
function drawOther(
  { settings, players }: GameState,
  round: Round,
  { topic, by, at, from }: Question,
  { world, random }: ActionContext,
): Topic | null {
  if (topic.kind === 'photo' || topic.kind === 'free') return null;
  // Die neue Strecke könnte nur fahren, wer gefragt hat.
  const stillSeeks = players.some((p) => p.id === by && p.team && p.team !== round.hidingTeam);
  if (topic.kind === 'thermometer' && !stillSeeks) return null;
  const others = choicesOf(topic.kind, settings.questions, world()).filter(
    (other) =>
      !sameTopic(other, topic) &&
      timesAsked(round, other) === 0 &&
      evaluate(world(), { topic: other, at, from }).outcomes.length > 0,
  );
  if (others.length === 0) {
    throw new RuleError('Es ist keine andere Frage dieser Art mehr übrig.');
  }
  return others[random(others.length)];
}

function requireFitting(
  question: Question,
  answer: Answer,
  { world }: ActionContext,
): void {
  const { kind } = question.topic;
  if (kind === 'photo' && 'photo' in answer) return;
  if (kind === 'free' && 'text' in answer) return;
  if ('choice' in answer) {
    const { outcomes } = evaluate(world(), question);
    if (outcomes.some((o) => o.answer === answer.choice)) return;
  }
  throw new RuleError('Diese Antwort passt nicht zur Frage.');
}

function requireQuestion(round: Round, id: string): Question {
  const question = round.questions.find((q) => q.id === id);
  if (!question) throw new RuleError('Diese Frage gibt es nicht.');
  return question;
}

function requireOpen({ status }: Question): void {
  if (status !== 'open') throw new RuleError(`Diese Frage ist schon ${CLOSED[status]}.`);
}

const CLOSED = {
  answered: 'beantwortet',
  refused: 'abgelehnt',
  swapped: 'ausgetauscht',
} as const;

function requireSeeker(state: GameState, player: Player): void {
  if (roleOf(state, player) !== 'seeker') throw new RuleError('Das können nur die Suchenden.');
}

function requireHider(state: GameState, player: Player, message: string): void {
  if (roleOf(state, player) !== 'hider') throw new RuleError(message);
}

function requireSearch({ phase }: Round): void {
  if (phase !== 'seeking') throw new RuleError('Fragen gibt es erst, wenn die Suche läuft.');
}

function notOffered(): RuleError {
  return new RuleError('Diese Frage gibt es in eurem Spiel nicht.');
}
