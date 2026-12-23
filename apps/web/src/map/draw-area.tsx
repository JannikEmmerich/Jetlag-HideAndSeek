import { useEffect, useRef, useState } from 'react';
import {
  TerraDraw,
  TerraDrawModeUndoRedo,
  TerraDrawPolygonMode,
  TerraDrawSelectMode,
  ValidateNotSelfIntersecting,
} from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import type { LonLat, MultiPolygonCoords } from '@app/spiel';
import { Button } from '../ui/controls.tsx';
import { isAlive, useMap } from './map-view.tsx';

const PETROL = '#0b5c58';
const LIME = '#c8f24a';
const DARK = '#0d1f1d';
/** So weit darf ein Finger danebentippen, in Pixeln. */
const TOUCH_DISTANCE = 28;

/** Zeichnet die Fläche eines Spielgebiets. Danach lassen sich die Ecken verschieben. */
export function DrawArea({ onChange }: { onChange: (area: MultiPolygonCoords | null) => void }) {
  const map = useMap();
  const draw = useRef<TerraDraw | null>(null);
  const report = useRef(onChange);
  report.current = onChange;
  const [corners, setCorners] = useState(0);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    const validation = (
      feature: Parameters<typeof ValidateNotSelfIntersecting>[0],
      context: { updateType: string },
    ) =>
      // Beim Zeichnen darf sich der Rand kurz selbst kreuzen, am Ende nicht mehr.
      context.updateType === 'finish' ? ValidateNotSelfIntersecting(feature) : { valid: true };
    const instance = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map }),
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
    instance.on('change', () => {
      const ring = polygon()?.geometry.coordinates as LonLat[][] | undefined;
      // Der letzte Punkt schließt den Ring, der vorletzte folgt beim Zeichnen der Maus.
      setCorners(ring ? Math.max(1, new Set(ring[0].map(String)).size) : 0);
    });
    instance.on('finish', (id) => {
      const ring = polygon()?.geometry.coordinates as LonLat[][] | undefined;
      if (!ring) return;
      if (instance.getMode() === 'polygon') {
        instance.setMode('select');
        instance.selectFeature(id);
        setClosed(true);
      }
      report.current([ring.map((r) => r.map(([lon, lat]): LonLat => [lon, lat]))]);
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
    report.current(null);
  };

  return (
    <>
      <p className="map__message" role="status">
        {closed
          ? 'Zieh an den Punkten, um die Fläche anzupassen.'
          : corners < 3
            ? 'Zoome zu eurem Gebiet und tippe seine Ecken der Reihe nach an.'
            : 'Weitere Ecken antippen oder mit einem grünen Punkt schließen.'}
      </p>
      {corners > 0 && (
        <div className="map__tools">
          {!closed && <Button onClick={() => draw.current?.undo()}>Punkt zurück</Button>}
          <Button onClick={restart}>Neu zeichnen</Button>
        </div>
      )}
    </>
  );
}
