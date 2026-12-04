import { LOOK_PRESETS, SLIDERS, type LookKey, type LookParams, type LookPresetId } from '../look/params.ts';
import type { CameraPreset, CameraPresetId } from '../scene/cameraPresets.ts';

export interface PanelOptions {
  root: HTMLElement;
  params: LookParams;
  lookPreset: LookPresetId | null;
  cameraPresets: ReadonlyArray<CameraPreset>;
  camera: CameraPresetId | null;
  /** The stranger and his light are in the scene. */
  figure: boolean;
  onFigure(visible: boolean): void;
  onParams(params: LookParams): void;
  onCamera(id: CameraPresetId): void;
}

export interface Panel {
  /** Highlight a camera preset, or none once the user has taken the camera. */
  setCamera(id: CameraPresetId | null): void;
  setLook(id: LookPresetId): void;
  /** `quiet` skips the on-screen reminder, for views that start hidden to be captured. */
  setHidden(hidden: boolean, quiet?: boolean): void;
  toggleHidden(): void;
  toggleControls(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The whole interface: a camera strip, and a look-dev drawer that stays out of the way. */
export function createPanel(opts: PanelOptions): Panel {
  const { root, params } = opts;
  let hidden = false;
  let open = false;
  let hintTimer = 0;

  // ---------------------------------------------------------------- camera strip
  const cams = el('nav', 'cams');
  cams.setAttribute('aria-label', 'Camera');
  const camButtons = new Map<CameraPresetId, HTMLButtonElement>();
  for (const preset of opts.cameraPresets) {
    const b = el('button', 'chip', preset.label);
    b.type = 'button';
    b.title = `${preset.label} (${preset.key})`;
    b.addEventListener('click', () => opts.onCamera(preset.id));
    camButtons.set(preset.id, b);
    cams.append(b);
  }

  // ---------------------------------------------------------------- look-dev drawer
  const dock = el('aside', 'dock');
  const toggle = el('button', 'dock-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'look-drawer');
  toggle.append(el('span', 'dock-toggle-glyph'), el('span', undefined, 'Controls'));

  const drawer = el('div', 'drawer');
  drawer.id = 'look-drawer';
  drawer.hidden = true;

  const looks = el('div', 'looks');
  const lookButtons = new Map<LookPresetId, HTMLButtonElement>();
  const sliderInputs = new Map<LookKey, { input: HTMLInputElement; value: HTMLElement }>();

  const paintSlider = (key: LookKey): void => {
    const s = sliderInputs.get(key);
    if (!s) return;
    const v = params[key];
    s.input.value = String(v);
    s.value.textContent = v.toFixed(2);
    const min = Number(s.input.min);
    const max = Number(s.input.max);
    s.input.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
  };

  const markLook = (id: LookPresetId | null): void => {
    for (const [key, b] of lookButtons) b.classList.toggle('is-active', key === id);
  };

  const setLook = (id: LookPresetId): void => {
    Object.assign(params, LOOK_PRESETS[id].params);
    for (const s of SLIDERS) paintSlider(s.key);
    markLook(id);
    opts.onParams(params);
  };

  for (const id of Object.keys(LOOK_PRESETS) as LookPresetId[]) {
    const b = el('button', 'chip', LOOK_PRESETS[id].label);
    b.type = 'button';
    b.addEventListener('click', () => setLook(id));
    lookButtons.set(id, b);
    looks.append(b);
  }

  // Kishou Arima: in or out of the clearing, with his shaft of light and its pool.
  const figureChip = el('button', 'chip', 'Arima');
  figureChip.type = 'button';
  figureChip.title = 'Show or hide Kishou Arima and the light on him';
  const paintFigure = (on: boolean): void => {
    figureChip.classList.toggle('is-active', on);
    figureChip.setAttribute('aria-pressed', String(on));
  };
  let figureOn = opts.figure;
  paintFigure(figureOn);
  figureChip.addEventListener('click', () => {
    figureOn = !figureOn;
    paintFigure(figureOn);
    opts.onFigure(figureOn);
  });
  const figureRow = el('div', 'looks');
  figureRow.append(figureChip);

  const sliders = el('div', 'sliders');
  for (const spec of SLIDERS) {
    const row = el('label', spec.key === 'crimson' ? 'slider slider--crimson' : 'slider');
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
      markLook(null);
      opts.onParams(params);
    });
    row.append(head, input);
    sliders.append(row);
    // Crimson Bloom leads the drawer: the field's story, set apart from the look-dev dials.
    if (spec.key === 'crimson') sliders.append(el('hr', 'slider-rule'));
    sliderInputs.set(spec.key, { input, value });
    paintSlider(spec.key);
  }

  const foot = el('p', 'drawer-foot');
  foot.append(
    el('kbd', undefined, 'H'),
    ' hide  ',
    el('kbd', undefined, 'C'),
    ' controls  ',
    el('kbd', undefined, '1'),
    '–',
    el('kbd', undefined, '5'),
    ' cameras',
  );

  drawer.append(looks, figureRow, sliders, foot);
  dock.append(toggle, drawer);

  const caption = el('p', 'caption');
  caption.append(el('span', 'caption-mark', 'V14'), ' Underground clearing');

  const hint = el('p', 'hint', 'Interface hidden. Press H to bring it back.');
  hint.setAttribute('role', 'status');

  const tip = el('p', 'tip', 'Drag to orbit · scroll to zoom · right-drag to pan');

  root.append(caption, dock, cams, tip, hint);

  const setControls = (next: boolean): void => {
    open = next;
    drawer.hidden = !open;
    dock.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setControls(!open));

  const setCamera = (id: CameraPresetId | null): void => {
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
    // The reminder leaves by itself, so a screen recording is clean a moment after pressing H.
    if (hidden) hintTimer = window.setTimeout(() => hint.classList.remove('is-shown'), 1700);
  };

  markLook(opts.lookPreset);
  setCamera(opts.camera);

  return {
    setCamera,
    setLook,
    setHidden,
    toggleHidden: () => setHidden(!hidden),
    toggleControls: () => {
      if (hidden) setHidden(false);
      setControls(!open);
    },
  };
}
