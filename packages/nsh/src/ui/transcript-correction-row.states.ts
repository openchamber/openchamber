import type { SmallModelAvailability } from "@/stores/useSmallModelStore";

export type TranscriptCorrectionRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: {
    sttCorrectTranscript: boolean;
    smallModel?: SmallModelAvailability;
  };
};

export const transcriptCorrectionRowStates = [
  {
    id: "transcript-correction-row-off",
    width: 560,
    direction: "ltr",
    locale: "en",
    props: { sttCorrectTranscript: false },
  },
  {
    id: "transcript-correction-row-pending",
    width: 560,
    direction: "ltr",
    locale: "en",
    props: { sttCorrectTranscript: true },
  },
  {
    id: "transcript-correction-row-available",
    width: 560,
    direction: "ltr",
    locale: "en",
    props: { sttCorrectTranscript: true, smallModel: "available" },
  },
  {
    id: "transcript-correction-row-unavailable",
    width: 560,
    direction: "ltr",
    locale: "en",
    props: { sttCorrectTranscript: true, smallModel: "unavailable" },
  },
  {
    id: "transcript-correction-row-narrow",
    width: 132,
    direction: "ltr",
    locale: "en",
    props: { sttCorrectTranscript: true, smallModel: "available" },
  },
  {
    id: "transcript-correction-row-rtl",
    width: 560,
    direction: "rtl",
    locale: "ar",
    props: { sttCorrectTranscript: true, smallModel: "unavailable" },
  },
] as const satisfies readonly TranscriptCorrectionRowState[];
