import { useEffect, useMemo, useRef } from 'react';
import {
  bboxOf,
  circlePolygon,
  inBbox,
  type Bbox,
  type Drawing,
  type LonLat,
  type Question,
  type Topic,
} from '@app/spiel';
import { collection, feature, point, polygons, useLayers } from '../../../map/layers.ts';
import { DARK, label, labelPaint, MAGENTA } from '../../../map/look.ts';
import { MapMarker } from '../../../map/marker.tsx';
import { IconButton } from '../../../ui/controls.tsx';
import { useRound, type InRound } from '../round-context.ts';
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

interface AreaProps {
  view: InRound;
  /** Ausschnitt mit dem ganzen Gebiet */
  bounds: Bbox;
  onCamera: (camera: Bbox) => void;
}

/** Tönt auf der Karte, was die Antwort auf eine Frage ausschließt. */
export function QuestionArea(props: AreaProps) {
  const { shownQuestion } = useRound();
  const question = props.view.round.questions.find((q) => q.id === shownQuestion);
  return question && <Shown key={question.id} {...props} question={question} />;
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
        : boxAround(question, drawing, bounds),
    );
  }, [drawing, question, bounds, onCamera, chosen, zoneRadiusM]);

  const area = useMemo(
    () =>
      collection(
        drawing
          ? [
              polygons(drawing.area, { part: 'area' }),
              feature({ type: 'MultiLineString', coordinates: drawing.lines }, { part: 'border' }),
            ]
          : [],
      ),
    [drawing],
  );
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
    if (!drawing) return 'Fläche wird gezeichnet …';
    return question.status === 'open'
      ? `Hier stimmt „${choiceText(question, choice, facts, terrain)}“ nicht`
      : `Frage ${number} schließt das aus`;
  };

  return (
    <>
      <div className="map__legend">
        {choice && <span className="map__swatch" aria-hidden="true" />}
        <span role="status">{legend()}</span>
        <IconButton
          icon="close"
          label={`Frage ${number} ausblenden`}
          onClick={() => showQuestion(null)}
        />
      </div>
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

/** Die Fläche kommt nachträglich dazu und muss trotzdem unter den Haltestellen liegen. */
const BELOW = 'zonen-flaeche';

/** Ausschnitt, in dem die ganze Zone zu sehen ist */
export function zoneBox(centre: LonLat, radiusM: number): Bbox {
  return bboxOf(circlePolygon(centre, radiusM)[0]);
}

/** Ausschnitt mit der Grenze der Fläche, soweit sie im Gebiet liegt */
function boxAround({ at, from }: Question, { lines }: Drawing, bounds: Bbox): Bbox {
  const inside = lines.flat().filter((p) => inBbox(p, bounds));
  if (inside.length === 0) return [...bounds];
  return withRoom(bboxOf([...inside, at, ...(from ? [from] : [])]), 0.15, 0.3);
}

/** Lässt oben Platz für die Legende und unten für Knöpfe und Quellenangabe. */
function withRoom([west, south, east, north]: Bbox, above: number, below: number): Bbox {
  const height = north - south;
  return [west, south - below * height, east, north + above * height];
}
