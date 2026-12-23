import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { AppInfo } from '@app/spiel';
import { api, messageOf, onLoggedOut } from './lib/api.ts';
import { navigate, usePath } from './lib/router.tsx';
import { LoginScreen } from './screens/login.tsx';
import { ImportScreen } from './screens/import.tsx';
import { RegionsScreen } from './screens/regions.tsx';
import { Button, Loading, Notice } from './ui/controls.tsx';
import { Page } from './ui/page.tsx';

// Die Karte ist groß und wird erst geladen, wenn eine Ansicht sie braucht.
const NewRegionScreen = lazy(() => import('./screens/new-region.tsx'));
const ReviewScreen = lazy(() => import('./screens/review/index.tsx'));

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api.info().then(setInfo, (failure: unknown) => setError(messageOf(failure)));
  }, []);
  useEffect(load, [load]);
  useEffect(() => onLoggedOut(() => setInfo((i) => i && { ...i, host: false })), []);

  if (error) {
    return (
      <Page>
        <Notice kind="error">
          {error}
          <Button onClick={load}>Noch einmal versuchen</Button>
        </Notice>
      </Page>
    );
  }
  if (!info) {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }
  if (!info.host) return <LoginScreen name={info.name} onDone={load} />;
  return (
    <Suspense
      fallback={
        <Page>
          <Loading label="Karte wird geladen" />
        </Page>
      }
    >
      <Routes info={info} onLogout={load} />
    </Suspense>
  );
}

function Routes({ info, onLogout }: { info: AppInfo; onLogout: () => void }) {
  const path = usePath();
  const region = /^\/gebiete\/([0-9a-f]+)$/.exec(path);
  const known = region || ['/', '/gebiete/neu', '/import'].includes(path);
  useEffect(() => {
    if (!known) navigate('/', { replace: true });
  }, [known]);

  if (region) return <ReviewScreen key={region[1]} id={region[1]} mapStyle={info.mapStyle} />;
  if (path === '/gebiete/neu') return <NewRegionScreen mapStyle={info.mapStyle} />;
  if (path === '/import') return <ImportScreen />;
  return <RegionsScreen name={info.name} onLogout={onLogout} />;
}
