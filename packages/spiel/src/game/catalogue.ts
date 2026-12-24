import { topicKey, type QuestionKind, type Topic } from '../questions/topic.ts';
import type { World } from '../questions/world.ts';
import type { QuestionSettings } from './settings.ts';

/**
 * Wonach lässt sich in diesem Spiel fragen? Das hängt von den Einstellungen ab und davon,
 * was es im Gebiet gibt.
 */

/** Alle Fragen einer Art, die ohne weitere Angaben zur Wahl stehen */
export function choicesOf(kind: QuestionKind, questions: QuestionSettings, world: World): Topic[] {
  return candidates(kind, questions, world).filter((topic) => isOffered(topic, questions, world));
}

export function isOffered(topic: Topic, questions: QuestionSettings, world: World): boolean {
  const { kind } = topic;
  if (!questions[kind].on) return false;
  switch (kind) {
    case 'match':
    case 'measure': {
      if ('line' in topic) {
        const { variants = [] } = world.line(topic.line) ?? {};
        return questions.match.lines && variants.some((v) => v.id === topic.variant);
      }
      const { placesOff, levelsOff } = questions[kind];
      if ('level' in topic) {
        return !levelsOff.includes(topic.level) && world.adminLevels.has(topic.level);
      }
      return !placesOff.includes(topic.place) && exists(topic.place, kind === 'match', world);
    }
    case 'radar':
      return questions.radar.anyRadius || questions.radar.radiiM.includes(topic.radiusM);
    case 'thermometer':
      return questions.thermometer.distancesM.includes(topic.distanceM);
    case 'tentacle':
      return (
        questions.tentacle.circles.some(
          ({ radiusM, places }) => radiusM === topic.radiusM && places.includes(topic.place),
        ) && exists(topic.place, true, world)
      );
    case 'photo':
    case 'free':
      return true;
  }
}

function candidates(kind: QuestionKind, questions: QuestionSettings, world: World): Topic[] {
  switch (kind) {
    case 'match':
    case 'measure':
      return [
        ...[...world.placeTypes.keys()].map((place) => ({ kind, place })),
        ...[...world.adminLevels.keys()].map((level) => ({ kind, level })),
      ];
    case 'radar':
      return questions.radar.radiiM.map((radiusM) => ({ kind, radiusM }));
    case 'thermometer':
      return questions.thermometer.distancesM.map((distanceM) => ({ kind, distanceM }));
    case 'tentacle':
      return questions.tentacle.circles.flatMap(({ radiusM, places }) =>
        places.map((place) => ({ kind, place, radiusM })),
      );
    case 'photo':
    case 'free':
      return [];
  }
}

/** Gibt es im Gebiet oder drumherum etwas von diesem Typ? Flüsse haben keinen Mittelpunkt. */
function exists(type: string, asPoint: boolean, world: World): boolean {
  const info = world.placeTypes.get(type);
  if (!info || (asPoint && info.reference !== 'point')) return false;
  return world.places(type).values.length > 0;
}

export const sameTopic = (a: Topic, b: Topic): boolean => topicKey(a) === topicKey(b);
