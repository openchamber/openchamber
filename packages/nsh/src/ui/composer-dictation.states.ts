import type { DictationStatus } from "./composer-dictation";

export const composerDictationClasses = {
  desktop: {
    footerIconButtonClass: "flex items-center justify-center text-foreground shrink-0 h-6 w-6",
    footerPaddingClass: "px-2.5 py-1.5",
    iconSizeClass: "h-4 w-4",
    sendIconSizeClass: "h-4 w-4",
  },
  mobile: {
    footerIconButtonClass: "flex items-center justify-center text-foreground shrink-0 h-8 w-8",
    footerPaddingClass: "px-1.5 py-1.5",
    iconSizeClass: "h-[18px] w-[18px]",
    sendIconSizeClass: "h-4 w-4",
  },
};

export const composerDictationShortcut = "⌘⇧D";

export type ComposerDictationState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: {
    isMobile: boolean;
    disabled?: boolean;
    renderTrigger?: boolean;
  };
};

export const composerDictationStates: readonly ComposerDictationState[] = [
  { id: "composer-dictation-trigger", width: 360, height: 44, direction: "ltr", props: { isMobile: false } },
  { id: "composer-dictation-disabled", width: 360, height: 44, direction: "ltr", props: { isMobile: false, disabled: true } },
  { id: "composer-dictation-mobile-trigger", width: 360, height: 44, direction: "ltr", props: { isMobile: true } },
  { id: "composer-dictation-no-trigger", width: 360, height: 44, direction: "ltr", props: { isMobile: false, renderTrigger: false } },
  { id: "composer-dictation-narrow", width: 40, height: 44, direction: "ltr", props: { isMobile: false } },
  { id: "composer-dictation-rtl", width: 360, height: 44, direction: "rtl", props: { isMobile: false } },
];

export type ComposerDictationOverlayState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  isMobile: boolean;
  dictationEnabled?: boolean;
  engine: {
    status: DictationStatus;
    partialTranscript?: string;
    duration?: number;
    error?: string | null;
    errorReason?: string | null;
  };
  downloadPercent?: number | null;
};

const SALVAGE =
  "Move the release notes into the changelog, then rerun the checks on the branch and tell me which of the flaky tests still fail after the retry, with the file names and the first line of each error so I can decide whether to skip them for now.";

export const composerDictationOverlayStates: readonly ComposerDictationOverlayState[] = [
  { id: "composer-dictation-recording", width: 480, height: 140, direction: "ltr", isMobile: false, engine: { status: "recording", duration: 75 } },
  { id: "composer-dictation-recording-warning", width: 480, height: 140, direction: "ltr", isMobile: false, engine: { status: "recording", duration: 3, error: "Microphone level is very low" } },
  { id: "composer-dictation-downloading", width: 480, height: 140, direction: "ltr", isMobile: false, engine: { status: "recording", duration: 12, error: "Downloading", errorReason: "model_download_in_progress" }, downloadPercent: 42 },
  { id: "composer-dictation-downloading-unknown", width: 480, height: 140, direction: "ltr", isMobile: false, engine: { status: "recording", duration: 12, error: "Downloading", errorReason: "model_download_in_progress" }, downloadPercent: null },
  { id: "composer-dictation-uploading", width: 480, height: 140, direction: "ltr", isMobile: false, engine: { status: "uploading" } },
  { id: "composer-dictation-failed", width: 480, height: 140, direction: "ltr", isMobile: false, engine: { status: "failed" } },
  { id: "composer-dictation-failed-salvage", width: 480, height: 140, direction: "ltr", isMobile: false, engine: { status: "failed", partialTranscript: SALVAGE, error: "The connection to the transcription server was lost" } },
  { id: "composer-dictation-mobile-recording", width: 360, height: 140, direction: "ltr", isMobile: true, engine: { status: "recording", duration: 5 } },
  { id: "composer-dictation-rtl-recording", width: 480, height: 140, direction: "rtl", isMobile: false, engine: { status: "recording", duration: 9 } },
  { id: "composer-dictation-off", width: 360, height: 44, direction: "ltr", isMobile: false, dictationEnabled: false, engine: { status: "idle" } },
  { id: "composer-dictation-off-recording", width: 480, height: 140, direction: "ltr", isMobile: false, dictationEnabled: false, engine: { status: "recording", duration: 2 } },
];
