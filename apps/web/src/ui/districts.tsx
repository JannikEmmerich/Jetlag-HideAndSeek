import type { LocatedIn } from '@app/spiel';

/** In welchem Stadtteil, welcher Gemeinde und so weiter etwas liegt */
export function Districts({ of }: { of: LocatedIn[] }) {
  if (of.length === 0) return null;
  return (
    <small className="districts">
      {of.map(({ level, name }) => (
        <span key={level}>
          {level}: <b>{name}</b>
        </span>
      ))}
    </small>
  );
}
