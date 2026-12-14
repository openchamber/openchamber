import type { FieldRecordingView } from "@/lib/dictation/fieldDictation";

export const inlineDictationUnit = "inline-dictation-button";

export type InlineDictationScenario = "matrix" | "settings-off" | "unsupported" | "rtl";

export type InlineDictationState = {
  id: string;
  scenario: InlineDictationScenario;
  width: number;
  props: {
    fieldKey: string;
    panelKey: string;
    buttonClassName: string;
    disabled?: boolean;
    iconClassName?: string;
    showFailureToast?: boolean;
  };
  view?: FieldRecordingView;
  withActions?: boolean;
  draws: "start" | "status" | "nothing";
};

const WIDE_BUTTON = "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-interactive-hover focus-visible:bg-interactive-hover disabled:opacity-50";
const COMPACT_BUTTON = "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground disabled:opacity-40";

export function recordingView(status: FieldRecordingView["status"], extra: Partial<FieldRecordingView> = {}): FieldRecordingView {
  return { status, duration: 0, error: null, errorReason: null, partialTranscript: "", ...extra };
}

function state(
  name: string,
  options: Partial<Omit<InlineDictationState, "id" | "props">> & { props?: Partial<InlineDictationState["props"]> } = {},
): InlineDictationState {
  const { props, ...settings } = options;
  const id = `${inlineDictationUnit}-${name}`;
  return {
    id,
    scenario: "matrix",
    width: 320,
    draws: "start",
    props: { fieldKey: `${id}:field`, panelKey: `${id}:panel`, buttonClassName: WIDE_BUTTON, ...props },
    ...settings,
  };
}

export const inlineDictationButtonStates = [
  state("base", { props: { showFailureToast: false } }),
  state("disabled", { props: { disabled: true, buttonClassName: COMPACT_BUTTON } }),
  state("narrow", { width: 96, props: { buttonClassName: COMPACT_BUTTON, iconClassName: "size-3.5" } }),
  state("idle-recording", { view: recordingView("idle") }),
  state("recording", { draws: "status", view: recordingView("recording", { duration: 65 }), withActions: true }),
  state("recording-no-actions", { draws: "status", view: recordingView("recording", { duration: 9 }) }),
  state("downloading", {
    width: 184,
    draws: "status",
    view: recordingView("recording", { duration: 2, errorReason: "model_download_in_progress" }),
    withActions: true,
  }),
  state("uploading", { draws: "status", view: recordingView("uploading"), props: { iconClassName: "size-3.5" } }),
  state("failed", {
    draws: "status",
    view: recordingView("failed", { error: "No speech was detected.", partialTranscript: " \n " }),
    withActions: true,
  }),
  state("failed-partial", {
    draws: "status",
    width: 152,
    view: recordingView("failed", {
      error: "The transcription service disconnected before the last part of the recording could be processed.",
      partialTranscript: "Please update the project notes with the decisions from this afternoon's conversation.",
    }),
    withActions: true,
  }),
  state("settings-off-empty", { scenario: "settings-off", draws: "nothing" }),
  state("settings-off-idle", { scenario: "settings-off", view: recordingView("idle") }),
  state("settings-off-active", {
    scenario: "settings-off",
    draws: "status",
    view: recordingView("recording", { duration: 17 }),
    withActions: true,
    props: { disabled: true },
  }),
  state("unsupported-empty", { scenario: "unsupported", draws: "nothing" }),
  state("unsupported-active", { scenario: "unsupported", draws: "nothing", view: recordingView("recording") }),
  state("rtl-start", { scenario: "rtl", width: 220 }),
  state("rtl", {
    scenario: "rtl",
    width: 184,
    draws: "status",
    view: recordingView("recording", { duration: 3, errorReason: "model_download_in_progress" }),
    withActions: true,
  }),
] as const;

export function inlineDictationStatesFor(scenario: InlineDictationScenario, selected?: string) {
  return inlineDictationButtonStates.filter((state) => state.scenario === scenario && (!selected || state.id === selected));
}
