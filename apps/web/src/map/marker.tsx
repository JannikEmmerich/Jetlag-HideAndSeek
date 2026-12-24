import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Marker } from 'maplibre-gl';
import type { LonLat } from '@app/spiel';
import { isAlive, useMap } from './map-view.tsx';

/**
 * Setzt eigene Elemente an eine Stelle der Karte, zum Beispiel Personen. Antippen lassen
 * sie sich nicht, der Tipp gilt der Karte darunter.
 */
export function MapMarker({ position, children }: { position: LonLat; children: ReactNode }) {
  const map = useMap();
  const [element] = useState(() => {
    const created = document.createElement('div');
    created.className = 'marker-anchor';
    return created;
  });
  const marker = useRef<Marker | null>(null);
  const first = useRef(position);

  useEffect(() => {
    const created = new Marker({ element }).setLngLat(first.current).addTo(map);
    marker.current = created;
    return () => {
      marker.current = null;
      if (isAlive(map)) created.remove();
    };
  }, [map, element]);
  useEffect(() => {
    marker.current?.setLngLat(position);
  }, [position]);

  return createPortal(children, element);
}
