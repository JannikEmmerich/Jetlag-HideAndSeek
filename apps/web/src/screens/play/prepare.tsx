import { useEffect, useState } from 'react';
import { canKeepAwake, isInstalled, isIos } from '../../lib/platform.ts';
import { Button, Notice } from '../../ui/controls.tsx';
import { usePlay } from './play.tsx';
import { PushSettings } from './push.tsx';

/** Was vor der ersten Runde am Handy einzustellen ist */
export function PreparePhone({ testMode }: { testMode: boolean }) {
  return (
    <section className="stack">
      <h2>Handy vorbereiten</h2>
      <Notifications />
      {/* Im Testmodus ist der Standort simuliert, dafür braucht es keine Freigabe. */}
      {!testMode && <LocationAccess />}
      {!canKeepAwake() && <NoWakeLock />}
    </section>
  );
}

/** Auf dem iPhone führt der Weg dorthin über den Home-Bildschirm. */
export function Notifications() {
  return isIos() && !isInstalled() ? <InstallOnIphone /> : <PushSettings />;
}

function InstallOnIphone() {
  const { snapshot } = usePlay();
  return (
    <div className="card">
      <strong>Leg das Spiel auf den Home-Bildschirm</strong>
      <p>
        Nur dort kann dir dein iPhone melden, dass es eine neue Frage oder Antwort gibt (ab iOS
        16.4). Außerdem ist mehr Platz für die Karte, und es vergisst deinen Zugang nicht. So geht
        es in Safari:
      </p>
      <ol className="numbered">
        <li>
          Tippe neben der Adresse auf die drei Punkte und dann auf „Teilen“. Je nach Einstellung
          siehst du das Teilen-Symbol auch direkt.
        </li>
        <li>
          Wähle weiter unten „Zum Home-Bildschirm“. „Als Web-App öffnen“ bleibt an. Tippe auf
          „Hinzufügen“.
        </li>
        <li>
          Öffne das Spiel ab jetzt über das neue Symbol. Dort bist du gleich wieder{' '}
          {snapshot.view?.me.name}.
        </li>
      </ol>
    </div>
  );
}

type Access = 'prompt' | 'asking' | 'granted' | 'denied' | 'no-signal' | 'insecure';

function LocationAccess() {
  const [access, setAccess] = useState<Access>(() =>
    window.isSecureContext && 'geolocation' in navigator ? 'prompt' : 'insecure',
  );
  useEffect(() => {
    if (!window.isSecureContext) return;
    let status: PermissionStatus | undefined;
    const update = () => {
      if (status && status.state !== 'prompt') setAccess(status.state);
    };
    // Kennt ein Browser die Abfrage nicht, bleibt es beim Knopf.
    navigator.permissions?.query({ name: 'geolocation' }).then(
      (found) => {
        status = found;
        update();
        found.addEventListener('change', update);
      },
      () => {},
    );
    return () => status?.removeEventListener('change', update);
  }, []);

  const ask = () => {
    setAccess('asking');
    navigator.geolocation.getCurrentPosition(
      () => setAccess('granted'),
      ({ code }) => setAccess(code === 1 ? 'denied' : 'no-signal'),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  switch (access) {
    case 'insecure':
      return (
        <Notice kind="warning">
          Diese Adresse beginnt mit „http“, deshalb gibt der Browser keinen Standort heraus. Setz
          ihn im Spiel per Tipp auf die Karte.
        </Notice>
      );
    case 'granted':
      return <p>✓ Dein Standort ist freigegeben.</p>;
    case 'denied':
      return (
        <Notice kind="warning">
          Der Standort ist für diese Seite gesperrt. Erlaub ihn in den Einstellungen des Browsers
          und lade die Seite neu.
        </Notice>
      );
    default:
      return (
        <div className="card">
          <strong>Standort freigeben</strong>
          <p>
            Beim Suchen sehen die anderen, wo du bist. Versteckst du dich, bleibt dein Standort auf
            deinem Handy.
          </p>
          {access === 'no-signal' && (
            <p>Der Standort ist erlaubt, aber gerade kommt kein Signal. Draußen klappt es meistens.</p>
          )}
          <Button variant="main" busy={access === 'asking'} onClick={ask}>
            Standort freigeben
          </Button>
        </div>
      );
  }
}

function NoWakeLock() {
  return (
    <Notice>
      Hier kann die App das Display nicht wach halten. Schalte die automatische Sperre für die
      Dauer des Spiels aus, sonst bleibt dein Standort stehen.
      {isIos() && ' Du findest sie unter Einstellungen, Anzeige & Helligkeit, Automatische Sperre.'}
    </Notice>
  );
}
