import type { CameraIdV2, CameraPresetV2 } from './camerasV2.ts';
import {
  V2_PRESETS,
  V2_SLIDERS,
  V2_TOGGLES,
  type V2Params,
  type V2PresetId,
  type V2SliderKey,
  type V2ToggleKey,
} from './params.ts';

export interface PanelV2Options {
  root: HTMLElement;
  /** Live values; the panel writes into this object. */
  params: V2Params;
  preset: V2PresetId | null;
  cameraPresets: ReadonlyArray<CameraPresetV2>;
  camera: CameraIdV2 | null;
  /** Start with the drawer open. */
  open: boolean;
  onParams(params: V2Params): void;
  onCamera(id: CameraIdV2): void;
  /** "Reveal Death" (or, with `rewind`, back to the flowers). */
  onReveal(rewind: boolean): void;
  /** Enter clean full-bleed Record Mode (hides all UI & cursor while keeping current settings and plays the reveal). */
  onRecord(): void;
}

export interface PanelV2 {
  setCamera(id: CameraIdV2 | null): void;
  setPreset(id: V2PresetId): void;
  /** The params were changed from outside (the reveal): repaint every dial and mark the look. */
  sync(preset: V2PresetId | null): void;
  /** `quiet` skips the on-screen reminder, for views that start hidden to be captured. */
  setHidden(hidden: boolean, quiet?: boolean): void;
  toggleHidden(): void;
  toggleControls(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The whole interface: looks and dials in a drawer that folds away, cameras along the bottom. */
export function createPanelV2(opts: PanelV2Options): PanelV2 {
  const { root, params } = opts;
  let hidden = false;
  let open = false;
  let hintTimer = 0;

  // ---------------------------------------------------------------- cameras
  const cams = el('nav', 'cams');
  cams.setAttribute('aria-label', 'Camera');
  const camButtons = new Map<CameraIdV2, HTMLButtonElement>();
  for (const preset of opts.cameraPresets) {
    const b = el('button', 'chip');
    b.type = 'button';
    b.title = `${preset.label} (${preset.key})`;
    b.append(el('span', 'chip-key', preset.key), preset.label);
    b.addEventListener('click', () => opts.onCamera(preset.id));
    camButtons.set(preset.id, b);
    cams.append(b);
  }

  // the reveal: one press, then it is cinema
  const revealButton = (extra: string): HTMLButtonElement => {
    const b = el('button', `reveal ${extra}`);
    b.type = 'button';
    b.title = 'Play the transition in this view: the dark, the bleach, and what the flowers were (R). R again blooms back; Shift+R returns to the flowers.';
    b.append(el('span', 'reveal-key', 'R'), 'Reveal Death');
    b.addEventListener('click', (e) => opts.onReveal(e.shiftKey));
    return b;
  };
  const recordButton = (extra: string, label = 'Record'): HTMLButtonElement => {
    const b = el('button', `record ${extra}`);
    b.type = 'button';
    b.title = 'Record Mode (P): hide all UI & cursor, keep your current settings (like 9fps Arima & Adaptive Exposure), and play the full reveal with subtitles. Press Esc or H to exit.';
    b.append(el('span', 'record-dot'), label);
    b.addEventListener('click', () => opts.onRecord());
    return b;
  };
  const bar = el('div', 'bar');
  bar.append(cams, revealButton('reveal--bar'), recordButton('record--bar'));

  // ---------------------------------------------------------------- drawer
  const dock = el('aside', 'dock');
  const toggle = el('button', 'dock-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'look-drawer');
  toggle.append(el('span', 'dock-toggle-glyph'), el('span', undefined, 'Controls'));

  const drawer = el('div', 'drawer');
  drawer.id = 'look-drawer';
  drawer.hidden = true;

  // looks
  const looks = el('div', 'looks');
  const note = el('p', 'look-note');
  const lookButtons = new Map<V2PresetId, HTMLButtonElement>();
  const sliderInputs = new Map<V2SliderKey, { input: HTMLInputElement; value: HTMLElement; format?: (v: number) => string }>();
  const toggleButtons = new Map<V2ToggleKey, HTMLButtonElement>();

  const paintSlider = (key: V2SliderKey): void => {
    const s = sliderInputs.get(key);
    if (!s) return;
    const v = params[key];
    s.input.value = String(v);
    s.value.textContent = s.format ? s.format(v) : v.toFixed(2);
    const min = Number(s.input.min);
    const max = Number(s.input.max);
    s.input.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
  };
  const paintToggle = (key: V2ToggleKey): void => {
    const b = toggleButtons.get(key);
    if (!b) return;
    b.classList.toggle('is-active', params[key]);
    b.setAttribute('aria-pressed', String(params[key]));
  };
  const markPreset = (id: V2PresetId | null): void => {
    for (const [key, b] of lookButtons) b.classList.toggle('is-active', key === id);
    note.textContent = id ? V2_PRESETS[id].note : 'Your own mix';
  };
  const setPreset = (id: V2PresetId): void => {
    const keepAudio = { voice: params.voice, music: params.music, subtitles: params.subtitles };
    Object.assign(params, V2_PRESETS[id].params, keepAudio);
    for (const s of V2_SLIDERS) paintSlider(s.key);
    for (const t of V2_TOGGLES) paintToggle(t.key);
    markPreset(id);
    opts.onParams(params);
  };

  for (const id of Object.keys(V2_PRESETS) as V2PresetId[]) {
    const b = el('button', 'chip', V2_PRESETS[id].label);
    b.type = 'button';
    b.title = V2_PRESETS[id].note;
    b.addEventListener('click', () => setPreset(id));
    lookButtons.set(id, b);
    looks.append(b);
  }

  const slider = (spec: (typeof V2_SLIDERS)[number]): HTMLElement => {
    const row = el('label', `slider slider--${spec.key}`);
    const head = el('span', 'slider-head');
    const value = el('span', 'slider-value');
    head.append(el('span', 'slider-label', spec.label), value);
    const input = el('input');
    input.type = 'range';
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.addEventListener('input', () => {
      params[spec.key] = Number(input.value);
      paintSlider(spec.key);
      markPreset(null);
      opts.onParams(params);
    });
    row.append(head, input);
    sliderInputs.set(spec.key, { input, value, format: spec.format });
    return row;
  };

  const sliders = el('div', 'sliders');
  for (const spec of V2_SLIDERS) if (spec.group === 'main') sliders.append(slider(spec));

  const toggles = el('div', 'toggles');
  for (const spec of V2_TOGGLES) {
    const b = el('button', 'chip chip--toggle', spec.label);
    b.type = 'button';
    b.title = spec.title;
    b.addEventListener('click', () => {
      params[spec.key] = !params[spec.key];
      paintToggle(spec.key);
      markPreset(null);
      opts.onParams(params);
    });
    toggleButtons.set(spec.key, b);
    toggles.append(b);
  }

  const extras = el('div', 'sliders sliders--extra');
  for (const spec of V2_SLIDERS) if (spec.group === 'extra') extras.append(slider(spec));

  for (const s of V2_SLIDERS) paintSlider(s.key);
  for (const t of V2_TOGGLES) paintToggle(t.key);

  const foot = el('p', 'drawer-foot');
  foot.append(
    el('kbd', undefined, 'H'), ' hide  ',
    el('kbd', undefined, 'P'), ' record  ',
    el('kbd', undefined, 'C'), ' controls  ',
    el('kbd', undefined, '1'), '–', el('kbd', undefined, '6'), ' cams  ',
    el('kbd', undefined, 'R'), ' reveal',
  );

  const act = el('div', 'act');
  const back = el('button', 'chip act-back', 'Flowers');
  back.type = 'button';
  back.title = 'Back to the spider lilies (Shift+R)';
  back.addEventListener('click', () => opts.onReveal(true));
  act.append(revealButton('reveal--drawer'), back);

  drawer.append(act, recordButton('record--drawer', 'Record Mode (P)'), looks, note, sliders, toggles, extras, foot);
  dock.append(toggle, drawer);

  const caption = el('p', 'caption');
  caption.append(el('span', 'caption-mark', 'V14'), ' Chiaroscuro');

  const hint = el('p', 'hint', 'Interface hidden. Press H to bring it back.');
  hint.setAttribute('role', 'status');
  const tip = el('p', 'tip', 'Drag to orbit · scroll to zoom · right-drag to pan');

  root.append(caption, dock, bar, tip, hint);

  const setControls = (next: boolean): void => {
    open = next;
    drawer.hidden = !open;
    dock.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setControls(!open));

  const setCamera = (id: CameraIdV2 | null): void => {
    for (const [key, b] of camButtons) {
      b.classList.toggle('is-active', key === id);
      if (key === id) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
  };

  const setHidden = (next: boolean, quiet = false): void => {
    hidden = next;
    document.body.classList.toggle('ui-hidden', hidden);
    window.clearTimeout(hintTimer);
    hint.classList.toggle('is-shown', hidden && !quiet);
    if (hidden) hintTimer = window.setTimeout(() => hint.classList.remove('is-shown'), 1700);
  };

  markPreset(opts.preset);
  setCamera(opts.camera);
  setControls(opts.open);

  return {
    setCamera,
    setPreset,
    sync(preset) {
      for (const sp of V2_SLIDERS) paintSlider(sp.key);
      for (const tg of V2_TOGGLES) paintToggle(tg.key);
      markPreset(preset);
    },
    setHidden,
    toggleHidden: () => setHidden(!hidden),
    toggleControls: () => {
      if (hidden) setHidden(false);
      setControls(!open);
    },
  };
}
