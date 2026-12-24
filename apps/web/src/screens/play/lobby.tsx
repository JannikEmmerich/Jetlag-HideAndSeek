import { useState } from 'react';
import type { LobbyView } from '@app/spiel';
import { Page } from '../../ui/page.tsx';
import { Invite } from './invite.tsx';
import { Menu } from './menu.tsx';
import { ActionButton } from './play.tsx';
import { PreparePhone } from './prepare.tsx';
import { Results } from './results.tsx';
import { Settings } from './settings.tsx';
import { Strips } from './strips.tsx';
import { Teams } from './teams.tsx';

/** Zwischen den Runden: Ergebnis, einladen, Teams bilden, einstellen, starten */
export function Lobby({ view }: { view: LobbyView }) {
  const ended = view.endedAt !== null;
  const invite = (
    <section className="stack">
      <h2>Mitspielende einladen</h2>
      <Invite code={view.code} />
    </section>
  );
  const prepare = <PreparePhone testMode={view.testMode} />;
  // Wer gerade beigetreten ist, soll zuerst das eigene Handy einrichten.
  const [first, second] = view.me.host ? [invite, prepare] : [prepare, invite];
  return (
    <>
      <Strips view={view} />
      <Page>
        <header className="header">
          <h1>{view.map.name}</h1>
          <Menu view={view} />
        </header>
        <Results view={view} />
        {!ended && first}
        <section className="stack">
          <h2>Teams</h2>
          <Teams view={view} />
        </section>
        {!ended && second}
        <section className="stack">
          <h2>Einstellungen</h2>
          <Settings view={view} />
        </section>
        <StartRound view={view} />
      </Page>
    </>
  );
}

const oneOf = new Intl.ListFormat('de', { type: 'disjunction' });

function StartRound({ view }: { view: LobbyView }) {
  const { me, teams, players, nextTeam } = view;
  const [choice, setChoice] = useState<string | null>(null);
  if (!me.host) {
    if (view.endedAt !== null) return null;
    const hosts = players.filter((p) => p.host).map((p) => p.name);
    return <p className="start-bar">{oneOf.format(hosts)} startet die Runde.</p>;
  }
  // Das gewählte Team kann es inzwischen nicht mehr geben.
  const team = teams.find((t) => t.id === choice)?.id ?? nextTeam;
  if (teams.length < 2) {
    return <p className="start-bar">Zum Starten fehlt noch ein zweites Team.</p>;
  }
  return (
    <div className="start-bar start-bar--form">
      <label className="field">
        <span className="field__label">Es versteckt sich</span>
        <select
          className="input"
          value={team ?? ''}
          onChange={(event) => setChoice(event.target.value)}
        >
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <ActionButton variant="main" action={{ type: 'startRound', team: team ?? '' }}>
        Runde starten
      </ActionButton>
    </div>
  );
}
