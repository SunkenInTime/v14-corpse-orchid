import * as THREE from 'three';
import './styles.css';
import { DEFAULT_PRESET, LOOK_PRESETS, type LookParams, type LookPresetId } from './look/params.ts';
import { applyLookParams, createSharedUniforms } from './look/sharedUniforms.ts';
import { createAtmosphere } from './scene/atmosphere.ts';
import { createCameraPresets, type CameraPresetId } from './scene/cameraPresets.ts';
import { CameraRig } from './scene/cameraRig.ts';
import { createFigure } from './scene/figure.ts';
import { createLilyField } from './scene/lilyField.ts';
import { createWorld } from './scene/world.ts';
import { createPanel } from './ui/panel.ts';

/**
 * Address-bar switches, mostly for capturing stills:
 *   ?cam=pov|bolt|lily|monument|figure   start on a camera
 *   ?figure=0                     start without the stranger (and his light)
 *   ?look=clearing|seepage|blazing
 *   ?crimson=0.8 (any look value)  override one control
 *   ?ui=0                         start with the interface hidden
 *   ?t=12.5                       freeze time at that many seconds
 *   ?quality=low                  start with the thinned-out lily carpet
 *   ?stats=1                      show frame rate and render scale in the tab title
 *   ?hide=lilies,steel,floor,atmosphere,figure   leave layers out (for profiling)
 */
const query = new URLSearchParams(window.location.search);

function start(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene');
  const uiRoot = document.querySelector<HTMLElement>('#ui');
  if (!canvas || !uiRoot) return;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch {
    const msg = document.createElement('p');
    msg.className = 'fallback';
    msg.textContent = 'This scene needs WebGL2, which this browser or device is not offering.';
    document.body.append(msg);
    return;
  }
  // The shaders paint final display colour themselves: no tone mapping, no conversion on the way out.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0xf4f6f5, 1);
  renderer.debug.checkShaderErrors = import.meta.env.DEV;

  const lookId = (query.get('look') ?? DEFAULT_PRESET) as LookPresetId;
  const startLook: LookPresetId = lookId in LOOK_PRESETS ? lookId : DEFAULT_PRESET;
  const params: LookParams = { ...LOOK_PRESETS[startLook].params };
  // Any look value can be set from the address bar too, e.g. ?crimson=0.8
  let overridden = false;
  for (const key of Object.keys(params) as Array<keyof LookParams>) {
    const v = Number(query.get(key) ?? NaN);
    if (Number.isFinite(v)) {
      params[key] = v;
      overridden = true;
    }
  }
  const shared = createSharedUniforms(params);

  const scene = new THREE.Scene();
  const atmosphere = createAtmosphere(shared);
  const lilies = createLilyField(shared);
  const world = createWorld(shared);
  const figure = createFigure(shared);
  figure.ready.catch((err) => console.error('[v14] figure load failed:', err));
  (window as unknown as { __v14Ready?: Promise<void> }).__v14Ready = figure.ready;
  let figureOn = query.get('figure') !== '0' && query.get('arima') !== '0';
  figure.setVisible(figureOn);
  scene.add(atmosphere.group, world, lilies.group, figure.group);
  // ?hide=lilies,steel,atmosphere,floor  (profiling: drop whole layers)
  for (const name of (query.get('hide') ?? '').split(',').filter(Boolean)) {
    const node = scene.getObjectByName(name);
    if (node === figure.group) figure.setVisible((figureOn = false));
    else if (node) node.visible = false;
  }

  const presets = createCameraPresets();
  const camParam = query.get('cam') === 'arima' ? 'figure' : query.get('cam');
  const startCam = presets.find((p) => p.id === camParam) ?? presets[0];
  const rig = new CameraRig(canvas, startCam.pose);
  rig.goTo(startCam.pose, { parallax: startCam.parallax, immediate: true });

  const panel = createPanel({
    root: uiRoot,
    params,
    lookPreset: overridden ? null : startLook,
    cameraPresets: presets,
    camera: startCam.id,
    figure: figureOn,
    onFigure: (on) => figure.setVisible((figureOn = on)),
    onParams: (p) => applyLookParams(shared, p),
    onCamera: (id) => selectCamera(id),
  });
  if (query.get('ui') === '0') panel.setHidden(true, true);

  function selectCamera(id: CameraPresetId): void {
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    rig.goTo(preset.pose, { parallax: preset.parallax });
    panel.setCamera(id);
  }
  rig.onUserMove = () => panel.setCamera(null);

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    const key = e.key.toLowerCase();
    if (key === 'h') panel.toggleHidden();
    else if (key === 'c') panel.toggleControls();
    else {
      const preset = presets.find((p) => p.key === key);
      if (preset) selectCamera(preset.id);
    }
  });

  // ---------------------------------------------------------------- sizing
  // Resolution follows the frame rate: sharp where the machine can afford it, smooth where it cannot.
  const maxRatio = Math.min(window.devicePixelRatio || 1, 2);
  const minRatio = Math.min(maxRatio, 0.7);
  let ratio = maxRatio;
  let thinned = query.get('quality') === 'low';
  lilies.setThinned(thinned);

  function resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(shared.uResolution.value);
    rig.setAspect(w / Math.max(1, h));
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------------------------------------------------------------- frame loop
  const frozen = query.has('t') ? Number(query.get('t')) : null;
  let last = performance.now();
  let time = 0;
  let slow = 0;
  let fast = 0;
  let settled = 0;
  const showStats = query.get('stats') === '1';
  let statFrames = 0;
  let statTime = 0;

  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    time = frozen ?? time + dt;

    if (++settled > 45 && document.visibilityState === 'visible') {
      slow = dt > 1 / 38 ? slow + 1 : Math.max(0, slow - 2);
      fast = dt < 1 / 56 ? fast + 1 : 0;
      if (slow > 24 && ratio > minRatio) {
        ratio = Math.max(minRatio, ratio * 0.85);
        slow = fast = settled = 0;
        resize();
      } else if (slow > 24 && !thinned) {
        // Already at the lowest resolution: draw fewer flowers rather than stutter.
        thinned = true;
        lilies.setThinned(true);
        slow = fast = settled = 0;
      } else if (fast > 240 && ratio < maxRatio) {
        ratio = Math.min(maxRatio, ratio * 1.1);
        slow = fast = settled = 0;
        resize();
      }
    }

    if (showStats) {
      statFrames++;
      statTime += dt;
      if (statTime >= 1) {
        const r = renderer.info.render;
        document.title = `${Math.round(statFrames / statTime)} fps · ${ratio.toFixed(2)}x${thinned ? ' · thinned' : ''} · ${r.calls} draws · ${(r.triangles / 1e6).toFixed(2)}M tris`;
        statFrames = statTime = 0;
      }
    }

    shared.uTime.value = time;
    rig.update(dt, time);
    atmosphere.update(rig.camera, time);
    renderer.render(scene, rig.camera);
  });

  if (import.meta.env.DEV) {
    console.info(
      `[v14] ${lilies.instances} lily instances, ${(lilies.triangles / 1e6).toFixed(2)}M lily triangles per frame`,
    );
  }
}

start();
