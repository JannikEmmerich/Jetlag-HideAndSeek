import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { AppInfo } from '@app/spiel';
import { api, messageOf, onLoggedOut } from './lib/api.ts';
import { loadPart } from './lib/load-part.ts';
import { navigate, usePath } from './lib/router.tsx';
import { onNotificationTap } from './lib/service-worker.ts';
import { deviceStorage, readJson, writeJson } from './lib/storage.ts';
import { HomeScreen } from './screens/home.tsx';
import { ImportScreen } from './screens/import.tsx';
import { JoinScreen } from './screens/join.tsx';
import { LoginScreen } from './screens/login.tsx';
import { NewGameScreen } from './screens/new-game.tsx';
import { PlayScreen } from './screens/play/index.tsx';
import { Button, Loading, Notice } from './ui/controls.tsx';
import { Page } from './ui/page.tsx';

// Die Karte ist groß und wird erst geladen, wenn eine Ansicht sie braucht.
const NewRegionScreen = lazy(() => loadPart(() => import('./screens/new-region.tsx')));
const ReviewScreen = lazy(() => loadPart(() => import('./screens/review/index.tsx')));

const INFO = 'info';

export function App() {
  // Mit den Angaben vom letzten Mal startet die App auch im Funkloch.
  const [info, setInfo] = useState(() => readJson<AppInfo | null>(deviceStorage, INFO, null));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api.info().then(
      (current) => {
        setInfo(current);
        writeJson(deviceStorage, INFO, current);
      },
      (failure: unknown) => setError(messageOf(failure)),
    );
  }, []);
  useEffect(load, [load]);
  useEffect(() => onLoggedOut(() => setInfo((i) => i && { ...i, host: false })), []);

  if (!info) {
    return (
      <Page>
        {error ? (
          <Notice kind="error">
            {error}
            <Button onClick={load}>Noch einmal versuchen</Button>
          </Notice>
        ) : (
          <Loading />
        )}
      </Page>
    );
  }
  return (
    <Suspense
      fallback={
        <Page>
          <Loading label="Karte wird geladen" />
        </Page>
      }
    >
      <Routes info={info} reload={load} />
    </Suspense>
  );
}

const HOST_PATHS = ['/host', '/spiele/neu', '/gebiete/neu', '/import'];

function Routes({ info, reload }: { info: AppInfo; reload: () => void }) {
  const path = usePath();
  const start = /^\/start\/([\w-]+)$/.exec(path);
  const join = /^\/b\/(\d{6})$/.exec(path);
  const region = /^\/gebiete\/([0-9a-f]+)$/.exec(path);
  const forHost = region !== null || HOST_PATHS.includes(path);

  const inGame = start !== null || path === '/spiel';
  useEffect(() => (inGame ? undefined : onNotificationTap(() => navigate('/spiel'))), [inGame]);

  const known = inGame || join || forHost || path === '/';
  // Die Anmeldung hat ihren Zweck erfüllt, sobald man angemeldet ist.
  const done = path === '/host' && info.host;
  useEffect(() => {
    if (!known || done) navigate('/', { replace: true });
  }, [known, done]);

  if (inGame) return <PlayScreen info={info} startKey={start?.[1]} />;
  if (join) return <JoinScreen key={join[1]} code={join[1]} />;
  if (forHost && !info.host) return <LoginScreen name={info.name} onDone={reload} />;
  if (region) return <ReviewScreen key={region[1]} id={region[1]} mapStyle={info.mapStyle} />;
  if (path === '/spiele/neu') return <NewGameScreen info={info} />;
  if (path === '/gebiete/neu') return <NewRegionScreen mapStyle={info.mapStyle} />;
  if (path === '/import') return <ImportScreen />;
  return <HomeScreen info={info} onLogout={reload} />;
}
