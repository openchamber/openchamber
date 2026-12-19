import { computed, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { MessageExtraAction as ReactExtraAction } from "@/components/chat/message/body/messageBodyProps";
import { INLINE_TEXT_LINK_STYLE, USER_BUBBLE_TEXT_LINK_CLASS } from "@/components/chat/message/body/userBubbleLinkStyle";
import type { AgentMentionInfo, ToolPopupContent } from "@/components/chat/message/types";
import { isInvisibleText } from "@/lib/invisibleText";
import type { ContextPartPayload } from "@/lib/messages/contextParts";
import type { FilePart, Part } from "@/lib/opencode/model";
import type { PromptOrigin } from "@/lib/opencode/prompt-origin";
import { useUIStore, type TimeFormatPreference } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { MessageFilesDisplay, type MessageFilesDisplayProps } from "./file-attachment";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";
import UserTextPart, { type UserTextPartProps } from "./parts-user-text-part";
import { PromptOriginLink, type PromptOriginLinkProps } from "./prompt-origin-link";
import { useReferenceLinkChips } from "./reference-link-chips";
import { rowTooltip } from "./row-tooltip";
import { sessionMentionChipsOf, type SessionMentionSources } from "./session-mention-chips";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

export type UserMessageExtraAction = Omit<ReactExtraAction, "icon"> & { icon: JSX.Element };

type SheetAction = { id: string; label: string; icon: JSX.Element; disabled?: boolean; onSelect: () => void };

export type UserMessageBodyProps = {
  parts: Part[];
  isPending?: boolean;
  promptOrigin?: PromptOrigin;
  messageCreatedAt?: number | null;
  isMobile: boolean;
  alwaysShowActions?: boolean;
  hasTouchInput?: boolean;
  hasTextContent?: boolean;
  onCopyMessage?: () => void | boolean | Promise<void | boolean>;
  copiedMessage?: boolean;
  onSaveAsSnippet?: () => void;
  onSelectMessages?: () => void;
  onShowPopup: (content: ToolPopupContent) => void;
  agentMention?: AgentMentionInfo;
  onRevert?: () => void;
  onFork?: () => void;
  contextPinned?: boolean;
  contextPinPending?: boolean;
  onToggleContextPin?: () => void;
  userMessagePart?: "bubble" | "actions";
  extraActions?: UserMessageExtraAction[];
  chatSurfaceMode?: "default" | "mini-chat" | "peek";
  readContextPart?: (part: Part) => ContextPartPayload | null;
  contextPartsPastCollapse?: (parts: Part[], textLines: number) => ReadonlySet<Part>;
  contextPartClipsWhenCollapsed?: (part: Part) => boolean;
  leadReturnText?: string | null;
  attachmentBasename?: (value: string) => string;
  formatTimestampForDisplay?: (timestamp: number, timeFormatPreference: TimeFormatPreference) => string;
  onRowExpand?: () => void;
  sessionMentionSources?: SessionMentionSources;
  referenceLinkMatchers?: Parameters<typeof useReferenceLinkChips>[2];
  userTextProps?: Omit<UserTextPartProps, "part" | "isMobile" | "agentMention" | "messageExpanded" | "onExpandMessage" | "partIndex"
    | "onTruncationChange" | "onCollapsedLinesChange" | "attachmentFilenames" | "attachmentFiles" | "onShowPopup" | "sessionMentionChips"
    | "referenceLinkChips" | "contextPayload" | "testID">;
  messageFilesProps?: Pick<MessageFilesDisplayProps, "describeAttachment" | "openAttachment" | "openContextFile">;
  promptOriginProps?: Pick<PromptOriginLinkProps, "liveTitle" | "openSessionLink">;
  testID?: string;
};

const NO_PARTS: ReadonlySet<Part> = new Set();
const ICON_BUTTON = "size-[26px] text-muted-foreground bg-transparent hover:text-foreground hover:bg-transparent active:bg-transparent focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-ring";
const ACTION_ICON = "size-[13px]";
// React reveals on `[@media(hover:none)]`, `has-[:focus-visible]` and `has-[[data-popup-open]]`; NSH has no such
// variants, so a coarse pointer and focus inside the group reveal it here, and an open menu through `menuOpen`.
const ACTIONS_REVEAL = "pointer-events-none opacity-0 transition-opacity duration-150 group-hover/message:pointer-events-auto group-hover/message:opacity-100 group-hover/user-actions:pointer-events-auto group-hover/user-actions:opacity-100 group-hover/user-shell:pointer-events-auto group-hover/user-shell:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100";
const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const SEPARATOR = "·";

const textOf = (part: Part): string => (part.type === "text" || part.type === "reasoning" ? part.text : "");

export function UserMessageBody(props: UserMessageBodyProps) {
  const id = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const collapsible = select(useUIStore, (state) => state.collapsibleUserMessages);
  const timeFormatPreference = select(useUIStore, (state) => state.timeFormatPreference);
  const messageExpanded = signal(false);
  const truncatedPartIndexes = signal<ReadonlySet<number>>(new Set());
  const textLinesByPartIndex = signal<ReadonlyMap<number, number>>(new Map());
  const sheetOpen = signal(false);
  const menuOpen = signal(false);

  effect(() => {
    if (!collapsible()) messageExpanded.set(false);
  });

  const expandMessage = () => {
    if (!messageExpanded()) props.onRowExpand?.();
    messageExpanded.set(true);
  };
  const toggleMessageExpanded = () => {
    if (messageExpanded()) messageExpanded.set(false);
    else expandMessage();
  };
  const handlePartTruncationChange = (partIndex: number, truncated: boolean) => {
    const current = truncatedPartIndexes();
    if (current.has(partIndex) === truncated) return;
    const next = new Set(current);
    if (truncated) next.add(partIndex);
    else next.delete(partIndex);
    truncatedPartIndexes.set(next);
  };
  const handlePartCollapsedLinesChange = (partIndex: number, lines: number) => {
    const current = textLinesByPartIndex();
    if ((current.get(partIndex) ?? 0) === lines) return;
    const next = new Map(current);
    if (lines > 0) next.set(partIndex, lines);
    else next.delete(partIndex);
    textLinesByPartIndex.set(next);
  };

  const contextOf = (part: Part) => props.readContextPart?.(part) ?? null;
  const userContentParts = computed(() => props.parts.filter((part) => (
    part.type === "text" && !isInvisibleText(part.text) && contextOf(part)?.kind !== "lead-return"
  )));
  const contextPartsToHide = computed(() => {
    let textLines = 0;
    for (const lines of textLinesByPartIndex().values()) textLines += lines;
    return props.contextPartsPastCollapse?.(userContentParts(), textLines) ?? NO_PARTS;
  });
  const hidesContextParts = () => collapsible() && !messageExpanded() && contextPartsToHide().size > 0;
  const clipsContextCard = () => userContentParts().some((part) => (
    !contextPartsToHide().has(part) && props.contextPartClipsWhenCollapsed?.(part) === true
  ));
  const showMessageExpandToggle = () => collapsible()
    && (messageExpanded() || truncatedPartIndexes().size > 0 || hidesContextParts() || clipsContextCard());

  const sessionMentionChips = computed(() => sessionMentionChipsOf(props.parts, {
    ...props.sessionMentionSources,
    readContextPart: props.sessionMentionSources?.readContextPart ?? props.readContextPart,
  }));
  const userTexts = computed(() => userContentParts().flatMap((part) => (contextOf(part) ? [] : [textOf(part)])));
  const referenceLinkChips = computed(() => useReferenceLinkChips(userTexts(), props.parts, props.referenceLinkMatchers));
  const attachmentRowParts = computed(() => {
    const chips = referenceLinkChips();
    if (chips.size === 0) return props.parts;
    const inline = new Set([...chips.values()].map(({ part }) => part));
    return props.parts.filter((part) => !inline.has(part));
  });
  const attachmentFilenames = computed(() => props.parts.flatMap((part) => (
    part.type === "file" && part.filename ? [props.attachmentBasename?.(part.filename) ?? part.filename] : []
  )));
  const attachmentFiles = computed(() => props.parts.filter((part): part is FilePart => part.type === "file" && Boolean(part.url)));

  const surface = () => props.chatSurfaceMode ?? "default";
  const showActionsAlways = () => props.alwaysShowActions ?? props.isMobile;
  const canCopyMessage = () => Boolean(props.onCopyMessage);
  const hasCopyableText = () => Boolean(props.hasTextContent);
  const effectiveOnFork = () => (surface() === "mini-chat" ? undefined : props.onFork);

  const userSheetActions = computed(() => {
    const actions: SheetAction[] = [];
    const onCopy = props.onCopyMessage;
    if (onCopy && hasCopyableText()) {
      actions.push({
        id: "copy",
        label: t("chat.messageBody.actions.copyMessage"),
        icon: <Icon name="file-copy" class="h-4 w-4" />,
        onSelect: () => {
          void (async () => {
            const copied = await onCopy();
            if (copied !== false) toast.success(t("chat.messageBody.toast.copied"));
          })();
        },
      });
    }
    const onSaveAsSnippet = props.onSaveAsSnippet;
    if (onSaveAsSnippet && hasCopyableText()) {
      actions.push({ id: "save-as-snippet", label: t("snippets.quickCreate.action"), icon: <Icon name="hashtag" class="h-4 w-4" />, onSelect: onSaveAsSnippet });
    }
    const onSelectMessages = props.onSelectMessages;
    if (onSelectMessages && hasCopyableText()) {
      actions.push({ id: "select-messages", label: t("chat.messageSelection.action"), icon: <Icon name="checkbox-multiple" class="h-4 w-4" />, onSelect: onSelectMessages });
    }
    const onTogglePin = props.onToggleContextPin;
    if (onTogglePin && hasCopyableText()) {
      actions.push({
        id: "pin-context",
        label: t(props.contextPinned ? "chat.messageBody.actions.unpinContext" : "chat.messageBody.actions.pinContext"),
        icon: <Icon name={props.contextPinned ? "pushpin-2-fill" : "pushpin-2"} class="h-4 w-4" />,
        disabled: props.contextPinPending,
        onSelect: () => onTogglePin(),
      });
    }
    const onFork = effectiveOnFork();
    if (onFork) {
      actions.push({ id: "fork", label: t("chat.messageBody.actions.fork"), icon: <Icon name="git-branch" class="h-4 w-4" />, onSelect: () => onFork() });
    }
    const onRevert = props.onRevert;
    if (onRevert) {
      actions.push({ id: "revert", label: t("chat.messageBody.actions.revert"), icon: <Icon name="arrow-go-back" class="h-4 w-4" />, onSelect: () => onRevert() });
    }
    for (const extra of props.extraActions ?? []) {
      actions.push({ id: extra.id, label: extra.label, icon: extra.icon, onSelect: extra.onSelect });
    }
    return actions;
  });
  const userMenuActions = () => userSheetActions().filter((action) => action.id !== "copy" && action.id !== "revert");

  const timestamp = computed(() => {
    const createdAt = props.messageCreatedAt ?? 0;
    if (createdAt <= 0 || !props.formatTimestampForDisplay) return null;
    const formatted = props.formatTimestampForDisplay(createdAt, timeFormatPreference());
    return formatted.length > 0 ? formatted : null;
  });
  const hasActions = () => surface() !== "peek" && Boolean((canCopyMessage() && hasCopyableText())
    || props.onRevert || effectiveOnFork() || props.onToggleContextPin || (props.extraActions?.length ?? 0) > 0);

  const timestampView = () => (
    <View
      testID={id("timestamp")}
      class="me-1 flex-row items-center gap-1 text-muted-foreground"
      accessibilityLabel={t("contextTooltips.chat.messageTime", { time: timestamp() ?? "" })}
    >
      <Icon name="time" class={ACTION_ICON} />
      <Text class={`${META} tabular-nums text-muted-foreground`}>{timestamp()}</Text>
    </View>
  );

  const sheet = () => (
    <>
      <Button
        testID={id("more")}
        variant="ghost"
        size="icon"
        class={ICON_BUTTON}
        accessibilityLabel={t("chat.messageBody.actions.moreActions")}
        onPress={() => sheetOpen.set(true)}
      >
        <Icon name="more" class={ACTION_ICON} />
      </Button>
      <MobileOverlayPanel
        testID={id("sheet")}
        open={sheetOpen()}
        onClose={() => sheetOpen.set(false)}
        title={t("chat.messageBody.actions.moreActions")}
        closeLabel={t("dialog.common.actions.close")}
      >
        {timestamp() && !props.isPending ? (
          <View testID={id("sheet-timestamp")} class="mb-1 flex-row items-center gap-2.5 border-b border-edge-muted px-2 pb-2 text-muted-foreground">
            <Icon name="time" class="size-4" />
            <Text class={`${META} text-muted-foreground`}>{timestamp()}</Text>
          </View>
        ) : null}
        {userSheetActions().map((action) => (
          <MobileSheetRow
            testID={id(`sheet-${action.id}`)}
            disabled={action.disabled}
            leading={<View class="size-4 shrink-0 items-center justify-center text-muted-foreground">{action.icon}</View>}
            onPress={() => {
              sheetOpen.set(false);
              action.onSelect();
            }}
            label={action.label}
          />
        ))}
      </MobileOverlayPanel>
    </>
  );

  const desktopActions = () => (
    <>
      {props.onRevert ? (
        <Tooltip sideOffset={6} content={<Text>{t("chat.messageBody.actions.revert")}</Text>}>
          <Button
            testID={id("revert")}
            variant="ghost"
            size="icon"
            class={ICON_BUTTON}
            accessibilityLabel={t("chat.messageBody.actions.revertAria")}
            onPress={() => props.onRevert?.()}
          >
            <Icon name="arrow-go-back" class={ACTION_ICON} />
          </Button>
        </Tooltip>
      ) : null}
      {canCopyMessage() && hasCopyableText() ? (
        <Tooltip sideOffset={6} content={<Text>{t("chat.messageBody.actions.copyMessage")}</Text>}>
          <Button
            testID={id("copy")}
            variant="ghost"
            size="icon"
            class={ICON_BUTTON}
            accessibilityLabel={t("chat.messageBody.actions.copyMessageAria")}
            onPress={() => {
              if (hasCopyableText()) void props.onCopyMessage?.();
            }}
          >
            {props.copiedMessage
              ? <Icon testID={id("copied-icon")} name="check" class={`${ACTION_ICON} text-status-success`} />
              : <Icon testID={id("copy-icon")} name="file-copy" class={ACTION_ICON} />}
          </Button>
        </Tooltip>
      ) : null}
      {userMenuActions().length > 0 ? (
        <DropdownMenu
          align="end"
          testID={id("menu")}
          onOpenChange={(open: boolean) => menuOpen.set(open)}
          trigger={(
            <Tooltip sideOffset={6} content={<Text>{t("chat.messageBody.actions.moreActions")}</Text>}>
              <Button
                testID={id("more")}
                size="icon"
                variant="ghost"
                class={ICON_BUTTON}
                accessibilityLabel={t("chat.messageBody.actions.moreActions")}
              >
                <Icon name="more" class={ACTION_ICON} />
              </Button>
            </Tooltip>
          )}
        >
          {userMenuActions().map((action) => (
            <DropdownMenuItem
              testID={id(`menu-${action.id}`)}
              class={META}
              disabled={action.disabled}
              onSelect={() => action.onSelect()}
            >
              <View class="size-4 shrink-0 items-center justify-center">{action.icon}</View>
              <Text class={META}>{action.label}</Text>
            </DropdownMenuItem>
          ))}
        </DropdownMenu>
      ) : null}
    </>
  );

  const actionsBlock = () => (hasActions() ? (
    <View
      testID={id("actions")}
      class={cx("group/user-actions flex-row items-start justify-end", props.isMobile ? "h-11 pt-0" : "h-8 pt-2")}
    >
      <View
        testID={id("action-buttons")}
        class={cx(
          "flex-row items-center justify-end gap-1.5",
          showActionsAlways() || menuOpen() ? "pointer-events-auto opacity-100" : ACTIONS_REVEAL,
        )}
      >
        {timestamp() && !showActionsAlways() && !props.isPending ? timestampView() : null}
        {showActionsAlways() ? sheet() : desktopActions()}
      </View>
    </View>
  ) : null);

  const textParts = () => {
    const mention = props.agentMention;
    let mentionInjected = false;
    return userContentParts().map((part, index) => {
      if (hidesContextParts() && contextPartsToHide().has(part)) return null;
      let mentionForPart: AgentMentionInfo | undefined;
      if (mention?.token && !mentionInjected && textOf(part).includes(mention.token)) {
        mentionForPart = mention;
        mentionInjected = true;
      }
      return (
        <UserTextPart
          {...props.userTextProps}
          testID={id(`text-${index}`)}
          part={part}
          isMobile={props.isMobile}
          agentMention={mentionForPart}
          messageExpanded={messageExpanded()}
          onExpandMessage={expandMessage}
          partIndex={index}
          onTruncationChange={handlePartTruncationChange}
          onCollapsedLinesChange={handlePartCollapsedLinesChange}
          attachmentFilenames={attachmentFilenames()}
          attachmentFiles={attachmentFiles()}
          onShowPopup={props.onShowPopup}
          sessionMentionChips={sessionMentionChips()}
          referenceLinkChips={referenceLinkChips()}
          contextPayload={contextOf(part) ?? undefined}
        />
      );
    });
  };

  const footer = () => {
    const leadReturn = props.leadReturnText ?? null;
    const toggle = showMessageExpandToggle();
    if (!toggle && !props.promptOrigin && !leadReturn) return null;
    return (
      <View testID={id("footer")} class={`mt-1 min-w-0 flex-row items-center justify-end gap-1.5 text-muted-foreground ${MICRO}`}>
        {leadReturn ? (
          <View testID={id("lead-return")} class="min-w-0 flex-row items-center gap-1" tooltip={rowTooltip(leadReturn)}>
            <Icon name="history" class="size-3 shrink-0" />
            <Text class={`truncate text-muted-foreground ${MICRO}`}>{leadReturn}</Text>
          </View>
        ) : null}
        {leadReturn && (props.promptOrigin || toggle) ? <Text class={`text-muted-foreground ${MICRO}`} accessibilityElementsHidden>{SEPARATOR}</Text> : null}
        {props.promptOrigin ? <PromptOriginLink {...props.promptOriginProps} origin={props.promptOrigin} testID={id("origin")} /> : null}
        {props.promptOrigin && toggle ? <Text class={`text-muted-foreground ${MICRO}`} accessibilityElementsHidden>{SEPARATOR}</Text> : null}
        {toggle ? (
          <Text
            testID={id("toggle")}
            role="button"
            accessibilityState={{ expanded: messageExpanded() }}
            class={cx("shrink-0 text-muted-foreground", MICRO, USER_BUBBLE_TEXT_LINK_CLASS)}
            style={INLINE_TEXT_LINK_STYLE}
            onPress={toggleMessageExpanded}
          >
            {hidesContextParts()
              ? t("chat.message.userText.showMoreHidden", { count: contextPartsToHide().size })
              : t(messageExpanded() ? "chat.message.userText.showLess" : "chat.message.userText.showMore")}
          </Text>
        ) : null}
      </View>
    );
  };

  return () => {
    if ((props.userMessagePart ?? "bubble") === "actions") return actionsBlock();
    return (
      <View testID={props.testID} class="relative w-full group/message">
        <MessageFilesDisplay
          {...props.messageFilesProps}
          testID={id("files")}
          files={attachmentRowParts()}
          onShowPopup={props.onShowPopup}
          compact
          className={userContentParts().length > 0 ? "mb-2" : "mt-0"}
        />
        <View testID={id("content")} class="overflow-hidden text-base leading-relaxed text-foreground/90">
          {textParts()}
        </View>
        {footer()}
      </View>
    );
  };
}
