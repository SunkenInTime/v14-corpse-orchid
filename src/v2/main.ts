import * as THREE from 'three';
import './styles.css';
import { CameraRig, poseFromEye } from '../scene/cameraRig.ts';
import { createAtmosphereV2 } from './atmosphereV2.ts';
import { createCameraPresetsV2, type CameraIdV2 } from './camerasV2.ts';
import { createCorpseFieldV2 } from './corpseFieldV2.ts';
import { createFigureV2 } from './figureV2.ts';
import { createLightRig } from './lightRig.ts';
import { createLilyFieldV2 } from './lilyFieldV2.ts';
import { createPanelV2 } from './panelV2.ts';
import { DEFAULT_V2_PRESET, V2_PRESETS, V2_SLIDERS, V2_TOGGLES, type V2Params, type V2PresetId } from './params.ts';
import { createLensPass } from './postPass.ts';
import { BEATS, DEFAULT_CUES, createRevealV2, type BeatId, type CueMap } from './revealV2.ts';
import { createSubtitlesV2 } from './subtitlesV2.ts';
import { applyV2Params, createV2Uniforms, type ScoreDrive } from './uniformsV2.ts';
import { createVoiceTrackV2 } from './voiceV2.ts';
import { createWorldV2 } from './worldV2.ts';

/**
 * Address-bar switches:
 *   ?preset=well|spotlight|crimsonfg|screentone|adaptive|classic|death   start on a look (death = "Corpse Orchid")
 *   ?cam=pov|arima|lily|monument|pillar|death|feet                 start on a camera
 *   ?reality=1 &blood=0.85        what the flowers were, and how red it is
 *   ?reveal=1                     play the locked-camera transition once the page is ready; &loop=1 keeps replaying it
 *   ?slow=0.1                     its playback speed
 *   ?beat=swell|close|darkHold|crimsonPeak|whiteoutReveal|bleed|inkSettle
 *                                 hold the transition still on a named beat (&at=0.3: that many seconds past it)
 *   ?score=12.6                   hold it still at a time on its own clock
 *   ?cues=close:3.1,bleed:13      move beats (seconds), as a voice track's timestamps will
 *   ?dark=0.9 &beam=1 &red=0.5 &essence=0 &bloom=1 &screentone=0.5 &crimson=0.6 &halo=1 &wind=1.6 &fps=12
 *   ?adaptive=1 &step9=1 &twos=1 &stagger=1 &arima=0 &gouache=0    set one switch
 *   ?eye=x,y,z&look=x,y,z&fov=40  start on a camera of your own
 *   ?fog=0.5                      haze density (1 = designed look)
 *   ?ui=0                         start with the interface hidden
 *   ?t=12.5                       freeze time at that many seconds
 *   ?quality=low                  start with the thinned-out lily carpet
 *   ?stats=1                      frame rate, render scale and eye exposure in the tab title
 *   ?hide=lilies,steel,floor,atmosphere,figure   leave layers out (for profiling)
 */
const query = new URLSearchParams(window.location.search);

function start(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene');
  const uiRoot = document.querySelector<HTMLElement>('#ui');
  if (!canvas || !uiRoot) return;

  let renderer: THREE.WebGLRenderer;
  try {
    // no canvas antialiasing: the scene is multisampled in its own float target
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  } catch {
    const msg = document.createElement('p');
    msg.className = 'fallback';
    msg.textContent = 'This scene needs WebGL2, which this browser or device is not offering.';
    document.body.append(msg);
    return;
  }
  // Surfaces write scene light; the lens pass writes the display colour itself.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.debug.checkShaderErrors = import.meta.env.DEV || query.has('debug');

  // ---------------------------------------------------------------- look
  const presetParam = query.get('preset') as V2PresetId | null;
  const startPreset: V2PresetId = presetParam && presetParam in V2_PRESETS ? presetParam : DEFAULT_V2_PRESET;
  const params: V2Params = { ...V2_PRESETS[startPreset].params };
  let overridden = false;
  for (const spec of V2_SLIDERS) {
    for (const name of spec.query) {
      const raw = query.get(name);
      const v = raw === null || raw === '' ? NaN : Number(raw);
      if (Number.isFinite(v)) {
        params[spec.key] = Math.min(spec.max, Math.max(spec.min, v));
        overridden = true;
      }
    }
  }
  for (const spec of V2_TOGGLES) {
    for (const name of spec.query) {
      const raw = query.get(name);
      if (raw !== null) {
        params[spec.key] = raw !== '0' && raw !== 'false';
        overridden = true;
      }
    }
  }

  const u = createV2Uniforms(params);
  const fog = Number(query.get('fog') ?? NaN);
  if (Number.isFinite(fog)) u.uFog.value = Math.min(2, Math.max(0, fog));
  const rig = createLightRig(u);
  const lens = createLensPass(u);

  const scene = new THREE.Scene();
  const atmosphere = createAtmosphereV2(u);
  const lilies = createLilyFieldV2(u, rig);
  const world = createWorldV2(u, rig);
  const figure = createFigureV2(u, rig);
  figure.ready.catch((err) => console.error('[v14] figure load failed:', err));
  const corpses = createCorpseFieldV2(u, rig);
  scene.add(atmosphere, world.group, lilies.group, corpses.group, figure.group);
  // the real dead arrive like his sculpt does; once they are in, the heap is drawn from above for its crevice ink
  const corpsesReady = corpses.ready.then(() => {
    corpses.bake(renderer, scene);
    rig.markPlanDirty();
    if (import.meta.env.DEV) {
      console.info(
        `[v14] corpse sea: ${corpses.bodies} ragdolls (+${corpses.farBodies} laid out beyond them), ${corpses.severedLimbs} severed limbs, ${corpses.masks} masks, ${corpses.pools} pools, ${corpses.strips} strips, ${(corpses.triangles / 1e6).toFixed(2)}M triangles`,
      );
    }
  });
  corpsesReady.catch((err) => console.error('[v14] corpse pile load failed:', err));

  let lastCrimson = NaN;
  let lastVoid = NaN;
  let lastStain = NaN;
  /** What the transition's score is holding on its own (the void, the ember, the stain, the blood gate), if anything. */
  let scoreDrive: ScoreDrive | null = null;
  const applyParams = (): void => {
    applyV2Params(u, params, scoreDrive);
    lens.apply(params);
    figure.setVisible(params.arima);
    // only what a state can show is drawn: no bodies in the delusion, no carpet and no columns in the void
    corpses.setState(params.reality, u.uVoid.value);
    lilies.setStragglersOnly(params.reality >= 0.999);
    world.setSteelVisible(u.uVoid.value < 0.999);
    // the plan map holds where the red is: the planted crimson, and the tide staining the rest
    if (params.crimson !== lastCrimson || u.uVoid.value !== lastVoid || u.uStainFront.value !== lastStain) {
      lastCrimson = params.crimson;
      lastVoid = u.uVoid.value;
      lastStain = u.uStainFront.value;
      rig.markPlanDirty();
    }
  };
  applyParams();

  for (const name of (query.get('hide') ?? '').split(',').filter(Boolean)) {
    const node = scene.getObjectByName(name);
    if (node) node.visible = false;
  }

  // ---------------------------------------------------------------- camera + interface
  const presets = createCameraPresetsV2();
  const camParam = query.get('cam') === 'figure' ? 'arima' : query.get('cam');
  const startCam = presets.find((p) => p.id === camParam) ?? presets[0];
  const vec = (name: string): THREE.Vector3 | null => {
    const n = (query.get(name) ?? '').split(',').map(Number);
    return n.length === 3 && n.every(Number.isFinite) ? new THREE.Vector3(n[0], n[1], n[2]) : null;
  };
  const eye = vec('eye');
  const look = vec('look');
  const custom = eye && look ? poseFromEye(eye, look, Number(query.get('fov')) || 40) : null;
  const cameraRig = new CameraRig(canvas, custom ?? startCam.pose);
  cameraRig.goTo(custom ?? startCam.pose, { parallax: custom ? false : startCam.parallax, immediate: true });

  const panel = createPanelV2({
    root: uiRoot,
    params,
    preset: overridden ? null : startPreset,
    cameraPresets: presets,
    camera: custom ? null : startCam.id,
    open: window.innerWidth >= 900,
    onParams: () => {
      // (cancel lets go of what the score was holding if the Reality it belonged to was moved)
      if (!params.voice) voice.stopVoice();
      if (!params.music) voice.stopMusic(300);
      const wasPlaying = reveal.playing;
      reveal.cancel();
      // If dragging a slider cancelled an active reveal, gently fade audio out
      if (wasPlaying && !reveal.playing) {
        voice.stop(400);
        subLinger = null;
        subtitles.clear();
      }
      applyParams();
    },
    onCamera: (id) => selectCamera(id),
    onReveal: (rewind) => triggerReveal(rewind),
    onRecord: () => enterRecordMode(),
  });
  if (query.get('ui') === '0' || query.get('record') === '1') panel.setHidden(true, true);

  /** The look the params are exactly on, if any (so the drawer can light its chip). */
  const lookOf = (): V2PresetId | null =>
    (Object.keys(V2_PRESETS) as V2PresetId[]).find((id) => {
      const p = V2_PRESETS[id].params;
      return (Object.keys(p) as Array<keyof V2Params>).every(
        (k) => k === 'voice' || k === 'music' || k === 'subtitles' || p[k] === params[k],
      );
    }) ?? null;

  const reveal = createRevealV2({
    params,
    u,
    lens,
    cameraRig,
    lockCamera: Boolean(custom),
    apply: (drive) => {
      scoreDrive = drive;
      applyParams();
      panel.sync(lookOf());
    },
    loop: query.get('loop') === '1',
    speed: Math.min(4, Math.max(0.02, Number(query.get('slow')) || 1)),
  });

  // ?cues=close:3.1,bleed:13 moves beats; ?beat= / ?score= hold the transition still for a look or a capture
  const cueParam: Partial<CueMap> = {};
  for (const pair of (query.get('cues') ?? '').split(',')) {
    const [name, value] = pair.split(':');
    if ((BEATS as readonly string[]).includes(name) && Number.isFinite(Number(value))) cueParam[name as BeatId] = Number(value);
  }
  const hasCustomCues = Object.keys(cueParam).length > 0;
  if (hasCustomCues) reveal.setCueMap(cueParam);
  const voice = createVoiceTrackV2(reveal, cueParam);
  const subtitles = createSubtitlesV2();

  let subUsingVoice = true;
  let subLinger: number | null = null;
  let wasForward = false;
  let recordTimer = 0;

  function clearRecordTimer(): void {
    if (recordTimer) {
      window.clearTimeout(recordTimer);
      recordTimer = 0;
    }
  }

  function triggerReveal(rewind: boolean): void {
    clearRecordTimer();
    subLinger = null;
    if (rewind) {
      voice.stop(450);
      subtitles.clear();
      reveal.rewind();
      return;
    }
    const startingForward = !reveal.playing && !reveal.frozen && params.reality <= 0.5;
    if (startingForward && (params.voice || params.music)) {
      subUsingVoice = params.voice && !hasCustomCues;
      voice.play({ useVoice: params.voice, useMusic: params.music });
      return;
    }
    voice.stop(550);
    subtitles.clear();
    if (!hasCustomCues) reveal.setCueMap(DEFAULT_CUES);
    subUsingVoice = false;
    reveal.start();
  }

  /**
   * Record Mode: keeps 100% of current settings (9fps Arima, Adaptive Exposure, sliders, toggles),
   * hides all UI chrome and cursor with zero toast, resets cleanly to Flowers if needed, and starts
   * the full synced Reveal Death cut after a 0.75 s clean lead-in beat. Press Esc or H to exit.
   */
  function enterRecordMode(): void {
    clearRecordTimer();
    panel.setHidden(true, true);
    if (reveal.playing || reveal.frozen || params.reality > 0.05) {
      voice.stop(250);
      subtitles.clear();
      reveal.rewind();
    }
    recordTimer = window.setTimeout(() => {
      recordTimer = 0;
      triggerReveal(false);
    }, 750);
  }

  function selectCamera(id: CameraIdV2): void {
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    reveal.releaseCamera();
    cameraRig.goTo(preset.pose, { parallax: preset.parallax });
    panel.setCamera(id);
  }
  cameraRig.onUserMove = () => {
    reveal.releaseCamera();
    panel.setCamera(null);
  };

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    const key = e.key.toLowerCase();
    if (key === 'escape') {
      clearRecordTimer();
      panel.setHidden(false, true);
    } else if (key === 'h') {
      clearRecordTimer();
      panel.toggleHidden();
    } else if (key === 'p') {
      enterRecordMode();
    } else if (key === 'c') panel.toggleControls();
    else if (key === 'r') {
      triggerReveal(e.shiftKey);
    } else {
      const preset = presets.find((p) => p.key === key);
      if (preset) selectCamera(preset.id);
    }
  });

  // ---------------------------------------------------------------- sizing
  // Resolution follows the frame rate: sharp where the machine can afford it, smooth where it cannot.
  const maxRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  const minRatio = Math.min(maxRatio, 0.6);
  let ratio = maxRatio;
  let thinned = query.get('quality') === 'low';
  lilies.setThinned(thinned);

  function resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(u.uResolution.value);
    lens.setSize(u.uResolution.value.x, u.uResolution.value.y);
    corpses.setSize(u.uResolution.value.x, u.uResolution.value.y);
    cameraRig.setAspect(w / Math.max(1, h));
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------------------------------------------------------------- frame loop
  const frozen = query.has('t') ? Number(query.get('t')) : null;
  let last = performance.now();
  let time = 0;
  let windTime = 0;
  let slow = 0;
  let fast = 0;
  let settled = 0;
  let frames = 0;
  const showStats = query.get('stats') === '1';
  let statFrames = 0;
  let statTime = 0;
  /** Resolves three frames from now: long enough for the light maps and anything just added to have been drawn. */
  const waiting: Array<{ at: number; done: () => void }> = [];
  const threeFrames = (): Promise<void> => new Promise<void>((done) => waiting.push({ at: frames + 3, done }));

  /** The light maps, the heap's mirror and the scene itself, into the lens's target (not yet on screen). */
  const drawWorld = (): void => {
    rig.update(renderer, scene);
    corpses.renderMirror(renderer, scene, cameraRig.camera);
    renderer.setRenderTarget(lens.sceneTarget);
    renderer.clear();
    renderer.render(scene, cameraRig.camera);
  };

  /**
   * Draw the dead once, unseen, before anyone asks for them. Otherwise the first frame of the
   * transition is the first time they are drawn at all, and it takes about a second (measured:
   * 0.7 to 1.1 s against a normal 0.1 s frame on this box), frozen under the first words of the
   * narration, after which the score jumps to catch the voice up.
   */
  const warmTheDead = (): void => {
    if (params.reality > 0) return;
    const keep = params.reality;
    for (const reality of [1, 0.4]) {
      params.reality = reality;
      rig.markPlanDirty();
      applyParams();
      drawWorld();
    }
    params.reality = keep;
    applyParams();
    rig.markPlanDirty();
  };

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
        thinned = true;
        lilies.setThinned(true);
        slow = fast = settled = 0;
      } else if (fast > 240 && ratio < maxRatio) {
        ratio = Math.min(maxRatio, ratio * 1.1);
        slow = fast = settled = 0;
        resize();
      }
    }

    u.uTime.value = time;
    // the transition directs the light, the eye, the flowers' wind (which it slows and holds) and, until the viewer takes it, the camera
    voice.sync();
    const isForwardNow = (reveal.playing || reveal.frozen) && reveal.beat !== null;
    if (wasForward && !reveal.playing && !reveal.frozen && params.reality > 0.9) {
      // Let the final "...death." subtitle linger cleanly into the instrumental climax
      subLinger = reveal.time;
    }
    wasForward = isForwardNow;
    reveal.update(dt);
    let subTime: number | null = null;
    if ((reveal.playing || reveal.frozen) && reveal.beat !== null) {
      subTime = reveal.time;
      subLinger = null;
    } else if (subLinger !== null) {
      subLinger += dt;
      if (subLinger <= reveal.cues.inkSettle + 3.0) subTime = subLinger;
      else subLinger = null;
    }
    subtitles.update({
      enabled: params.subtitles,
      time: subTime,
      usingVoice: subUsingVoice,
      cues: reveal.cues,
      voidAmt: u.uVoid.value,
    });
    windTime = frozen ?? windTime + dt * reveal.windRate;
    u.uWindTime.value = windTime;
    u.uWind.value = params.wind * reveal.windScale;
    u.uLilyStep.value.x = params.wind2s || reveal.forceTwos ? 1 : 0;
    // Arima alone can be held on nines: his coat and the gap line step, the world flows
    u.uFigTime.value = params.step9 ? Math.floor(time * 9) / 9 : time;
    cameraRig.update(dt, time);

    drawWorld();
    const draws = renderer.info.render.calls;
    const tris = renderer.info.render.triangles;
    lens.render(renderer, cameraRig.camera, dt);

    frames++;
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (frames >= waiting[i].at) waiting.splice(i, 1)[0].done();
    }

    if (showStats) {
      statFrames++;
      statTime += dt;
      if (statTime >= 1) {
        const eye = params.adaptive ? ` · eye ${lens.readExposure(renderer).exposure.toFixed(2)}x` : '';
        document.title = `${Math.round(statFrames / statTime)} fps · ${ratio.toFixed(2)}x${thinned ? ' · thinned' : ''}${eye} · ${draws} draws · ${(tris / 1e6).toFixed(2)}M tris`;
        statFrames = statTime = 0;
      }
    }
  });

  // capture tools wait on this: his sculpt and the ragdoll pile are in, the heap's height maps
  // are baked, and the light maps have been drawn with all of it
  const w = window as unknown as { __v14Ready?: Promise<void>; __v2?: unknown };
  const beatParam = query.get('beat');
  const scoreParam = query.has('score') ? Number(query.get('score')) : NaN;
  const hold = (): Promise<void> | void => {
    if (beatParam && (BEATS as readonly string[]).includes(beatParam)) {
      reveal.freezeAt(beatParam as BeatId, query.has('at') ? Number(query.get('at')) || 0 : undefined);
    } else if (Number.isFinite(scoreParam)) {
      reveal.freezeAtTime(scoreParam);
    } else return;
    // the frame before the bleach (for the afterimage), the frame itself, and the light maps redrawn for it
    return threeFrames().then(threeFrames);
  };
  w.__v14Ready = Promise.all([figure.ready, corpsesReady]).then(threeFrames).then(warmTheDead).then(threeFrames).then(hold);
  // for looking at one beat of the reveal on its own: ?wilt=1 the overripe field, ?sway=0 the hand before its last sway
  const inspect = (name: string): number | null => (query.has(name) ? Number(query.get(name)) : null);
  if (inspect('wilt') !== null) u.uWilt.value = Math.min(1, Math.max(0, inspect('wilt') ?? 0));
  if (inspect('sway') !== null) u.uLastSway.value = Math.min(1, Math.max(0, inspect('sway') ?? 1));
  if (query.get('record') === '1') void w.__v14Ready.then(() => enterRecordMode());
  else if (query.get('reveal') === '1' || query.get('loop') === '1') void w.__v14Ready.then(() => window.setTimeout(() => triggerReveal(false), 900));
  w.__v2 = { params, u, rig, lens, renderer, apply: applyParams, camera: cameraRig.camera, cameraRig, lilies, corpses, reveal, voice, subtitles, enterRecordMode };

  if (import.meta.env.DEV) {
    console.info(`[v14] chiaroscuro: ${lilies.instances} lily instances (${lilies.stragglers} stay as corpse orchids), ${(lilies.triangles / 1e6).toFixed(2)}M lily triangles`);
  }
}

start();
