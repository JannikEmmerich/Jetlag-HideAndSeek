import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AttributionControl,
  Map as MapLibreMap,
  NavigationControl,
  setWorkerUrl,
  type ErrorEvent,
  type OverscaledTileID,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { OSM_ATTRIBUTION, type Bbox } from '@app/spiel';
import { fetchFile } from '../lib/load-part.ts';
import { loadStyle } from './style.ts';

// MapLibre sucht seinen Worker sonst neben der gebündelten Datei und findet ihn nicht.
setWorkerUrl(workerUrl);
/**
 * Kommt der Worker nicht an, bleibt die Karte leer, und MapLibre versucht es nicht noch einmal.
 * Deshalb holt ihn die App schon vorher in den Speicher des Browsers.
 */
const workerReady = fetchFile(workerUrl);

/** Leerer Hintergrund, falls der Kartendienst nicht antwortet */
const BLANK_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'leer', type: 'background', paint: { 'background-color': '#dfe8e5' } }],
};

/** So oft versucht die Karte nachzuladen, was im Funkloch gefehlt hat. */
const RETRY_MS = 15_000;

const GERMAN = {
  'Map.Title': 'Karte',
  'NavigationControl.ZoomIn': 'Näher heran',
  'NavigationControl.ZoomOut': 'Weiter weg',
  'AttributionControl.ToggleAttribution': 'Quellenangabe ein- und ausblenden',
};

const MapContext = createContext<MapLibreMap | null>(null);
const removedMaps = new WeakSet<MapLibreMap>();

/** Die fertig geladene Karte, nur innerhalb von <MapView> */
export function useMap(): MapLibreMap {
  const map = useContext(MapContext);
  if (!map) throw new Error('useMap braucht eine <MapView> darüber');
  return map;
}

/** false, sobald die Karte abgebaut ist. Dann darf niemand mehr Ebenen entfernen. */
export function isAlive(map: MapLibreMap): boolean {
  return !removedMaps.has(map);
}

/** Eine aufrechte Schrift, die der Kartenstil mitbringt. Ohne sie gibt es keine Namen. */
export function labelFont(map: MapLibreMap): string[] | null {
  const fonts = map.getStyle().layers.flatMap((layer) => {
    const font: unknown = layer.type === 'symbol' ? layer.layout?.['text-font'] : undefined;
    return Array.isArray(font) && font.every((f) => typeof f === 'string') ? [font] : [];
  });
  return fonts.find(([name]) => !/italic|oblique/i.test(name)) ?? fonts[0] ?? null;
}

/** Bewegt die Karte zu einem Ausschnitt. Ein neues Array löst die Bewegung aus. */
export function FlyTo({ bbox }: { bbox: Bbox | null }) {
  const map = useMap();
  useEffect(() => {
    if (!bbox) return;
    // Hat sich gerade die Größe geändert, weiß die Karte das sonst noch nicht.
    map.resize();
    map.fitBounds(bbox, { padding: 32, maxZoom: 15.5, duration: 600 });
  }, [map, bbox]);
  return null;
}

interface MapViewProps {
  styleUrl: string;
  /** Ausschnitt beim Öffnen */
  bounds: Bbox;
  /** Hinweise, die sich oben links stapeln */
  notes?: ReactNode;
  children?: ReactNode;
}

export function MapView({ styleUrl, bounds, notes, children }: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const firstBounds = useRef(bounds);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  /** undefined: lädt noch, null: nicht erreichbar */
  const [style, setStyle] = useState<StyleSpecification | null>();

  useEffect(() => {
    let current = true;
    let timer: number | undefined;
    const load = async () => {
      const [loaded] = await Promise.all([loadStyle(styleUrl), workerReady]);
      if (!current) return;
      setStyle(loaded);
      if (!loaded) timer = window.setTimeout(load, RETRY_MS);
    };
    void load();
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [styleUrl]);

  useEffect(() => {
    if (style === undefined || !container.current) return;
    let created: MapLibreMap;
    try {
      created = new MapLibreMap({
        container: container.current,
        style: style ?? BLANK_STYLE,
        bounds: firstBounds.current,
        fitBoundsOptions: { padding: 24 },
        maxZoom: 19,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        locale: GERMAN,
      });
    } catch (error) {
      console.error(error);
      setUnsupported(true);
      return;
    }
    created.touchZoomRotate.disableRotation();
    created.keyboard.disableRotation();
    // Die Quellenangabe bleibt immer ausgeklappt, so verlangen es die Lizenzen.
    created.addControl(
      new AttributionControl({
        compact: false,
        customAttribution: style ? undefined : OSM_ATTRIBUTION,
      }),
      'bottom-right',
    );
    created.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    created.once('style.load', () => setMap(created));
    const stopRetrying = retryTiles(created);
    return () => {
      setMap(null);
      stopRetrying();
      firstBounds.current = created.getBounds().toArray().flat() as Bbox;
      removedMaps.add(created);
      created.remove();
    };
  }, [style]);

  const problem = unsupported
    ? 'Dieser Browser kann keine Karte zeichnen. Aktualisiere ihn oder nimm einen anderen.'
    : style === null && 'Die Hintergrundkarte ist nicht erreichbar. Alles andere funktioniert.';
  return (
    <div className="map">
      <div ref={container} className="map__canvas" />
      {map && <MapContext value={map}>{children}</MapContext>}
      <div className="map__notes">
        {problem && (
          <p className="map__message" role="status">
            {problem}
          </p>
        )}
        {map && <MapContext value={map}>{notes}</MapContext>}
      </div>
    </div>
  );
}

/** Holt Kacheln nach, die im Funkloch nicht ankamen. MapLibre selbst lässt die Lücken stehen. */
function retryTiles(map: MapLibreMap): () => void {
  let missing: { source: string; tile: { x: number; y: number; z: number } }[] = [];
  map.on('error', (event: ErrorEvent & { sourceId?: string; tile?: { tileID: OverscaledTileID } }) => {
    const { sourceId, tile } = event;
    if (sourceId && tile) missing.push({ source: sourceId, tile: tile.tileID.canonical });
    else console.error(event.error);
  });
  const timer = window.setInterval(() => {
    const again = missing;
    missing = [];
    for (const { source, tile } of again) {
      if (map.getSource(source)) map.refreshTiles(source, [tile]);
    }
  }, RETRY_MS);
  return () => window.clearInterval(timer);
}
