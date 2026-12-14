export type DictationWaveformState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  levels: readonly number[];
  class: string;
};

export const LEVEL_INTERVAL_MS = 20;

const SPEECH = [0.05, 0.2, 0.55, 0.9, 0.6, 0.3, 0.75, 1, 0.4, 0.1];

export const dictationWaveformStates: readonly DictationWaveformState[] = [
  { id: "dictation-waveform-silence", width: 240, direction: "ltr", levels: [], class: "h-4 w-full" },
  { id: "dictation-waveform-zero", width: 240, direction: "ltr", levels: [0], class: "h-4 w-full" },
  { id: "dictation-waveform-speech", width: 240, direction: "ltr", levels: SPEECH, class: "h-4 w-full" },
  { id: "dictation-waveform-full", width: 240, direction: "ltr", levels: [1], class: "h-4 w-full" },
  { id: "dictation-waveform-tall", width: 240, direction: "ltr", levels: SPEECH, class: "h-8 w-full" },
  { id: "dictation-waveform-narrow", width: 24, direction: "ltr", levels: SPEECH, class: "h-4 w-full" },
  { id: "dictation-waveform-rtl", width: 240, direction: "rtl", levels: SPEECH, class: "h-4 w-full" },
  { id: "dictation-waveform-restart", width: 240, direction: "ltr", levels: SPEECH, class: "h-4 w-full" },
];

export const RESTART_STATE_ID = "dictation-waveform-restart";
