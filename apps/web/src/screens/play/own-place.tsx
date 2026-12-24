import { useState, type ReactNode } from 'react';
import type { GpsProblem } from '../../game/own-position.ts';
import { useServerTime } from '../../game/use-server-time.ts';
import type { WakeLockState } from '../../game/wake-lock.ts';
import { formatNumber } from '../../lib/format.ts';
import { Button, Choice, Notice } from '../../ui/controls.tsx';
import { ActionButton, usePlay } from './play.tsx';
import type { InRound } from './round-context.ts';
import { PositionAge } from './seekers.tsx';
import { StationPicker } from './station-picker.tsx';

const PROBLEMS: Record<GpsProblem, string> = {
  insecure: 'Ohne HTTPS gibt der Browser keinen Standort heraus.',
  denied:
    'Der Standort ist für diese Seite gesperrt. Erlaub ihn in den Einstellungen des Browsers oder setz ihn von Hand.',
  unavailable: 'Gerade kommt kein GPS-Signal. Die App versucht es weiter.',
};

/** Der eigene Standort, im Testmodus mit den Reglern dazu */
export function OwnPlace({ view, wakeLock }: { view: InRound; wakeLock: WakeLockState }) {
  return (
    <section className="stack">
      <h2>Dein Standort</h2>
      <PlaceStatus role={view.role}>
        Tippe auf die Karte, wo du bist, oder wähl deine Haltestelle.
      </PlaceStatus>
      {view.testMode && <TestControls view={view} />}
      <PlaceByHand />
      {wakeLock !== 'on' && !view.testMode && (
        <p className="muted">
          Das Display kann von selbst ausgehen. Dann bleibt dein Standort stehen, bis du die App
          wieder öffnest.
        </p>
      )}
    </section>
  );
}

/** Für Fenster, in denen der Standort über die Frage oder die Antwort entscheidet */
export function PlaceCheck({ role }: { role: InRound['role'] }) {
  return (
    <section className="stack">
      <h3>Dein Standort</h3>
      <PlaceStatus role={role}>
        Wähl deine Haltestelle. Bist du woanders, schließ das Fenster und tippe auf die Karte.
      </PlaceStatus>
      <PlaceByHand />
    </section>
  );
}

/** Woher der eigene Standort kommt, wie alt und wie genau er ist */
function PlaceStatus({
  role,
  children,
}: {
  role: InRound['role'];
  /** Wie sich der Standort hier von Hand setzen lässt */
  children: ReactNode;
}) {
  const { game, own } = usePlay();
  const now = useServerTime(game);
  const { position, problem, source } = own;
  const accuracy = position?.accuracyM ? `, auf ${formatNumber(position.accuracyM)} m genau` : '';
  return (
    <>
      <p>
        {position ? (
          <>
            {{ gps: 'GPS,', manual: 'Von Hand gesetzt', simulated: 'Simuliert,' }[position.source]}{' '}
            <PositionAge position={position} now={now} />
            {accuracy}.
          </>
        ) : source === 'simulated' ? (
          <>Noch nicht gesetzt. {children}</>
        ) : (
          !problem && 'Wird gesucht …'
        )}{' '}
        {role === 'hider' && (
          <span className="muted">Er bleibt auf deinem Handy, auch dein Team sieht ihn nicht.</span>
        )}
      </p>
      {problem && (
        <Notice kind="warning">
          {PROBLEMS[problem]} {children}
        </Notice>
      )}
    </>
  );
}

/** Für Tunnel und Bahnhöfe, in denen kein GPS ankommt */
function PlaceByHand() {
  const { own } = usePlay();
  const [picking, setPicking] = useState(false);
  const mayUseGps = own.source === 'manual' && window.isSecureContext;
  return (
    <>
      <div className="actions">
        <Button aria-expanded={picking} onClick={() => setPicking(!picking)}>
          Ich bin an einer Haltestelle
        </Button>
        {mayUseGps && <Button onClick={own.backToGps}>GPS benutzen</Button>}
      </div>
      {picking && (
        <StationPicker
          from={own.position?.position}
          label="An welcher Haltestelle?"
          onPick={(station) => {
            own.setByHand(station.position);
            setPicking(false);
          }}
        />
      )}
    </>
  );
}

const WALK_SPEEDS = [
  { value: 5, text: 'zu Fuß' },
  { value: 25, text: 'Tram' },
  { value: 70, text: 'S-Bahn' },
  { value: 0, text: 'sofort' },
];

const TIME_SPEEDS = [1, 5, 20, 60].map((value) => ({ value, text: `${value}×` }));

function TestControls({ view }: { view: InRound }) {
  const { own } = usePlay();
  return (
    <>
      <Choice
        label="So schnell bewegst du dich"
        value={own.walkSpeed ?? 0}
        options={WALK_SPEEDS}
        onChange={(speed) => own.setWalkSpeed(speed || null)}
      />
      <fieldset className="chips">
        <legend className="field__label">Zeitraffer für alle</legend>
        {TIME_SPEEDS.map(({ value, text }) => (
          <ActionButton
            key={value}
            className="button--small"
            variant={view.speed === value ? 'main' : 'plain'}
            aria-pressed={view.speed === value}
            action={{ type: 'setSpeed', speed: value }}
          >
            {text}
          </ActionButton>
        ))}
      </fieldset>
    </>
  );
}
