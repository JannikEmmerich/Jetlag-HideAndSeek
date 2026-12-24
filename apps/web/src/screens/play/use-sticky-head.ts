import { useCallback, useLayoutEffect, useRef } from 'react';

/** Höchstens so viel vom Bedienfeld belegt der Kopf, wenn jemand darunter weiterscrollt. */
const MAX_SHARE = 0.7;

/**
 * Uhr, Hinweise und offene Frage bleiben beim Scrollen stehen. Auf einem kleinen Handy sind sie
 * zusammen leicht höher als das Bedienfeld. Dann rutschen die oberen Teile hinaus, zuerst die Uhr.
 *
 * Wechselt `decision`, gibt es etwas zu entscheiden, und die Ansicht springt dorthin zurück.
 */
export function useStickyHead(decision: string) {
  const panel = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  /** Dorthin hat die App zuletzt gescrollt. */
  const scrolledTo = useRef(0);

  /** Reicht der Platz nicht für den ganzen Kopf, sind die Knöpfe an seinem Ende wichtiger als die Uhr. */
  const showHead = useCallback(() => {
    const outer = panel.current!;
    outer.scrollTop = Math.max(0, head.current!.offsetHeight - outer.clientHeight);
    scrolledTo.current = outer.scrollTop;
  }, []);

  useLayoutEffect(() => {
    const outer = panel.current!;
    const inner = head.current!;
    const fit = () => {
      const limit = MAX_SHARE * outer.clientHeight;
      const height = inner.offsetHeight;
      // Ein Teil bleibt ganz stehen oder gar nicht. Ist schon der letzte zu hoch, bleibt sein Ende.
      const tops = [...inner.children].map((part) => (part as HTMLElement).offsetTop);
      const top = tops.find((t) => height - t <= limit) ?? height - limit;
      inner.style.top = `${-Math.round(top)}px`;
      outer.style.scrollPaddingTop = `${Math.round(height - top)}px`;
      // Wächst der Kopf, bleibt sein Ende im Bild, es sei denn, jemand hat selbst gescrollt.
      if (outer.scrollTop === scrolledTo.current) showHead();
    };
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [showHead]);

  useLayoutEffect(showHead, [showHead, decision]);

  return { panel, head };
}
