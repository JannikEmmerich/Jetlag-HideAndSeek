import {
  activeCourses,
  activePlaces,
  densify,
  distance,
  pointInPolygon,
  toVec,
  vecDistanceToSegment,
  type AnswerKey,
  type Asked,
  type LonLat,
  type Region,
  type RegionEdits,
} from '@app/spiel';

/**
 * Beantwortet jede Frage so einfach, wie man sie vorliest, ohne jede Abkürzung aus dem
 * Spielcode. Langsam, aber leicht zu prüfen.
 */
export function judge(
  region: Region,
  edits: RegionEdits,
  { topic, at, from }: Asked,
): (here: LonLat) => AnswerKey {
  const yes = (answer: boolean) => (answer ? 'yes' : 'no');
  const placesOf = (type: string) =>
    activePlaces(region, edits)
      .filter((p) => p.type === type)
      .map(({ id, lon, lat }) => ({ id, position: [lon, lat] as LonLat }));
  const nearestOf = (places: ReturnType<typeof placesOf>) => (p: LonLat) =>
    places
      .map(({ id, position }) => ({ id, away: distance(p, position) }))
      .reduce((a, b) => (b.away < a.away ? b : a));
  const awayFrom = (lines: LonLat[][]) => {
    const vectors = lines.map((line) => line.map(toVec));
    return (p: LonLat) => {
      const here = toVec(p);
      let least = Infinity;
      for (const line of vectors) {
        for (let i = 1; i < line.length; i++) {
          least = Math.min(least, vecDistanceToSegment(here, line[i - 1], line[i]));
        }
      }
      return least;
    };
  };
  /** Wer selbst wählt, streicht damit alles, was näher bei `at` liegt. */
  const own = 'own' in topic ? topic.own : undefined;
  const counting = <T extends { id: string }>(all: T[], away: (one: T) => number): T[] => {
    const chosen = all.find(({ id }) => id === own);
    return chosen ? all.filter((one) => away(one) >= away(chosen)) : all;
  };
  const countingPlaces = (type: string) =>
    counting(placesOf(type), ({ position }) => distance(at, position));

  switch (topic.kind) {
    case 'radar':
      return (here) => yes(distance(at, here) <= topic.radiusM);
    case 'thermometer':
      return (here) => yes(distance(at, here) <= distance(from!, here));
    case 'match': {
      if ('line' in topic) throw new Error('Linien hängen nicht vom Standort ab.');
      if ('place' in topic) {
        const nearest = nearestOf(countingPlaces(topic.place));
        const ours = own ?? nearest(at).id;
        return (here) => yes(nearest(here).id === ours);
      }
      const { areas } = region.adminLevels.find((l) => l.id === topic.level)!;
      const areaAt = (p: LonLat) =>
        areas.find((a) => a.area.some((polygon) => pointInPolygon(p, polygon)))?.id;
      const ours = own ?? areaAt(at);
      return (here) => yes(areaAt(here) === ours);
    }
    case 'measure': {
      let away: (p: LonLat) => number;
      if ('level' in topic) {
        const { areas } = region.adminLevels.find((l) => l.id === topic.level)!;
        away = awayFrom(areas.flatMap((a) => a.area.flat()).map((ring) => densify(ring, 2000)));
      } else if (region.placeTypes.find((t) => t.id === topic.place)!.reference === 'course') {
        const courses = activeCourses(region, edits).filter((c) => c.type === topic.place);
        const left = counting(courses, (course) => awayFrom(course.lines)(at));
        away = awayFrom(left.flatMap((c) => c.lines));
      } else {
        const nearest = nearestOf(countingPlaces(topic.place));
        away = (p) => nearest(p).away;
      }
      const ours = away(at);
      return (here) => yes(away(here) <= ours);
    }
    case 'tentacle': {
      const inCircle = placesOf(topic.place).filter((p) => distance(at, p.position) <= topic.radiusM);
      const nearest = nearestOf(inCircle);
      return (here) => (distance(at, here) > topic.radiusM ? 'outside' : nearest(here).id);
    }
    default:
      throw new Error('Darauf antwortet ein Mensch.');
  }
}
