import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AttributionControl,
  Map as MapLibreMap,
  NavigationControl,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { OSM_ATTRIBUTION, type Bbox } from '@app/spiel';

// MapLibre sucht seinen Worker sonst neben der gebündelten Datei und findet ihn nicht.
setWorkerUrl(workerUrl);

/** Leerer Hintergrund, falls der Kartendienst nicht antwortet */
const BLANK_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'leer', type: 'background', paint: { 'background-color': '#dfe8e5' } }],
};

const STYLE_TIMEOUT_MS = 10_000;

const GERMAN = {
  'Map.Title': 'Karte',
  'NavigationControl.ZoomIn': 'Näher heran',
  'NavigationControl.ZoomOut': 'Weiter weg',
  'AttributionControl.ToggleAttribution': 'Quellenangabe ein- und ausblenden',
};

async function loadStyle(url: string): Promise<StyleSpecification | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(STYLE_TIMEOUT_MS) });
    if (!response.ok) return null;
    const style = (await response.json()) as StyleSpecification;
    for (const layer of style.layers) {
      if (layer.type === 'symbol' && layer.layout?.['text-field']) {
        layer.layout['text-field'] = germanNames(layer.layout['text-field']);
      }
    }
    return style;
  } catch {
    return null;
  }
}

/** Der Kartenstil bevorzugt englische Namen, wir deutsche. Sonst gilt der Name vor Ort. */
function germanNames<T>(expression: T): T {
  if (!Array.isArray(expression)) return expression;
  if (expression[0] === 'get' && expression[1] === 'name_en') return ['get', 'name:de'] as T;
  return expression.map(germanNames) as T;
}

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
  children?: ReactNode;
}

export function MapView({ styleUrl, bounds, children }: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const firstBounds = useRef(bounds);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    let instance: MapLibreMap | undefined;
    void loadStyle(styleUrl).then((style) => {
      if (!current || !container.current) return;
      setProblem(
        style ? null : 'Die Hintergrundkarte ist nicht erreichbar. Alles andere funktioniert.',
      );
      try {
        instance = new MapLibreMap({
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
        setProblem('Dieser Browser kann keine Karte zeichnen. Aktualisiere ihn oder nimm einen anderen.');
        return;
      }
      const created = instance;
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
      created.once('style.load', () => {
        if (current) setMap(created);
      });
    });
    return () => {
      current = false;
      setMap(null);
      if (instance) {
        removedMaps.add(instance);
        instance.remove();
      }
    };
  }, [styleUrl]);

  return (
    <div className="map">
      <div ref={container} className="map__canvas" />
      {map && <MapContext value={map}>{children}</MapContext>}
      {problem && (
        <p className="map__message" role="status">
          {problem}
        </p>
      )}
    </div>
  );
}
