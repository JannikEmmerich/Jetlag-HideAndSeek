import { useState } from 'react';
import {
  GAME_SIZES,
  LIMITS,
  QUESTION_KINDS,
  type GameSettings,
  type GameSize,
  type GameView,
} from '@app/spiel';
import { formatDistance } from '../../lib/format.ts';
import { Button, Choice, NumberField, Switch } from '../../ui/controls.tsx';
import { ActionDialog, usePlay } from './play.tsx';
import { KINDS } from './questions/wording.ts';
import { QuestionSettingsForm } from './settings-questions.tsx';

const REPEAT_TEXT = {
  more: 'kostet jedes Mal mehr Karten',
  same: 'kostet gleich viele Karten',
  forbidden: 'ist verboten',
};

/** Einstellungen des Spiels. Ändern kann sie der Host, solange keine Runde läuft. */
export function Settings({ view }: { view: GameView }) {
  const [editing, setEditing] = useState(false);
  const { size, settings } = view;
  const { questions, refuse, swap, move, moveMinutes } = settings;
  const cards = [
    ...(refuse ? ['Ablehnen'] : []),
    ...(swap ? ['Austauschen'] : []),
    ...(move ? [`Umziehen in ${moveMinutes} min`] : []),
  ];
  return (
    <div className="stack">
      <dl className="facts">
        <dt>Größe</dt>
        <dd>{size}</dd>
        <dt>Versteckzeit</dt>
        <dd>{settings.hidingMinutes} min</dd>
        <dt>Zonenradius</dt>
        <dd>{formatDistance(settings.zoneRadiusM)}</dd>
        <dt>Suchende</dt>
        <dd>
          {settings.seekersVisible
            ? 'sind für das versteckte Team auf der Karte sichtbar'
            : 'sind für das versteckte Team unsichtbar'}
        </dd>
        <dt>Antwortzeit</dt>
        <dd>
          {settings.answerMinutes} min, bei Fotos {settings.photoMinutes} min
        </dd>
        <dt>Fragen</dt>
        <dd>
          <ul>
            {QUESTION_KINDS.filter((kind) => questions[kind].on).map((kind) => (
              <li key={kind}>
                {KINDS[kind].name} ({questions[kind].draw}/{questions[kind].keep})
              </li>
            ))}
          </ul>
          <small>In Klammern: Karten ziehen und behalten</small>
        </dd>
        <dt>Vorschau</dt>
        <dd>
          {settings.preview
            ? 'zeigt vor jeder Frage, wie viele Haltestellen je Antwort blieben'
            : 'ist aus'}
        </dd>
        <dt>Wiederholen</dt>
        <dd>{REPEAT_TEXT[settings.repeat]}</dd>
        <dt>Sonderkarten</dt>
        <dd>{cards.length > 0 ? cards.join(', ') : 'keine'}</dd>
      </dl>
      {view.me.host && view.role === 'lobby' && (
        <div className="actions">
          <Button onClick={() => setEditing(true)}>Einstellungen ändern</Button>
        </div>
      )}
      {editing && <SettingsDialog view={view} onClose={() => setEditing(false)} />}
    </div>
  );
}

function SettingsDialog({ view, onClose }: { view: GameView; onClose: () => void }) {
  const { info } = usePlay();
  const [size, setSize] = useState(view.size);
  const [settings, setSettings] = useState(view.settings);
  const change = (changes: Partial<GameSettings>) => setSettings({ ...settings, ...changes });
  const changeSize = (next: GameSize) => {
    setSize(next);
    setSettings(resized(settings, info.sizes[next]));
  };
  return (
    <ActionDialog
      title="Einstellungen"
      submit="Übernehmen"
      action={() => ({ type: 'changeSettings', size, settings })}
      onClose={onClose}
    >
      <Choice
        label="Spielgröße"
        value={size}
        options={GAME_SIZES.map((value) => ({ value, text: value }))}
        onChange={changeSize}
      />
      <NumberField
        label="Versteckzeit in Minuten"
        {...LIMITS.hidingMinutes}
        value={settings.hidingMinutes}
        onChange={(hidingMinutes) => change({ hidingMinutes })}
      />
      <NumberField
        label="Zonenradius in Metern"
        {...LIMITS.zoneRadiusM}
        value={settings.zoneRadiusM}
        onChange={(zoneRadiusM) => change({ zoneRadiusM })}
      />
      <div className="input-row input-row--end">
        <NumberField
          label="Antwortzeit in Minuten"
          {...LIMITS.answerMinutes}
          value={settings.answerMinutes}
          onChange={(answerMinutes) => change({ answerMinutes })}
        />
        <NumberField
          label="Antwortzeit bei Fotos"
          {...LIMITS.answerMinutes}
          value={settings.photoMinutes}
          onChange={(photoMinutes) => change({ photoMinutes })}
        />
      </div>
      <Switch
        label="Suchende sichtbar"
        hint="Das versteckte Team sieht auf der Karte, wo die anderen sind."
        checked={settings.seekersVisible}
        onChange={(seekersVisible) => change({ seekersVisible })}
      />
      <Switch
        label="Vorschau vor jeder Frage"
        hint="Die Suchenden sehen, wie viele Haltestellen je Antwort blieben."
        checked={settings.preview}
        onChange={(preview) => change({ preview })}
      />
      <Choice
        label="Dieselbe Frage noch einmal"
        value={settings.repeat}
        options={[
          { value: 'more', text: 'mehr Karten' },
          { value: 'same', text: 'gleich viele' },
          { value: 'forbidden', text: 'verboten' },
        ]}
        onChange={(repeat) => change({ repeat })}
      />
      <Switch
        label="Fragen ablehnen"
        hint="Mit der passenden Karte darf das versteckte Team eine Frage ablehnen."
        checked={settings.refuse}
        onChange={(refuse) => change({ refuse })}
      />
      <Switch
        label="Fragen austauschen"
        hint="Mit der passenden Karte lost die App eine andere Frage aus."
        checked={settings.swap}
        onChange={(swap) => change({ swap })}
      />
      <Switch
        label="Umziehen"
        hint="Mit der passenden Karte darf das versteckte Team mitten in der Suche die Haltestelle wechseln."
        checked={settings.move}
        onChange={(move) => change({ move })}
      />
      <NumberField
        label="Zeit für einen Umzug in Minuten"
        {...LIMITS.moveMinutes}
        value={settings.moveMinutes}
        onChange={(moveMinutes) => change({ moveMinutes })}
      />
      <QuestionSettingsForm
        value={settings.questions}
        onChange={(questions) => change({ questions })}
      />
    </ActionDialog>
  );
}

/** Eine andere Größe bringt ihre Zeiten, Strecken und Umkreise mit. Alles andere bleibt. */
function resized(settings: GameSettings, defaults: GameSettings): GameSettings {
  const { hidingMinutes, zoneRadiusM, answerMinutes, photoMinutes, moveMinutes, questions } =
    defaults;
  const { thermometer, tentacle } = settings.questions;
  return {
    ...settings,
    hidingMinutes,
    zoneRadiusM,
    answerMinutes,
    photoMinutes,
    moveMinutes,
    questions: {
      ...settings.questions,
      thermometer: { ...thermometer, distancesM: questions.thermometer.distancesM },
      tentacle: { ...tentacle, circles: questions.tentacle.circles },
    },
  };
}
