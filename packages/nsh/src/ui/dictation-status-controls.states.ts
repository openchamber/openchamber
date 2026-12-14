import type { FieldRecordingView } from "@/lib/dictation/fieldDictation";

export const DICTATION_BUTTON_CLASS =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground";

export type DictationStatusControlsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  view: FieldRecordingView;
  actions: boolean;
  iconClassName?: string;
};

const view = (patch: Partial<FieldRecordingView>): FieldRecordingView => ({
  status: "idle",
  duration: 0,
  error: null,
  errorReason: null,
  partialTranscript: "",
  ...patch,
});

export const dictationStatusControlsStates: readonly DictationStatusControlsState[] = [
  { id: "dictation-status-controls-idle", width: 320, direction: "ltr", view: view({}), actions: true },
  { id: "dictation-status-controls-uploading", width: 320, direction: "ltr", view: view({ status: "uploading", duration: 12 }), actions: true },
  { id: "dictation-status-controls-recording", width: 320, direction: "ltr", view: view({ status: "recording", duration: 75 }), actions: true },
  { id: "dictation-status-controls-recording-bare", width: 320, direction: "ltr", view: view({ status: "recording", duration: 3601 }), actions: false },
  { id: "dictation-status-controls-downloading", width: 320, direction: "ltr", view: view({ status: "recording", duration: 4, errorReason: "model_download_in_progress" }), actions: true },
  { id: "dictation-status-controls-failed", width: 320, direction: "ltr", view: view({ status: "failed", duration: 20, error: "The speech service answered 503 Service Unavailable." }), actions: true },
  { id: "dictation-status-controls-failed-partial", width: 320, direction: "ltr", view: view({ status: "failed", duration: 20, error: "Network lost", partialTranscript: "Refactor the session list so" }), actions: true, iconClassName: "h-3.5 w-3.5" },
  { id: "dictation-status-controls-narrow", width: 150, direction: "ltr", view: view({ status: "failed", duration: 20, partialTranscript: "partial" }), actions: true },
  { id: "dictation-status-controls-rtl", width: 320, direction: "rtl", view: view({ status: "recording", duration: 9, errorReason: "model_download_in_progress" }), actions: true },
];
