import { useCallback, useEffect, useRef, useState } from 'react';
import type { Bbox, Region, RegionEdits, RegionSummary } from '@app/spiel';
import { api } from '../../lib/api.ts';

/** Was das Bedienfeld gerade zeigt. Danach richtet sich auch die Karte. */
export type View =
  | { tab: 'overview' }
  /** `check`: nur die auffälligen. `action`: Die Haltestelle wird gerade umgebaut. */
  | { tab: 'stations'; id?: string; check?: boolean; action?: 'merge' | 'split' }
  | { tab: 'lines'; id?: string }
  | { tab: 'places'; type?: string; key?: string }
  | { tab: 'borders'; level?: string; area?: string };

export interface ReviewProps {
  /** Mit den Haltestellen und Linien, wie sie nach den Änderungen des Hosts aussehen */
  region: Region;
  edits: RegionEdits;
  update: (part: Partial<RegionEdits>) => void;
  view: View;
  /** Wechselt die Ansicht. Mit `fly` bewegt sich die Karte dorthin, mit `bbox` zum Ausschnitt. */
  go: (view: View, options?: GoOptions) => void;
}

export interface GoOptions {
  fly?: boolean;
  bbox?: Bbox;
}

export type SaveState = 'untouched' | 'saving' | 'saved' | 'failed';

/** Speichert jede Änderung sofort, aber nie zwei Anfragen gleichzeitig. */
export function useEdits(
  id: string,
  initial: RegionEdits,
  onSaved: (summary: RegionSummary) => void,
): {
  edits: RegionEdits;
  update: ReviewProps['update'];
  /** Ersetzt alle Änderungen, auch Felder, die dabei wegfallen. */
  replace: (next: RegionEdits) => void;
  state: SaveState;
  retry: () => void;
} {
  const [edits, setEdits] = useState(initial);
  const [state, setState] = useState<SaveState>('untouched');
  const wanted = useRef(initial);
  const stored = useRef(initial);
  const running = useRef(false);
  const saved = useRef(onSaved);
  useEffect(() => {
    saved.current = onSaved;
  });

  const flush = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setState('saving');
    try {
      while (stored.current !== wanted.current) {
        const next = wanted.current;
        const summary = await api.saveEdits(id, next);
        stored.current = next;
        saved.current(summary);
      }
      setState('saved');
    } catch {
      setState('failed');
    } finally {
      running.current = false;
    }
  }, [id]);

  const replace = useCallback(
    (next: RegionEdits) => {
      wanted.current = next;
      setEdits(next);
      void flush();
    },
    [flush],
  );
  const update = useCallback(
    (part: Partial<RegionEdits>) => replace({ ...wanted.current, ...part }),
    [replace],
  );

  // Wer die Seite schließt, bevor alles gespeichert ist, bekommt eine Rückfrage.
  useEffect(() => {
    if (state !== 'saving' && state !== 'failed') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state]);

  return { edits, update, replace, state, retry: () => void flush() };
}

/** Nimmt einen Schlüssel in eine Liste der Streichungen auf oder wieder heraus. */
export function withKey(list: string[], key: string, include: boolean): string[] {
  const rest = list.filter((other) => other !== key);
  return include ? [...rest, key] : rest;
}
