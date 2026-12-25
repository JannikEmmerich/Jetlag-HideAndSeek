import { useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import {
  TerraDraw,
  TerraDrawModeUndoRedo,
  TerraDrawPolygonMode,
  TerraDrawSelectMode,
  ValidateNotSelfIntersecting,
  type GeoJSONStoreFeatures,
  type TerraDrawExtend,
} from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { multiPolygonAreaM2, type LonLat, type MultiPolygonCoords } from '@app/spiel';
import { formatKm } from '../lib/format.ts';
import { Button } from '../ui/controls.tsx';
import { isAlive, useMap } from './map-view.tsx';

const PETROL = '#0b5c58';
const LIME = '#c8f24a';
const DARK = '#0d1f1d';
/** So weit darf ein Finger danebentippen, in Pixeln. */
const TOUCH_DISTANCE = 28;

/**
 * Von sich aus prüft die Bibliothek erst bei der ersten Bewegung, ob der Finger an einer
 * Ecke liegt. Oft ist er dann schon zu weit weg, und statt der Ecke wandert die Karte.
 * Hier zählt die Stelle, an der er aufgesetzt hat.
 */
class TouchAdapter extends TerraDrawMapLibreGLAdapter<MapLibreMap> {
  override register(callbacks: TerraDrawExtend.TerraDrawCallbacks): void {
    super.register({
      ...callbacks,
      onDragStart: (event, setMapDraggability) =>
        callbacks.onDragStart(this._lastDrawEvent ?? event, setMapDraggability),
    });
  }
}

/** Zahl der gesetzten Ecken. Der Punkt, der beim Zeichnen der Maus folgt, zählt nicht. */
function cornersOf(properties: Record<string, unknown> | undefined): number {
  return Number(properties?.committedCoordinateCount ?? 0);
}

/** Zeichnet die Fläche eines Spielgebiets. Danach lassen sich die Ecken verschieben. */
export function DrawArea({ onChange }: { onChange: (area: MultiPolygonCoords | null) => void }) {
  const map = useMap();
  const draw = useRef<TerraDraw | null>(null);
  const report = useRef(onChange);
  report.current = onChange;
  const [corners, setCorners] = useState(0);
  const [closed, setClosed] = useState(false);
  const [km2, setKm2] = useState(0);
  /** Zahl der Ecken beim letzten vergeblichen Versuch, die Fläche zu schließen */
  const [crossedAt, setCrossedAt] = useState<number | null>(null);

  useEffect(() => {
    // Beim Zeichnen darf sich der Rand kurz selbst kreuzen, am Ende nicht mehr.
    const validation = (feature: GeoJSONStoreFeatures, { updateType }: { updateType: string }) => {
      if (updateType !== 'finish') return { valid: true };
      const result = ValidateNotSelfIntersecting(feature);
      if (!result.valid) setCrossedAt(cornersOf(feature.properties));
      return result;
    };
    const instance = new TerraDraw({
      adapter: new TouchAdapter({ map }),
      modes: [
        new TerraDrawPolygonMode({
          pointerDistance: TOUCH_DISTANCE,
          validation,
          showCoordinatePoints: true,
          styles: {
            fillColor: PETROL,
            fillOpacity: 0.15,
            outlineColor: PETROL,
            outlineWidth: 3,
            coordinatePointColor: '#ffffff',
            coordinatePointWidth: 6,
            coordinatePointOutlineColor: PETROL,
            coordinatePointOutlineWidth: 3,
            closingPointColor: LIME,
            closingPointWidth: 9,
            closingPointOutlineColor: DARK,
            closingPointOutlineWidth: 3,
          },
        }),
        new TerraDrawSelectMode({
          pointerDistance: TOUCH_DISTANCE,
          allowManualDeselection: false,
          flags: {
            polygon: {
              feature: {
                validation,
                draggable: false,
                coordinates: { draggable: true, midpoints: { draggable: true }, deletable: true },
              },
            },
          },
          styles: {
            selectedPolygonColor: PETROL,
            selectedPolygonFillOpacity: 0.15,
            selectedPolygonOutlineColor: PETROL,
            selectedPolygonOutlineWidth: 3,
            selectionPointColor: LIME,
            selectionPointWidth: 9,
            selectionPointOutlineColor: DARK,
            selectionPointOutlineWidth: 3,
            midPointColor: '#ffffff',
            midPointWidth: 5,
            midPointOutlineColor: PETROL,
            midPointOutlineWidth: 2,
          },
        }),
      ],
      undoRedo: { modeLevel: new TerraDrawModeUndoRedo() },
    });
    draw.current = instance;

    const polygon = () =>
      instance
        .getSnapshot()
        .find((f) => f.geometry.type === 'Polygon' && f.properties.mode === 'polygon');
    instance.on('change', () => setCorners(cornersOf(polygon()?.properties)));
    instance.on('finish', (id) => {
      const ring = polygon()?.geometry.coordinates as LonLat[][] | undefined;
      if (!ring) return;
      if (instance.getMode() === 'polygon') {
        instance.setMode('select');
        instance.selectFeature(id);
        setClosed(true);
      }
      const area: MultiPolygonCoords = [ring.map((r) => r.map(([lon, lat]): LonLat => [lon, lat]))];
      setKm2(multiPolygonAreaM2(area) / 1e6);
      report.current(area);
    });

    instance.start();
    instance.setMode('polygon');
    return () => {
      draw.current = null;
      if (isAlive(map)) instance.stop();
    };
  }, [map]);

  const restart = () => {
    draw.current?.clear();
    draw.current?.setMode('polygon');
    setClosed(false);
    setCorners(0);
    setCrossedAt(null);
    report.current(null);
  };

  let hint = 'Weitere Ecken antippen oder mit einem grünen Punkt schließen.';
  if (closed) hint = `Zieh an den Punkten, um die Fläche anzupassen. Sie ist ${formatKm(km2, 'km²')} groß.`;
  else if (corners < 3) hint = 'Zoome zu eurem Gebiet und tippe seine Ecken der Reihe nach an.';
  else if (corners === crossedAt) hint = 'So kreuzt sich der Rand selbst. Nimm den letzten Punkt zurück.';

  return (
    <>
      <div className="map__notes">
        <p className="map__message" role="status">
          {hint}
        </p>
      </div>
      {(corners > 0 || closed) && (
        <div className="map__tools">
          {!closed && <Button onClick={() => draw.current?.undo()}>Punkt zurück</Button>}
          <Button onClick={restart}>Neu zeichnen</Button>
        </div>
      )}
    </>
  );
}
