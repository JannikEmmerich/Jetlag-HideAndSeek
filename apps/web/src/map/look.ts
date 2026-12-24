import type { ExpressionSpecification, SymbolLayerSpecification } from 'maplibre-gl';

/** Farben und Größen auf der Karte. Sie liegt immer auf hellem Grund. */

export const DARK = '#0d1f1d';
export const PETROL = '#0b5c58';
export const LIME = '#c8f24a';
export const MAGENTA = '#a3126f';
export const GREY = '#7a8785';

export type LayerState = 'on' | 'off' | 'dim' | 'focus';

export const byState = (
  on: number | string,
  off: number | string,
  dim: number | string,
  focus: number | string,
) =>
  ['match', ['get', 'state'], 'on', on, 'off', off, 'dim', dim, focus] as ExpressionSpecification;

/** Radius, der mit der Vergrößerung wächst */
export const radius = (factor: number): ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  9,
  byState(2 * factor, 2 * factor, 1.5 * factor, 6),
  12,
  byState(4 * factor, 3.5 * factor, 2.5 * factor, 9),
  16,
  byState(10 * factor, 8 * factor, 6 * factor, 13),
];

export const label: SymbolLayerSpecification['layout'] = {
  'text-field': ['get', 'name'],
  'text-size': 13,
  'text-offset': [0, 1.1],
  'text-anchor': 'top',
  'text-optional': true,
  'text-max-width': 9,
};

export const labelPaint = {
  'text-color': DARK,
  'text-halo-color': '#ffffff',
  'text-halo-width': 2,
};
