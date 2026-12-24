import { useCallback, useId, useState, type ReactNode } from 'react';
import {
  LIMITS,
  QUESTION_KINDS,
  type PlaceTypeInfo,
  type QuestionKind,
  type QuestionSettings,
} from '@app/spiel';
import type { BoardInfo } from '../../game/board.ts';
import { formatDistance } from '../../lib/format.ts';
import { useLoad } from '../../lib/use-async.ts';
import { Button, Chip, IconButton, Loading, Notice, NumberField, Switch } from '../../ui/controls.tsx';
import { usePlay } from './play.tsx';
import { KINDS, priceText } from './questions/wording.ts';

interface FormProps<T> {
  value: T;
  onChange: (value: T) => void;
}

/** Welche Fragen es gibt, was sie einbringen und welche Entfernungen zur Wahl stehen */
export function QuestionSettingsForm({ value, onChange }: FormProps<QuestionSettings>) {
  const { board } = usePlay();
  const [info] = useLoad(useCallback(() => board.ask('info'), [board]));
  return (
    <fieldset className="stack">
      <legend className="field__label">Fragen</legend>
      {info.status === 'loading' && <Loading label="Ortstypen werden geladen" />}
      {info.status === 'failed' && <Notice kind="error">{info.message}</Notice>}
      <div>
        {QUESTION_KINDS.map((kind) => (
          <KindForm
            key={kind}
            kind={kind}
            info={info.status === 'ready' ? info.data : null}
            value={value}
            onChange={onChange}
          />
        ))}
      </div>
    </fieldset>
  );
}

function KindForm({
  kind,
  info,
  value,
  onChange,
}: FormProps<QuestionSettings> & { kind: QuestionKind; info: BoardInfo | null }) {
  const own = value[kind];
  const change = (changes: Partial<QuestionSettings[QuestionKind]>) =>
    onChange({ ...value, [kind]: { ...own, ...changes } });
  return (
    // Ein ungültiges Feld in einem zugeklappten Teil könnte der Browser nicht zeigen.
    <details className="kind" onInvalidCapture={(event) => (event.currentTarget.open = true)}>
      <summary>
        {KINDS[kind].name} <span className="tag">{own.on ? priceText(own) : 'aus'}</span>
      </summary>
      <div className="stack">
        <p className="muted">{KINDS[kind].text}</p>
        <Switch
          label={`„${KINDS[kind].name}“ im Spiel`}
          checked={own.on}
          onChange={(on) => change({ on })}
        />
        <div className="input-row">
          <NumberField
            label="Karten ziehen"
            {...LIMITS.cards}
            value={own.draw}
            onChange={(draw) => change({ draw })}
          />
          <NumberField
            label="davon behalten"
            {...LIMITS.cards}
            value={own.keep}
            onChange={(keep) => change({ keep })}
          />
        </div>
        <Details kind={kind} info={info} value={value} onChange={onChange} />
      </div>
    </details>
  );
}

/** Was es nur bei dieser Frageart einzustellen gibt */
function Details({
  kind,
  info,
  value,
  onChange,
}: FormProps<QuestionSettings> & { kind: QuestionKind; info: BoardInfo | null }): ReactNode {
  switch (kind) {
    case 'match':
    case 'measure': {
      const own = value[kind];
      // Flüsse und Küsten haben keine Mitte, „derselbe Ort“ gibt es bei ihnen nicht.
      const places = (info?.placeTypes ?? []).filter(
        (type) => kind === 'measure' || type.reference === 'point',
      );
      return (
        <>
          {kind === 'match' && (
            <Switch
              label="Nach der eigenen Linie fragen"
              checked={value.match.lines}
              onChange={(lines) => onChange({ ...value, match: { ...value.match, lines } })}
            />
          )}
          <Picks
            label="Orte"
            options={places.map(({ id, plural }) => ({ id, text: plural }))}
            off={own.placesOff}
            onChange={(placesOff) => onChange({ ...value, [kind]: { ...own, placesOff } })}
          />
          <Picks
            label="Grenzen"
            options={(info?.adminLevels ?? []).map(({ id, name }) => ({ id, text: name }))}
            off={own.levelsOff}
            onChange={(levelsOff) => onChange({ ...value, [kind]: { ...own, levelsOff } })}
          />
        </>
      );
    }
    case 'radar': {
      const own = value.radar;
      return (
        <>
          <DistanceList
            label="Umkreise"
            value={own.radiiM}
            onChange={(radiiM) => onChange({ ...value, radar: { ...own, radiiM } })}
          />
          <Switch
            label="Auch jeder andere Umkreis"
            checked={own.anyRadius}
            onChange={(anyRadius) => onChange({ ...value, radar: { ...own, anyRadius } })}
          />
        </>
      );
    }
    case 'thermometer': {
      const own = value.thermometer;
      return (
        <DistanceList
          label="Strecken"
          value={own.distancesM}
          onChange={(distancesM) => onChange({ ...value, thermometer: { ...own, distancesM } })}
        />
      );
    }
    case 'tentacle':
      return (
        <Circles
          placeTypes={(info?.placeTypes ?? []).filter((type) => type.reference === 'point')}
          value={value.tentacle.circles}
          onChange={(circles) =>
            onChange({ ...value, tentacle: { ...value.tentacle, circles } })
          }
        />
      );
    case 'photo':
      return null;
    case 'free':
      return <p className="muted">Bei jeder freien Frage lassen sich die Karten noch ändern.</p>;
  }
}

/** Auswahl, bei der gespeichert wird, was abgewählt ist. Neues ist damit von selbst dabei. */
function Picks({
  label,
  options,
  off,
  onChange,
}: {
  label: string;
  options: { id: string; text: string }[];
  off: string[];
  onChange: (off: string[]) => void;
}) {
  if (options.length === 0) return null;
  return (
    <fieldset className="chips">
      <legend className="field__label">{label}</legend>
      {options.map(({ id, text }) => (
        <Chip
          key={id}
          checked={!off.includes(id)}
          onChange={(on) => onChange(on ? off.filter((o) => o !== id) : [...off, id])}
        >
          {text}
        </Chip>
      ))}
    </fieldset>
  );
}

const { min: MIN_M, max: MAX_M } = LIMITS.questionDistanceM;

/** Entfernungen in Kilometern, einzeln zum Ergänzen und Streichen */
function DistanceList({
  label,
  value,
  onChange,
}: FormProps<number[]> & { label: string }) {
  const [km, setKm] = useState(NaN);
  const id = useId();
  const meters = Math.round(km * 1000);
  const usable = meters >= MIN_M && meters <= MAX_M && !value.includes(meters);
  const add = () => {
    onChange([...value, meters].sort((a, b) => a - b));
    setKm(NaN);
  };
  return (
    <div className="stack" role="group" aria-labelledby={id}>
      <span id={id} className="field__label">
        {label}
      </span>
      <ul className="chips">
        {value.map((distance) => (
          <li key={distance} className="chip chip--removable">
            {formatDistance(distance)}
            <IconButton
              icon="close"
              label={`${formatDistance(distance)} streichen`}
              onClick={() => onChange(value.filter((d) => d !== distance))}
            />
          </li>
        ))}
      </ul>
      {value.length < LIMITS.distances && (
        <div className="input-row input-row--end">
          <NumberField
            label="Neu, in km"
            inputMode="decimal"
            step="any"
            required={false}
            min={MIN_M / 1000}
            max={MAX_M / 1000}
            value={km}
            onChange={setKm}
          />
          <Button disabled={!usable} onClick={add}>
            Hinzufügen
          </Button>
        </div>
      )}
    </div>
  );
}

type Circle = QuestionSettings['tentacle']['circles'][0];

/** Umkreise und welche Orte darin zur Wahl stehen */
function Circles({
  placeTypes,
  value,
  onChange,
}: FormProps<Circle[]> & { placeTypes: PlaceTypeInfo[] }) {
  const change = (i: number, changes: Partial<Circle>) =>
    onChange(value.map((circle, k) => (k === i ? { ...circle, ...changes } : circle)));
  return (
    <>
      {value.map(({ radiusM, places }, i) => {
        const short = placeTypes.filter(
          (type) => places.includes(type.id) && type.bufferKm * 1000 < radiusM,
        );
        return (
          <fieldset key={i} className="stack circle">
            <legend className="field__label">Umkreis {i + 1}</legend>
            <NumberField
              label="Radius in km"
              inputMode="decimal"
              step="any"
              min={MIN_M / 1000}
              max={MAX_M / 1000}
              value={radiusM / 1000}
              onChange={(km) => change(i, { radiusM: Math.round(km * 1000) })}
            />
            <div className="chips">
              {placeTypes.map(({ id, plural }) => (
                <Chip
                  key={id}
                  checked={places.includes(id)}
                  onChange={(on) =>
                    change(i, { places: on ? [...places, id] : places.filter((p) => p !== id) })
                  }
                >
                  {plural}
                </Chip>
              ))}
            </div>
            {short.map(({ id, plural, bufferKm }) => (
              <Notice key={id} kind="warning">
                {plural} sind nur bis {formatDistance(bufferKm * 1000)} um das Gebiet geladen. Am Rand
                könnten in diesem Umkreis welche fehlen.
              </Notice>
            ))}
            <Button onClick={() => onChange(value.filter((_, k) => k !== i))}>
              Umkreis {i + 1} löschen
            </Button>
          </fieldset>
        );
      })}
      {value.length < LIMITS.distances && (
        <Button onClick={() => onChange([...value, { radiusM: 2000, places: [] }])}>
          Umkreis hinzufügen
        </Button>
      )}
    </>
  );
}
