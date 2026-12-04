/**
 * Editorial cinema subtitles synced to Kaneki's Chapter #138 voice narration
 * (`public/audio/kaneki-corpse-orchid.mp3`, ElevenLabs Forced Alignment timestamps).
 *
 * Mounted directly on `document.body` (outside `#ui`) so hiding the UI (`H` or Record Mode)
 * strips all panels, chips, and cursor while keeping subtitles crisp for recording.
 */
import type { CueMap } from './revealV2.ts';

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
  emphasis?: boolean;
}

/** Exact millisecond cues aligned to `public/audio/kaneki-corpse-orchid.mp3`. */
export const VOICE_SUBTITLES: ReadonlyArray<SubtitleCue> = [
  { start: 0.06, end: 2.6, text: 'Why do beautiful things\u2026' },
  { start: 2.88, end: 5.65, text: '\u2026remind us of death more than life?' },
  { start: 6.55, end: 9.65, text: 'Strangely, I thought he was beautiful.' },
  { start: 10.6, end: 13.15, text: 'I was so captivated by him,' },
  { start: 13.72, end: 16.7, text: 'I didn\u2019t notice what lay beneath me.' },
  { start: 17.75, end: 19.85, text: 'It wasn\u2019t flowers.' },
  { start: 20.52, end: 23.55, text: 'It was an exorbitant amount of\u2026' },
  { start: 23.92, end: 26.8, text: '\u2026death.', emphasis: true },
];

/** Map the same 8 lines proportionally across a custom/silent CueMap when voice is muted. */
function scaledSubtitles(cues: CueMap): ReadonlyArray<SubtitleCue> {
  const s = (a: number, b: number, frac: number): number => a + (b - a) * frac;
  return [
    { start: cues.swell + 0.08, end: s(cues.swell, cues.close, 0.72), text: 'Why do beautiful things\u2026' },
    { start: cues.close, end: s(cues.close, cues.darkHold, 0.56), text: '\u2026remind us of death more than life?' },
    { start: s(cues.close, cues.darkHold, 0.62), end: s(cues.darkHold, cues.crimsonPeak, 0.22), text: 'Strangely, I thought he was beautiful.' },
    { start: s(cues.darkHold, cues.crimsonPeak, 0.34), end: s(cues.darkHold, cues.crimsonPeak, 0.88), text: 'I was so captivated by him,' },
    { start: cues.crimsonPeak, end: s(cues.crimsonPeak, cues.whiteoutReveal, 0.68), text: 'I didn\u2019t notice what lay beneath me.' },
    { start: cues.whiteoutReveal - 0.15, end: s(cues.whiteoutReveal, cues.bleed, 0.65), text: 'It wasn\u2019t flowers.' },
    { start: cues.bleed - 0.15, end: cues.inkSettle - 0.15, text: 'It was an exorbitant amount of\u2026' },
    { start: cues.inkSettle, end: cues.inkSettle + 2.8, text: '\u2026death.', emphasis: true },
  ];
}

export interface SubtitlesV2 {
  /** Update displayed subtitle from current playback state. Call once a frame. */
  update(opts: {
    enabled: boolean;
    /** Active score/audio clock (seconds), or null when not showing a forward reveal. */
    time: number | null;
    /** True when synced to the 24.5s Kaneki voice track; false for the silent cut. */
    usingVoice: boolean;
    cues: CueMap;
    /** Current darkness (0..1) and void (0..1) so subtitles stay legible on both dark red and white paper. */
    voidAmt: number;
  }): void;
  /** Immediately clear any visible subtitle. */
  clear(): void;
}

export function createSubtitlesV2(): SubtitlesV2 {
  const wrap = document.createElement('div');
  wrap.className = 'subs';
  wrap.setAttribute('aria-live', 'polite');
  wrap.setAttribute('aria-atomic', 'true');

  const line = document.createElement('p');
  line.className = 'subs-line';
  wrap.append(line);
  document.body.append(wrap);

  let currentText = '';
  let visible = false;
  let emphasis = false;

  const setLine = (next: SubtitleCue | null): void => {
    if (!next) {
      if (visible) {
        visible = false;
        line.classList.remove('is-on');
      }
      return;
    }
    if (next.text !== currentText) {
      currentText = next.text;
      line.textContent = next.text;
    }
    const wantEmph = Boolean(next.emphasis);
    if (wantEmph !== emphasis) {
      emphasis = wantEmph;
      line.classList.toggle('is-emphasis', emphasis);
    }
    if (!visible) {
      visible = true;
      line.classList.add('is-on');
    }
  };

  return {
    update({ enabled, time, usingVoice, cues, voidAmt }) {
      wrap.classList.toggle('is-paper', voidAmt > 0.55);
      if (!enabled || time === null) {
        setLine(null);
        return;
      }
      const list = usingVoice ? VOICE_SUBTITLES : scaledSubtitles(cues);
      let active: SubtitleCue | null = null;
      for (const cue of list) {
        if (time >= cue.start && time <= cue.end) {
          active = cue;
          break;
        }
      }
      setLine(active);
    },
    clear() {
      setLine(null);
    },
  };
}
