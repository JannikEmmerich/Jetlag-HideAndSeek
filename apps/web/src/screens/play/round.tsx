import { useCallback, useEffect, useMemo, useState } from 'react';
import { openQuestion, type ActiveStation, type Bbox, type LonLat } from '@app/spiel';
import { useWakeLock } from '../../game/wake-lock.ts';
import { useLoad } from '../../lib/use-async.ts';
import { Button, Loading, Notice } from '../../ui/controls.tsx';
import { Split } from '../../ui/split.tsx';
import { CurseStrip } from './curses.tsx';
import { HiderPanel } from './hider-panel.tsx';
import { OwnPlace } from './own-place.tsx';
import { usePlay } from './play.tsx';
import { zoneBox } from './questions/area.tsx';
import { QuestionBar } from './questions/bar.tsx';
import {
  known,
  NO_OVERVIEW,
  NO_TERRAIN,
  revealedIn,
  RoundContext,
  terrainOf,
  type InRound,
  type RoundTools,
} from './round-context.ts';
import { RoundHead } from './round-head.tsx';
import { RoundMap } from './round-map.tsx';
import { SeekerPanel } from './seeker-panel.tsx';
import { SelectionCard } from './selection.tsx';
import { useShown } from './shown/use-shown.ts';
import { Situation } from './situation.tsx';
import { Strips } from './strips.tsx';
import { useBoard } from './use-board.ts';
import { useStickyHead } from './use-sticky-head.ts';

/** Was auf der Karte angetippt ist */
export type Selection =
  | { station: string }
  | { position: LonLat; place?: { name: string | null; type: string } };

/** Was die eigene Seite als Nächstes angeht: neuer Abschnitt, „Gefunden“ oder eine Frage an sie */
function decisionOf({ role, round }: InRound): string {
  const asked = role === 'hider' ? openQuestion(round)?.id : undefined;
  return [round.phase, round.claim?.by, asked].join();
}

/** Eine laufende Runde: Karte, Uhr und darunter, was die eigene Rolle braucht */
export default function Round({ view }: { view: InRound }) {
  const { snapshot, board } = usePlay();
  const [info, reload] = useLoad(useCallback(() => board.ask('info'), [board]));
  const [selection, setSelection] = useState<Selection | null>(null);
  const [camera, setCamera] = useState<Bbox | null>(null);
  const [wantedQuestion, showQuestion] = useState<string | null>(null);
  const [allShown, setAllShown] = useState(false);
  const wakeLock = useWakeLock();
  const { panel, head } = useStickyHead(decisionOf(view));

  const data = info.status === 'ready' ? info.data : null;
  const terrain = useMemo(() => (data ? terrainOf(data) : NO_TERRAIN), [data]);

  // Im Funkloch gescheitert? Mit Netz geht es von selbst weiter.
  const failed = info.status === 'failed';
  useEffect(() => {
    if (failed && snapshot.online) reload();
  }, [failed, snapshot.online, reload]);

  // Im Funkloch gilt die eigene Wahl schon, bevor der Server sie kennt.
  const chosenId = view.role === 'hider' ? (snapshot.unsentStation ?? view.round.station?.id) : null;
  const chosen = terrain.stations.get(chosenId ?? '') ?? null;

  const { zoneRadiusM } = view.settings;
  const { questions } = view.round;
  // Eine abgelehnte oder ausgetauschte Frage hat auf der Karte nichts mehr zu zeigen.
  const shownQuestion =
    questions.find((q) => q.id === wantedQuestion && ['open', 'answered'].includes(q.status))?.id ??
    null;
  const crossedOut = view.role === 'seeker' ? view.round.crossedOut : null;
  const overview =
    useBoard(
      'overview',
      data && [zoneRadiusM, questions.map(known), crossedOut, revealedIn(view)],
    ) ?? NO_OVERVIEW;

  const shown = useShown(view, terrain);
  const tools = useMemo<RoundTools>(
    () => ({
      terrain,
      overview,
      chosen,
      showStation: (station: ActiveStation) => {
        setSelection({ station: station.id });
        setCamera(zoneBox(station.position, zoneRadiusM));
      },
      flyTo: ([lon, lat]) => setCamera([lon, lat, lon, lat]),
      shownQuestion,
      showQuestion,
      // Eine einzelne Frage geht vor. Ist sie wieder weg, sind alle Ausschlüsse zurück.
      exclusionsShown: allShown && !shownQuestion,
      showExclusions: (on) => {
        showQuestion(null);
        setAllShown(on);
      },
      shown,
    }),
    [terrain, overview, chosen, zoneRadiusM, shownQuestion, allShown, shown],
  );

  return (
    <RoundContext value={tools}>
      <div className="round">
        <Strips view={view} />
        <Split
          map={
            data ? (
              <RoundMap
                view={view}
                area={data.area}
                selection={selection}
                onSelect={setSelection}
                camera={camera}
                onCamera={setCamera}
              />
            ) : (
              <div className="map map--empty">
                {info.status === 'failed' ? (
                  <Notice kind="error">
                    {info.message}
                    <Button onClick={reload}>Noch einmal versuchen</Button>
                  </Notice>
                ) : (
                  <Loading label="Gebiet wird geladen" />
                )}
              </div>
            )
          }
        >
          <div className="panel__scroll" ref={panel}>
            <div className="panel__head" ref={head}>
              <RoundHead view={view} />
              <Situation view={view} />
              {view.role === 'seeker' && <CurseStrip view={view} />}
              <QuestionBar view={view} />
              {selection && (
                <SelectionCard
                  view={view}
                  selection={selection}
                  onClose={() => setSelection(null)}
                />
              )}
            </div>
            <div className="panel__body stack stack--wide">
              {view.role === 'hider' ? <HiderPanel view={view} /> : <SeekerPanel view={view} />}
              <OwnPlace view={view} wakeLock={wakeLock} />
            </div>
          </div>
        </Split>
      </div>
    </RoundContext>
  );
}
