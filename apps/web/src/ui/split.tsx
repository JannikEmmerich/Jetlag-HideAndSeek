import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

const MIN = 0.25;
const MAX = 0.85;
const clamp = (share: number) => Math.max(MIN, Math.min(MAX, share));

/**
 * Karte oben, Bedienfeld unten, auf breiten Bildschirmen nebeneinander. Am Griff
 * lässt sich die Aufteilung verschieben.
 */
export function Split({
  map,
  mapOnly = false,
  children,
}: {
  map: ReactNode;
  /** Das Bedienfeld zeigt nur seine Kopfzeile. */
  mapOnly?: boolean;
  children: ReactNode;
}) {
  const [share, setShare] = useState(0.55);

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { bottom, height } = event.currentTarget.closest('.split')!.getBoundingClientRect();
    setShare(clamp((bottom - event.clientY) / height));
  };
  const press = (event: KeyboardEvent) => {
    const step = { ArrowUp: 0.05, ArrowDown: -0.05 }[event.key];
    if (!step) return;
    event.preventDefault();
    setShare((s) => clamp(s + step));
  };

  return (
    <div
      className="split"
      data-map-only={mapOnly || undefined}
      style={{ '--panel': `${Math.round(share * 1000) / 10}%` } as CSSProperties}
    >
      {map}
      <main className="panel">
        {!mapOnly && (
          <div
            className="handle"
            role="separator"
            aria-orientation="horizontal"
            aria-label="Aufteilung von Karte und Liste"
            aria-valuemin={MIN * 100}
            aria-valuemax={MAX * 100}
            aria-valuenow={Math.round(share * 100)}
            tabIndex={0}
            onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
            onPointerMove={drag}
            onKeyDown={press}
          />
        )}
        {children}
      </main>
    </div>
  );
}
