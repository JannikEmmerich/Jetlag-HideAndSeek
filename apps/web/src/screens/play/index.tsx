import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { AppInfo, GameView } from '@app/spiel';
import {
  currentKey,
  describeAccess,
  forgetAccess,
  isKnown,
  openStartKey,
} from '../../game/access.ts';
import { GameConnection, type GameSnapshot } from '../../game/connection.ts';
import { useOwnPosition } from '../../game/own-position.ts';
import { clearNotifications, renewPush } from '../../game/push.ts';
import { RemoteBoard } from '../../game/remote-board.ts';
import { api } from '../../lib/api.ts';
import { isInstalled, isIos } from '../../lib/platform.ts';
import { Link, navigate } from '../../lib/router.tsx';
import { deviceStorage, windowStorage } from '../../lib/storage.ts';
import { Button, IconButton, Loading, Notice } from '../../ui/controls.tsx';
import { Header, Page } from '../../ui/page.tsx';
import { Lobby } from './lobby.tsx';
import { PlayContext } from './play.tsx';
import { Waiting } from './waiting.tsx';
import { WhoseLink } from './whose-link.tsx';

const loadRound = () => import('./round.tsx');
const Round = lazy(loadRound);

/** Das laufende Spiel dieses Geräts, von der Lobby bis zum Ende der Runde */
export function PlayScreen({ info, startKey }: { info: AppInfo; startKey?: string }) {
  // Einen persönlichen Link teilt man leicht aus Versehen. Nur die App auf dem
  // Home-Bildschirm des iPhones kennt ihren eigenen beim ersten Start noch nicht.
  const [ask, setAsk] = useState(
    () => startKey !== undefined && !isKnown(startKey) && !(isIos() && isInstalled()),
  );
  return startKey && ask ? (
    <WhoseLink accessKey={startKey} onConfirm={() => setAsk(false)} />
  ) : (
    <OwnGame info={info} startKey={startKey} />
  );
}

function OwnGame({ info, startKey }: { info: AppInfo; startKey?: string }) {
  const [key] = useState(() => {
    if (startKey) openStartKey(startKey);
    return currentKey();
  });
  useEffect(() => {
    if (!key) navigate('/', { replace: true });
    // Der Schlüssel soll nicht in der Adresszeile stehen bleiben, sonst teilt ihn jemand
    // aus Versehen. Nur Safari braucht die Adresse für „Zum Home-Bildschirm“.
    else if (startKey && (!isIos() || isInstalled())) navigate('/spiel', { replace: true });
    // Nach einem Neuladen unter /spiel fehlt der Seite das persönliche Manifest.
    const manifest = document.querySelector<HTMLLinkElement>('link[rel=manifest]');
    if (key && manifest) manifest.href = `/api/manifest/${key}`;
  }, [key, startKey]);
  return key && <Connection key={key} accessKey={key} info={info} />;
}

function Connection({ accessKey, info }: { accessKey: string; info: AppInfo }) {
  const [game, setGame] = useState<GameConnection | null>(null);
  useEffect(() => {
    const url = `${window.location.origin.replace('http', 'ws')}/api/ws`;
    const connection = new GameConnection({
      key: accessKey,
      url,
      storage: deviceStorage,
      sendPhoto: (request, photo) => api.sendPhoto(request, photo, accessKey),
    });
    setGame(connection);
    // Nach dem Entsperren oder mit neuem Netz soll niemand auf den nächsten Versuch warten.
    const check = () => {
      if (document.visibilityState === 'visible') connection.check();
    };
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
      connection.close();
    };
  }, [accessKey]);
  return game && <Connected game={game} accessKey={accessKey} info={info} />;
}

/** Daran ist zu erkennen, dass jemand die App gerade vor sich hat. */
const SIGNS_OF_LIFE = ['visibilitychange', 'pointerdown'];

interface ConnectedProps {
  game: GameConnection;
  accessKey: string;
  info: AppInfo;
}

function Connected(props: ConnectedProps) {
  const { game } = props;
  const snapshot = useSyncExternalStore(game.subscribe, game.getSnapshot);
  if (snapshot.ended) return <Ended reason={snapshot.ended} accessKey={props.accessKey} />;
  if (!snapshot.view) return <Connecting />;
  return <Playing {...props} snapshot={snapshot} view={snapshot.view} />;
}

function Playing({
  game,
  accessKey,
  info,
  snapshot,
  view,
}: ConnectedProps & { snapshot: GameSnapshot; view: GameView }) {
  const own = useOwnPosition(game, view, accessKey);
  const { code, me, map } = view;
  const { region, edits, name: regionName } = map;
  const board = useMemo(
    () => new RemoteBoard({ region, edits, name: regionName }, accessKey),
    [region, edits, regionName, accessKey],
  );
  useEffect(() => {
    describeAccess(accessKey, { name: me.name, code, region: regionName });
  }, [accessKey, me.name, code, regionName]);
  const { online } = snapshot;
  const { pushKey } = info;
  useEffect(() => {
    if (online) renewPush(pushKey, accessKey).catch(console.error);
  }, [online, pushKey, accessKey]);
  useEffect(() => {
    const clear = () => {
      if (document.visibilityState === 'visible') clearNotifications().catch(console.error);
    };
    clear();
    // Bleibt die App lange offen, sollen auch die Nachrichten von zwischendurch verschwinden.
    for (const type of SIGNS_OF_LIFE) document.addEventListener(type, clear);
    return () => {
      for (const type of SIGNS_OF_LIFE) document.removeEventListener(type, clear);
    };
  }, []);
  // Karte und Gebiet kommen schon in der Lobby aufs Handy, solange das Netz noch gut ist.
  useEffect(() => void loadRound().catch(() => {}), []);
  useEffect(() => void board.ask('info').catch(() => {}), [board]);

  return (
    <PlayContext value={{ info, accessKey, game, snapshot, own, board }}>
      {view.role === 'lobby' && <Lobby view={view} />}
      {view.role === 'waiting' && <Waiting view={view} />}
      {(view.role === 'hider' || view.role === 'seeker') && (
        <Suspense
          fallback={
            <Page>
              <Loading label="Karte wird geladen" />
            </Page>
          }
        >
          <Round view={view} />
        </Suspense>
      )}
      {snapshot.problem && <Problem text={snapshot.problem} onClose={game.dismissProblem} />}
    </PlayContext>
  );
}

const PROBLEM_MS = 8_000;

/** Kurze Meldung, warum etwas nicht geklappt hat */
function Problem({ text, onClose }: { text: string; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, PROBLEM_MS);
    return () => clearTimeout(timer);
  }, [text, onClose]);
  return (
    <div className="toast" role="alert">
      <span>{text}</span>
      <IconButton icon="close" label="Meldung schließen" onClick={onClose} />
    </div>
  );
}

const SLOW_MS = 5_000;

function Connecting() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Page>
      <Header title="Spiel" back="/" />
      <Loading label="Verbinde mit dem Server" />
      {slow && (
        <p className="muted">
          Das dauert länger als sonst. Vielleicht hast du gerade kein Netz. Die App versucht es
          weiter.
        </p>
      )}
    </Page>
  );
}

const RELOADED = 'neu-geladen';
const RELOAD_PAUSE_MS = 60_000;

function Ended({ reason, accessKey }: { reason: 'unknown' | 'outdated'; accessKey: string }) {
  useEffect(() => {
    if (reason === 'unknown') {
      forgetAccess(accessKey);
      return;
    }
    // Der Server ist neuer als diese Seite. Einmal neu laden behebt das meistens.
    const last = Number(windowStorage.getItem(RELOADED) ?? 0);
    if (Date.now() - last < RELOAD_PAUSE_MS) return;
    windowStorage.setItem(RELOADED, String(Date.now()));
    window.location.reload();
  }, [reason, accessKey]);

  return (
    <Page>
      <Header title="Spiel" back="/" />
      {reason === 'unknown' ? (
        <Notice>
          Dieses Spiel gibt es nicht mehr, oder du bist nicht mehr dabei. Alle Daten löscht der
          Server 24 Stunden nach dem Ende von selbst.
          <Link href="/" className="button button--main">
            Zur Startseite
          </Link>
        </Notice>
      ) : (
        <Notice>
          Auf dem Server läuft eine neue Version der App.
          <Button variant="main" onClick={() => window.location.reload()}>
            Neu laden
          </Button>
        </Notice>
      )}
    </Page>
  );
}
