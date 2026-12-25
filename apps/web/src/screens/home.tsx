import { useEffect, useState, type FormEvent } from 'react';
import type { AppInfo } from '@app/spiel';
import { forgetDeleted, listAccess, switchAccess } from '../game/access.ts';
import { api } from '../lib/api.ts';
import { formatCode } from '../lib/format.ts';
import { Link, navigate } from '../lib/router.tsx';
import { useAction } from '../lib/use-async.ts';
import { Button, Field, Notice } from '../ui/controls.tsx';
import { Logo, Page } from '../ui/page.tsx';
import { GamesSection } from './games.tsx';
import { RegionsSection } from './regions.tsx';

/** Startseite: weiterspielen, mitspielen und für den Host Spiele und Gebiete */
export function HomeScreen({ info, onLogout }: { info: AppInfo; onLogout: () => void }) {
  const { error, run } = useAction();
  const [deletions, setDeletions] = useState(0);
  const logout = () =>
    void run(async () => {
      await api.logout();
      onLogout();
    });

  return (
    <Page>
      <header className="header">
        <Logo size={36} />
        <h1>{info.name}</h1>
        {info.host && (
          <button type="button" className="link-button" onClick={logout}>
            Abmelden
          </button>
        )}
      </header>
      {error && <Notice kind="error">{error}</Notice>}
      <Resume key={deletions} />
      {info.host && <GamesSection onRemoved={() => setDeletions((n) => n + 1)} />}
      {info.host && <RegionsSection />}
      <JoinByCode main={!info.host} />
      {!info.host && (
        <Link href="/host" className="link-button link-button--centred">
          Als Host anmelden
        </Link>
      )}
    </Page>
  );
}

/** Alle Spiele dieses Geräts. Was es nicht mehr gibt, verschwindet von allein. */
function Resume() {
  const [games, setGames] = useState(listAccess);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      void forgetDeleted().then(() => setGames(listAccess()));
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  if (games.length === 0) return null;
  const open = (key: string) => {
    switchAccess(key);
    navigate('/spiel');
  };
  return (
    <section className="stack">
      <h2>Weiterspielen</h2>
      <ul className="stack">
        {games.map(({ key, name, code, region }) => (
          <li key={key}>
            <button type="button" className="card card--button" onClick={() => open(key)}>
              <strong>{region || 'Laufendes Spiel'}</strong>
              <span className="muted">
                {name && `Als ${name}, `}Spiel {formatCode(code)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function JoinByCode({ main }: { main: boolean }) {
  const [text, setText] = useState('');
  const code = text.replace(/\D/g, '');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.length === 6) navigate(`/b/${code}`);
  };
  return (
    <form className="stack" onSubmit={submit}>
      <h2>Mitspielen</h2>
      <Field
        label="Spielcode"
        inputMode="numeric"
        autoComplete="off"
        placeholder="123 456"
        required
        // Leerzeichen darf man mittippen, so wie der Code angezeigt wird.
        pattern="\D*(\d\D*){6}"
        title="Der Spielcode hat sechs Ziffern."
        className="input input--code"
        value={text}
        onChange={(event) => setText(event.target.value)}
        hint="Sechs Ziffern. Sie stehen in der Lobby unter dem QR-Code."
      />
      <Button type="submit" variant={main ? 'main' : 'plain'}>
        Beitreten
      </Button>
    </form>
  );
}
