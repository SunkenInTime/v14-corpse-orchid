/** Live look-dev controls. Every key maps 1:1 to a shared shader uniform (see sharedUniforms.ts). */
export interface LookParams {
  /** Crimson Bloom: 0 = a ghost-white field, ~0.38 = scarlet clusters and drifts, 1 = all red */
  crimson: number;
  /** Brush Edge Texture */
  bristle: number;
  /** Light Shape Separation */
  shape: number;
  /** Terminator Hue Shift */
  hue: number;
  /** Steel Reflection */
  metal: number;
  /** Humid Wetness */
  wet: number;
  /** Biofilm Growth */
  algae: number;
  /** Lily Wind Sway */
  wind: number;
  /** Fog Haze Density */
  fog: number;
  /** White Light Exposure */
  exposure: number;
  /** God Ray: the shaft of light on Kishou Arima, and the pool it leaves on the lilies */
  godRay: number;
}

export type LookKey = keyof LookParams;

export interface SliderSpec {
  key: LookKey;
  label: string;
  min: number;
  max: number;
  step: number;
}

export const SLIDERS: ReadonlyArray<SliderSpec> = [
  { key: 'crimson', label: 'Crimson Bloom', min: 0, max: 1, step: 0.01 },
  { key: 'bristle', label: 'Brush Edge Texture', min: 0, max: 1.6, step: 0.02 },
  { key: 'shape', label: 'Light Shape Separation', min: 0, max: 1.8, step: 0.02 },
  { key: 'hue', label: 'Terminator Hue Shift', min: 0, max: 1.6, step: 0.02 },
  { key: 'metal', label: 'Steel Reflection', min: 0.1, max: 1.1, step: 0.02 },
  { key: 'wet', label: 'Humid Wetness', min: 0, max: 1.7, step: 0.02 },
  { key: 'algae', label: 'Biofilm Growth', min: 0, max: 1.8, step: 0.02 },
  { key: 'wind', label: 'Lily Wind Sway', min: 0, max: 2, step: 0.02 },
  { key: 'fog', label: 'Fog Haze Density', min: 0, max: 2, step: 0.02 },
  { key: 'exposure', label: 'White Light Exposure', min: 0.6, max: 1.6, step: 0.01 },
  { key: 'godRay', label: 'God Ray', min: 0, max: 2, step: 0.02 },
];

export type LookPresetId = 'clearing' | 'seepage' | 'blazing';

/** `clearing` keeps the six steel values the v7 draft was approved at. */
export const LOOK_PRESETS: Record<LookPresetId, { label: string; params: LookParams }> = {
  clearing: {
    label: 'V14 Clearing',
    params: { crimson: 0.38, bristle: 0.48, shape: 1.6, hue: 1.0, metal: 0.46, wet: 1.3, algae: 1.0, wind: 1.0, fog: 1.0, exposure: 1.0, godRay: 1.0 },
  },
  seepage: {
    label: 'Heavy Seepage',
    params: { crimson: 0.52, bristle: 0.55, shape: 1.55, hue: 1.1, metal: 0.4, wet: 1.6, algae: 1.5, wind: 0.7, fog: 1.2, exposure: 0.95, godRay: 0.8 },
  },
  blazing: {
    label: 'Blazing White',
    params: { crimson: 0.26, bristle: 0.42, shape: 1.7, hue: 0.9, metal: 0.56, wet: 1.1, algae: 0.8, wind: 1.25, fog: 0.8, exposure: 1.22, godRay: 1.3 },
  },
};

export const DEFAULT_PRESET: LookPresetId = 'clearing';
