import { toVec, type LonLat, type Vec3 } from '../geo.ts';
import {
  beyond,
  cellOf,
  closerTo,
  closeTo,
  farFrom,
  outsideCellOf,
  within,
  zoneTouches,
  type Area,
} from './area.ts';
import type { Topic } from './topic.ts';
import type { District, World, WorldStation } from './world.ts';

/** Eine Frage samt Standort. Mehr braucht kein Gerät, um sie auszuwerten. */
export interface Asked {
  topic: Topic;
  /** Wo die fragende Person im Moment der Frage war */
  at: LonLat;
  /** Wo die Fahrt begann, nur bei „wärmer oder kälter“ */
  from: LonLat | null;
}

/** 'yes', 'no', 'outside' oder die Kennung des genannten Orts. „Wärmer“ ist 'yes'. */
export type AnswerKey = string;

export interface Outcome {
  answer: AnswerKey;
  /** Name des genannten Orts */
  name: string | null;
  /** Wo diese Antwort stimmt. null: Es kommt nur auf die Haltestelle an. */
  area: Area | null;
  /** Bleibt die Haltestelle möglich, wenn die Antwort so lautet? */
  keeps(station: WorldStation, radiusM: number): boolean;
}

export interface Evaluation {
  /** Womit verglichen wird: der nächste Ort oder die Fläche der fragenden Person */
  own: { name: string | null; distanceM: number } | null;
  /** Alle möglichen Antworten. Leer, wenn es keinen passenden Ort gibt. */
  outcomes: Outcome[];
}

const NOTHING: Evaluation = { own: null, outcomes: [] };

/** Rechnet aus, was jede mögliche Antwort bedeuten würde. */
export function evaluate(world: World, { topic, at, from }: Asked): Evaluation {
  const here = toVec(at);
  switch (topic.kind) {
    case 'match':
      if ('place' in topic) return samePlace(world, topic.place, here);
      if ('level' in topic) return sameDistrict(world, topic.level, here);
      return sameLine(world, topic.line, topic.variant);

    case 'measure': {
      const targets =
        'place' in topic ? world.places(topic.place) : world.borders(topic.level);
      const found = targets.find(here);
      if (!found) return NOTHING;
      const { value, distanceM } = found;
      return {
        own: { name: 'place' in topic ? value.name : null, distanceM },
        outcomes: yesOrNo(closeTo(targets, distanceM), farFrom(targets, distanceM)),
      };
    }

    case 'radar':
      return {
        own: null,
        outcomes: yesOrNo(within(here, topic.radiusM), beyond(here, topic.radiusM)),
      };

    case 'thermometer': {
      if (!from) return NOTHING;
      const start = toVec(from);
      return { own: null, outcomes: yesOrNo(closerTo(here, start), closerTo(start, here)) };
    }

    case 'tentacle': {
      const circle = within(here, topic.radiusM);
      const sites = world.sites(topic.place).values.filter((s) => circle.margin(s.point) >= 0);
      if (sites.length === 0) return NOTHING;
      return {
        own: null,
        outcomes: [
          ...sites.map((site) => {
            const others = sites.filter((s) => s !== site).map((s) => s.point);
            return inArea(site.id, cellOf(site.point, others, circle), site.name);
          }),
          inArea('outside', beyond(here, topic.radiusM)),
        ],
      };
    }

    // Diese Antworten liest ein Mensch. Haltestellen schließt ihr danach von Hand aus.
    case 'photo':
    case 'free':
      return NOTHING;
  }
}

function samePlace(world: World, type: string, here: Vec3): Evaluation {
  const sites = world.sites(type);
  const found = sites.find(here);
  if (!found) return NOTHING;
  const others = sites.values.filter((s) => s !== found.value).map((s) => s.point);
  const own = found.value.point;
  return {
    own: { name: found.value.name, distanceM: found.distanceM },
    outcomes: yesOrNo(cellOf(own, others), outsideCellOf(own, others)),
  };
}

function sameDistrict(world: World, level: string, here: Vec3): Evaluation {
  const district = world.districts(level).find((d) => d.contains(here));
  if (!district) return NOTHING;
  const inside = depthIn(world, level, district);
  return {
    own: { name: district.name, distanceM: 0 },
    outcomes: yesOrNo({ margin: inside }, { margin: (p) => -inside(p) }),
  };
}

/** Meter bis zur Grenze, außerhalb negativ */
function depthIn(world: World, level: string, district: District) {
  const border = world.border(level, district);
  return (p: Vec3) => (district.contains(p) ? 1 : -1) * border.distance(p);
}

function sameLine(world: World, id: string, variant: string): Evaluation {
  const stations = world.line(id)?.variants.find((v) => v.id === variant)?.stations;
  if (!stations) return NOTHING;
  const served = new Set(stations);
  const only = (answer: AnswerKey, keeps: Outcome['keeps']) => ({
    answer,
    name: null,
    area: null,
    keeps,
  });
  return {
    own: null,
    outcomes: [
      only('yes', (station) => served.has(station.id)),
      only('no', (station) => !served.has(station.id)),
    ],
  };
}

function yesOrNo(yes: Area, no: Area): Outcome[] {
  return [inArea('yes', yes), inArea('no', no)];
}

function inArea(answer: AnswerKey, area: Area, name: string | null = null): Outcome {
  return {
    answer,
    name,
    area,
    keeps: (station, radiusM) => zoneTouches(area, station.point, radiusM),
  };
}
