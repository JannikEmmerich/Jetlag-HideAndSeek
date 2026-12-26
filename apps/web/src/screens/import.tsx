import { useEffect, useState } from 'react';
import type { ImportState } from '@app/spiel';
import { api, messageOf } from '../lib/api.ts';
import { clearDraft } from '../lib/draft.ts';
import { navigate } from '../lib/router.tsx';
import { useAction } from '../lib/use-async.ts';
import { Button, Loading, Notice } from '../ui/controls.tsx';
import { Header, Page } from '../ui/page.tsx';

const POLL_MS = 1000;

/** Fortschritt des laufenden Imports. Er läuft auf dem Server weiter, wenn die Seite zu ist. */
export function ImportScreen() {
  const [state, setState] = useState<ImportState | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let current = true;
    const poll = async () => {
      try {
        const next = await api.importState();
        if (!current) return;
        setLost(null);
        if (next.status === 'done') {
          await api.clearImport();
          clearDraft();
          navigate(`/gebiete/${next.regionId}`, { replace: true });
          return;
        }
        if (next.status === 'idle') {
          navigate('/', { replace: true });
          return;
        }
        setState(next);
        if (next.status === 'failed') return;
      } catch (failure) {
        if (!current) return;
        setLost(messageOf(failure));
      }
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, []);

  const leave = (path: string) =>
    run(async () => {
      await api.clearImport();
      navigate(path, { replace: true });
    });

  return (
    <Page>
      <Header title={state && state.status !== 'idle' ? state.name : 'Import'} back="/" />
      {!state && !lost && <Loading />}
      {lost && <Notice kind="warning">{lost} Ich versuche es weiter.</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      {state?.status === 'running' && (
        <>
          <Progress state={state} />
          <p className="muted">
            Du kannst die Seite schließen, der Import läuft auf dem Server weiter.
          </p>
          <Button busy={busy} onClick={() => void leave('/gebiete/neu')}>
            Abbrechen
          </Button>
        </>
      )}
      {state?.status === 'failed' && (
        <>
          <Notice kind="error">{state.message}</Notice>
          <Button variant="main" busy={busy} onClick={() => void leave('/gebiete/neu')}>
            Zurück zu den Einstellungen
          </Button>
        </>
      )}
    </Page>
  );
}

function Progress({ state }: { state: Extract<ImportState, { status: 'running' }> }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.round((now - Date.parse(state.startedAt)) / 1000));
  const steps = state.steps.length > 0 ? state.steps : ['Import wird vorbereitet'];

  return (
    <>
      <ol className="steps" aria-live="polite">
        {steps.map((step, i) => {
          const isCurrent = i === steps.length - 1;
          return (
            <li key={i} aria-current={isCurrent ? 'step' : undefined}>
              <span className="steps__mark" aria-hidden="true">
                {isCurrent ? <span className="spinner" /> : '✓'}
              </span>
              <span>
                {step}
                {isCurrent && state.share !== null && <progress value={state.share} max={1} />}
                {isCurrent && state.note && <small>{state.note}</small>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="muted" role="timer">
        Läuft seit {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} Minuten
      </p>
    </>
  );
}
