/**
 * Kaneki Chapter #138 voice narration + Haisuinonasa "The palm of a boy" (少年の掌) synced to
 * the locked-camera reveal score.
 *
 * ElevenLabs Forced Alignment timestamps on `public/audio/kaneki-corpse-orchid.mp3`
 * (voice ID `GHH9V0B5Zn6RNqkfZ9GW`, "Kaneki - Route V14"):
 *   0.00s  swell           "Why do beautiful things..." (0.12s)
 *   3.74s  close           "...remind us of death more than life?" (3.74s)
 *   8.80s  darkHold        "Strangely, I thought he was beautiful." (8.80s)
 *  13.82s  crimsonPeak     "I didn't notice what lay beneath me." (13.82s)
 *  18.40s  whiteoutReveal  "It wasn't flowers." (18.40s)
 *  21.08s  bleed           "It was an exorbitant amount of..." (21.08s)
 *  24.00s  inkSettle       "...death." (24.00s)
 *
 * Music alignment on `public/audio/palm-of-a-boy.mp3` (208.35s):
 *   156.5s..182.25s  hushed -22 dB ethereal bridge (low-passed & ducked under Kaneki's voice)
 *   182.25s          +18 dB pure-instrumental full-band drop — aligned to land squarely on
 *                    Kaneki's final word "death." (24.20s -> starts music at 158.05s)
 *   182.25s..205.8s  23.5s cathartic instrumental outro over Corpse Orchid -> clean silence at 206s
 */
import { DEFAULT_CUES, type CueMap, type RevealV2 } from './revealV2.ts';

export const VOICE_AUDIO_URL = './audio/kaneki-corpse-orchid.mp3';
export const MUSIC_AUDIO_URL = './audio/palm-of-a-boy.mp3';

/** Exact beat in `palm-of-a-boy.mp3` where the +18 dB pure instrumental climax erupts. */
const MUSIC_DROP_SEC = 182.25;
/** End of music (clean silence begins at 206.0s). */
const MUSIC_END_SEC = 206.0;
/** Exact score time of Kaneki's final word ("death." spans 24.00s..24.44s). */
const VOICE_DROP_SEC = 24.2;

/** Spoken phrases of `kaneki-corpse-orchid.mp3` for smooth vocal ducking of the music bed. */
const VOICE_PHRASES: ReadonlyArray<readonly [number, number]> = [
  [0.08, 1.62],
  [2.88, 5.02],
  [6.6, 8.9],
  [10.64, 12.44],
  [13.74, 15.76],
  [17.78, 19.12],
  [20.56, 22.84],
  [23.92, 24.5],
];

export const VOICE_CUES: Readonly<CueMap> = {
  swell: 0.0,
  close: 3.74,
  darkHold: 8.8,
  crimsonPeak: 13.82,
  whiteoutReveal: 18.4,
  bleed: 21.08,
  inkSettle: 24.0,
};

export interface VoiceTrackV2 {
  /** Start synced playback (`useVoice`: Kaneki narration + 24s cues; `useMusic`: Haisuinonasa underscore). */
  play(opts: { useVoice: boolean; useMusic: boolean }): void;
  /** Stop narration (and optionally fade out the music bed too). */
  stop(fadeMusicMs?: number): void;
  /** Stop only the music bed (e.g. when user toggles Music off). */
  stopMusic(fadeMs?: number): void;
  /** Stop only the voice track (e.g. when user toggles Kaneki Voice off). */
  stopVoice(): void;
  /** Call once a frame before `reveal.update(dt)` to keep the score, voice, and music locked in sync. */
  sync(): void;
  /** True while the voice track is actively playing. */
  readonly playing: boolean;
  /** True while the music bed is actively playing (including the post-reveal instrumental outro). */
  readonly musicPlaying: boolean;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

function isSpeakingAt(t: number): boolean {
  for (const [a, b] of VOICE_PHRASES) {
    if (t >= a && t <= b) return true;
  }
  return false;
}

export function createVoiceTrackV2(reveal: RevealV2, customCues: Partial<CueMap>): VoiceTrackV2 {
  const voiceAudio = new Audio(VOICE_AUDIO_URL);
  voiceAudio.preload = 'auto';
  voiceAudio.volume = 1.0;

  const musicAudio = new Audio();
  musicAudio.preload = 'none';
  musicAudio.volume = 1.0;

  let musicAvailable = false;
  // Probe silently so deployments without the copyrighted local MP3 never spam audio decode errors.
  void fetch(MUSIC_AUDIO_URL, { method: 'HEAD' })
    .then((res) => {
      const ct = res.headers.get('content-type') ?? '';
      if (res.ok && (ct.includes('audio') || ct.includes('octet-stream'))) {
        musicAvailable = true;
        musicAudio.src = MUSIC_AUDIO_URL;
        musicAudio.preload = 'auto';
      }
    })
    .catch(() => {
      musicAvailable = false;
    });

  // Lazy Web Audio graph for the music bed (warm low-pass filter + smooth ducking & climax bloom)
  let ctx: AudioContext | null = null;
  let musicFilter: BiquadFilterNode | null = null;
  let musicGain: GainNode | null = null;

  const ensureAudioGraph = (): void => {
    if (ctx) {
      if (ctx.state === 'suspended') void ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      ctx = new Ctor();
      const src = ctx.createMediaElementSource(musicAudio);
      musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 1400;
      musicFilter.Q.value = 0.65;
      musicGain = ctx.createGain();
      musicGain.gain.value = 0.0001;
      src.connect(musicFilter);
      musicFilter.connect(musicGain);
      musicGain.connect(ctx.destination);
    } catch {
      ctx = null;
      musicFilter = null;
      musicGain = null;
    }
  };

  let voiceActive = false;
  let musicActive = false;
  let musicOffset = MUSIC_DROP_SEC - VOICE_DROP_SEC; // 158.05s for voice cut
  let dropTime = VOICE_DROP_SEC;
  let fadeOutTimer = 0;
  const hasCustom = Object.keys(customCues).length > 0;

  const setMusicParams = (gain: number, freqHz: number, tau = 0.08): void => {
    if (ctx && musicGain && musicFilter) {
      const now = ctx.currentTime;
      musicGain.gain.setTargetAtTime(Math.max(0.0001, gain), now, tau);
      musicFilter.frequency.setTargetAtTime(Math.max(200, Math.min(20000, freqHz)), now, tau);
    } else {
      musicAudio.volume = clamp01(gain);
    }
  };

  const stopVoice = (): void => {
    if (!voiceActive && voiceAudio.paused) return;
    voiceActive = false;
    try {
      voiceAudio.pause();
      voiceAudio.currentTime = 0;
    } catch {
      // ignore if audio was never loaded
    }
    reveal.syncToAudio(null);
  };

  const stopMusic = (fadeMs = 350): void => {
    window.clearTimeout(fadeOutTimer);
    if (!musicActive && musicAudio.paused) return;
    musicActive = false;
    if (fadeMs <= 20) {
      try {
        musicAudio.pause();
      } catch {
        // ignore
      }
      return;
    }
    setMusicParams(0.0001, 900, Math.max(0.03, fadeMs / 3500));
    fadeOutTimer = window.setTimeout(() => {
      if (!musicActive) {
        try {
          musicAudio.pause();
        } catch {
          // ignore
        }
      }
    }, fadeMs);
  };

  const stop = (fadeMusicMs = 450): void => {
    stopVoice();
    stopMusic(fadeMusicMs);
  };

  voiceAudio.addEventListener('ended', () => {
    // Let the reveal score finish its ~1s tail smoothly, and keep the 23s music outro playing!
    voiceActive = false;
    reveal.syncToAudio(null);
  });

  voiceAudio.addEventListener('error', () => {
    if (!voiceActive) return;
    voiceActive = false;
    reveal.syncToAudio(null);
  });

  musicAudio.addEventListener('ended', () => {
    musicActive = false;
  });

  const play = ({ useVoice, useMusic }: { useVoice: boolean; useMusic: boolean }): void => {
    window.clearTimeout(fadeOutTimer);
    stopVoice();

    if (useVoice) {
      if (!hasCustom) reveal.setCueMap(VOICE_CUES);
      dropTime = VOICE_DROP_SEC;
      musicOffset = MUSIC_DROP_SEC - VOICE_DROP_SEC; // 158.05s -> 182.25s drop lands squarely on "death."
      try {
        voiceAudio.currentTime = 0;
      } catch {
        // ignore
      }
      voiceActive = true;
      reveal.syncToAudio(0);
      const pv = voiceAudio.play();
      if (pv) {
        pv.catch(() => {
          if (!voiceActive) return;
          voiceActive = false;
          reveal.syncToAudio(null);
          if (!hasCustom) reveal.setCueMap(DEFAULT_CUES);
        });
      }
    } else {
      if (!hasCustom) reveal.setCueMap(DEFAULT_CUES);
      dropTime = DEFAULT_CUES.inkSettle;
      musicOffset = MUSIC_DROP_SEC - dropTime; // 170.45s -> 182.25s drop lands right on inkSettle!
      reveal.start();
    }

    if (useMusic && musicAvailable) {
      ensureAudioGraph();
      musicActive = true;
      try {
        musicAudio.currentTime = musicOffset;
      } catch {
        // seek will settle on load
      }
      if (ctx && musicGain && musicFilter) {
        const now = ctx.currentTime;
        musicGain.gain.cancelScheduledValues(now);
        musicGain.gain.setValueAtTime(0.0001, now);
        musicFilter.frequency.cancelScheduledValues(now);
        musicFilter.frequency.setValueAtTime(useVoice ? 1350 : 2200, now);
      } else {
        musicAudio.volume = 0.01;
      }
      const pm = musicAudio.play();
      if (pm) {
        pm.catch(() => {
          musicActive = false;
        });
      }
    } else {
      stopMusic(200);
    }
  };

  const sync = (): void => {
    if (voiceActive) {
      if (!reveal.playing) {
        // Reveal finished naturally or was cancelled; release voice only (music outro continues on natural finish)
        stopVoice();
      } else if (!voiceAudio.paused && Number.isFinite(voiceAudio.currentTime)) {
        reveal.syncToAudio(voiceAudio.currentTime);
      }
    }

    if (!musicActive) return;
    if (musicAudio.paused || !Number.isFinite(musicAudio.currentTime)) return;

    // Keep music tight to Kaneki's voice clock before the drop (corrects any initial buffering skew)
    if (voiceActive && !voiceAudio.paused && voiceAudio.currentTime < dropTime - 0.3) {
      const targetMusicT = musicOffset + voiceAudio.currentTime;
      if (Math.abs(musicAudio.currentTime - targetMusicT) > 0.14) {
        try {
          musicAudio.currentTime = targetMusicT;
        } catch {
          // ignore
        }
      }
    }

    const mt = musicAudio.currentTime;
    const elapsed = mt - musicOffset;

    if (mt >= MUSIC_END_SEC + 0.4) {
      stopMusic(250);
      return;
    }

    // Envelope: gentle fade-in -> warm low-passed shoegaze bed ducked under Kaneki ->
    // sweeps open through "It wasn't flowers..." -> bursts wide open at 182.25s on "death."!
    const fadeIn = smooth(elapsed / 1.6);
    const fadeOut = 1 - smooth((mt - (MUSIC_END_SEC - 1.2)) / 1.4);

    let targetGain: number;
    let targetFreq: number;
    let tau = 0.1;

    if (mt >= MUSIC_DROP_SEC - 0.12) {
      // Pure instrumental climax & 23.5s Corpse Orchid outro: wide open, crystal clear
      targetGain = 0.56 * fadeOut;
      targetFreq = 20000;
      tau = 0.05;
    } else if (voiceActive) {
      const speaking = isSpeakingAt(elapsed);
      const preDrop = smooth((elapsed - 18.2) / 5.7);
      const baseGain = 0.25 + 0.12 * preDrop;
      targetGain = baseGain * (speaking ? 0.78 : 1.12) * fadeIn;
      targetFreq = (speaking ? 1300 : 1750) + 3200 * preDrop;
      tau = speaking ? 0.08 : 0.18;
    } else {
      // Silent-cut mode (music without voice): gentle swell into the 182.25s drop
      const preDrop = smooth(elapsed / Math.max(dropTime, 1));
      targetGain = (0.30 + 0.14 * preDrop) * fadeIn;
      targetFreq = 2000 + 4500 * preDrop;
      tau = 0.12;
    }

    setMusicParams(targetGain, targetFreq, tau);
  };

  return {
    play,
    stop,
    stopMusic,
    stopVoice,
    sync,
    get playing() {
      return voiceActive && !voiceAudio.paused;
    },
    get musicPlaying() {
      return musicActive && !musicAudio.paused;
    },
  };
}
