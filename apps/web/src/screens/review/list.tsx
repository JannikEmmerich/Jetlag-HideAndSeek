import { useMemo, useState, type ReactNode } from 'react';
import { formatNumber } from '../../lib/format.ts';
import { Switch } from '../../ui/controls.tsx';

/** Liste mit Suche und Schalter je Eintrag. Lange Listen erscheinen in Portionen. */

const PORTION = 100;

export interface Entry {
  key: string;
  name: string;
  /** Weitere Wörter, nach denen man suchen kann */
  search?: string;
  on: boolean;
  content: ReactNode;
}

/** Für die Suche zählen Groß- und Kleinschreibung, Akzente und ß nicht. */
function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss');
}

export function EntryList({
  entries,
  searchLabel,
  onOpen,
  onToggle,
}: {
  entries: Entry[];
  searchLabel: string;
  onOpen: (key: string) => void;
  onToggle: (key: string, on: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PORTION);
  const words = fold(query).split(/\s+/).filter(Boolean);
  const searchable = useMemo(
    () => entries.map((e) => ({ entry: e, text: fold(`${e.name} ${e.search ?? ''}`) })),
    [entries],
  );
  const hits = searchable.filter(({ text }) => words.every((w) => text.includes(w)));
  const hidden = hits.length - limit;

  return (
    <>
      {entries.length > 8 && (
        <input
          className="input"
          type="search"
          aria-label={searchLabel}
          placeholder={searchLabel}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(PORTION);
          }}
        />
      )}
      {hits.length === 0 && <p className="muted">Kein Eintrag gefunden.</p>}
      <ul className="list">
        {hits.slice(0, limit).map(({ entry }) => (
          <li key={entry.key} className={entry.on ? undefined : 'is-off'}>
            <button type="button" className="list__open" onClick={() => onOpen(entry.key)}>
              {entry.content}
            </button>
            <Switch
              hideLabel
              label={`${entry.name} spielt mit`}
              checked={entry.on}
              onChange={(on) => onToggle(entry.key, on)}
            />
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" className="link-button" onClick={() => setLimit(limit + PORTION)}>
          Weitere anzeigen ({formatNumber(hidden)})
        </button>
      )}
    </>
  );
}

export function BackButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="link-button" onClick={onClick}>
      ‹ {children}
    </button>
  );
}
