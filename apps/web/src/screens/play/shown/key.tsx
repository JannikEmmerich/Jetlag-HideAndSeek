import { IconButton, LineBadge } from '../../../ui/controls.tsx';
import { useRound, type Terrain } from '../round-context.ts';
import type { MapItem, ShownItem } from './items.ts';

/** Was die Farben auf der Karte bedeuten */
export function ShownKey() {
  const { terrain, shown } = useRound();
  const { items, show } = shown;
  if (items.length === 0) return null;
  return (
    <div className="map__key">
      <ul aria-label="Eingeblendet">
        {items.map((item) => (
          <li key={`${item.kind}/${item.id}`}>
            <ItemSymbol item={item} />
            {item.kind !== 'line' && nameOf(item, terrain)}
          </li>
        ))}
      </ul>
      <IconButton icon="close" label="Alles wieder ausblenden" onClick={() => show([])} />
    </div>
  );
}

export function nameOf({ kind, id }: MapItem, terrain: Terrain): string {
  if (kind === 'place') return terrain.placeTypes.get(id)?.plural ?? '';
  if (kind === 'level') return terrain.adminLevels.get(id)?.name ?? '';
  return terrain.lines.get(id)?.ref ?? '';
}

/** Sieht aus wie auf der Karte: eine Scheibe mit Kürzel, ein Strich oder die Nummer der Linie */
export function ItemSymbol({ item }: { item: ShownItem }) {
  const { terrain, shown } = useRound();
  if (item.kind === 'line') return <LineBadge line={terrain.lines.get(item.id)!} />;
  const isPoint =
    item.kind === 'place' && terrain.placeTypes.get(item.id)?.reference === 'point';
  return (
    <span
      className={isPoint ? 'map-symbol' : 'map-symbol map-symbol--line'}
      style={{ background: item.colour }}
      aria-hidden="true"
    >
      {isPoint && shown.codes.get(item.id)}
    </span>
  );
}
