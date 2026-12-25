import { cleanup, signal, View, windowSize } from "nsh";
import type { JSX, ViewProps, ViewRef } from "nsh";
import type { ComponentProps } from "react";

import type { ComposerSlot as ReactComposerSlot } from "@/components/chat/column/ComposerSlot";
import { formatAgentStatus } from "@/lib/agentStatus";
import type { useSlotComposerRecording } from "@/lib/dictation/composerRecording";
import { getProviderModelDisplayName } from "@/lib/modelDisplay";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { useConfigStore } from "@/stores/useConfigStore";

import { locale, t, translate } from "../lib/i18n";
import { composerFooterClasses } from "./composer-footer.states";
import { DictationStatusControls } from "./dictation-status-controls";
import { FormDock } from "./form-dock";
import type { FormDockProps } from "./form-dock";
import { MessageSelectionBar } from "./message-selection-bar";
import type { MessageSelectionBarProps } from "./message-selection-bar";
import { PermissionDock } from "./permission-dock";
import type { PermissionDockProps } from "./permission-dock";
import { ReadOnlyPromptBanner } from "./read-only-prompt-banner";
import { rem } from "./root-size";
import ScrollToBottomButton from "./scroll-to-bottom-button";
import { FolderGoneMoveButton } from "./session-folder-missing-row";
import { StatusRowContainer } from "./status-row-container";

type InputSlotProps = {
  active: boolean;
  scrollToBottom: () => void;
  draftPresentationExiting: boolean;
  promptReadOnly: boolean;
};

export type ComposerSlotProps = Omit<ComponentProps<typeof ReactComposerSlot>,
  "attachComposerSlot" | "onStatusOverlayNode"
> & {
  attachComposerSlot?: (node: ViewRef | null) => void;
  onStatusOverlayNode?: (node: ViewRef | null) => void;
  onLayout?: ViewProps["onLayout"];
  glideStyle?: ViewProps["style"];
  onStatusOverlayLayout?: ViewProps["onLayout"];
  renderChatInput?: (props: InputSlotProps) => JSX.Element;
  pinned?: boolean;
  connectionUnavailable?: boolean;
  connectionNotice?: JSX.Element;
  floatingPanelClearance?: number;
  draftBottomPadding?: number;
  inputColumnStyle?: ViewProps["style"];
  outsideFolder?: { name: string; missing: boolean; machine?: string };
  operatorChild?: boolean;
  onAbortOperation?: (sessionId: string) => void | Promise<void>;
  recording?: ReturnType<typeof useSlotComposerRecording>;
  hasRecording?: boolean;
  waitingPageStatus?: { providerId: string | null; modelId: string | null } | null;
  /** The model writing the answer in flight, for the status row while the turn streams. */
  streamingModel?: { providerId: string; modelId: string } | null;
  canBackground?: boolean;
  onBackgroundWork?: () => void;
  permissionDock?: Omit<PermissionDockProps, "sessionId" | "directory" | "hidden">;
  formDock?: Omit<FormDockProps, "sessionId" | "directory" | "hidden">;
  selectionBar?: Pick<MessageSelectionBarProps, "selectedCount" | "onEnd" | "exportSelection" | "copyOnly" | "imageTarget">;
  testID?: string;
};

const inputColumnPadding = (slotWidth: number) => {
  const viewport = windowSize().width;
  return viewport >= 1024
    ? Math.max(rem(1), Math.min(rem(1.5), slotWidth * 0.03))
    : Math.max(rem(0.75), Math.min(rem(1), viewport * 0.025));
};

function ComposerRiders(props: ComposerSlotProps) {
  cleanup(() => props.onStatusOverlayNode?.(null));
  const shadowOffset = () => (props.floatingPanelClearance ?? 0) + 8;
  const ridersWidth = signal(0);
  const columnPadding = () => inputColumnPadding(ridersWidth());
  const pageModel = () => {
    const page = props.waitingPageStatus;
    return page?.providerId && page.modelId ? { providerId: page.providerId, modelId: page.modelId } : null;
  };
  // React's pill while a turn streams reads "<model> is composing"; the model is the one writing the
  // answer in flight, so the label comes from the same formatter React uses.
  const workingLabel = (): string | null => {
    if (!props.sessionIsWorking) return null;
    const model = props.streamingModel;
    const name = model
      ? useConfigStore(({ providers }) => {
        const provider = providers.find(({ id }) => id === model.providerId);
        return getProviderModelDisplayName(provider, model.modelId) || null;
      })
      : null;
    return formatAgentStatus(translate, locale(), { key: "chat.agentStatus.composing" }, name);
  };
  return (
    <View class="absolute inset-x-0 bottom-full" style={{ pointerEvents: "box-none" }} onLayout={({ bounds }) => ridersWidth.set(bounds.size.width)}>
      <ScrollToBottomButton
        visible={props.showScrollToBottom}
        working={props.sessionIsWorking}
        workingLabel={workingLabel()}
        canBackground={props.canBackground}
        onBackgroundWork={props.onBackgroundWork}
        onClick={props.onResumeToLatest}
        floatingPanelClearance={props.floatingPanelClearance}
        testID={props.testID ? `${props.testID}-scroll` : undefined}
      />
      <View
        class="absolute inset-x-0 transition-opacity duration-100"
        style={{ bottom: shadowOffset(), opacity: props.userOwnsScroll ? 0 : 1, pointerEvents: props.userOwnsScroll ? "none" : "box-none" }}
        accessibilityElementsHidden={props.userOwnsScroll}
      >
        <View class="mx-auto w-full max-w-3xl" style={props.inputColumnStyle ?? { paddingHorizontal: columnPadding() }}>
          <View ref={(node) => props.onStatusOverlayNode?.(node)} onLayout={props.onStatusOverlayLayout}>
            <StatusRowContainer
              backgroundWork={props.onBackgroundWork}
              registerBackgroundSessionWork={(handler) => shortcutRegistry.register("background_session_work", handler)}
              activeModel={pageModel() ?? (props.waitingPageStatus ? null : props.streamingModel ?? null)}
              working={props.waitingPageStatus ? {
                isWorking: true, status: { key: "chat.agentStatus.waitingAnswer" }, isGenericStatus: false,
                isWaitingForPermission: false, abortActive: false, retryInfo: null, canBackground: props.canBackground ?? false,
              } : props.sessionIsWorking ? {
                // React's status row during a streamed turn: "<model> is composing".
                isWorking: true, status: { key: "chat.agentStatus.composing" }, isGenericStatus: false,
                isWaitingForPermission: false, abortActive: false, retryInfo: null, canBackground: props.canBackground ?? false,
              } : undefined}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

function ReadOnlyComposer(props: ComposerSlotProps) {
  const directoryText = () => {
    const outside = props.outsideFolder;
    if (!outside) {
      return t(props.operatorChild ? "chat.container.readOnlyOperatorChildPromptBanner" : "chat.container.readOnlySubagentPromptBanner");
    }
    if (outside.missing && outside.machine !== undefined) {
      return t("chat.container.readOnlyFolderMissingBannerOnMachine", { name: outside.name, machine: outside.machine || t("sessions.sidebar.group.machine") });
    }
    return t(outside.missing ? "chat.container.readOnlyFolderMissingBanner" : "chat.container.readOnlyFolderOutsideBanner", { name: outside.name });
  };
  const busy = () => props.sessionStatusType !== "idle";

  return (
    <>
      <PermissionDock {...props.permissionDock} sessionId={props.currentSessionId} directory={props.directory} hidden={false} />
      <FormDock {...props.formDock} sessionId={props.currentSessionId} directory={props.directory} hidden={props.permissionCount > 0} />
      <ReadOnlyPromptBanner
        testID={props.testID ? `${props.testID}-read-only` : undefined}
        text={props.spaceArchiveName === null ? directoryText() : t("spaces.archive.readOnlyBanner", { name: props.spaceArchiveName })}
        onStop={props.spaceArchiveName === null && props.currentSessionId && busy() && props.onAbortOperation
          ? () => { if (props.currentSessionId) void props.onAbortOperation?.(props.currentSessionId); }
          : undefined}
        stopLabel={t("chat.chatInput.actions.stopGeneratingAria")}
        {...{ offline: props.connectionUnavailable }}
        action={props.spaceArchiveName === null && props.outsideFolder?.missing
          ? <FolderGoneMoveButton sessionId={props.currentSessionId} directory={props.directory ?? props.outsideFolder.name} busy={busy()} />
          : null}
        leading={props.recording ? (
          <DictationStatusControls
            view={props.recording.view}
            actions={props.recording.actions}
            buttonClassName="-my-1.5 text-muted-foreground hover:text-foreground"
          />
        ) : null}
      />
    </>
  );
}

export function ComposerSlot(props: ComposerSlotProps) {
  cleanup(() => props.attachComposerSlot?.(null));
  const slotWidth = signal(0);
  const draftCentered = () => !props.isDesktopExpandedInput && props.draftLayoutVisible && !props.useCompactDraftLayout;
  const connectionHost = () => props.active && !props.pinned;
  const selectionVisible = () => (props.promptReadOnly || Boolean(props.selectionBar)) && props.messageSelectionActive && props.currentSessionId !== null;
  return (
    <View
      testID={props.testID}
      ref={(node) => props.attachComposerSlot?.(node)}
      onLayout={(event) => {
        slotWidth.set(event.bounds.size.width);
        props.onLayout?.(event);
      }}
      class={[
        "z-10 min-h-0 shrink",
        props.floatingComposer ? "absolute inset-x-0 bottom-0" : "relative",
        // Expanded, the slot is a column that fills the chat surface (React's flex-1 min-h-0).
        props.isDesktopExpandedInput ? "flex flex-col" : connectionHost() && props.connectionUnavailable ? "flex-col" : "flex-row",
        props.isDesktopExpandedInput ? "flex-1" : "",
        draftCentered() ? "flex-1 items-center justify-center" : "",
      ].join(" ")}
      style={draftCentered() ? { paddingBottom: props.draftBottomPadding ?? windowSize().height * 0.06 } : props.glideStyle}
    >
      {props.showRiders ? <ComposerRiders {...props} /> : null}
      {connectionHost() ? props.connectionNotice ?? null : null}
      {selectionVisible() && props.currentSessionId ? (
        <View class="mx-auto w-full max-w-3xl pb-4" style={props.inputColumnStyle ?? { paddingHorizontal: inputColumnPadding(slotWidth()) }}>
          <MessageSelectionBar
            selectedCount={props.selectionBar?.selectedCount}
            copyOnly={props.selectionBar?.copyOnly}
            imageTarget={props.selectionBar?.imageTarget}
            onEnd={props.selectionBar?.onEnd}
            exportSelection={props.selectionBar?.exportSelection}
            sessionId={props.currentSessionId}
            directory={props.directory ?? null}
            isMobile={props.isMobile}
            radius={(props.isMobile ? composerFooterClasses.mobile : composerFooterClasses.desktop).radius}
          />
        </View>
      ) : props.promptReadOnly ? <ReadOnlyComposer {...props} /> : null}
      {(!props.promptReadOnly || (props.hasRecording ?? props.recording != null)) && props.renderChatInput ? (
        <View class={props.isDesktopExpandedInput ? "min-h-0 min-w-0 flex-1 flex-col" : "min-w-0 flex-1"} style={{ display: props.promptReadOnly || selectionVisible() ? "none" : "flex" }} accessibilityElementsHidden={props.promptReadOnly || selectionVisible()}>
          {props.renderChatInput({
            get active() { return props.active && !selectionVisible(); },
            get scrollToBottom() { return props.scrollToBottomOnSend; },
            get draftPresentationExiting() { return props.draftPresentationExiting; },
            get promptReadOnly() { return props.promptReadOnly; },
          })}
        </View>
      ) : null}
    </View>
  );
}
