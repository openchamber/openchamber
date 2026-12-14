import type { FieldRecordingView } from "@/lib/dictation/fieldDictation";

export const MESSAGE_SELECTION_SESSION = "ses_selected";
export const MESSAGE_SELECTION_KEYS = ["user:turn-1", "assistant:turn-1", "assistant:turn-2"] as const;
export const MESSAGE_SELECTION_RECORDING_ID = "message-selection-bar-recording";
export const MESSAGE_SELECTION_RECORDING: FieldRecordingView = {
  status: "recording", duration: 12, error: null, errorReason: null, partialTranscript: "",
};

export type MessageSelectionBarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    sessionId: string;
    directory: string | null;
    isMobile: boolean;
    radius: string;
  };
};

const state = (id: string, sessionId: string, isMobile: boolean, width = 640, direction: "ltr" | "rtl" = "ltr"): MessageSelectionBarState => ({
  id,
  width,
  direction,
  props: { sessionId, directory: "/repo", isMobile, radius: isMobile ? "24px" : "12px" },
});

export const messageSelectionBarStates: readonly MessageSelectionBarState[] = [
  state("message-selection-bar-selected", MESSAGE_SELECTION_SESSION, false),
  state("message-selection-bar-empty", "ses_empty", false),
  state("message-selection-bar-mobile", MESSAGE_SELECTION_SESSION, true, 390),
  state("message-selection-bar-mobile-empty", "ses_empty", true, 390),
  state("message-selection-bar-narrow", MESSAGE_SELECTION_SESSION, false, 360),
  state("message-selection-bar-rtl", MESSAGE_SELECTION_SESSION, false, 640, "rtl"),
  state(MESSAGE_SELECTION_RECORDING_ID, MESSAGE_SELECTION_SESSION, true, 390),
];
