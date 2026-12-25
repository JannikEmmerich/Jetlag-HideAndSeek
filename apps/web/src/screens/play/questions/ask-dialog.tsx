import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  distance,
  isPreselecting,
  LIMITS,
  QUESTION_KINDS,
  timesAsked,
  type QuestionKind,
  type SeekerView,
  type Topic,
} from '@app/spiel';
import { FRESH_MS } from '../../../game/own-position.ts';
import { useServerTime } from '../../../game/use-server-time.ts';
import { formatDistance, formatNumber } from '../../../lib/format.ts';
import { Button, Loading, Notice, NumberField, TextField } from '../../../ui/controls.tsx';
import { Dialog } from '../../../ui/dialog.tsx';
import { PlaceCheck } from '../own-place.tsx';
import { usePlay } from '../play.tsx';
import { excludedIn, known, useRound } from '../round-context.ts';
import { OLD_POSITION_MS } from '../round-map.tsx';
import { useBoard } from '../use-board.ts';
import { hasArea } from './area.tsx';
import { LineChoice } from './line-choice.tsx';
import { OwnChoice } from './own-choice.tsx';
import { QuestionText } from './question-text.tsx';
import { StartTrip, tripDistances } from './trip.tsx';
import { cardsText, choiceText, KINDS, priceText, titleOf } from './wording.ts';

/** Frage stellen in drei Schritten: Art, Gegenstand, Bestätigung mit Vorschau */
export function AskDialog({ view, onClose }: { view: SeekerView; onClose: () => void }) {
  const { own } = usePlay();
  const [kind, setKind] = useState<QuestionKind | null>(null);
  const [lineWanted, setLineWanted] = useState(false);
  const [topic, setTopic] = useState<Topic | null>(null);
  const [ownWanted, setOwnWanted] = useState(false);
  const choices = useBoard('choices', [view.settings.questions]);

  // Schon beim Aussuchen orten, dann muss am Ende niemand auf das GPS warten.
  const { locate } = own;
  useEffect(() => void locate(FRESH_MS), [locate]);

  const back = ownWanted
    ? () => setOwnWanted(false)
    : topic
      ? () => setTopic(null)
      : lineWanted
        ? () => setLineWanted(false)
        : kind
          ? () => setKind(null)
          : undefined;
  const step = () => {
    if (!choices) return <Loading label="Fragen werden geladen" />;
    if (topic && ownWanted && isPreselecting(topic)) {
      const pick = (changed: Topic) => {
        setTopic(changed);
        setOwnWanted(false);
      };
      return <OwnChoice topic={topic} onPick={pick} />;
    }
    if (topic) {
      const changeOwn = () => setOwnWanted(true);
      return <Confirm view={view} topic={topic} onChangeOwn={changeOwn} onClose={onClose} />;
    }
    if (!kind) return <Kinds view={view} choices={choices} onPick={setKind} />;
    if (lineWanted) return <LineChoice onPick={setTopic} />;
    const ofKind = choices.filter((choice) => choice.kind === kind);
    return (
      <Topics
        view={view}
        kind={kind}
        choices={ofKind}
        onPick={setTopic}
        onLine={() => setLineWanted(true)}
      />
    );
  };
  return (
    <Dialog title={kind ? KINDS[kind].name : 'Frage stellen'} onClose={onClose} onBack={back}>
      {step()}
    </Dialog>
  );
}

function Kinds({
  view,
  choices,
  onPick,
}: {
  view: SeekerView;
  choices: Topic[];
  onPick: (kind: QuestionKind) => void;
}) {
  const { questions } = view.settings;
  const offered = QUESTION_KINDS.filter((kind) => {
    if (!questions[kind].on) return false;
    if (kind === 'photo' || kind === 'free') return true;
    if (kind === 'match' && questions.match.lines) return true;
    if (kind === 'radar' && questions.radar.anyRadius) return true;
    return choices.some((choice) => choice.kind === kind);
  });
  if (offered.length === 0) return <p>In diesem Spiel sind alle Fragen ausgeschaltet.</p>;
  return (
    <ul className="list">
      {offered.map((kind) => (
        <li key={kind}>
          <button type="button" className="list__open" onClick={() => onPick(kind)}>
            <span className="list__name">
              {KINDS[kind].name}
              <span className="tag">{priceText(questions[kind])}</span>
            </span>
            <small>{KINDS[kind].text}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

interface TopicsProps {
  view: SeekerView;
  choices: Topic[];
  onPick: (topic: Topic) => void;
}

function Topics({
  kind,
  onLine,
  ...props
}: TopicsProps & { kind: QuestionKind; onLine: () => void }) {
  const { view, choices, onPick } = props;
  switch (kind) {
    case 'match':
    case 'measure': {
      const places = choices.filter((choice) => 'place' in choice);
      const levels = choices.filter((choice) => 'level' in choice);
      const lines = kind === 'match' && view.settings.questions.match.lines;
      return (
        <>
          {lines && (
            <ul className="list">
              <Option title="Linie, in der ihr sitzt" onPick={onLine}>
                Hält sie an ihrer Haltestelle?
              </Option>
            </ul>
          )}
          {places.length > 0 && <Options {...props} label="Orte" choices={places} />}
          {levels.length > 0 && <Options {...props} label="Grenzen" choices={levels} />}
        </>
      );
    }
    case 'radar':
      return (
        <>
          <Options {...props} label="Umkreis um euch" choices={choices} />
          {view.settings.questions.radar.anyRadius && <AnyRadius onPick={onPick} />}
        </>
      );
    case 'thermometer':
      return <Distances {...props} />;
    case 'tentacle': {
      const radii = new Set(choices.flatMap((c) => (c.kind === 'tentacle' ? [c.radiusM] : [])));
      return [...radii].map((radiusM) => (
        <Options
          key={radiusM}
          {...props}
          label={`Im Umkreis von ${formatDistance(radiusM)}`}
          choices={choices.filter((c) => c.kind === 'tentacle' && c.radiusM === radiusM)}
        />
      ));
    }
    case 'photo':
    case 'free':
      return <OwnWords kind={kind} {...props} />;
  }
}

function Options({ view, label, choices, onPick }: TopicsProps & { label: string }) {
  const { terrain } = useRound();
  return (
    <section>
      <h3>{label}</h3>
      <ul className="list">
        {choices.map((topic) => {
          const title =
            topic.kind === 'tentacle'
              ? (terrain.placeTypes.get(topic.place)?.plural ?? '')
              : titleOf(topic, terrain);
          const { text, forbidden } = askedBefore(view, topic);
          return (
            <Option
              key={JSON.stringify(topic)}
              title={title}
              disabled={forbidden}
              onPick={() => onPick(topic)}
            >
              {text}
            </Option>
          );
        })}
      </ul>
    </section>
  );
}

function Option({
  title,
  disabled = false,
  onPick,
  children,
}: {
  title: string;
  disabled?: boolean;
  onPick: () => void;
  children?: ReactNode;
}) {
  return (
    <li>
      <button type="button" className="list__open" disabled={disabled} onClick={onPick}>
        <span className="list__name">{title}</span>
        {children && <small>{children}</small>}
      </button>
    </li>
  );
}

/** Was es heißt, wenn dieselbe Frage in dieser Runde schon dran war */
function askedBefore({ round, settings }: SeekerView, topic: Topic) {
  const times = timesAsked(round, topic);
  const { repeat } = settings;
  const forbidden = times > 0 && repeat === 'forbidden';
  const draws = repeat === 'more' ? times + 1 : 1;
  const text = times > 0 && `Schon gefragt${forbidden ? '' : draws > 1 ? `, bringt jetzt ${draws}-mal Karten` : ''}`;
  return { text, forbidden, draws };
}

function AnyRadius({ onPick }: { onPick: (topic: Topic) => void }) {
  const [km, setKm] = useState(NaN);
  const { min, max } = LIMITS.questionDistanceM;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onPick({ kind: 'radar', radiusM: Math.round(km * 1000) });
  };
  return (
    <form className="input-row input-row--end" onSubmit={submit}>
      <NumberField
        label="Anderer Umkreis in km"
        inputMode="decimal"
        step="any"
        min={min / 1000}
        max={max / 1000}
        value={km}
        onChange={setKm}
      />
      <Button type="submit">Weiter</Button>
    </form>
  );
}

/** Erst der Startpunkt, dann die Fahrt, dann die Frage */
function Distances({ view, onPick }: TopicsProps) {
  const { own } = usePlay();
  const trip = view.round.trips.find((t) => t.player === view.me.id);
  const position = own.position?.position;
  const away = trip && position ? distance(trip.from, position) : 0;
  return (
    <>
      <p>
        {trip
          ? `Du bist ${formatDistance(away)} vom Startpunkt weg. Gemessen wird Luftlinie.`
          : 'Setz zuerst einen Startpunkt und fahr dann los. Sobald du weit genug weg bist, kannst du fragen.'}
      </p>
      <ul className="list">
        {tripDistances(view, trip).map((distanceM) => {
          const topic: Topic = { kind: 'thermometer', distanceM };
          const { text, forbidden } = askedBefore(view, topic);
          const missing = distanceM - away;
          return (
            <Option
              key={distanceM}
              title={formatDistance(distanceM)}
              disabled={!trip || missing > 0 || forbidden}
              onPick={() => onPick(topic)}
            >
              {trip && missing > 0 ? `Noch ${formatDistance(missing)}` : text}
            </Option>
          );
        })}
      </ul>
      <StartTrip view={view} trip={trip} />
      <PlaceCheck role="seeker" />
    </>
  );
}

function OwnWords({ kind, view, onPick }: TopicsProps & { kind: 'photo' | 'free' }) {
  const [text, setText] = useState('');
  const [cards, setCards] = useState(view.settings.questions.free);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { draw, keep } = cards;
    onPick(kind === 'photo' ? { kind, text: text.trim() } : { kind, text: text.trim(), draw, keep });
  };
  return (
    <form className="stack" onSubmit={submit}>
      <TextField
        label={kind === 'photo' ? 'Was sollen sie fotografieren?' : 'Eure Frage'}
        required
        maxLength={LIMITS.questionText}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {kind === 'free' && (
        <div className="input-row">
          <NumberField
            label="Karten ziehen"
            {...LIMITS.cards}
            value={cards.draw}
            onChange={(draw) => setCards({ ...cards, draw })}
          />
          <NumberField
            label="davon behalten"
            {...LIMITS.cards}
            value={cards.keep}
            onChange={(keep) => setCards({ ...cards, keep })}
          />
        </div>
      )}
      <p className="muted">Haltestellen schließt ihr nach der Antwort von Hand aus.</p>
      <Button type="submit" variant="main">
        Weiter
      </Button>
    </form>
  );
}

/** Zeigt die fertige Frage und was sie bringen würde, bevor sie rausgeht. */
function Confirm({
  view,
  topic,
  onChangeOwn,
  onClose,
}: {
  view: SeekerView;
  topic: Topic;
  onChangeOwn: () => void;
  onClose: () => void;
}) {
  const { own, game, snapshot } = usePlay();
  const { terrain, overview } = useRound();
  const [state, setState] = useState<'open' | 'busy' | 'failed'>('open');
  const [warned, setWarned] = useState(false);
  const now = useServerTime(game);
  const { round, settings } = view;
  const trip = round.trips.find((t) => t.player === view.me.id);
  const { position } = own;
  const asked = position && {
    topic,
    at: position.position,
    from: topic.kind === 'thermometer' ? (trip?.from ?? null) : null,
  };
  const preview = useBoard(
    'preview',
    asked && [
      settings.zoneRadiusM,
      asked,
      round.questions.map(known),
      excludedIn(view),
      round.phase === 'endgame',
    ],
  );
  const placeCounts = hasArea(topic);
  const nothing = topic.kind !== 'photo' && topic.kind !== 'free' && preview?.answers.length === 0;
  const isOld = (at: number, time: number) => placeCounts && time - at > OLD_POSITION_MS;
  const old = warned && position !== null && isOld(position.at, now);
  const { draws } = askedBefore(view, topic);
  const price = topic.kind === 'free' ? topic : settings.questions[topic.kind];
  const possible = overview.remaining?.stations.length ?? 0;

  const submit = async () => {
    setState('busy');
    const place = placeCounts || !position ? await own.locate(FRESH_MS) : position;
    // Ein alter Standort ist erlaubt, aber nur mit Absicht.
    if (!place || (isOld(place.at, game.now()) && !warned)) {
      setWarned(true);
      setState('open');
      return;
    }
    const action = { type: 'ask' as const, round: round.number, topic, position: place.position };
    if (await game.do(action)) onClose();
    else setState('failed');
  };

  return (
    <>
      <div>
        <QuestionText topic={topic} facts={preview ?? undefined} role="seeker" />
        {position && isPreselecting(topic) && (
          <button type="button" className="link-button" onClick={onChangeOwn}>
            Stimmt das nicht? Ändern
          </button>
        )}
      </div>
      {nothing && (
        <Notice kind="warning">
          Hier gibt es dafür nichts Passendes. Die Antwort würde nichts ausschließen, Karten bringt
          die Frage dem versteckten Team trotzdem.
        </Notice>
      )}
      {settings.preview && asked && preview && preview.answers.length > 0 && (
        <section>
          <h3>So viele Haltestellen blieben möglich</h3>
          <dl className="facts facts--numbers">
            {preview.answers.map(({ answer, stations }) => (
              <div key={answer}>
                <dt>{choiceText(asked, answer, preview, terrain)}</dt>
                <dd>{formatNumber(stations.length)}</dd>
              </div>
            ))}
          </dl>
          {preview.answers.reduce((n, { stations }) => n + stations.length, 0) > possible && (
            <p className="muted">
              Liegt eine Zone auf der Grenze, zählt ihre Haltestelle bei mehreren Antworten.
            </p>
          )}
        </section>
      )}
      <p>{cardsText({ status: 'answered', late: false, draws, ...price }, 'seeker')}</p>
      {(placeCounts || !position) && <PlaceCheck role="seeker" />}
      {old && (
        <Notice kind="warning">
          Es zählt der Ort, an dem du gerade bist. Dein Standort ist aber schon älter. Stimmt er
          nicht mehr, setz ihn vorher von Hand.
        </Notice>
      )}
      {state === 'failed' && snapshot.problem && <Notice kind="error">{snapshot.problem}</Notice>}
      <Button
        variant="main"
        disabled={!position}
        busy={state === 'busy'}
        onClick={() => void submit()}
      >
        {nothing || old ? 'Trotzdem fragen' : 'Fragen'}
      </Button>
    </>
  );
}
