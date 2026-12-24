import { useDeferredValue, useEffect, useMemo, useRef } from 'react';
import {
  bboxOf,
  bboxOfVisible,
  circlePolygon,
  inBbox,
  type Bbox,
  type Drawing,
  type LonLat,
  type Question,
  type SeekerView,
  type Topic,
} from '@app/spiel';
import { collection, feature, point, polygons, useLayers } from '../../../map/layers.ts';
import { DARK, label, labelPaint, LIME, MAGENTA } from '../../../map/look.ts';
import { useMap } from '../../../map/map-view.tsx';
import { MapMarker } from '../../../map/marker.tsx';
import { IconButton } from '../../../ui/controls.tsx';
import { excludedIn, known, useRound, type InRound } from '../round-context.ts';
import { useBoard } from '../use-board.ts';
import { useHint } from './use-hint.ts';
import { choiceText } from './wording.ts';

/**
 * Entscheidet über die Antwort, wo jemand gerade ist? Nur dann lässt sie sich als Fläche
 * zeichnen. Bei Linien zählt die Haltestelle, bei Foto und freier Frage ein Mensch.
 */
export function hasArea(topic: Topic): boolean {
  return topic.kind !== 'photo' && topic.kind !== 'free' && !('line' in topic);
}

/** Fragen, deren Antwort eine Fläche ausschließt. Nach einem Umzug zählen die alten nicht mehr. */
export function excludingIn(questions: Question[]): Question[] {
  return questions.filter(
    ({ topic, answer, outdated }) =>
      hasArea(topic) && !outdated && answer && 'choice' in answer,
  );
}

interface AreaProps {
  view: InRound;
  /** Ausschnitt mit dem ganzen Gebiet */
  bounds: Bbox;
  onCamera: (camera: Bbox) => void;
}

/** Tönt auf der Karte, was eine Antwort ausschließt oder was alle zusammen ausschließen. */
export function QuestionArea(props: AreaProps) {
  const { view } = props;
  const { shownQuestion, exclusionsShown } = useRound();
  const question = view.round.questions.find((q) => q.id === shownQuestion);
  if (question) return <Shown key={question.id} {...props} question={question} />;
  const some = excludingIn(view.round.questions).length > 0;
  return exclusionsShown && some && <AllExclusions {...props} />;
}

function AllExclusions({ view, bounds, onCamera }: AreaProps) {
  const { showExclusions } = useRound();
  const map = useMap();
  // Bei einer neuen Antwort rechnet der Worker so erst die übrigen Haltestellen aus.
  const questions = useDeferredValue(view.round.questions);
  const drawing = useBoard('excludedByAll', [
    view.settings.zoneRadiusM,
    excludingIn(questions).map(known),
    excludedIn(view),
  ]);
  useTint(drawing);

  const checked = useRef(false);
  useEffect(() => {
    if (!drawing || checked.current) return;
    checked.current = true;
    const view = map.getBounds().toArray().flat() as Bbox;
    if (drawing.lines.length > 0 && !wellVisible(drawing, view)) onCamera(boxAround(drawing, bounds));
  }, [drawing, map, bounds, onCamera]);

  const legend = () => {
    if (!drawing) return DRAWING;
    return drawing.area.length > 0
      ? 'Hier ist keine Haltestelle mehr möglich'
      : 'Noch ist überall eine Haltestelle möglich';
  };
  return (
    <Legend close="Ausschlüsse ausblenden" onClose={() => showExclusions(false)}>
      {legend()}
    </Legend>
  );
}

function Shown({ view, bounds, onCamera, question }: AreaProps & { question: Question }) {
  const { topic, at, from, answer } = question;
  const { terrain, overview, chosen, showQuestion } = useRound();
  const { zoneRadiusM } = view.settings;
  // Solange die Frage offen ist, zeigt die Karte, wo der eigene Vorschlag nicht stimmen würde.
  const hint = useHint(view, question);
  const choice = answer && 'choice' in answer ? answer.choice : hint?.answer;
  const drawing = useBoard('excluded', choice ? [{ topic, at, from }, choice] : null);
  const facts = overview.facts[question.id];
  const places = facts?.places;

  const flown = useRef(false);
  useEffect(() => {
    if (!drawing || flown.current) return;
    flown.current = true;
    // Wer antworten muss, will wissen, ob die Grenze durch die eigene Zone läuft.
    const answering = question.status === 'open' && chosen;
    onCamera(
      answering
        ? withRoom(zoneBox(chosen.position, zoneRadiusM), 0.2, 0)
        : boxAround(drawing, bounds, [question.at, ...(question.from ? [question.from] : [])]),
    );
  }, [drawing, question, bounds, onCamera, chosen, zoneRadiusM]);

  useTint(drawing);

  const points = useMemo(
    () => collection((places ?? []).map((p) => point(p.position, { name: p.name ?? 'ohne Namen' }))),
    [places],
  );
  useLayers(
    'frage-orte',
    points,
    [
      {
        id: 'frage-orte',
        type: 'circle',
        paint: {
          'circle-radius': 7,
          'circle-color': MAGENTA,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      },
      { id: 'frage-orte-name', type: 'symbol', layout: label, paint: { ...labelPaint, 'text-color': DARK } },
    ],
    BELOW,
  );

  const number = view.round.questions.indexOf(question) + 1;
  const legend = () => {
    if (!choice) return `Frage ${number}`;
    if (!drawing) return DRAWING;
    return question.status === 'open'
      ? `Hier stimmt „${choiceText(question, choice, facts, terrain)}“ nicht`
      : `Frage ${number} schließt das aus`;
  };

  return (
    <>
      <Legend
        swatch={choice !== undefined}
        close={`Frage ${number} ausblenden`}
        onClose={() => showQuestion(null)}
      >
        {legend()}
      </Legend>
      {from && (
        <MapMarker position={from}>
          <span className="marker marker--start">
            <span className="marker__dot" />
            <span className="marker__name">Start</span>
          </span>
        </MapMarker>
      )}
      <MapMarker position={at}>
        <span className="marker marker--asked">
          <span className="marker__dot" />
          <span className="marker__name">Gefragt von hier</span>
        </span>
      </MapMarker>
    </>
  );
}

/**
 * In der Endphase bleibt das versteckte Team an einem Ort. Die Karte zeigt, wo er nach allen
 * Antworten seit dem Beginn der Endphase noch liegen kann.
 */
export function EndgameArea({
  view,
  onCamera,
}: {
  view: SeekerView;
  onCamera: (camera: Bbox) => void;
}) {
  const { shownQuestion, exclusionsShown } = useRound();
  const { questions } = view.round;
  const drawing = useBoard('endgameArea', [
    view.settings.zoneRadiusM,
    questions.map(known),
    excludedIn(view),
  ]);
  const area = useMemo(() => shapeOf(drawing), [drawing]);

  // Im ganzen Gebiet ist der kleine Rest kaum zu finden. Wird er kleiner, fliegt die Karte hin.
  const seen = useRef('');
  useEffect(() => {
    const border = drawing?.lines.flat() ?? [];
    if (border.length === 0) return;
    const box = bboxOf(border);
    if (box.join() === seen.current) return;
    seen.current = box.join();
    onCamera(withRoom(box, 0.45, 0.3));
  }, [drawing, onCamera]);

  useLayers(
    'endphase',
    area,
    [
      {
        id: 'endphase-flaeche',
        type: 'fill',
        filter: ['==', ['get', 'part'], 'area'],
        paint: { 'fill-color': LIME, 'fill-opacity': 0.5, 'fill-antialias': false },
      },
      {
        id: 'endphase-rand',
        type: 'line',
        filter: ['==', ['get', 'part'], 'border'],
        paint: { 'line-color': DARK, 'line-width': 2.5 },
      },
    ],
    'haltestellen',
  );
  if (!drawing || shownQuestion || exclusionsShown) return null;
  return (
    <div className="map__legend map__legend--text">
      <span className="map__swatch map__swatch--endgame" aria-hidden="true" />
      <span role="status">Hier passen alle Antworten aus der Endphase</span>
    </div>
  );
}

const DRAWING = 'Fläche wird gezeichnet …';

/** Was die getönte Fläche bedeutet */
function Legend({
  swatch = true,
  close,
  onClose,
  children,
}: {
  swatch?: boolean;
  close: string;
  onClose: () => void;
  children: string;
}) {
  return (
    <div className="map__legend">
      {swatch && <span className="map__swatch" aria-hidden="true" />}
      <span role="status">{children}</span>
      <IconButton icon="close" label={close} onClick={onClose} />
    </div>
  );
}

/** Die Fläche kommt nachträglich dazu und muss trotzdem unter den Haltestellen liegen. */
const BELOW = 'zonen-flaeche';

function useTint(drawing: Drawing | null): void {
  const area = useMemo(() => shapeOf(drawing), [drawing]);
  useLayers(
    'frage',
    area,
    [
      {
        id: 'frage-flaeche',
        type: 'fill',
        filter: ['==', ['get', 'part'], 'area'],
        paint: { 'fill-color': MAGENTA, 'fill-opacity': 0.16, 'fill-antialias': false },
      },
      {
        id: 'frage-rand',
        type: 'line',
        filter: ['==', ['get', 'part'], 'border'],
        paint: {
          'line-color': MAGENTA,
          // Aus der Ferne würden viele kleine Flächen sonst zu einem Klecks.
          'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.6, 11, 2.5],
        },
      },
    ],
    BELOW,
  );
}

function shapeOf(drawing: Drawing | null) {
  if (!drawing) return collection([]);
  const border = feature({ type: 'MultiLineString', coordinates: drawing.lines }, { part: 'border' });
  return collection([polygons(drawing.area, { part: 'area' }), border]);
}

/** Ausschnitt, in dem die ganze Zone zu sehen ist */
export function zoneBox(centre: LonLat, radiusM: number): Bbox {
  return bboxOf(circlePolygon(centre, radiusM)[0]);
}

/** Ausschnitt mit der Grenze der Fläche, soweit sie im Gebiet liegt, und mit diesen Orten */
function boxAround({ lines }: Drawing, bounds: Bbox, places: LonLat[] = []): Bbox {
  const inside = lines.flat().filter((p) => inBbox(p, bounds));
  if (inside.length === 0) return [...bounds];
  return withRoom(bboxOf([...inside, ...places]), 0.15, 0.3);
}

/** Sieht man im Ausschnitt genug von der Grenze? Sie kann auch woanders liegen oder winzig sein. */
function wellVisible({ lines }: Drawing, view: Bbox): boolean {
  const seen = bboxOfVisible(lines, view);
  if (!seen) return false;
  return [0, 1].some((i) => seen[i + 2] - seen[i] >= (view[i + 2] - view[i]) / 4);
}

/** Lässt oben Platz für die Legende und unten für Knöpfe und Quellenangabe. */
function withRoom([west, south, east, north]: Bbox, above: number, below: number): Bbox {
  const height = north - south;
  return [west, south - below * height, east, north + above * height];
}
