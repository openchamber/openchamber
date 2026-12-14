export type TranscriptionPromptFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: { sttPrompt?: string };
};

export const transcriptionPromptFieldStates: readonly TranscriptionPromptFieldState[] = [
  { id: "transcription-prompt-field-base", width: 416, direction: "ltr", locale: "en", props: {} },
  { id: "transcription-prompt-field-narrow", width: 176, direction: "ltr", locale: "en", props: {} },
  {
    id: "transcription-prompt-field-rtl",
    width: 416,
    direction: "rtl",
    locale: "ar",
    props: {
      sttPrompt: "العربية والإسبانية والإنجليزية. المصطلحات: OpenChamber، Kubernetes.\nEspañol e inglés.\nTérminos: 東京, OpenChamber, Kubernetes.\n",
    },
  },
];
