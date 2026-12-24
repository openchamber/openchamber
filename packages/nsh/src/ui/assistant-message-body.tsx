import { computed, signal, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import type { ComponentProps } from "react";

import { shownEffortLabel } from "@/components/chat/mobileControlsUtils";
import type { MessageSlice } from "@/components/chat/lib/turns/timelineRows";
import type { MessageBodyProps } from "@/components/chat/message/body/messageBodyProps";
import type { ForkSessionDialog as ReactForkSessionDialog } from "@/components/session/ForkSessionDialog";
import { isInvisibleText } from "@/lib/invisibleText";
import { flattenAssistantTextParts } from "@/lib/messages/messageText";
import type { Session } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { formatTurnDuration } from "../lib/timeFormat";
import { select } from "../state/bind";

import { AssistantMessageActionButtons } from "./assistant-message-action-buttons";
import { AssistantTurnActionButtons } from "./assistant-turn-action-buttons";
import { AssistantTurnFooter } from "./assistant-turn-footer";
import { ErrorResponseDetails } from "./error-response-details";
import { FadeInOnReveal } from "./fade-in-on-reveal";
import { MessageFilesDisplay } from "./file-attachment";
import { ForkSessionDialog } from "./fork-session-dialog";
import { Icon } from "./icon";
import { LongErrorText } from "./long-error-text";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { SaveProjectPlanDialog } from "./save-project-plan-dialog";
import { TextSelectionMenu } from "./text-selection-menu";
import { useAssistantRenderedParts } from "./use-assistant-rendered-parts";
import { useFooterSheetActions } from "./use-footer-sheet-actions";

type ExtraAction = NonNullable<MessageBodyProps["extraActions"]>[number];
type Fork = {
  open: boolean;
  setOpen: (open: boolean) => void;
  submitting: boolean;
  onOpen: () => void;
  fromHere: () => void;
  multiRun: () => void;
  askOtherModels: () => void;
  askOtherModelsSession: Session | null;
  setAskOtherModelsSession: (session: Session | null) => void;
  onConfirm: ComponentProps<typeof ReactForkSessionDialog>["onConfirm"];
};

type Plan = {
  open: boolean;
  setOpen: (open: boolean) => void;
  mounted: boolean;
  title: string;
  saving: boolean;
  onOpen: () => void;
  onSave: (title: string) => Promise<void> | void;
};

type ReviewTransfer = {
  ariaLabel: string;
  tooltip: string;
  onClick: () => void | Promise<void>;
};

export type AssistantMessageBodyProps = Omit<MessageBodyProps, "isUser" | "extraActions"> & {
  extraActions?: Array<Omit<ExtraAction, "icon"> & { icon: JSX.Element }>;
  slice?: MessageSlice | null;
  answerSelectionKey?: string | null;
  chatSurfaceMode?: "default" | "mini-chat" | "peek";
  isVSCode?: boolean;
  effectiveDirectory?: string;
  sessionProjectRef?: { path: string } | null;
  currentProjectRef?: { path: string } | null;
  plan?: Plan;
  fork?: Fork;
  reviewTransferAction?: ReviewTransfer;
  shareShownMessageAsImage?: () => Promise<void>;
  shareTurnAsImage?: () => Promise<void>;
  tts?: { isPlaying: boolean; play: (text: string) => Promise<void>; stop: () => void };
  footerTimestamp?: string | null;
  footerFactsRef?: (node: ViewRef) => void;
  testID?: string;
};

const noop = () => undefined;
const noopAsync = async () => undefined;
const inlineActions = "mt-2 mb-1 flex-row items-center gap-1.5";

export function ErrorContent(props: Pick<AssistantMessageBodyProps, "errorMessage" | "errorResponseBody" | "testID"> & Partial<Pick<AssistantMessageBodyProps, "onShowPopup">> & { afterText?: boolean }) {
  return (
    <FadeInOnReveal>
      <View testID={props.testID ? `${props.testID}-error` : undefined} class={`relative max-w-full rounded-2xl bg-status-info-background px-4 py-3 ${props.afterText ? "mt-2" : "mt-3"}`}>
        <View class="flex-row items-center gap-3">
          <Icon name="information" class="size-4 shrink-0 text-status-info" />
          <View class="min-w-0 flex-1">
            <LongErrorText text={props.errorMessage ?? ""} testID={props.testID ? `${props.testID}-long-error` : undefined}
              renderText={(content) => <SimpleMarkdownRenderer singleTilde={false} content={content} onShowPopup={props.onShowPopup} enableFileReferences={false} />} />
          </View>
        </View>
        {props.errorResponseBody ? <ErrorResponseDetails body={props.errorResponseBody} class="mt-1 ps-7"
          testID={props.testID ? `${props.testID}-details` : undefined} /> : null}
      </View>
    </FadeInOnReveal>
  );
}

export function AssistantMessageBody(props: AssistantMessageBodyProps) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const bodyNode = signal<ViewRef | null>(null);
  const textNode = signal<ViewRef | null>(null);
  const actionSheetOpen = signal(false);
  const actionMenuOpen = signal(false);
  const visibleParts = computed(() => props.parts.filter((entry) => entry.type !== "text" || !isInvisibleText(entry.text)));
  const assistantPlanText = computed(() => flattenAssistantTextParts(visibleParts().filter((entry) => entry.type === "text")));
  const touch = () => props.hasTouchInput ?? props.isMobile;
  const showActions = () => props.alwaysShowActions ?? props.isMobile;
  const isSliceEnd = () => !props.slice?.to;
  const hasStop = () => props.messageFinish === "stop";
  const turnDurationText = () => {
    const userCreatedAt = props.turnGroupingContext?.userMessageCreatedAt;
    const completedAt = props.messageCompletedAt;
    if (!props.turnGroupingContext?.isLastAssistantInTurn || !hasStop() || userCreatedAt === undefined || completedAt === undefined) return undefined;
    return completedAt > userCreatedAt ? formatTurnDuration(completedAt - userCreatedAt) : undefined;
  };
  const mini = () => props.chatSurfaceMode === "mini-chat";
  const peek = () => props.chatSurfaceMode === "peek";
  const review = () => props.reviewTransferDirection === "review-to-original";
  const desktopActions = () => !props.isVSCode && !mini() && !props.isMobile;
  const canCopy = () => Boolean(props.hasTextContent && props.isMessageCompleted);
  const hasFooter = () => Boolean(props.turnGroupingContext?.isLastAssistantInTurn && !props.turnGroupingContext.footerMovesOn && props.hasTextContent && (hasStop() || props.errorMessage) && !peek());
  const splitActions = select(useUIStore, (state) => state.showSplitAssistantMessageActions);
  const ttsEnabled = select(useConfigStore, (state) => state.showMessageTTSButtons);
  const standalone = () => splitActions() && canCopy() && !peek() && !hasFooter();
  const continuationSpacing = () => {
    const from = props.slice?.from;
    if (!from?.offset) return "";
    const first = visibleParts().find((entry) => entry.id === from.partId);
    if (first?.type !== "text") return "";
    const text = first.text.slice(from.offset);
    if (isInvisibleText(text)) return "";
    return /^ {0,3}#{1,6} /.test(text) ? "pt-5" : "pt-[10.4px]";
  };
  const errorFollowsText = () => {
    const parts = visibleParts();
    const from = props.slice?.from;
    const start = from ? parts.findIndex((entry) => entry.id === from.partId) : 0;
    if (start < 0 || standalone()) return false;
    const last = parts.slice(start).findLast((entry) => entry.type !== "file");
    if (last?.type !== "text") return false;
    return !from || last.id !== from.partId || !isInvisibleText(last.text.slice(from.offset));
  };
  const lastText = () => standalone() ? visibleParts().findLastIndex(({ type }) => type === "text") : -1;
  const onCopyFooter = () => props.onCopyTurn ?? props.onCopyMessage;
  const messageButtons = () => (
    <AssistantMessageActionButtons hasCopyableText={canCopy()} isTouchContext={touch()} onCopyMessage={props.onCopyMessage} onCopyLink={props.onCopyLink}
      onShareImage={props.shareShownMessageAsImage ?? noopAsync} ttsText={assistantPlanText()} ttsReadingKey={props.messageId}
      reviewTransferAction={props.isMobile || props.isVSCode ? undefined : props.reviewTransferAction}
      extraActions={props.extraActions} chatSurfaceMode={props.chatSurfaceMode} tts={props.tts} testID={part("message-actions")} />
  );
  const renderedParts = () => useAssistantRenderedParts({
    messageId: props.messageId, sessionId: props.sessionId, visibleParts: visibleParts(),
    messageTextContentRef: textNode.set, messageActionButtons: messageButtons(), answerSelectionKey: props.answerSelectionKey ?? null,
    effectiveStreamPhase: hasStop() ? "completed" : props.streamPhase, turnGroupingContext: props.turnGroupingContext,
    showReasoningTraces: props.showReasoningTraces ?? false, expandedTools: props.expandedTools, onToggleTool: props.onToggleTool,
    onShowPopup: props.onShowPopup, isMobile: props.isMobile, alwaysShowMessageActions: showActions(),
    shouldShowStandaloneMessageActions: standalone(), lastRenderableTextPartIndex: lastText(), slice: props.slice,
  });

  return () => {
    const showFooter = hasFooter() && isSliceEnd();
    const footerActions = showFooter ? useFooterSheetActions({
      assistantPlanText: assistantPlanText(), canUseProjectPlanActions: desktopActions(), currentProjectRef: props.currentProjectRef,
      contextPinPending: props.contextPinPending, contextPinned: props.contextPinned, extraActions: props.extraActions,
      handleForkClick: props.fork?.onOpen ?? noop, handleForkFromHere: props.fork?.fromHere ?? noop, handleSaveAsPlanClick: props.plan?.onOpen ?? noop,
      hasCopyableText: canCopy(), isFooterTTSPlaying: props.tts?.isPlaying ?? false, isMiniChatSurface: mini(), isReviewSessionView: review(),
      onCopyFooter: onCopyFooter(), onCopyLink: props.onCopyLink, onSelectMessages: props.onSelectMessages, onToggleContextPin: props.onToggleContextPin,
      playFooterTTS: props.tts?.play ?? noopAsync, stopFooterTTS: props.tts?.stop ?? noop,
      reviewTransferAction: props.isMobile || props.isVSCode ? undefined : props.reviewTransferAction,
      shareTurnAsImage: props.shareTurnAsImage ?? noopAsync, showMessageTTSButtons: ttsEnabled(),
    }) : [];
    return (
      <View ref={bodyNode.set} testID={props.testID} class="group/message relative w-full">
        <TextSelectionMenu containerRef={bodyNode} readingKey={props.messageId} canReadAloud={!mini() && ttsEnabled()} />
        {desktopActions() && props.plan?.mounted ? (
          <SaveProjectPlanDialog open={props.plan.open} onOpenChange={props.plan.setOpen} initialTitle={props.plan.title}
            sourceText={assistantPlanText()} saving={props.plan.saving} onSave={props.plan.onSave} />
        ) : null}
        {props.fork?.open ? (
          <ForkSessionDialog open onOpenChange={props.fork.setOpen} projectDirectory={props.effectiveDirectory ?? null}
            sourceSessionId={props.sessionId ?? null} worktreeProjectDirectory={props.sessionProjectRef?.path ?? null}
            submitting={props.fork.submitting} onConfirm={props.fork.onConfirm} />
        ) : null}
        <View class={`overflow-hidden text-foreground/90 ${continuationSpacing()}`}>
          {renderedParts()}
          {props.errorMessage && isSliceEnd() ? <ErrorContent errorMessage={props.errorMessage} errorResponseBody={props.errorResponseBody} onShowPopup={props.onShowPopup} testID={props.testID} afterText={errorFollowsText()} /> : null}
        </View>
        {isSliceEnd() ? <MessageFilesDisplay files={props.parts} onShowPopup={props.onShowPopup} /> : null}
        {standalone() && isSliceEnd() && lastText() < 0 ? <View class={inlineActions}>{messageButtons()}</View> : null}
        {showFooter ? (
          <AssistantTurnFooter footerFactsRef={props.footerFactsRef} footerModelName={props.footerModelName} footerProviderID={props.footerProviderID}
            footerAgentName={props.footerAgentName} footerEffortLabel={props.footerVariant ? shownEffortLabel(props.footerVariant) : null}
            turnDurationText={turnDurationText()} footerTimestamp={props.footerTimestamp ?? null}
            alwaysShowMessageActions={showActions()} isTouchContext={touch()} actionSheetOpen={actionSheetOpen()} setActionSheetOpen={actionSheetOpen.set} actionMenuOpen={actionMenuOpen()}
            actionButtons={<AssistantTurnActionButtons inFooter onCopyFooter={onCopyFooter()} hasCopyableText={canCopy()} isTouchContext={touch()}
              isFooterTTSPlaying={props.tts?.isPlaying ?? false} stopFooterTTS={props.tts?.stop ?? noop} isMiniChatSurface={mini()} isReviewSessionView={review()}
              handleForkFromHere={props.fork?.fromHere ?? noop} handleForkClick={props.fork?.onOpen ?? noop} canShowMultiRunAction={desktopActions()}
              turnId={props.turnGroupingContext?.turnId} handleAskOtherModels={props.fork?.askOtherModels ?? noop} handleForkMultiRun={props.fork?.multiRun ?? noop}
              onToggleContextPin={props.onToggleContextPin} contextPinned={props.contextPinned} contextPinPending={props.contextPinPending}
              footerMenuActions={footerActions.filter((action: Parameters<typeof AssistantTurnFooter>[0]["footerSheetActions"][number]) => !action.onPointerRow)}
              askOtherModelsSession={props.fork?.askOtherModelsSession ?? null} setAskOtherModelsSession={props.fork?.setAskOtherModelsSession ?? noop}
              onMenuOpenChange={actionMenuOpen.set} />}
            isMiniChatSurface={mini()} isLastAssistantInTurn={props.turnGroupingContext?.isLastAssistantInTurn ?? false} hasStopFinish={hasStop()}
            turnGroupingContext={props.turnGroupingContext} footerSheetActions={footerActions} testID={part("footer")} />
        ) : null}
      </View>
    );
  };
}
