import { useCallback, useEffect, useState } from 'react';
import { findDevice, subscribe, targetOf, type PushDevice } from '../../game/push.ts';
import { api } from '../../lib/api.ts';
import { isIos } from '../../lib/platform.ts';
import { useAction, useLoad } from '../../lib/use-async.ts';
import { Button, Loading, Notice } from '../../ui/controls.tsx';
import { usePlay } from './play.tsx';

/** Benachrichtigungen einschalten, ausprobieren und wieder ausschalten */
export function PushSettings() {
  const { info } = usePlay();
  const [found, reload] = useLoad(useCallback(() => findDevice(info.pushKey), [info.pushKey]));
  // Vielleicht kommt jemand gerade aus den Einstellungen zurück und hat es dort erlaubt.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [reload]);

  if (found.status === 'loading') return <Loading label="Benachrichtigungen werden vorbereitet" />;
  if (found.status === 'failed') return <Notice kind="error">{found.message}</Notice>;
  const { status } = found.data;
  switch (status) {
    case 'insecure':
      return (
        <p className="muted">Benachrichtigungen gibt es nur, wenn die Adresse mit „https“ beginnt.</p>
      );
    case 'unsupported':
      return (
        <p className="muted">
          Dieser Browser kann keine Benachrichtigungen empfangen.
          {isIos() && ' Auf dem iPhone geht es ab iOS 16.4.'}
        </p>
      );
    case 'broken':
      return (
        <Notice>
          Benachrichtigungen lassen sich gerade nicht einschalten. Lade die Seite neu, dann versucht
          es die App noch einmal.
        </Notice>
      );
    case 'denied':
      return (
        <Notice kind="warning">
          Benachrichtigungen sind für diese Seite gesperrt. Erlaub sie in den Einstellungen des
          {isIos() ? ' iPhones unter „Mitteilungen“' : ' Browsers'} und komm dann hierher zurück.
          {!isIos() && ' In einem privaten Fenster geht es nicht.'}
        </Notice>
      );
    default:
      return <Switchable device={found.data} onChange={reload} />;
  }
}

function Switchable({ device, onChange }: { device: PushDevice; onChange: () => void }) {
  const { info, accessKey } = usePlay();
  const { busy, error, run, setError } = useAction();
  const [tried, setTried] = useState(false);
  const { subscription } = device;
  const manager = device.manager!;

  const switchOn = () =>
    void run(async () => {
      try {
        const created = await subscribe(manager, info.pushKey);
        await api.startPush(targetOf(created), accessKey).catch(async (failure: unknown) => {
          await created.unsubscribe();
          throw failure;
        });
      } catch (failure) {
        if (!(failure instanceof DOMException)) throw failure;
        setError(
          failure.name === 'NotAllowedError'
            ? 'Ohne deine Erlaubnis geht es nicht. Tippe noch einmal und erlaube sie.'
            : 'Der Push-Dienst deines Browsers antwortet nicht. Versuch es später noch einmal.',
        );
      }
      onChange();
    });
  const switchOff = ({ endpoint }: PushSubscription) =>
    void run(async () => {
      // Ohne Netz erfährt es der Server eben erst, wenn die nächste Nachricht nicht ankommt.
      await Promise.allSettled([api.stopPush(endpoint, accessKey), subscription?.unsubscribe()]);
      onChange();
    });
  const tryOut = ({ endpoint }: PushSubscription) =>
    void run(async () => {
      setTried(false);
      const problem = await api.testPush(endpoint, accessKey);
      setError(problem);
      setTried(problem === null);
    });

  return (
    <div className={subscription ? 'stack' : 'card'}>
      {subscription ? (
        <p>✓ Benachrichtigungen sind eingeschaltet.</p>
      ) : (
        <>
          <strong>Benachrichtigungen einschalten</strong>
          <p>
            Dann meldet sich dein Handy bei neuen Fragen, Antworten und Flüchen, auch wenn die App
            zu ist. Was genau los ist, steht nur in der App.
          </p>
        </>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {tried && !error && (
        <p role="status">
          Die Probe ist unterwegs. Kommt gleich nichts an, ist das Handy vielleicht auf „Nicht
          stören“ gestellt.
        </p>
      )}
      {subscription ? (
        <div className="actions">
          <Button busy={busy} onClick={() => tryOut(subscription)}>
            Probe schicken
          </Button>
          <Button disabled={busy} onClick={() => switchOff(subscription)}>
            Ausschalten
          </Button>
        </div>
      ) : (
        <Button variant="main" busy={busy} onClick={switchOn}>
          Benachrichtigungen einschalten
        </Button>
      )}
    </div>
  );
}
