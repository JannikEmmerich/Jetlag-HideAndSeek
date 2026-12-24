import { useState, type FormEvent } from 'react';
import { api } from '../lib/api.ts';
import { Link } from '../lib/router.tsx';
import { useAction } from '../lib/use-async.ts';
import { Button, Field, Notice } from '../ui/controls.tsx';
import { Logo } from '../ui/page.tsx';

export function LoginScreen({ name, onDone }: { name: string; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api.login(password);
      onDone();
    });
  };

  return (
    <main className="page page--centred">
      <Logo size={64} />
      <h1>{name}</h1>
      <p className="muted">Hier legst du als Host Spielgebiete und Spiele an.</p>
      <form className="stack" onSubmit={submit}>
        {/* Ohne Namen ordnen Passwortverwaltungen den Eintrag keinem Konto zu. */}
        <input type="text" name="username" autoComplete="username" value="host" readOnly hidden />
        <Field
          label="Passwort"
          type="password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint="Es steht als HOST_PASSWORT in der Datei .env auf dem Server."
        />
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" variant="main" busy={busy}>
          Anmelden
        </Button>
      </form>
      <Link href="/" className="link-button link-button--centred">
        Zur Startseite
      </Link>
    </main>
  );
}
