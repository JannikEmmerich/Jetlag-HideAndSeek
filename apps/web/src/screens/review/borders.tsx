import { count } from '../../lib/format.ts';
import { Notice, Switch } from '../../ui/controls.tsx';
import { BackButton } from './list.tsx';
import { withKey, type ReviewProps } from './state.ts';

const percent = new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 1 });

export function BorderList({ region, edits, update, go }: ReviewProps) {
  if (region.adminLevels.length === 0) {
    return (
      <Notice>
        Für dieses Gebiet gibt es keine Verwaltungsgrenzen, nach denen sich fragen lässt. Der
        Überblick nennt den Grund.
      </Notice>
    );
  }
  return (
    <ul className="list">
      {region.adminLevels.map((level) => {
        const on = !edits.adminLevelsOff.includes(level.id);
        return (
          <li key={level.id} className={on ? undefined : 'is-off'}>
            <button
              type="button"
              className="list__open"
              onClick={() => go({ tab: 'borders', level: level.id })}
            >
              <span className="list__name">{level.name}</span>
              <small>
                {count(level.areas.length, 'Fläche', 'Flächen')}, decken {percent.format(level.coverage)}{' '}
                des Gebiets ab
              </small>
            </button>
            <Switch
              hideLabel
              label={`${level.name} spielt mit`}
              checked={on}
              onChange={(next) =>
                update({ adminLevelsOff: withKey(edits.adminLevelsOff, level.id, !next) })
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

export function BorderDetail({ level: levelId, region, view, go }: ReviewProps & { level: string }) {
  const level = region.adminLevels.find((l) => l.id === levelId);
  if (!level) return null;
  const selected = view.tab === 'borders' ? view.area : undefined;
  return (
    <div className="stack">
      <BackButton onClick={() => go({ tab: 'borders' })}>Alle Grenzen</BackButton>
      <h2>{level.name}</h2>
      <ul className="list">
        {level.areas.map((area) => (
          <li key={area.id}>
            <button
              type="button"
              className="list__open"
              aria-pressed={area.id === selected}
              onClick={() => go({ tab: 'borders', level: levelId, area: area.id }, { fly: true })}
            >
              <span className="list__name">{area.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
