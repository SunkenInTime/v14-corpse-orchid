/** Live controls of the chiaroscuro page. Every key drives one idea in the light or the print. */
export interface V2Params {
  /** Cavern Dark: 0 = the bright white clearing, 1 = a black cavern lit only by the shaft. */
  dark: number;
  /** Beam Visibility: how much of the shaft hangs in the air. 0 = none, 0.35 = mist, 1.2 = spotlight. */
  beam: number;
  /** Red in Shadow: 0 = red lilies only burn where the light reaches, 1 = they stay bright in the dark. */
  redShadow: number;
  /** Arima Essence: 1 = clean ink black with a white gap line, 0 = backlit coat and silver hair. */
  essence: number;
  /** Painted Bloom: halation around everything brighter than paper white. */
  bloom: number;
  /** Manga Screentone: halftone dots printed into the shadows. */
  screentone: number;
  /** Crimson Bloom: share of the field that has turned red. */
  crimson: number;
  /** Gap-Line Halo: the erased white line around Arima. */
  halo: number;
  /** Wind Gust: strength of the underground draft sweeping the lilies and coat hem. */
  wind: number;
  /** Flower Step FPS: animation cadence when "Flowers on 2s" is on (12 = cinema twos, 8 = threes). */
  lilyFps: number;
  /** Reality: 0 = the spider-lily delusion, 1 = "IT WAS AN EXORBITANT AMOUNT OF... DEATH." */
  reality: number;
  /** Blood Chroma: 0 = stark monochrome ink, 1 = wet arterial crimson. */
  blood: number;
  /** Adaptive Exposure: the eye irises down facing the shaft and bleaches out looking away. */
  adaptive: boolean;
  /** Arima's coat and edge move on nines while the world runs smooth. */
  step9: boolean;
  /** Flowers on 2s: step the lily wind and painted brush boil like Spider-Verse cel animation. */
  wind2s: boolean;
  /** Stagger Clumps: offset each bulb clump's stepped beat so gusts ripple across the field. */
  windStagger: boolean;
  /** Arima (and his shadow) in the scene. */
  arima: boolean;
  /** Distance Gouache: the far lily carpet massed into painted strokes. */
  gouache: boolean;
  /** Voice Narration: play Kaneki's Chapter #138 monologue synced to Reveal Death. */
  voice: boolean;
  /** Music Bed: play Haisuinonasa's "The palm of a boy" ducked under Kaneki and dropping on "death." */
  music: boolean;
  /** Subtitles: display timed cinema subtitles for Kaneki's monologue (stays visible in Record Mode). */
  subtitles: boolean;
}

export type V2SliderKey =
  | 'dark'
  | 'beam'
  | 'redShadow'
  | 'essence'
  | 'bloom'
  | 'screentone'
  | 'crimson'
  | 'halo'
  | 'wind'
  | 'lilyFps'
  | 'reality'
  | 'blood';
export type V2ToggleKey = 'adaptive' | 'step9' | 'wind2s' | 'windStagger' | 'arima' | 'gouache' | 'voice' | 'music' | 'subtitles';

export interface V2SliderSpec {
  key: V2SliderKey;
  label: string;
  min: number;
  max: number;
  step: number;
  /** Address-bar names that set it, e.g. ?dark=0.9 */
  query: string[];
  group: 'main' | 'extra';
  format?: (v: number) => string;
}

const formatFps = (v: number): string => {
  const fps = Math.round(v);
  if (fps === 24) return '24 fps (1s)';
  if (fps === 12) return '12 fps (2s)';
  if (fps === 8) return '8 fps (3s)';
  if (fps === 6) return '6 fps (4s)';
  return `${fps} fps`;
};

export const V2_SLIDERS: ReadonlyArray<V2SliderSpec> = [
  { key: 'reality', label: 'Reality', min: 0, max: 1, step: 0.01, query: ['reality'], group: 'main' },
  { key: 'blood', label: 'Blood Chroma', min: 0, max: 1, step: 0.01, query: ['blood'], group: 'main' },
  { key: 'dark', label: 'Cavern Dark', min: 0, max: 1, step: 0.01, query: ['dark'], group: 'main' },
  { key: 'beam', label: 'Beam Visibility', min: 0, max: 1.5, step: 0.01, query: ['beam'], group: 'main' },
  { key: 'redShadow', label: 'Red in Shadow', min: 0, max: 1, step: 0.01, query: ['red', 'redShadow'], group: 'main' },
  { key: 'essence', label: 'Arima Essence', min: 0, max: 1, step: 0.01, query: ['essence'], group: 'main' },
  { key: 'bloom', label: 'Painted Bloom', min: 0, max: 1.5, step: 0.01, query: ['bloom'], group: 'main' },
  { key: 'screentone', label: 'Manga Screentone', min: 0, max: 1, step: 0.01, query: ['screentone', 'tone'], group: 'main' },
  { key: 'crimson', label: 'Crimson Bloom', min: 0, max: 1, step: 0.01, query: ['crimson'], group: 'main' },
  { key: 'halo', label: 'Gap-Line Halo', min: 0, max: 1, step: 0.01, query: ['halo'], group: 'extra' },
  { key: 'wind', label: 'Wind Gust', min: 0, max: 2.5, step: 0.05, query: ['wind'], group: 'extra' },
  { key: 'lilyFps', label: 'Flower Step Rate', min: 4, max: 24, step: 1, query: ['fps', 'lilyFps'], group: 'extra', format: formatFps },
];

export const V2_TOGGLES: ReadonlyArray<{ key: V2ToggleKey; label: string; title: string; query: string[] }> = [
  { key: 'adaptive', label: 'Adaptive Exposure', title: 'The eye adjusts: dark when facing the shaft, bleached when looking away', query: ['adaptive'] },
  { key: 'step9', label: 'Arima 9fps Step', title: "Arima's coat hem and edge move at 9 frames a second; the world stays smooth", query: ['step9', 'stepped'] },
  { key: 'wind2s', label: 'Flowers on 2s', title: 'Animate the lilies blowing in the wind on twos (12 fps) with subtle cel brush boil while the camera stays smooth', query: ['twos', 'wind2s'] },
  { key: 'windStagger', label: 'Stagger Clumps', title: 'Offset each lily clump beat when Flowers on 2s is active so gusts ripple across the clearing in stepped waves', query: ['stagger', 'windStagger'] },
  { key: 'arima', label: 'Show Arima', title: 'Show or hide Kishou Arima and the shadow he casts', query: ['arima', 'figure'] },
  { key: 'gouache', label: 'Distance Gouache', title: 'Mass the far lily carpet into painted strokes', query: ['gouache'] },
  { key: 'voice', label: 'Kaneki Voice', title: 'Play Kaneki’s Chapter #138 voice narration synced to the Reveal Death transition', query: ['voice', 'audio'] },
  { key: 'music', label: 'Music', title: 'Play Haisuinonasa – The palm of a boy, ducked under Kaneki and dropping on "death."', query: ['music', 'bgm'] },
  { key: 'subtitles', label: 'Subtitles', title: 'Show timed subtitles for Kaneki’s voice lines (stays visible when UI is hidden / in Record Mode)', query: ['subs', 'subtitles'] },
];

export type V2PresetId = 'well' | 'spotlight' | 'crimsonfg' | 'screentone' | 'adaptive' | 'classic' | 'death';

const BASE: V2Params = {
  dark: 0.78,
  beam: 0.38,
  redShadow: 0.12,
  essence: 0.52,
  bloom: 0.7,
  screentone: 0.18,
  crimson: 0.38,
  halo: 0.8,
  wind: 1,
  lilyFps: 12,
  reality: 0,
  blood: 0.85,
  adaptive: false,
  step9: false,
  wind2s: false,
  windStagger: false,
  arima: true,
  gouache: true,
  voice: true,
  music: true,
  subtitles: true,
};

export const V2_PRESETS: Record<V2PresetId, { label: string; note: string; params: V2Params }> = {
  well: {
    label: 'Well Light',
    note: 'Bleak ash shade under a white canopy, a faint shaft, red only where the light lands',
    params: { ...BASE },
  },
  spotlight: {
    label: 'Dark-Room Spotlight',
    note: 'A black cavern and one unmistakable shaft',
    params: { ...BASE, dark: 0.94, beam: 1.05, bloom: 1.15, redShadow: 0.08, screentone: 0.1 },
  },
  crimsonfg: {
    label: 'Crimson Foreground',
    note: 'Dark room, but the red at your feet still burns',
    params: { ...BASE, dark: 0.86, beam: 0.65, redShadow: 0.88, bloom: 0.85, screentone: 0.12 },
  },
  screentone: {
    label: 'Manga Screentone',
    note: 'Cold grey halftone, crisp white gap line, Arima on nines & flowers on twos',
    params: { ...BASE, dark: 0.72, beam: 0.28, screentone: 0.78, bloom: 0.5, halo: 1, wind: 1.35, step9: true, wind2s: true },
  },
  adaptive: {
    label: 'Adaptive Eye',
    note: 'Orbit away from the shaft and the cavern bleaches toward white',
    params: { ...BASE, dark: 0.84, beam: 0.6, bloom: 0.9, adaptive: true },
  },
  classic: {
    label: 'Bright Baseline',
    note: 'The original white clearing, with the new lilies and Arima',
    params: { ...BASE, dark: 0, beam: 0.3, redShadow: 1, bloom: 0.5, screentone: 0, halo: 0.6 },
  },
  death: {
    label: 'Corpse Orchid',
    note: 'It wasn’t flowers. The white void, the heap of the dead, wet arterial blood',
    params: { ...BASE, reality: 1, dark: 0.46, beam: 0.3, bloom: 0.45, screentone: 0.3, redShadow: 0.3, crimson: 0.62, halo: 1, wind: 0.8, wind2s: true },
  },
};

export const DEFAULT_V2_PRESET: V2PresetId = 'well';
