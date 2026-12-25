import {
  distance,
  type AnswerKey,
  type Cards,
  type Landmark,
  type LonLat,
  type PreselectingTopic,
  type Question,
  type QuestionKind,
  type Topic,
} from '@app/spiel';
import type { Facts, OwnOptions } from '../../../game/board.ts';
import { count, formatDirection, formatDistance } from '../../../lib/format.ts';
import type { Terrain } from '../round-context.ts';

/**
 * Alle Texte rund um die Fragen, in eigenen Worten. Jede Frage richten die Suchenden an das
 * versteckte Team: „ihr“ sind die Versteckten, „wir“ die Suchenden.
 */

export const KINDS: Record<QuestionKind, { name: string; text: string }> = {
  match: {
    name: 'Gleich oder anders?',
    text: 'Ist bei ihnen derselbe Ort der nächste wie bei euch? Hält eure Bahn bei ihnen?',
  },
  measure: {
    name: 'Näher dran?',
    text: 'Ist es von ihnen bis zum nächsten Ort näher als von euch?',
  },
  radar: { name: 'Im Umkreis?', text: 'Sind sie höchstens so weit von euch entfernt?' },
  thermometer: {
    name: 'Wärmer oder kälter?',
    text: 'Ihr setzt einen Startpunkt und fahrt los. Seid ihr ihnen danach näher?',
  },
  tentacle: {
    name: 'Welcher Ort?',
    text: 'Welchem der Orte in eurer Nähe sind sie am nächsten?',
  },
  photo: { name: 'Foto', text: 'Sie schicken ein Foto von etwas, das ihr euch aussucht.' },
  free: { name: 'Freie Frage', text: 'Für alles, was sich nicht aus der Karte ergibt.' },
};

/** Frageart ohne Fragezeichen, wenn in der Zeile noch mehr steht */
export const kindName = (kind: QuestionKind) => KINDS[kind].name.replace('?', '');

type Asked = Pick<Question, 'topic' | 'at'>;
type Role = 'seeker' | 'hider';

const placeType = (id: string, { placeTypes }: Terrain) =>
  placeTypes.get(id) ?? { name: 'Ort', plural: 'Orte', reference: 'point' as const };
const levelName = (id: string, { adminLevels }: Terrain) => adminLevels.get(id)?.name ?? 'Grenze';

/** Worum es geht, in ein paar Worten */
export function titleOf(topic: Topic, terrain: Terrain): string {
  switch (topic.kind) {
    case 'match':
    case 'measure':
      if ('place' in topic) return placeType(topic.place, terrain).plural;
      if ('line' in topic) return `Linie ${terrain.lines.get(topic.line)?.ref ?? ''}`.trim();
      return topic.kind === 'match'
        ? levelName(topic.level, terrain)
        : `Grenze (${levelName(topic.level, terrain)})`;
    case 'radar':
      return formatDistance(topic.radiusM);
    case 'thermometer':
      return formatDistance(topic.distanceM);
    case 'tentacle':
      return `${placeType(topic.place, terrain).plural} im Umkreis von ${formatDistance(topic.radiusM)}`;
    case 'photo':
    case 'free':
      return topic.text;
  }
}

/** Die Frage als ganzer Satz, so wie man sie vorlesen würde */
export function sentenceOf(topic: Topic, own: Landmark | null, terrain: Terrain): string {
  switch (topic.kind) {
    case 'match': {
      if ('place' in topic) {
        const all = withN(placeType(topic.place, terrain).plural);
        return `Von allen ${all}: Ist der nächste Ort bei euch derselbe wie bei uns?`;
      }
      if ('level' in topic) {
        const level = levelName(topic.level, terrain);
        return own
          ? `${level}: Bei uns ist das „${own.name}“. Bei euch auch?`
          : `${level}: Ist das bei euch gleich wie bei uns?`;
      }
      const line = terrain.lines.get(topic.line);
      const { from = null, to = null } = line?.variants.find((v) => v.id === topic.variant) ?? {};
      const way = `${from ? ` von ${from}` : ''}${to ? ` nach ${to}` : ''}`;
      return `Hält die Linie ${line?.ref ?? ''}${way} an eurer Haltestelle?`;
    }
    case 'measure': {
      if ('place' in topic) {
        const { plural, reference } = placeType(topic.place, terrain);
        const nearest = reference === 'course' ? 'die nächste Stelle' : 'der nächste Ort';
        return `Von allen ${withN(plural)}: Ist ${nearest} bei euch näher als bei uns?`;
      }
      const level = levelName(topic.level, terrain);
      return `Ist die nächste Grenze (${level}) bei euch näher als bei uns?`;
    }
    case 'radar':
      return `Seid ihr höchstens ${formatDistance(topic.radiusM)} von uns entfernt?`;
    case 'thermometer':
      return `Wir sind mindestens ${formatDistance(topic.distanceM)} gefahren. Sind wir euch jetzt näher als am Start?`;
    case 'tentacle': {
      const all = withN(placeType(topic.place, terrain).plural);
      return `Von allen ${all} im Umkreis von ${formatDistance(topic.radiusM)} um uns: Welcher Ort ist euch am nächsten?`;
    }
    case 'photo':
      return `Schickt ein Foto: ${topic.text}`;
    case 'free':
      return topic.text;
  }
}

/** „Bahnhöfe“ → „Bahnhöfen“. Wer eigene Ortstypen anlegt, gibt nur die Mehrzahl an. */
function withN(plural: string): string {
  return /[a-zäöü]$/.test(plural) && !/[ns]$/.test(plural) ? `${plural}n` : plural;
}

/** Womit verglichen wird, zum Beispiel „Stadtgarten“, 340 m entfernt. null: nichts */
export function nearestText(topic: Topic, own: Landmark | null): string | null {
  if (!own) return null;
  if ('level' in topic) {
    return topic.kind === 'match' ? own.name : `${formatDistance(own.distanceM)} bis zur Grenze`;
  }
  const name = own.name === null ? 'ein Ort ohne Namen' : `„${own.name}“`;
  return `${name}, ${formatDistance(own.distanceM)} entfernt`;
}

/** Mehr Namen liest niemand. */
const MAX_IGNORED = 3;
const together = new Intl.ListFormat('de');

/** Was nicht zählt, weil die Suchenden etwas gewählt haben, das weiter weg ist. null: nichts */
export function ignoredText(ignored: (string | null)[]): string | null {
  if (ignored.length === 0) return null;
  const names = ignored.filter((name) => name !== null).slice(0, MAX_IGNORED);
  const rest = ignored.length - names.length;
  const others =
    names.length > 0 ? count(rest, 'weiterer', 'weitere') : count(rest, 'Ort ohne Namen', 'Orte ohne Namen');
  const all = [...names.map((name) => `„${name}“`), ...(rest > 0 ? [others] : [])];
  return `Bei dieser Frage ${ignored.length === 1 ? 'zählt' : 'zählen'} ${together.format(all)} nicht.`;
}

/** Ein Eintrag in der Auswahl des eigenen Orts oder Gebiets */
export function optionText(
  topic: PreselectingTopic,
  at: LonLat,
  { name, distanceM, position }: OwnOptions['nearest'][0],
  terrain: Terrain,
): { title: string; where: string } {
  const type = 'place' in topic ? placeType(topic.place, terrain).name : levelName(topic.level, terrain);
  const title = name ?? `${type} ohne Namen`;
  if ('level' in topic && distanceM === 0) return { title, where: 'laut deinem Standort' };
  const direction = position ? formatDirection(at, position) : 'entfernt';
  return { title, where: `${formatDistance(distanceM)} ${direction}` };
}

/** Eine mögliche Antwort. Namen gibt es nur bei „Welcher Ort?“. */
export function choiceText(
  { topic, at }: Asked,
  answer: AnswerKey,
  facts: Pick<Facts, 'places'> | undefined,
  terrain: Terrain,
): string {
  const yes = answer === 'yes';
  switch (topic.kind) {
    case 'match':
      if ('line' in topic) return yes ? 'Ja' : 'Nein';
      return yes ? 'Gleich' : 'Anders';
    case 'measure':
      return yes ? 'Näher' : 'Weiter weg';
    case 'thermometer':
      return yes ? 'Wärmer' : 'Kälter';
    case 'tentacle': {
      if (answer === 'outside') return `Weiter als ${formatDistance(topic.radiusM)} weg`;
      const place = facts?.places.find((p) => p.id === answer);
      if (!place) return 'Ein Ort';
      if (place.name !== null) return place.name;
      // Mehrere ohne Namen lassen sich nur an ihrer Lage unterscheiden.
      const { name } = placeType(topic.place, terrain);
      const { position } = place;
      return `${name} ohne Namen, ${formatDistance(distance(at, position))} ${formatDirection(at, position)}`;
    }
    default:
      return yes ? 'Ja' : 'Nein';
  }
}

type Settled = Pick<Question, 'topic' | 'at' | 'status' | 'answer'>;

/** Frage und Ergebnis in einer Zeile, zum Beispiel „Parks: Gleich“ */
export function summaryOf(
  question: Settled,
  facts: Pick<Facts, 'places'> | undefined,
  terrain: Terrain,
): string {
  const title = titleOf(question.topic, terrain);
  // Selbst geschriebene Fragen enden meist schon mit einem Satzzeichen.
  const colon = /[?!.:…]$/.test(title) ? '' : ':';
  return `${title}${colon} ${resultText(question, facts, terrain)}`;
}

/** Was aus einer Frage geworden ist, in ein paar Worten */
export function resultText(
  question: Settled,
  facts: Pick<Facts, 'places'> | undefined,
  terrain: Terrain,
): string {
  const { status, answer } = question;
  if (status === 'refused') return 'Abgelehnt';
  if (status === 'swapped') return 'Ausgetauscht';
  if (!answer) return 'Offen';
  if ('choice' in answer) return choiceText(question, answer.choice, facts, terrain);
  if ('text' in answer) return answer.text;
  if ('none' in answer) return 'Kein passender Ort';
  return answer.photo === null ? 'Foto geht nicht' : 'Foto';
}

/** Was eine Antwort für sich allein bewirkt */
export function effectText(excluded: number): string {
  return excluded === 0
    ? 'schließt nichts aus'
    : `schließt ${count(excluded, 'Haltestelle', 'Haltestellen')} aus`;
}

/** Was eine Antwort einbringt, zum Beispiel „3 ziehen, 1 behalten“ */
export function priceText({ draw, keep }: Cards, draws = 1): string {
  const price = `${draw} ziehen, ${keep} behalten`;
  return draws === 1 ? price : `${times(draws)} ${price}`;
}

/** Was das versteckte Team jetzt mit seinen echten Karten tun soll */
export function cardsText(
  { status, late, draw, keep, draws }: Pick<Question, 'status' | 'late' | 'draw' | 'keep' | 'draws'>,
  role: Role,
): string | null {
  const hider = role === 'hider';
  if (status === 'open' || status === 'swapped') return null;
  if (status === 'refused') return hider ? 'Dafür zieht ihr keine Karten.' : null;
  if (late) {
    const who = hider ? 'zieht ihr' : 'zieht das versteckte Team';
    return `Die Antwort kam zu spät, dafür ${who} keine Karten.`;
  }
  if (draw === 0) return hider ? 'Dafür gibt es keine Karten.' : null;
  const cards = draw === 1 ? '1 Karte' : `${draw} Karten`;
  const often = draws === 1 ? '' : `${times(draws)} `;
  const each = draws === 1 ? '' : 'jeweils ';
  const rest = keep >= draw ? '' : ` und ${hider ? 'behaltet' : 'behält'} ${each}${keep}`;
  return `${hider ? 'Zieht' : 'Das versteckte Team zieht'} ${often}${cards}${rest}.`;
}

const TIMES = ['', 'einmal', 'zweimal', 'dreimal'];
const times = (n: number) => TIMES[n] ?? `${n}-mal`;
