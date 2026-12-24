import { useCallback } from 'react';
import { api } from '../../lib/api.ts';
import { Link, navigate } from '../../lib/router.tsx';
import { useLoad } from '../../lib/use-async.ts';
import { Button, Loading, Notice } from '../../ui/controls.tsx';
import { Header, Page } from '../../ui/page.tsx';

/** Rückfrage, wenn ein Gerät zum ersten Mal einen persönlichen Link öffnet */
export function WhoseLink({ accessKey, onConfirm }: { accessKey: string; onConfirm: () => void }) {
  const [state, reload] = useLoad(useCallback(() => api.access(accessKey), [accessKey]));
  if (state.status === 'loading') {
    return (
      <Page>
        <Header title="Spiel" back="/" />
        <Loading />
      </Page>
    );
  }
  if (state.status === 'failed') {
    return (
      <Page>
        <Header title="Spiel" back="/" />
        <Notice kind="error">
          {state.message}
          <Button onClick={reload}>Noch einmal versuchen</Button>
          <Link href="/" className="button">
            Zur Startseite
          </Link>
        </Notice>
      </Page>
    );
  }
  const { name, code, region } = state.data;
  return (
    <Page>
      <Header title={region} back="/" />
      <h2>Bist du {name}?</h2>
      <p>
        Dieser Link gehört zu {name}. Wer ihn öffnet, spielt als {name} und sieht alles, was{' '}
        {name} sieht.
      </p>
      <Button variant="main" onClick={onConfirm}>
        Ja, als {name} weiterspielen
      </Button>
      <Button onClick={() => navigate(`/b/${code}`, { replace: true })}>
        Nein, als jemand anderes mitspielen
      </Button>
    </Page>
  );
}
