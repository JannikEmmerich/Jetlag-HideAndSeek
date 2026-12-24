import { useState } from 'react';
import { GAME_SIZES, LIMITS, type GameSettings, type GameSize, type GameView } from '@app/spiel';
import { formatDistance } from '../../lib/format.ts';
import { Button, Choice, Field, Switch } from '../../ui/controls.tsx';
import { ActionDialog, usePlay } from './play.tsx';

/** Einstellungen des Spiels. Ändern kann sie der Host, solange keine Runde läuft. */
export function Settings({ view }: { view: GameView }) {
  const [editing, setEditing] = useState(false);
  const { size, settings } = view;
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
    // Die Größe bringt ihre Startwerte mit. Der Schalter hat damit nichts zu tun.
    setSettings({ ...info.sizes[next], seekersVisible: settings.seekersVisible });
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
        limits={LIMITS.hidingMinutes}
        value={settings.hidingMinutes}
        onChange={(hidingMinutes) => change({ hidingMinutes })}
      />
      <NumberField
        label="Zonenradius in Metern"
        limits={LIMITS.zoneRadiusM}
        value={settings.zoneRadiusM}
        onChange={(zoneRadiusM) => change({ zoneRadiusM })}
      />
      <Switch
        label="Suchende sichtbar"
        hint="Das versteckte Team sieht auf der Karte, wo die anderen sind."
        checked={settings.seekersVisible}
        onChange={(seekersVisible) => change({ seekersVisible })}
      />
    </ActionDialog>
  );
}

/** Ganze Zahl. Während des Tippens darf das Feld auch leer sein. */
function NumberField({
  label,
  limits,
  value,
  onChange,
}: {
  label: string;
  limits: { min: number; max: number };
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field
      label={label}
      type="number"
      inputMode="numeric"
      required
      step={1}
      min={limits.min}
      max={limits.max}
      value={Number.isNaN(value) ? '' : value}
      onChange={(event) => onChange(event.target.valueAsNumber)}
    />
  );
}
