import type { ComposerSlotProps } from "./composer-slot";

const base = {
  floatingComposer: false,
  isDesktopExpandedInput: false,
  draftLayoutVisible: false,
  useCompactDraftLayout: false,
  draftPresentationExiting: false,
  showRiders: false,
  showScrollToBottom: false,
  sessionIsWorking: false,
  userOwnsScroll: false,
  promptReadOnly: true,
  messageSelectionActive: false,
  currentSessionId: "ses_composer",
  directory: undefined,
  isMobile: false,
  permissionCount: 0,
  spaceArchiveName: null,
  sessionStatusType: "idle",
  active: false,
} satisfies Partial<ComposerSlotProps>;

type SlotStateProps = Omit<ComposerSlotProps, "onResumeToLatest" | "scrollToBottomOnSend">;
type Variant = {
  width?: number;
  direction?: "rtl";
  props?: Partial<SlotStateProps>;
};

function state(name: string, variant: Variant = {}) {
  const id = `composer-slot-${name}`;
  const direction: "ltr" | "rtl" = variant.direction ?? "ltr";
  return {
    id,
    width: variant.width ?? 520,
    direction,
    props: { ...base, currentSessionId: id, ...variant.props } satisfies SlotStateProps,
  };
}

export const composerSlotHeight = 156;
export const composerSlotStates = [
  state("read-only"),
  state("stop", { props: { sessionStatusType: "busy" } }),
  state("owned", { props: { operatorChild: true, sessionStatusType: "busy" } }),
  state("archive", { props: { spaceArchiveName: "Архів особливо довгого проєкту із завданнями для кількох команд", sessionStatusType: "busy" } }),
  state("outside-folder", { props: { outsideFolder: { name: "outside", missing: false } } }),
  state("missing-folder", { props: { directory: "/missing", outsideFolder: { name: "missing", missing: true } } }),
  state("selection", { props: { messageSelectionActive: true, isMobile: true } }),
  state("form-blocked", { props: { permissionCount: 1 } }),
  state("pinned", { props: { active: true, pinned: true } }),
  state("floating", { props: { floatingComposer: true, showRiders: true, showScrollToBottom: true } }),
  state("working", { props: { showRiders: true, showScrollToBottom: true, sessionIsWorking: true } }),
  state("input", { props: { promptReadOnly: false, currentSessionId: null } }),
  state("expanded", { props: { isDesktopExpandedInput: true, promptReadOnly: false, currentSessionId: null } }),
  state("draft", { props: { draftLayoutVisible: true, promptReadOnly: false, currentSessionId: null } }),
  state("compact", { props: { draftLayoutVisible: true, useCompactDraftLayout: true, draftPresentationExiting: true, promptReadOnly: false, currentSessionId: null } }),
  state("narrow", { width: 244, props: { isMobile: true, spaceArchiveName: "Archived work with a very long project name across several words" } }),
  state("rtl", { direction: "rtl", props: { spaceArchiveName: "أرشيف المشروع", floatingComposer: true } }),
];
