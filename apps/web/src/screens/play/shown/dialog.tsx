import { Chip } from '../../../ui/controls.tsx';
import { Dialog } from '../../../ui/dialog.tsx';
import { LineSearch } from '../questions/line-choice.tsx';
import { useRound } from '../round-context.ts';
import { isSame, type MapItem } from './items.ts';
import { ItemSymbol, nameOf } from './key.tsx';

/** So viele Linien stehen da, bevor jemand sucht. */
const NEAREST_LINES = 5;

/** Blendet Orte, Grenzen und Linien auf der Karte ein und aus. */
export function ShowDialog({ onClose }: { onClose: () => void }) {
  const { shown } = useRound();
  const { offered, items, show } = shown;
  const isShown = (item: MapItem) => items.some((other) => isSame(other, item));
  const toggle = (item: MapItem) =>
    show(isShown(item) ? items.filter((other) => !isSame(other, item)) : [...items, item]);

  const places = offered.filter(({ kind }) => kind === 'place');
  const levels = offered.filter(({ kind }) => kind === 'level');
  const lines = offered.filter(({ kind }) => kind === 'line');
  return (
    <Dialog title="Auf der Karte zeigen" onClose={onClose}>
      <p>Alles, wonach man in diesem Spiel fragen kann.</p>
      {places.length > 0 && (
        <fieldset className="chips">
          <legend className="field__label">Orte</legend>
          {places.length > 1 && (
            <Chip
              checked={places.every(isShown)}
              onChange={(on) => {
                const others = items.filter(({ kind }) => kind !== 'place');
                show(on ? [...others, ...places] : others);
              }}
            >
              Alle Orte
            </Chip>
          )}
          <ItemChips items={places} onToggle={toggle} />
        </fieldset>
      )}
      {levels.length > 0 && (
        <fieldset className="chips">
          <legend className="field__label">Grenzen</legend>
          <ItemChips items={levels} onToggle={toggle} />
        </fieldset>
      )}
      {lines.length > 0 && (
        <section>
          <h3>Linien</h3>
          <LineSearch
            max={NEAREST_LINES}
            marked={{ ids: items.filter(({ kind }) => kind === 'line').map(({ id }) => id), text: 'auf der Karte' }}
            onPick={(id) => toggle(lines.find((line) => line.id === id)!)}
          />
        </section>
      )}
    </Dialog>
  );
}

function ItemChips({ items, onToggle }: { items: MapItem[]; onToggle: (item: MapItem) => void }) {
  const { terrain, shown } = useRound();
  return items.map((item) => {
    const onMap = shown.items.find((other) => isSame(other, item));
    return (
      <Chip
        key={item.id}
        checked={onMap !== undefined}
        mark={onMap && <ItemSymbol item={onMap} />}
        onChange={() => onToggle(item)}
      >
        {nameOf(item, terrain)}
      </Chip>
    );
  });
}
