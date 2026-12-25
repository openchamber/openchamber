import { Clipboard, cleanup, computed, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import type { ComponentProps } from "react";
import type ReactChatMessage from "@/components/chat/ChatMessage";
import type { MessageBodyProps } from "@/components/chat/message/body/messageBodyProps";
import { deriveMessageRole } from "@/components/chat/message/messageRole";
import type { AgentMentionInfo, StreamPhase, ToolPopupContent } from "@/components/chat/message/types";
import { getContextObligatoryMessages } from "@/lib/contextObligatoryMessages";
import { isInvisibleText } from "@/lib/invisibleText";
import { assistantErrorNotice } from "@/lib/messages/assistantError";
import { flattenAssistantTextParts, flattenUserTextParts } from "@/lib/messages/messageText";
import { MessageFreshnessDetector } from "@/lib/messageFreshness";
import { isWaitingSteer } from "@/lib/opencode/model";
import type { Part } from "@/lib/opencode/model";
import { readPromptOrigin } from "@/lib/opencode/prompt-origin";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { turnFooterModel } from "../lib/turn-footer-model";
import { select, snapshot } from "../state/bind";
import { FadeInOnReveal } from "./fade-in-on-reveal";
import { GuestIcon } from "./guest-rail-icon";
import MessageBody from "./message-body";
import { MessageSelectionMark } from "./message-selection-mark";
import { rem } from "./root-size";
import { SteerWaitOutline } from "./steer-wait-outline";
import { plainToast as toast } from "./toast";
import ToolOutputDialog from "./tool-output-dialog";
import { chatColumnWidth, columnMaxWidth } from "./chat-column-width";

type Entry = ComponentProps<typeof ReactChatMessage>["message"];
type Body = Parameters<typeof MessageBody>[0];
type GuestAction = { id: string; label: string; icon: Parameters<typeof GuestIcon>[0]["icon"]; iconSrc?: string; run: (entry: Entry) => void };
type Tools = { expanded: Set<string>; toggle: (toolID: string) => void };
type Selection = { promptUnitKey: string | null; selected?: boolean | null; select: () => void; toggle?: () => void };

export type ChatMessageProps = ComponentProps<typeof ReactChatMessage> & {
  isMobile?: boolean;
  isTablet?: boolean;
  hasTouchInput?: boolean;
  isVSCode?: boolean;
  peek?: boolean;
  stickyTurnHeader?: boolean;
  columnMaxWidth?: number;
  columnPadding?: number;
  visibleParts?: Part[];
  nextUserHidden?: boolean;
  agentMention?: AgentMentionInfo;
  currentContextAgent?: string;
  savedSessionAgent?: string;
  fallbackModel?: { providerId: string; modelId: string } | null;
  cachedTranscript?: boolean;
  showSteerWait?: boolean;
  tools?: Tools;
  selection?: Selection;
  guestActions?: readonly GuestAction[];
  setPinnedIntoContext?: (entry: { sessionID: string; id: string; createdAt: number; role: "user" | "assistant" }, pinned: boolean) => Promise<void>;
  focusColumnInput?: () => void;
  onCopyLink?: () => void;
  onSaveAsSnippet?: (text: string) => void;
  copyAssistantText?: (text: string) => Promise<boolean>;
  copyText?: (text: string) => Promise<boolean>;
  onFork?: (sessionID: string, messageID: string) => void;
  onRevert?: (sessionID: string, messageID: string, files: boolean) => void;
  bodyInputs?: Omit<Partial<Body>, keyof MessageBodyProps>;
  renderBody?: (slot: ChatMessageBodySlot) => JSX.Element;
  testID?: string;
};

export type ChatMessageBodySlot = {
  message: ChatMessageProps["message"];
  parts: Body["parts"];
  isUser: boolean;
  completed: boolean;
  text: string;
};

const CLOSED_POPUP: ToolPopupContent = { open: false, title: "", content: "" };
const COPY_FEEDBACK_MS = 2000;

function meaningfulUserContent(parts: readonly Part[]) {
  return parts.some((part) => part.type !== "text" || !isInvisibleText(part.text));
}

const clipboardCopy = async (text: string) => await Clipboard.writeText(text) !== "failed";

export function ChatMessage(props: ChatMessageProps) {
  const role = computed(() => deriveMessageRole(props.message.info));
  const providers = select(useConfigStore, (state) => state.providers);
  const showReasoning = select(useUIStore, (state) => state.showReasoningTraces);
  const contextPinned = select(useGlobalSessionsStore, (state) => {
    const info = props.message.info;
    return getContextObligatoryMessages(state.entityById.get(info.sessionID)).some((entry) => entry.id === info.id);
  });
  const pinPending = signal(false);
  const copiedCode = signal<string | null>(null);
  const copiedMessage = signal(false);
  const popup = signal<ToolPopupContent>(CLOSED_POPUP);
  const expanded = signal(new Set<string>());
  const headerStarted = signal(false);
  const everStreamed = signal(false);
  let codeTimer: ReturnType<typeof setTimeout> | undefined;
  let messageTimer: ReturnType<typeof setTimeout> | undefined;
  let messageID = props.message.info.id;
  let stickyAgent: string | undefined;
  let stickyProvider: string | null = null;
  let stickyModel: string | undefined;
  let alive = true;
  const fresh = computed(() => role().isUser ? false : MessageFreshnessDetector.getInstance().shouldAnimateMessage(props.message.info, props.message.info.sessionID));
  const phase = computed<StreamPhase>(() => {
    const info = props.message.info;
    return role().isUser || (info.role === "assistant" && Boolean(info.time.completed && info.time.completed > 0)) || !props.isInActiveTurn
      ? "completed"
      : props.activeStreamingPhase ?? "streaming";
  });
  const streaming = () => phase() === "streaming" || phase() === "cooldown";
  const headerID = () => props.assistantHeaderMessageId ?? props.turnGroupingContext?.headerMessageId;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  effect(() => {
    const nextID = props.message.info.id;
    if (nextID !== messageID) {
      messageID = nextID;
      expanded.set(new Set());
      popup.set(CLOSED_POPUP);
      pinPending.set(false);
      copiedCode.set(null);
      copiedMessage.set(false);
      headerStarted.set(false);
      everStreamed.set(false);
      stickyAgent = undefined;
      stickyModel = undefined;
      stickyProvider = null;
    }
    if (streaming()) {
      everStreamed.set(true);
      if (headerID() === nextID && !role().isUser) headerStarted.set(true);
    }
  });
  effect(() => {
    if (role().isUser && props.animateUserOnMount) props.onUserAnimationConsumed?.(props.message.info.id);
  });
  cleanup(() => {
    alive = false;
    if (codeTimer !== undefined) clearTimeout(codeTimer);
    if (messageTimer !== undefined) clearTimeout(messageTimer);
  });
  const copyCode = async (code: string) => {
    const owner = props.message.info.id;
    if (await (props.copyText ?? clipboardCopy)(code) && alive && props.message.info.id === owner) {
      if (codeTimer !== undefined) clearTimeout(codeTimer);
      copiedCode.set(code);
      codeTimer = setTimeout(() => copiedCode.set(null), COPY_FEEDBACK_MS);
    }
  };
  const copyMessage = async (text: string, isUser: boolean) => {
    const owner = props.message.info.id;
    const ok = await (isUser ? props.copyText ?? clipboardCopy : props.copyAssistantText ?? clipboardCopy)(text);
    if (ok && isUser && alive && props.message.info.id === owner) {
      if (messageTimer !== undefined) clearTimeout(messageTimer);
      copiedMessage.set(true);
      messageTimer = setTimeout(() => copiedMessage.set(false), COPY_FEEDBACK_MS);
    }
    return ok;
  };
  const toggleTool = (toolID: string) => {
    if (props.tools) {
      props.tools.toggle(toolID);
      return;
    }
    expanded.update((before) => {
      const next = new Set(before);
      if (!next.delete(toolID)) next.add(toolID);
      return next;
    });
  };
  const togglePin = async () => {
    const update = props.setPinnedIntoContext;
    const info = props.message.info;
    const createdAt = info.time?.created;
    if (!update || !info.sessionID || !createdAt || pinPending()) return;
    pinPending.set(true);
    try {
      await update({ sessionID: info.sessionID, id: info.id, createdAt, role: role().isUser ? "user" : "assistant" }, !contextPinned());
      if (alive && props.message.info.id === info.id) props.focusColumnInput?.();
    } catch {
      toast.error(t("chat.messageBody.actions.contextPinFailed"));
    } finally {
      if (alive && props.message.info.id === info.id) pinPending.set(false);
    }
  };

  return () => {
    const info = props.message.info;
    const { isUser } = role();
    const group = props.turnGroupingContext;
    const pending = isWaitingSteer(info);
    const historyLocked = pending || props.cachedTranscript;
    const mobile = props.isMobile ?? false;
    const assistant = info.role === "assistant" ? info : null;
    const following = props.nextMessage;
    const nextRole = following ? deriveMessageRole(following.info) : null;
    const followedByAssistant = !isUser && (group ? !group.isLastAssistantInTurn : nextRole?.role === "assistant" && !nextRole.isUser);
    const nextHidden = props.nextUserHidden ?? (nextRole?.isUser && following ? !readPromptOrigin(following.info) && !meaningfulUserContent(following.parts) : false);
    const reasoning = showReasoning();
    const parts = props.visibleParts ?? (reasoning ? props.message.parts : props.message.parts.filter((part) => part.type !== "reasoning"));
    const origin = readPromptOrigin(info);
    if (isUser && !origin && !meaningfulUserContent(parts)) return null;
    const error = !isUser && !followedByAssistant ? assistantErrorNotice(info)?.text : undefined;
    const text = isUser ? flattenUserTextParts(parts) : error?.trim() ? error : flattenAssistantTextParts(parts);
    const earlier = isUser ? undefined : group?.earlierAssistantText;
    const mention = isUser ? parts.find((part) => part.type === "agent") : undefined;
    const agentMention = props.agentMention ?? (mention?.type === "agent" && mention.name ? { name: mention.name, token: `@${mention.name}` } : undefined);
    const agent = assistant?.agent?.trim() || (props.isInActiveTurn ? props.currentContextAgent || props.savedSessionAgent : undefined);
    const provider = assistant?.providerID?.trim() || props.fallbackModel?.providerId || null;
    const model = assistant?.modelID?.trim() || props.fallbackModel?.modelId || null;
    const footerModel = turnFooterModel(providers(), provider, model, assistant?.variant?.trim() || group?.assistantVariant);
    if (agent) stickyAgent = agent;
    if (provider) stickyProvider = provider;
    if (footerModel.name) stickyModel = footerModel.name;
    const variant = isUser ? undefined : footerModel.variant;
    const activePhase = phase();
    const completed = isUser || Boolean(assistant?.time.completed && assistant.time.completed > 0);
    const showHeader = !isUser && (!headerID() || (headerID() === info.id && (activePhase === "completed" || streaming() || headerStarted())));
    const allowAnimation = fresh() && !("animationSettled" in info && info.animationSettled) && !streaming() && !everStreamed();
    const showWait = pending && props.showSteerWait;
    const selectPrompt = props.selection?.promptUnitKey ?? null;
    const pinAction = !props.isVSCode && info.time?.created && (!isUser || !historyLocked) && props.setPinnedIntoContext ? () => void togglePin() : undefined;
    const revert = historyLocked ? undefined : (files: boolean) => {
      if (props.onRevert) props.onRevert(info.sessionID, info.id, files);
      else void snapshot(useSessionUIStore).revertToMessage(info.sessionID, info.id, { files }).catch(() => undefined);
    };
    const fork = historyLocked ? undefined : () => {
      if (props.onFork) props.onFork(info.sessionID, info.id);
      else snapshot(useSessionUIStore).forkFromMessage(info.sessionID, info.id);
    };
    const actions = props.guestActions?.map((entry) => ({
      id: entry.id, label: entry.label, icon: <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} className="size-3.5" />,
      onSelect: () => entry.run(props.message),
    }));
    const body = {
      ...props.bodyInputs,
      messageId: info.id, parts, isUser, isMessageCompleted: completed, messageFinish: assistant?.finish,
      messageCreatedAt: info.time?.created, isMobile: mobile, alwaysShowActions: mobile || (props.isTablet ?? false),
      hasTouchInput: props.hasTouchInput, copiedCode: copiedCode(), onCopyCode: (code: string) => void copyCode(code),
      expandedTools: props.tools?.expanded ?? expanded(), onToggleTool: toggleTool, onShowPopup: popup.set,
      streamPhase: activePhase, allowAnimation, shouldShowHeader: showHeader, hasTextContent: text.length > 0,
      onCopyMessage: () => copyMessage(text, isUser), onCopyLink: props.onCopyLink, copiedMessage: copiedMessage(),
      onSelectMessages: props.selection?.select, showReasoningTraces: reasoning, agentMention,
      contextPinned: contextPinned(), contextPinPending: pinPending(), onToggleContextPin: pinAction,
      errorMessage: error, errorResponseBody: error ? assistant?.error?.response?.body.trim() || undefined : undefined,
      extraActions: actions,
    };
    return (
      <>
        <View
          testID={props.testID} class={`w-full ${isUser ? mobile ? "pt-2" : "pt-4" : ""} ${isUser || group || followedByAssistant || nextHidden ? "" : "pb-2"}`}
        >
          <View class="relative mx-auto w-full" style={{ maxWidth: props.columnMaxWidth ?? columnMaxWidth(chatColumnWidth()), paddingHorizontal: props.columnPadding ?? rem(0.75) }}>
            {isUser ? (
              <FadeInOnReveal forceAnimation skipAnimation={!props.animateUserOnMount} ignoreContextDisabled respectReducedMotion>
                <View class={`relative flex-col items-end ${!mobile && props.stickyTurnHeader ? "pb-3" : ""}`}>
                  <MessageSelectionMark
                    sessionId={info.sessionID} unitKey={selectPrompt} kind="prompt"
                    selected={props.selection?.selected} onToggle={props.selection?.toggle}
                  />
                  <View class={`max-w-[85%] ${props.peek ? "pb-3" : ""}`}>
                    {showWait ? <Text testID={id("waiting")} class="absolute size-px select-none overflow-hidden opacity-0" accessibilityLiveRegion="polite" accessibilityLabel={t("chat.messageBody.status.waitingForAgent")}>{t("chat.messageBody.status.waitingForAgent")}</Text> : null}
                    <View
                      testID={id("bubble")}
                      class={`relative rounded-xl rounded-br-sm border bg-chat-user-message-bg px-5 py-3 ${showWait ? "border-transparent" : "border-chat-user-message-border"}`}
                    >
                      {showWait ? <SteerWaitOutline /> : null}
                      {props.renderBody ? props.renderBody({ message: props.message, parts, isUser, completed, text }) : (
                        <MessageBody
                          {...body} isPending={pending} onFork={fork} onRevert={revert} promptOrigin={origin}
                          onSaveAsSnippet={props.onSaveAsSnippet ? () => props.onSaveAsSnippet?.(text) : undefined}
                        />
                      )}
                    </View>
                  </View>
                  <MessageBody
                    {...body} isPending={pending} onFork={fork} onRevert={revert} userMessagePart="actions"
                    onSaveAsSnippet={props.onSaveAsSnippet ? () => props.onSaveAsSnippet?.(text) : undefined}
                  />
                </View>
              </FadeInOnReveal>
            ) : (
              <View class="relative">
                {props.renderBody ? props.renderBody({ message: props.message, parts, isUser, completed, text }) : (
                  <MessageBody
                    {...body} sessionId={info.sessionID} messageCompletedAt={assistant?.time.completed}
                    onCopyTurn={earlier ? () => copyMessage([...earlier, text].filter(Boolean).join("\n\n"), false) : undefined}
                    turnGroupingContext={group} reviewTransferDirection={props.reviewTransferDirection}
                    footerProviderID={stickyProvider} footerModelName={stickyModel} footerAgentName={stickyAgent} footerVariant={variant}
                  />
                )}
              </View>
            )}
          </View>
        </View>
        <ToolOutputDialog popup={popup()} onOpenChange={(open: boolean) => popup.update((before) => ({ ...before, open }))} isMobile={mobile} testID={id("tool-output")} />
      </>
    );
  };
}

export default ChatMessage;
