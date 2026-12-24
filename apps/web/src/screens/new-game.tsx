import { useState, type FormEvent } from 'react';
import { GAME_SIZES, LIMITS, type AppInfo, type GameSize, type RegionSummary } from '@app/spiel';
import { enterGame, lastName } from '../game/access.ts';
import { api } from '../lib/api.ts';
import { count, formatDistance } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { useAction, useLoad } from '../lib/use-async.ts';
import { Button, Choice, Field, Loading, Notice, Switch } from '../ui/controls.tsx';
import { Header, Page } from '../ui/page.tsx';

/** Der Host legt ein Spiel an und ist gleich als erste Person dabei. */
export function NewGameScreen({ info }: { info: AppInfo }) {
  const [regions, reload] = useLoad(api.regions);
  return (
    <Page>
      <Header title="Neues Spiel" back="/" />
      {regions.status === 'loading' && <Loading />}
      {regions.status === 'failed' && (
        <Notice kind="error">
          {regions.message}
          <Button onClick={reload}>Noch einmal versuchen</Button>
        </Notice>
      )}
      {regions.status === 'ready' &&
        (regions.data.length > 0 ? (
          <NewGameForm info={info} regions={regions.data} />
        ) : (
          <Notice>
            Erst braucht ihr ein Spielgebiet.
            <Link href="/gebiete/neu" className="button button--main">
              Neues Gebiet
            </Link>
          </Notice>
        ))}
    </Page>
  );
}

function NewGameForm({ info, regions }: { info: AppInfo; regions: RegionSummary[] }) {
  const [region, setRegion] = useState(regions[0].id);
  const [size, setSize] = useState<GameSize>('S');
  const [testMode, setTestMode] = useState(false);
  const [name, setName] = useState(lastName);
  const [team, setTeam] = useState('');
  const { busy, error, run } = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { code, key } = await api.createGame({ region, size, testMode, name, team });
      const regionName = regions.find((r) => r.id === region)!.name;
      enterGame(key, { name: name.trim(), code, region: regionName });
    });
  };

  return (
    <form className="stack stack--wide" onSubmit={submit}>
      <label className="field">
        <span className="field__label">Spielgebiet</span>
        <select
          className="input"
          value={region}
          onChange={(event) => setRegion(event.target.value)}
        >
          {regions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} ({count(r.stations, 'Haltestelle', 'Haltestellen')})
            </option>
          ))}
        </select>
      </label>
      <div className="stack">
        <Choice
          label="Spielgröße"
          value={size}
          options={GAME_SIZES.map((value) => ({ value, text: value }))}
          onChange={setSize}
        />
        <p className="muted">
          {info.sizes[size].hidingMinutes} Minuten Versteckzeit, Zone mit{' '}
          {formatDistance(info.sizes[size].zoneRadiusM)} Radius. Beides könnt ihr in der Lobby
          ändern.
        </p>
      </div>
      <Field
        label="Dein Name"
        required
        maxLength={LIMITS.name}
        autoComplete="given-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Field
        label="Name deines Teams"
        required
        maxLength={LIMITS.name}
        autoComplete="off"
        value={team}
        onChange={(event) => setTeam(event.target.value)}
        hint="In jeder Runde versteckt sich ein Team, alle anderen suchen gemeinsam."
      />
      <Switch
        label="Testmodus"
        hint="Zum Ausprobieren am Schreibtisch: Standort per Tipp auf die Karte und Zeitraffer. Alle sehen, dass er an ist."
        checked={testMode}
        onChange={setTestMode}
      />
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" variant="main" busy={busy}>
        Spiel anlegen
      </Button>
    </form>
  );
}
