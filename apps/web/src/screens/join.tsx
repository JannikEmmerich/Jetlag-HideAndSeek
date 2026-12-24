import { useCallback, useState, type FormEvent } from 'react';
import { LIMITS, type JoinInfo, type TeamChoice } from '@app/spiel';
import { enterGame, lastName, listAccess, switchAccess } from '../game/access.ts';
import { api } from '../lib/api.ts';
import { formatCode } from '../lib/format.ts';
import { navigate } from '../lib/router.tsx';
import { useAction, useLoad } from '../lib/use-async.ts';
import { Button, Field, Loading, Notice, TeamName } from '../ui/controls.tsx';
import { Header, Page } from '../ui/page.tsx';

/** Beitritt über Link, QR-Code oder Spielcode */
export function JoinScreen({ code }: { code: string }) {
  const load = useCallback(() => api.joinInfo(code), [code]);
  const [state, reload] = useLoad(load);
  return (
    <Page>
      <Header title={state.status === 'ready' ? state.data.region : 'Mitspielen'} back="/" />
      <p className="muted">Spiel {formatCode(code)}</p>
      {state.status === 'loading' && <Loading />}
      {state.status === 'failed' && (
        <Notice kind="error">
          {state.message}
          <Button onClick={reload}>Noch einmal versuchen</Button>
        </Notice>
      )}
      {state.status === 'ready' && (
        <>
          <Known code={code} />
          {state.data.ended ? (
            <Notice>Dieses Spiel ist zu Ende und nimmt niemanden mehr auf.</Notice>
          ) : (
            <JoinForm info={state.data} />
          )}
        </>
      )}
    </Page>
  );
}

/** Dieses Handy ist schon dabei. Ein zweiter Beitritt wäre dann meist ein Versehen. */
function Known({ code }: { code: string }) {
  const [known] = useState(() => listAccess().filter((access) => access.code === code));
  return known.map(({ key, name }) => (
    <Notice key={key}>
      Auf diesem Gerät spielst du hier schon als {name}.
      <Button
        variant="main"
        onClick={() => {
          switchAccess(key);
          navigate('/spiel');
        }}
      >
        Als {name} weiterspielen
      </Button>
    </Notice>
  ));
}

const NEW_TEAM = 'new';

function JoinForm({ info }: { info: JoinInfo }) {
  const [name, setName] = useState(lastName);
  const [team, setTeam] = useState(info.teams.length === 0 ? NEW_TEAM : '');
  const [teamName, setTeamName] = useState('');
  const { busy, error, run, setError } = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!team) {
      setError('Such dir ein Team aus oder leg ein neues an.');
      return;
    }
    const choice: TeamChoice = team === NEW_TEAM ? { name: teamName } : { id: team };
    void run(async () => {
      const { key } = await api.join({ code: info.code, name, team: choice });
      enterGame(key, { name: name.trim(), code: info.code, region: info.region });
    });
  };

  const option = (value: string) => ({
    type: 'radio',
    name: 'team',
    value,
    checked: team === value,
    onChange: () => setTeam(value),
  });

  return (
    <form className="stack stack--wide" onSubmit={submit}>
      {info.testMode && (
        <Notice>Dieses Spiel läuft im Testmodus. Standorte sind nur simuliert.</Notice>
      )}
      <Field
        label="Dein Name"
        required
        maxLength={LIMITS.name}
        autoComplete="given-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <fieldset className="stack">
        <legend className="field__label">Team</legend>
        {info.teams.map((t) => (
          <label key={t.id} className="card option">
            <input {...option(t.id)} />
            <span>
              <strong>
                <TeamName team={t} />
              </strong>
              <small>{t.members.join(', ')}</small>
              {t.id === info.hidingTeam && (
                <small>Versteckt sich gerade und muss dich erst aufnehmen.</small>
              )}
            </span>
          </label>
        ))}
        <label className="card option">
          <input {...option(NEW_TEAM)} />
          <strong>Neues Team</strong>
        </label>
        {team === NEW_TEAM && (
          <Field
            label="Name des Teams"
            required
            maxLength={LIMITS.name}
            autoComplete="off"
            value={teamName}
            onChange={(event) => setTeamName(event.target.value)}
          />
        )}
      </fieldset>
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" variant="main" busy={busy}>
        Beitreten
      </Button>
    </form>
  );
}
