/**
 * The locked-camera transition: "In the dark the flowers burn, in the light they bleed."
 *
 * It is a SCORE: a pure function of one clock, laid over seven named beats, so it can be slaved
 * to a voice track without touching a shader. The light, the eye, the wind and the camera are all
 * read off that clock. The camera is one unbroken shot from where Kaneki stands (camerasV2.ts);
 * the viewer can take it at any moment by dragging or scrolling, and the rest of the score plays on.
 *
 *   swell           a last inhale of light; a red tide leaves Arima's boots ahead of the bodies; the wind eases
 *   close           the cavern closes in on an accelerating curve; the stained field is left burning
 *   darkHold        near black. The far and middle of the field half-emerge by ember light
 *   crimsonPeak     peak scarlet, the wind dead, the eye dilated. Then nothing moves at all
 *   whiteoutReveal  the bleach: bare inked paper in a tenth of a second, the columns rubbed out
 *                   inside it, the red put out. Then the eye clamps and the page develops:
 *                   line, then screentone, then red
 *   bleed           in flat daylight the bodies come up through the near field on twos, the
 *                   flowers drain and shed over them, and the blood finds its colour
 *   inkSettle       the light is "Corpse Orchid". The last petals at the viewer's feet finish after it
 *
 * The beats are elastic: move a cue and the segments either side of it stretch. The whiteout
 * transient (1.3 s from `whiteoutReveal`) is in real seconds and never stretches.
 *
 * R plays it; R again in Death blooms back to the flowers; Shift+R snaps back to the flowers.
 */
import type { CameraPose, CameraRig } from '../scene/cameraRig.ts';
import { deathPose, lerpCameraPose, revealCameraAt } from './camerasV2.ts';
import { WAVE, realityOfFront } from './corpseMoundMath.ts';
import { V2_PRESETS, type V2Params } from './params.ts';
import type { LensPass } from './postPass.ts';
import type { ScoreDrive, V2Uniforms } from './uniformsV2.ts';

export const BEATS = ['swell', 'close', 'darkHold', 'crimsonPeak', 'whiteoutReveal', 'bleed', 'inkSettle'] as const;
export type BeatId = (typeof BEATS)[number];
/** Seconds on the score's clock (the audio clock, once there is a voice track) at which each beat lands. */
export type CueMap = Record<BeatId, number>;

/** The silent cut: continuous, fluid arc with zero dead pauses and zero jump-cuts. */
export const DEFAULT_CUES: Readonly<CueMap> = {
  swell: 0.0,
  close: 1.8,
  darkHold: 4.2,
  crimsonPeak: 5.8,
  whiteoutReveal: 7.8,
  bleed: 9.8,
  inkSettle: 11.8,
};

/**
 * Where `?beat=` stops, in seconds past the beat.
 */
export const BEAT_STOPS: Readonly<CueMap> = {
  swell: 0,
  close: 0,
  darkHold: 0,
  crimsonPeak: 0,
  whiteoutReveal: 0,
  bleed: 0.4,
  inkSettle: 0,
};

/** After `inkSettle` the body front runs on at this speed until the last petal at the viewer's feet is gone. */
const TAIL_SPEED = 3.6;
const TAIL_FRONT = 31.5;
/** How much blood lies in the heap at the end: the share of the field that counts as "where a red lily stood". */
export const SETTLE_CRIMSON = 0.62;

const DURATION_REV = 4.6;
/** How long the camera takes to come back in the reverse. */
const REV_CAMERA = 3.2;

export interface ScoreFrame extends ScoreDrive {
  dark: number;
  beam: number;
  bloom: number;
  redShadow: number;
  crimson: number;
  screentone: number;
  halo: number;
  /** Exposure on top of everything: the eye lags the room, then is caught dilated by the bleach. */
  ev: number;
  /** The cold negative of the burning field, hanging over the heap after the bleach. */
  burnNeg: number;
  /** Where the bodies have reached, in wave-field units. */
  bodyFront: number;
  windScale: number;
  windRate: number;
  wilt: number;
}

export interface RevealV2 {
  /** R: play Flowers -> Death, or Death -> Flowers if already there. */
  start(): void;
  /** Shift+R: snap back to Flowers in the current view. */
  rewind(): void;
  /** The viewer took a dial: the score stops where it is and hands the picture over. */
  cancel(): void;
  /** The viewer grabbed the camera (drag/scroll): stop driving the camera while the score keeps playing. */
  releaseCamera(): void;
  /** Once a frame. */
  update(dt: number): void;
  /**
   * Replace any of the beat times (seconds on the score's clock). They are kept in order, and
   * `bleed` is kept clear of the whiteout transient. Returns the cue map now in force.
   */
  setCueMap(cues: Partial<CueMap>): CueMap;
  /**
   * Slave the score to an audio clock: pass the track's current time, as often as it is known
   * (every frame, or only on `timeupdate`: between calls the score runs on at real speed).
   * The first call starts the forward score from the flowers. `null` lets go of the clock.
   */
  syncToAudio(timeSeconds: number | null): void;
  /** Hold the score still on a beat (plus `offset` seconds; default: that beat's inspection stop). */
  freezeAt(beat: BeatId, offset?: number): void;
  /** Hold the score still at a time on its clock. */
  freezeAtTime(seconds: number): void;
  /** Called as the forward score crosses each beat, with the score time it crossed at. */
  onBeat: ((beat: BeatId, time: number) => void) | null;
  readonly cues: Readonly<CueMap>;
  /** The beat the score is in, or null when it is not on the forward score. */
  readonly beat: BeatId | null;
  /** The forward score has run its whole length at this time on its clock. */
  readonly duration: number;
  readonly playing: boolean;
  readonly frozen: boolean;
  readonly time: number;
  readonly windScale: number;
  readonly windRate: number;
  readonly forceTwos: boolean;
}

export interface RevealDeps {
  params: V2Params;
  u: V2Uniforms;
  lens: LensPass;
  cameraRig?: CameraRig;
  /** True when the page was opened with an explicit ?eye=&look= URL (keep camera fixed there). */
  lockCamera?: boolean;
  /** Write the params to the scene, with what the score drives on its own (null: follow the Reality slider). */
  apply(drive: ScoreDrive | null): void;
  loop: boolean;
  speed: number;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
/** Progress through [a, b], clamped; 1 if the span is empty. */
const span = (t: number, a: number, b: number): number => (b > a ? clamp01((t - a) / (b - a)) : t >= b ? 1 : 0);
const smooth = (x: number): number => x * x * (3 - 2 * x);
const easeInOut3 = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/** Put a cue map in order: no beat before the one ahead of it. */
export function orderCues(cues: CueMap): CueMap {
  const out = { ...cues };
  let prev = -Infinity;
  for (const id of BEATS) {
    const v = Number.isFinite(out[id]) ? out[id] : DEFAULT_CUES[id];
    out[id] = prev = Math.max(v, prev);
  }
  return out;
}

/** When the forward score is over: the body front has run out past everything Kaneki can see. */
export function scoreDuration(cues: CueMap): number {
  return cues.inkSettle + (TAIL_FRONT - 26) / TAIL_SPEED;
}

/**
 * The score. A pure C1-continuous function of one clock: `start` is the look the flowers were in
 * when it began, `end` the look it settles into. Every phase flows directly into the next with
 * zero dead pauses and zero jump-cut flashes:
 *   swell -> close -> darkHold -> crimsonPeak (darkness deepens & crimson embers crescendo while
 *   the wave already creeps out from Arima's boots) -> whiteoutReveal (a luminous 1.8s bloom swell
 *   washes the cavern open and rubs the steel columns out from the canopy down into white paper)
 *   -> bleed -> inkSettle (the eye recovers smoothly while foreground petals shed over the dead).
 */
export function evalScore(t: number, cues: CueMap, start: V2Params, end: V2Params): ScoreFrame {
  // Continuous segment progresses (every single beat stays in motion — never a frozen hold)
  const pSwell = smooth(span(t, cues.swell, cues.close));
  const pCloseLin = span(t, cues.close, cues.darkHold);
  const pClose = smooth(pCloseLin);
  const pPeak = smooth(span(t, cues.darkHold, cues.crimsonPeak));
  const pRise = smooth(span(t, cues.crimsonPeak, cues.whiteoutReveal));
  const pBleed = smooth(span(t, cues.whiteoutReveal, cues.bleed));
  const pSettle = smooth(span(t, cues.bleed, cues.inkSettle));

  // Darkness: soft inhale -> deep chiaroscuro -> smooth luminous wash -> Corpse Orchid
  const inhale = Math.max(0, start.dark - 0.04);
  let dark = lerp(start.dark, inhale, pSwell);
  dark = lerp(dark, 0.955, pClose);
  dark = lerp(dark, 0.975, pPeak);
  dark = lerp(dark, 0.34, pRise);
  dark = lerp(dark, end.dark, pBleed);
  dark = lerp(dark, end.dark, pSettle);

  // Shaft air: stays present through the dark, swells gently into the whiteout wash, then fades with the void
  let beam = lerp(start.beam, Math.max(start.beam, 0.44), pClose);
  beam = lerp(beam, 0.68, pPeak);
  beam = lerp(beam, 0.92, pRise);
  beam = lerp(beam, end.beam, pBleed);

  // Bloom: swells continuously right through the luminous crest (never snaps down on the flash)
  let bloom = lerp(start.bloom, Math.max(start.bloom, 1.32), pClose);
  bloom = lerp(bloom, 1.65, pPeak);
  bloom = lerp(bloom, 1.95, pRise);
  bloom = lerp(bloom, Math.max(end.bloom, 0.52), pBleed);
  bloom = lerp(bloom, end.bloom, pSettle);

  // Red in shadow & molten crimson embers: ignite in the dark, dissolve smoothly into pigment as daylight arrives
  let redShadow = lerp(start.redShadow, Math.max(start.redShadow, 0.36), pSwell);
  redShadow = lerp(redShadow, 0.92, pClose);
  redShadow = lerp(redShadow, 0.96, pPeak);
  redShadow = lerp(redShadow, 0.16, pRise);
  redShadow = lerp(redShadow, end.redShadow, pBleed);

  let ember = lerp(0, 0.24, pSwell);
  ember = lerp(ember, 0.86, pClose);
  ember = lerp(ember, 1.0, pPeak);
  ember = lerp(ember, 0.08, pRise);
  ember = lerp(ember, 0, pBleed);

  // Exposure: slight dark dip -> steady luminous crescendo -> smooth whiteout crest -> gentle recovery
  let ev = lerp(1.0, 0.93, pClose);
  ev = lerp(ev, 1.16, pPeak);
  ev = lerp(ev, 1.56, pRise);
  ev = lerp(ev, 0.97, pBleed);
  ev = lerp(ev, 1.0, pSettle);

  // Screentone: recedes during the glowing dark, then develops smoothly as the inked page appears
  let screentone = lerp(start.screentone, Math.min(start.screentone, 0.06), pClose);
  screentone = lerp(screentone, 0.02, pRise);
  screentone = lerp(screentone, Math.max(end.screentone, 0.36), pBleed);
  screentone = lerp(screentone, end.screentone, pSettle);

  // Void (column brush-erase): smoothly rubs the steel columns out from the canopy down over ~2.4s
  const voidK = smooth(span(t, cues.crimsonPeak, cues.whiteoutReveal + (cues.bleed - cues.whiteoutReveal) * 0.45));

  // Subtle retinal negative afterimage: rises gently through the whiteout crest and fades cleanly
  const burnIn = smooth(span(t, cues.crimsonPeak + (cues.whiteoutReveal - cues.crimsonPeak) * 0.45, cues.whiteoutReveal));
  const burnOut = 1 - smooth(span(t, cues.whiteoutReveal, cues.bleed + (cues.inkSettle - cues.bleed) * 0.4));
  const burnNeg = 0.32 * burnIn * burnOut;

  // The two fronts: continuous, living sweep from Arima's boots all the way to Kaneki's feet (never stalls!)
  const stainFront = lerp(lerp(-8, 10, pSwell), WAVE.stainAll, pCloseLin);
  let bodyFront = lerp(WAVE.start, -5.5, pSwell);
  bodyFront = lerp(bodyFront, 4.5, pClose);
  bodyFront = lerp(bodyFront, 11.2, pPeak);
  bodyFront = lerp(bodyFront, 16.2, pRise);
  bodyFront = lerp(bodyFront, 21.8, pBleed);
  bodyFront = lerp(bodyFront, 26.0, pSettle);
  if (t > cues.inkSettle) bodyFront = Math.min(TAIL_FRONT, 26.0 + (t - cues.inkSettle) * TAIL_SPEED);

  // Wind: slows into an eerie underwater drift during the dark crescendo (NEVER freezes dead to 0!)
  const endWindScale = end.wind / Math.max(start.wind, 0.05);
  let windScale = lerp(1.0, 0.55, pSwell);
  windScale = lerp(windScale, 0.36, pClose);
  windScale = lerp(windScale, 0.42, pRise);
  windScale = lerp(windScale, lerp(0.55, endWindScale, 0.6), pBleed);
  windScale = lerp(windScale, endWindScale, pSettle);

  let windRate = lerp(1.0, 0.62, pSwell);
  windRate = lerp(windRate, 0.28, pClose);
  windRate = lerp(windRate, 0.24, pPeak);
  windRate = lerp(windRate, 0.55, pRise);
  windRate = lerp(windRate, 0.85, pBleed);
  windRate = lerp(windRate, 1.0, pSettle);

  // Blood chroma: softens slightly during the whiteout paper peak, then blooms richly back into arterial crimson
  const bloodDip = smooth(span(t, cues.crimsonPeak, cues.whiteoutReveal));
  const bloodReturn = smooth(span(t, cues.whiteoutReveal + 0.3, cues.inkSettle));
  const bloodGate = lerp(1.0, 0.28, bloodDip * (1 - bloodReturn));

  // Wilt eases up ahead of the body front, then fades gently once the whiteout has cleared the flowers
  const wilt = 0.35 * lerp(pSwell * 0.5, 1.0, pCloseLin) * (1 - pRise * 0.85) * (1 - pBleed);

  return {
    dark,
    beam,
    bloom,
    redShadow,
    crimson: lerp(start.crimson, SETTLE_CRIMSON, pSwell),
    screentone,
    halo: lerp(start.halo, end.halo, pBleed * 0.5 + pSettle * 0.5),
    ev,
    burnNeg,
    void: voidK,
    ember,
    stainFront,
    bodyFront,
    bloodGate,
    windScale,
    windRate,
    wilt,
  };
}

/** The beat times the camera's rail is laid over, per cue map (the rail is built once for each). */
const railBeats = new WeakMap<CueMap, number[]>();

/**
 * The camera of the score: one unbroken shot from where Kaneki stands, laid over the same beats
 * as the light (the shot itself, and why it never leaves that spot, is in camerasV2.ts).
 * A pure function of the score's clock, like `evalScore`. `startPose` is the view the score began in.
 */
export function evalRevealCamera(t: number, cues: CueMap, startPose: CameraPose): CameraPose {
  let beats = railBeats.get(cues);
  if (!beats) railBeats.set(cues, (beats = [...BEATS.map((id) => cues[id]), scoreDuration(cues)]));
  return revealCameraAt(t, beats, startPose);
}

type Mode = 'idle' | 'forward' | 'reverse' | 'frozen';

export function createRevealV2(deps: RevealDeps): RevealV2 {
  const { params, u, lens, cameraRig } = deps;

  let mode: Mode = 'idle';
  let t = 0;
  let cues: CueMap = orderCues({ ...DEFAULT_CUES });
  /** The look the flowers were in when the score began. */
  let flowers: V2Params | null = null;
  /** The camera pose when the score began (and for returning on reverse). */
  let startPose: CameraPose | null = null;
  let revStartPose: CameraPose | null = null;
  let cameraActive = false;
  /** What the score is holding on its own. Kept after a cancel so nothing pops; dropped with the Reality it belongs to. */
  let drive: ScoreDrive | null = null;
  let scoreReality = NaN;
  let windScale = 1;
  let windRate = 1;
  let slaved = false;
  let burnTaken = false;
  /** A held frame was drawn a moment early to take the burn: draw the real one next. */
  let redraw = false;
  let lastBeat = -1;
  let idle = 0;
  let loopStage: 'none' | 'hold' | 'rest' = 'none';

  /** "Corpse Orchid", with what is the viewer's own left alone: his Essence, the Blood ceiling, their switches. */
  const endLook = (): V2Params => ({
    ...V2_PRESETS.death.params,
    crimson: SETTLE_CRIMSON,
    essence: params.essence,
    blood: params.blood,
    lilyFps: params.lilyFps,
    adaptive: params.adaptive,
    step9: params.step9,
    windStagger: params.windStagger,
    arima: params.arima,
    gouache: params.gouache,
    voice: params.voice,
    music: params.music,
    subtitles: params.subtitles,
  });

  const resetEye = (): void => {
    lens.eye.blink = 0;
    lens.eye.ev = 1;
    lens.eye.burnPos = 0;
    lens.eye.burnNeg = 0;
  };

  const release = (): void => {
    drive = null;
    scoreReality = NaN;
    windScale = 1;
    windRate = 1;
    u.uWilt.value = 0;
    u.uLastSway.value = 1;
  };

  /** Everything but the viewer's own preferences goes back to how the flowers were. */
  const snapFlowers = (): void => {
    const keep = {
      essence: params.essence,
      blood: params.blood,
      adaptive: params.adaptive,
      step9: params.step9,
      wind2s: params.wind2s,
      windStagger: params.windStagger,
      lilyFps: params.lilyFps,
      gouache: params.gouache,
      arima: params.arima,
      voice: params.voice,
      music: params.music,
      subtitles: params.subtitles,
    };
    if (flowers) Object.assign(params, flowers, keep);
    else if (params.reality > 0) Object.assign(params, V2_PRESETS.well.params, keep);
    params.reality = 0;
    release();
    resetEye();
    deps.apply(null);
  };

  const snapDeath = (): void => {
    Object.assign(params, endLook());
    release();
    resetEye();
    deps.apply(null);
  };

  const beatIndexAt = (time: number): number => {
    let i = -1;
    for (let k = 0; k < BEATS.length; k++) if (time >= cues[BEATS[k]]) i = k;
    return i;
  };

  /** Put the picture at score time `time` (forward score). */
  const show = (time: number): void => {
    const P = cues.crimsonPeak;
    // Capture the red burning field naturally at crimsonPeak (zero hidden jump frame during playback).
    if (time < P - 0.05) burnTaken = false;
    let at = time;
    redraw = false;
    if (!burnTaken && time >= P) {
      at = Math.min(time, P);
      lens.captureBurn(true);
      burnTaken = true;
      redraw = at !== time;
    }
    const light = evalScore(at, cues, flowers ?? V2_PRESETS.well.params, endLook());
    params.dark = light.dark;
    params.beam = light.beam;
    params.bloom = light.bloom;
    params.redShadow = light.redShadow;
    params.crimson = light.crimson;
    params.screentone = light.screentone;
    params.halo = light.halo;
    // (until the front has left his boots there is nothing of the dead to draw)
    params.reality = scoreReality = light.bodyFront <= WAVE.start + 1e-3 ? 0 : realityOfFront(light.bodyFront);
    // his Essence and the Blood ceiling are the viewer's: the score never writes them
    drive = { void: light.void, ember: light.ember, stainFront: light.stainFront, bloodGate: light.bloodGate };
    windScale = light.windScale;
    windRate = light.windRate;
    u.uWilt.value = light.wilt;
    lens.eye.blink = 0;
    lens.eye.burnPos = 0;
    lens.eye.ev = light.ev;
    lens.eye.burnNeg = light.burnNeg;
    if (cameraRig && cameraActive && startPose && !deps.lockCamera) {
      cameraRig.setDrivenPose(evalRevealCamera(at, cues, startPose));
    }
    deps.apply(drive);

    const now = beatIndexAt(time);
    for (let k = lastBeat + 1; k <= now; k++) api.onBeat?.(BEATS[k], time);
    lastBeat = now;
  };

  const beginForward = (): void => {
    if (params.reality > 0.01 || drive) snapFlowers();
    flowers = { ...params };
    if (cameraRig && !deps.lockCamera) {
      startPose = cameraRig.pose;
      cameraActive = true;
    }
    mode = 'forward';
    t = 0;
    burnTaken = false;
    lastBeat = -1;
    loopStage = 'none';
    resetEye();
  };

  const api: RevealV2 = {
    onBeat: null,
    get cues() {
      return cues;
    },
    get beat() {
      if (mode !== 'forward' && mode !== 'frozen') return null;
      const i = beatIndexAt(t);
      return i < 0 ? null : BEATS[i];
    },
    get duration() {
      return scoreDuration(cues);
    },
    get playing() {
      return mode === 'forward' || mode === 'reverse';
    },
    get frozen() {
      return mode === 'frozen';
    },
    get time() {
      return t;
    },
    get windScale() {
      return windScale;
    },
    get windRate() {
      return windRate;
    },
    get forceTwos() {
      // Never snap between windField and celWindField mid-transition; honor the user's Flowers on 2s switch smoothly.
      return false;
    },

    setCueMap(next) {
      cues = orderCues({ ...cues, ...next });
      if (mode === 'frozen') show(t);
      return { ...cues };
    },

    syncToAudio(timeSeconds) {
      if (timeSeconds === null || !Number.isFinite(timeSeconds)) {
        slaved = false;
        return;
      }
      if (mode !== 'forward' || !slaved) {
        if (mode === 'forward' || mode === 'frozen' || mode === 'reverse') release();
        beginForward();
      }
      slaved = true;
      // small differences are the audio clock's own coarseness: let the score run on smoothly
      if (Math.abs(timeSeconds - t) > 0.04) {
        if (timeSeconds < t) lastBeat = beatIndexAt(timeSeconds);
        t = timeSeconds;
      }
    },

    freezeAt(beat, offset) {
      this.freezeAtTime(cues[beat] + (offset ?? BEAT_STOPS[beat]));
    },

    freezeAtTime(seconds) {
      if (mode !== 'forward' && mode !== 'frozen') beginForward();
      slaved = false;
      mode = 'frozen';
      t = Math.max(0, seconds);
      lastBeat = beatIndexAt(t);
      show(t);
    },

    start() {
      slaved = false;
      if (mode === 'forward' || mode === 'frozen') {
        // R is a toggle: on the way to Death, before the light, it goes back to the flowers;
        // after it, it is in Death and blooms back from there
        if (t < cues.whiteoutReveal) {
          mode = 'idle';
          loopStage = 'none';
          // (the shot is called off with it: back to where the viewer was standing)
          if (cameraRig && cameraActive && startPose && !deps.lockCamera) cameraRig.goTo(startPose, { parallax: true });
          cameraActive = false;
          snapFlowers();
          return;
        }
        snapDeath();
      }
      if (params.reality > 0.5 && !drive) {
        flowers ??= { ...V2_PRESETS.well.params, essence: params.essence, blood: params.blood };
        if (cameraRig && !deps.lockCamera) {
          revStartPose = cameraRig.pose;
          cameraActive = Boolean(startPose);
        }
        mode = 'reverse';
        t = 0;
        loopStage = 'none';
        resetEye();
        return;
      }
      beginForward();
    },

    rewind() {
      slaved = false;
      mode = 'idle';
      loopStage = 'none';
      cameraActive = false;
      if (cameraRig && startPose && !deps.lockCamera) {
        cameraRig.goTo(startPose, { parallax: true });
      }
      snapFlowers();
    },

    releaseCamera() {
      cameraActive = false;
    },

    cancel() {
      loopStage = 'none';
      slaved = false;
      cameraActive = false;
      // The Reality the score left was moved (the slider, a look): what it was holding goes with it.
      if (drive && params.reality !== scoreReality) {
        mode = 'idle';
        release();
        resetEye();
        deps.apply(null);
        return;
      }
      if (mode === 'idle') return;
      // Otherwise the picture stays exactly as it is, the held void and ember with it: only
      // the wind comes back, and the eye lets go of its exposure over the next half second.
      const wasReverse = mode === 'reverse';
      mode = 'idle';
      windScale = 1;
      windRate = 1;
      if (wasReverse) resetEye();
    },

    update(dt) {
      if (mode === 'idle') {
        // an eye left mid-exposure by a cancel settles instead of sticking
        if (lens.eye.ev !== 1 || lens.eye.burnNeg !== 0) {
          const k = Math.exp(-dt / 0.18);
          lens.eye.ev = Math.abs(lens.eye.ev - 1) < 0.004 ? 1 : 1 + (lens.eye.ev - 1) * k;
          lens.eye.burnNeg = lens.eye.burnNeg < 0.004 ? 0 : lens.eye.burnNeg * k;
        }
        if (deps.loop && loopStage !== 'none') {
          idle += dt;
          if (loopStage === 'hold' && idle > 3.2) {
            this.start(); // blooms back to the flowers
            loopStage = 'rest';
            idle = 0;
          } else if (loopStage === 'rest' && idle > 2.2) {
            this.start();
          }
        }
        return;
      }
      if (mode === 'frozen') {
        if (redraw) show(t);
        return;
      }

      t += dt * (slaved ? 1 : deps.speed);

      if (mode === 'forward') {
        if (t >= scoreDuration(cues)) {
          show(scoreDuration(cues));
          mode = 'idle';
          slaved = false;
          // the shot ends at rest on this pose, so nothing moves: the pointer parallax eases back in
          if (cameraRig && cameraActive && !deps.lockCamera) cameraRig.goTo(deathPose(), { parallax: true, gentle: true });
          cameraActive = false;
          snapDeath();
          if (deps.loop) {
            loopStage = 'hold';
            idle = 0;
          }
          return;
        }
        show(t);
        return;
      }

      // ---- Reverse: the dead bloom softly back into white and crimson lilies. It is the
      // Reality slider run backwards, so the void and the stain follow it on their own.
      const startLook = flowers ?? V2_PRESETS.well.params;
      const end = endLook();
      const lookBackK = smooth(span(t, 0.6, 4.2));
      u.uWilt.value = 0;
      windScale = lerp(0.35, 1.0, lookBackK);
      windRate = lerp(0.5, 1.0, lookBackK);
      params.reality = 1 - easeInOut3(span(t, 0.0, 3.8));
      params.crimson = lerp(end.crimson, startLook.crimson, smooth(span(t, 2.0, DURATION_REV)));
      params.dark = lerp(end.dark, startLook.dark, lookBackK);
      params.beam = lerp(end.beam, startLook.beam, lookBackK);
      params.bloom = lerp(end.bloom, startLook.bloom, lookBackK);
      params.screentone = lerp(end.screentone, startLook.screentone, lookBackK);
      params.redShadow = lerp(end.redShadow, startLook.redShadow, lookBackK);
      params.halo = lerp(end.halo, startLook.halo, lookBackK);
      if (cameraRig && cameraActive && revStartPose && startPose && !deps.lockCamera) {
        // Kaneki is back on his feet before the flowers at them have opened again
        cameraRig.setDrivenPose(lerpCameraPose(revStartPose, startPose, smooth(span(t, 0.0, REV_CAMERA))));
      }
      deps.apply(null);

      if (t >= DURATION_REV) {
        mode = 'idle';
        if (cameraRig && cameraActive && startPose && !deps.lockCamera) cameraRig.goTo(startPose, { parallax: true, gentle: true });
        cameraActive = false;
        snapFlowers();
        if (deps.loop) {
          loopStage = 'rest';
          idle = 0;
        }
      }
    },
  };
  return api;
}
